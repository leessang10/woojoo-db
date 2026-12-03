//! SSL/TLS settings shared by connections and native maintenance tools.
use serde::Deserialize;
use std::path::Path;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum SslMode {
    Disable,
    Prefer,
    Require,
    VerifyCa,
    VerifyFull,
}

impl SslMode {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Disable => "disable",
            Self::Prefer => "prefer",
            Self::Require => "require",
            Self::VerifyCa => "verify-ca",
            Self::VerifyFull => "verify-full",
        }
    }
    pub(crate) fn encrypted(self) -> bool {
        self != Self::Disable
    }
}

/// Optional SSL fields of a profile. Profiles saved before SSL modes existed
/// only carry `tls`, which maps to `verify-full` or `disable`.
#[derive(Deserialize, Clone, PartialEq, Eq, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TlsSettings {
    #[serde(default)]
    pub(crate) ssl_mode: Option<String>,
    /// PEM file with the CA certificates that sign the server certificate.
    #[serde(default)]
    pub(crate) ssl_ca: String,
    /// PEM client certificate for mutual TLS.
    #[serde(default)]
    pub(crate) ssl_cert: String,
    /// PEM private key that belongs to `ssl_cert`.
    #[serde(default)]
    pub(crate) ssl_key: String,
}

impl TlsSettings {
    pub(crate) fn mode(&self, tls: bool) -> Result<SslMode, String> {
        Ok(match self.ssl_mode.as_deref().map(str::trim).unwrap_or("") {
            "" => if tls { SslMode::VerifyFull } else { SslMode::Disable },
            "disable" => SslMode::Disable,
            "prefer" => SslMode::Prefer,
            "require" => SslMode::Require,
            "verify-ca" => SslMode::VerifyCa,
            "verify-full" => SslMode::VerifyFull,
            other => return Err(format!("지원하지 않는 SSL 모드입니다: {other}")),
        })
    }
    /// Same settings with the mode spelled out, for comparing connection identities.
    pub(crate) fn normalized(&self, tls: bool) -> Result<Self, String> {
        let mode = self.mode(tls)?;
        Ok(Self {
            ssl_mode: Some(mode.as_str().into()),
            ssl_ca: self.ssl_ca.trim().into(),
            ssl_cert: self.ssl_cert.trim().into(),
            ssl_key: self.ssl_key.trim().into(),
        })
    }
    pub(crate) fn ca(&self) -> Option<&str> { non_empty(&self.ssl_ca) }
    pub(crate) fn cert(&self) -> Option<&str> { non_empty(&self.ssl_cert) }
    pub(crate) fn key(&self) -> Option<&str> { non_empty(&self.ssl_key) }

    /// Resolves the mode and checks the certificate files before connecting,
    /// so a typo surfaces as a clear message instead of a handshake error.
    pub(crate) fn validate(&self, tls: bool) -> Result<SslMode, String> {
        let mode = self.mode(tls)?;
        if !mode.encrypted() {
            return Ok(mode);
        }
        if self.cert().is_some() != self.key().is_some() {
            return Err("클라이언트 인증서와 클라이언트 키는 함께 지정해야 합니다.".into());
        }
        for (label, path) in [("CA 인증서", self.ca()), ("클라이언트 인증서", self.cert()), ("클라이언트 키", self.key())] {
            if let Some(path) = path {
                if path.contains('\0') || !Path::new(path).is_file() {
                    return Err(format!("{label} 파일을 찾을 수 없습니다: {path}"));
                }
            }
        }
        Ok(mode)
    }
}

fn non_empty(value: &str) -> Option<&str> {
    let value = value.trim();
    (!value.is_empty()).then_some(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(mode: &str) -> TlsSettings {
        TlsSettings { ssl_mode: Some(mode.into()), ..Default::default() }
    }

    #[test]
    fn legacy_profiles_map_tls_flag_to_mode() {
        let legacy = TlsSettings::default();
        assert_eq!(legacy.mode(true).unwrap(), SslMode::VerifyFull);
        assert_eq!(legacy.mode(false).unwrap(), SslMode::Disable);
    }

    #[test]
    fn explicit_mode_wins_and_unknown_modes_fail() {
        assert_eq!(settings("require").mode(false).unwrap(), SslMode::Require);
        assert_eq!(settings("verify-ca").mode(true).unwrap(), SslMode::VerifyCa);
        assert!(settings("allow-anything").mode(true).is_err());
    }

    #[test]
    fn client_cert_and_key_go_together_and_must_exist() {
        let mut s = settings("require");
        s.ssl_cert = "cert.pem".into();
        assert!(s.validate(true).unwrap_err().contains("함께"));
        s.ssl_key = "missing-key.pem".into();
        assert!(s.validate(true).is_err());
        // Files are ignored when SSL is disabled.
        assert_eq!(settings("disable").validate(true).unwrap(), SslMode::Disable);
    }
}
