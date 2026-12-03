//! SSH tunnels: a local port on 127.0.0.1 forwarded through an SSH server to the database.
use russh::{
    client,
    keys::{self, HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate},
    Disconnect,
};
use serde::Deserialize;
use std::{sync::Arc, time::Duration};
use tokio::{net::TcpListener, sync::Mutex};
use zeroize::Zeroize;

/// Prefix of the error returned for a host key that is neither trusted in the
/// profile nor listed in ~/.ssh/known_hosts. The UI asks the user to trust it.
pub(crate) const UNKNOWN_HOST_KEY: &str = "SSH_HOST_KEY_UNKNOWN:";

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SshSettings {
    #[serde(default)]
    pub(crate) ssh_enabled: bool,
    #[serde(default)]
    ssh_host: String,
    #[serde(default)]
    ssh_port: Option<u16>,
    #[serde(default)]
    ssh_user: String,
    /// "password" or "key".
    #[serde(default)]
    ssh_auth: Option<String>,
    #[serde(default)]
    ssh_password: String,
    #[serde(default)]
    ssh_key_path: String,
    #[serde(default)]
    ssh_passphrase: String,
    /// SHA256 fingerprint the user trusted for this server.
    #[serde(default)]
    ssh_host_key: String,
}
impl Drop for SshSettings {
    fn drop(&mut self) {
        self.ssh_password.zeroize();
        self.ssh_passphrase.zeroize();
    }
}

struct Verifier {
    host: String,
    port: u16,
    trusted: String,
    /// Fingerprint of a server key that could not be verified, for the error message.
    unknown: Arc<Mutex<Option<String>>>,
    changed: Arc<Mutex<bool>>,
}

impl client::Handler for Verifier {
    type Error = russh::Error;

    async fn check_server_key(&mut self, key: &PublicKeyOrCertificate) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            // Host certificates need a CA policy this app does not configure.
            return Ok(false);
        };
        let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();
        if !self.trusted.is_empty() {
            if fingerprint == self.trusted {
                return Ok(true);
            }
            *self.changed.lock().await = true;
            *self.unknown.lock().await = Some(fingerprint);
            return Ok(false);
        }
        match keys::check_known_hosts(&self.host, self.port, key) {
            Ok(true) => Ok(true),
            Err(keys::Error::KeyChanged { .. }) => {
                *self.changed.lock().await = true;
                *self.unknown.lock().await = Some(fingerprint);
                Ok(false)
            }
            _ => {
                *self.unknown.lock().await = Some(fingerprint);
                Ok(false)
            }
        }
    }
}

pub(crate) struct Tunnel {
    pub(crate) port: u16,
    task: tokio::task::JoinHandle<()>,
    session: Arc<client::Handle<Verifier>>,
}
impl Tunnel {
    pub(crate) async fn close(self) {
        self.task.abort();
        let _ = self.session.disconnect(Disconnect::ByApplication, "", "en").await;
    }
}
impl Drop for Tunnel {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl SshSettings {
    fn port(&self) -> u16 {
        self.ssh_port.filter(|p| *p != 0).unwrap_or(22)
    }

    /// Connects and authenticates to the SSH server, then forwards a local
    /// port to `target_host:target_port` as seen from that server.
    pub(crate) async fn open(&self, target_host: &str, target_port: u16) -> Result<Tunnel, String> {
        let host = self.ssh_host.trim();
        let user = self.ssh_user.trim();
        if host.is_empty() || user.is_empty() {
            return Err("SSH 호스트와 사용자를 입력하세요.".into());
        }
        let port = self.port();
        let unknown = Arc::new(Mutex::new(None));
        let changed = Arc::new(Mutex::new(false));
        let verifier = Verifier {
            host: host.into(),
            port,
            trusted: self.ssh_host_key.trim().into(),
            unknown: unknown.clone(),
            changed: changed.clone(),
        };
        let config = Arc::new(client::Config {
            keepalive_interval: Some(Duration::from_secs(30)),
            nodelay: true,
            ..Default::default()
        });
        let mut session = match client::connect(config, (host, port), verifier).await {
            Ok(session) => session,
            Err(e) => {
                if let Some(fingerprint) = unknown.lock().await.take() {
                    return Err(if *changed.lock().await {
                        format!("SSH 서버의 호스트 키가 신뢰한 키와 다릅니다 ({fingerprint}). 중간자 공격일 수 있으니 서버 관리자에게 확인하세요.")
                    } else {
                        format!("{UNKNOWN_HOST_KEY}{fingerprint}")
                    });
                }
                return Err(format!("SSH 서버에 연결하지 못했습니다: {e}"));
            }
        };
        let authenticated = match self.ssh_auth.as_deref().unwrap_or("password") {
            "key" => {
                let path = self.ssh_key_path.trim();
                if path.is_empty() {
                    return Err("SSH 개인 키 파일을 선택하세요.".into());
                }
                let passphrase = (!self.ssh_passphrase.is_empty()).then_some(self.ssh_passphrase.as_str());
                let key = keys::load_secret_key(path, passphrase)
                    .map_err(|e| format!("SSH 개인 키를 읽지 못했습니다: {e}"))?;
                let hash = session.best_supported_rsa_hash().await.map_err(|e| e.to_string())?.flatten();
                session
                    .authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key), hash))
                    .await
            }
            "password" => session.authenticate_password(user, self.ssh_password.as_str()).await,
            other => return Err(format!("지원하지 않는 SSH 인증 방식입니다: {other}")),
        }
        .map_err(|e| format!("SSH 인증에 실패했습니다: {e}"))?;
        if !authenticated.success() {
            return Err("SSH 인증에 실패했습니다. 사용자, 비밀번호 또는 키를 확인하세요.".into());
        }
        let session = Arc::new(session);
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.map_err(|e| e.to_string())?;
        let local = listener.local_addr().map_err(|e| e.to_string())?.port();
        let forward = session.clone();
        let (target_host, target_port) = (target_host.to_string(), u32::from(target_port));
        let task = tokio::spawn(async move {
            while let Ok((mut socket, origin)) = listener.accept().await {
                let session = forward.clone();
                let target_host = target_host.clone();
                tokio::spawn(async move {
                    let Ok(channel) = session
                        .channel_open_direct_tcpip(target_host, target_port, "127.0.0.1", u32::from(origin.port()))
                        .await
                    else {
                        return;
                    };
                    let mut stream = channel.into_stream();
                    let _ = tokio::io::copy_bidirectional(&mut socket, &mut stream).await;
                });
            }
        });
        Ok(Tunnel { port: local, task, session })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_to_port_22_and_ignores_disabled_tunnels() {
        let settings: SshSettings = serde_json::from_value(serde_json::json!({"sshEnabled":true,"sshHost":"bastion","sshUser":"me"})).unwrap();
        assert!(settings.ssh_enabled);
        assert_eq!(settings.port(), 22);
        let legacy: SshSettings = serde_json::from_value(serde_json::json!({})).unwrap();
        assert!(!legacy.ssh_enabled);
    }

    #[tokio::test]
    async fn requires_host_and_user() {
        let mut settings = SshSettings::default();
        settings.ssh_enabled = true;
        let Err(error) = settings.open("db", 5432).await else { panic!("expected a validation error") };
        assert!(error.contains("SSH 호스트"));
    }
}

/// End-to-end checks against an in-process SSH server that forwards to a local echo server.
#[cfg(test)]
mod forwarding_tests {
    use super::*;
    use russh::server::{self, Msg, Session, VerifiedPublicKey};
    use russh::Channel;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    // Throwaway key generated for this test only; it guards nothing.
    const TEST_KEY: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACB/ET1Qifbk7mqBIDV/m7vps8wEpHhmT/DgjpaUL6WYiQAAAJh6wGhQesBo
UAAAAAtzc2gtZWQyNTUxOQAAACB/ET1Qifbk7mqBIDV/m7vps8wEpHhmT/DgjpaUL6WYiQ
AAAECeLaf11lAPB6gVdeqawjlzEpk/Nyy8c6X7Z6e4NB9n238RPVCJ9uTuaoEgNX+bu+mz
zASkeGZP8OCOlpQvpZiJAAAAEHdvb2pvby10ZXN0LWhvc3QBAgMEBQ==
-----END OPENSSH PRIVATE KEY-----
";

    struct TestServer;
    impl server::Handler for TestServer {
        type Error = russh::Error;
        async fn auth_password(&mut self, user: &str, password: &str) -> Result<server::Auth, Self::Error> {
            Ok(if user == "tester" && password == "secret" { server::Auth::Accept } else { server::Auth::reject() })
        }
        async fn auth_publickey(&mut self, user: &str, _key: VerifiedPublicKey<'_>) -> Result<server::Auth, Self::Error> {
            Ok(if user == "keyuser" { server::Auth::Accept } else { server::Auth::reject() })
        }
        async fn channel_open_direct_tcpip(
            &mut self, channel: Channel<Msg>, host: &str, port: u32, _origin: &str, _origin_port: u32,
            reply: server::ChannelOpenHandle, _session: &mut Session,
        ) -> Result<(), Self::Error> {
            let target = format!("{host}:{port}");
            reply.accept().await;
            tokio::spawn(async move {
                if let Ok(mut socket) = tokio::net::TcpStream::connect(target).await {
                    let mut stream = channel.into_stream();
                    let _ = tokio::io::copy_bidirectional(&mut socket, &mut stream).await;
                }
            });
            Ok(())
        }
    }

    /// Starts an echo server and an SSH server; returns their ports and the host key fingerprint.
    async fn servers() -> (u16, u16, String) {
        let echo = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let echo_port = echo.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = echo.accept().await {
                tokio::spawn(async move {
                    let (mut read, mut write) = socket.split();
                    let _ = tokio::io::copy(&mut read, &mut write).await;
                });
            }
        });
        let key = keys::decode_secret_key(TEST_KEY, None).unwrap();
        let fingerprint = key.public_key().fingerprint(HashAlg::Sha256).to_string();
        let config = Arc::new(server::Config { keys: vec![key], ..Default::default() });
        let ssh = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let ssh_port = ssh.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((socket, _)) = ssh.accept().await {
                let config = config.clone();
                tokio::spawn(async move {
                    if let Ok(session) = server::run_stream(config, socket, TestServer).await {
                        let _ = session.await;
                    }
                });
            }
        });
        (echo_port, ssh_port, fingerprint)
    }

    fn settings(port: u16, user: &str) -> SshSettings {
        let mut s = SshSettings::default();
        s.ssh_enabled = true;
        s.ssh_host = "127.0.0.1".into();
        s.ssh_port = Some(port);
        s.ssh_user = user.into();
        s
    }

    async fn round_trip(port: u16) -> Vec<u8> {
        let mut socket = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        socket.write_all(b"woojoo").await.unwrap();
        let mut buf = [0u8; 6];
        tokio::time::timeout(Duration::from_secs(5), socket.read_exact(&mut buf)).await.unwrap().unwrap();
        buf.to_vec()
    }

    #[tokio::test]
    async fn unknown_host_key_is_reported_then_trusted_and_forwards() {
        let (echo, ssh, fingerprint) = servers().await;
        let mut s = settings(ssh, "tester");
        s.ssh_password = "secret".into();
        let Err(error) = s.open("127.0.0.1", echo).await else { panic!("unknown key must not connect") };
        assert_eq!(error, format!("{UNKNOWN_HOST_KEY}{fingerprint}"));
        s.ssh_host_key = fingerprint;
        let tunnel = s.open("127.0.0.1", echo).await.expect("trusted key connects");
        assert_eq!(round_trip(tunnel.port).await, b"woojoo");
        // Each database connection gets its own forwarded channel.
        assert_eq!(round_trip(tunnel.port).await, b"woojoo");
        tunnel.close().await;
    }

    #[tokio::test]
    async fn changed_host_key_and_wrong_password_are_rejected() {
        let (echo, ssh, fingerprint) = servers().await;
        let mut s = settings(ssh, "tester");
        s.ssh_host_key = "SHA256:not-the-server-key".into();
        s.ssh_password = "secret".into();
        let Err(error) = s.open("127.0.0.1", echo).await else { panic!("changed key must not connect") };
        assert!(error.contains("다릅니다") && error.contains(&fingerprint), "{error}");
        s.ssh_host_key = fingerprint;
        s.ssh_password = "wrong".into();
        let Err(error) = s.open("127.0.0.1", echo).await else { panic!("wrong password must not connect") };
        assert!(error.contains("인증"), "{error}");
    }

    #[tokio::test]
    async fn private_key_authentication_forwards() {
        let (echo, ssh, fingerprint) = servers().await;
        let path = std::env::temp_dir().join(format!("woojoo-ssh-{}.key", uuid::Uuid::new_v4()));
        std::fs::write(&path, TEST_KEY).unwrap();
        let mut s = settings(ssh, "keyuser");
        s.ssh_auth = Some("key".into());
        s.ssh_key_path = path.to_string_lossy().into_owned();
        s.ssh_host_key = fingerprint;
        let result = s.open("127.0.0.1", echo).await;
        let _ = std::fs::remove_file(&path);
        let Ok(tunnel) = result else { panic!("key auth failed") };
        assert_eq!(round_trip(tunnel.port).await, b"woojoo");
        tunnel.close().await;
    }
}
