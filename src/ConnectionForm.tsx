import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Database, Loader2, Play, PlugZap, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from './i18n';
import { SSL_MODES, sslModeOf, withoutSecrets, type Engine, type Profile, type SslMode } from './model';
import { useConfirm } from './components/ConfirmProvider';
import * as api from './api';
const engineDefaults=(engine:Engine)=>({port:engine==='sqlite'?0:engine==='postgres'?5432:3306,username:engine==='sqlite'?'':engine==='postgres'?'postgres':'root',database:engine==='sqlite'?'':engine==='postgres'?'postgres':'mysql',name:engine==='sqlite'?'Local SQLite':engine==='postgres'?'Local PostgreSQL':engine==='mysql'?'Local MySQL':'Local MariaDB'});
function switchEngine(p:Profile,engine:Engine):Profile{
 const before=engineDefaults(p.engine),after=engineDefaults(engine);
 const keep=<K extends keyof typeof before>(key:K)=>p[key]===''||p[key]===before[key]||(key==='port'&&!p.port)?after[key]:p[key];
 return {...p,engine,port:keep('port') as number,username:keep('username') as string,database:engine==='sqlite'||p.engine==='sqlite'?after.database:keep('database') as string,name:keep('name') as string,password:''};
}
/** Connection settings as a property table inside a workspace tab: a new connection, or the Edit view of a connection tab. */
export function ConnectionForm({editing,onCancel,onConnected,initialProfile,onDraftChange,onSave,onPasswordForgotten,saveDisabled=false,views}:{editing:boolean;views?:ReactNode;onCancel:()=>void;onConnected:(p:Profile,id:string)=>void|Promise<void>;initialProfile?:Profile;onDraftChange?:(p:Profile)=>void;onSave?:(p:Profile)=>void|Promise<void>;onPasswordForgotten?:(id:string)=>void;saveDisabled?:boolean}) {
 const {t,language}=useLanguage(); const tr=(ko:string,en:string)=>language==='ko'?ko:en;
 const {requestConfirm}=useConfirm();
 const [profile,setProfile]=useState<Profile>(initialProfile ?? {id:crypto.randomUUID(),name:'Local PostgreSQL',engine:'postgres',host:'localhost',port:5432,database:'postgres',username:'postgres',password:'',tls:true});
 const [loading,setLoading]=useState(false),[message,setMessageText]=useState(''),[messageKind,setMessageKind]=useState<'info'|'success'|'error'>('info');
 const setMessage=(text:string,kind:'info'|'success'|'error'='error')=>{setMessageText(text);setMessageKind(kind);};
 const title=editing?tr('연결 수정','Edit connection'):t('새 연결');
 // Only the user's own edits become the tab's draft, so clearing the password after connecting does not resurrect one.
 const touched=useRef(false);
 useEffect(()=>{if(touched.current)onDraftChange?.(profile);},[profile]);
 const [credential,setCredential]=useState<api.CredentialStatus>({supported:false,saved:false,available:false});
 useEffect(()=>{let cancelled=false;setCredential({supported:false,saved:false,available:false});void api.credentialStatus(profile).then(status=>{if(!cancelled)setCredential(status??{supported:false,saved:false,available:false});}).catch(()=>{if(!cancelled)setMessage(tr('저장된 비밀번호를 확인하지 못했습니다. 비밀번호를 입력하거나 저장된 비밀번호를 삭제한 뒤 다시 시도하세요.','Could not check saved credentials. Enter a password or delete the saved password and try again.'));});return()=>{cancelled=true;};},[profile.id,profile.engine,profile.host,profile.port,profile.database,profile.username,profile.tls]);
 const field=(key:keyof Profile,value:string|number|boolean)=>{touched.current=true;setMessage('');setProfile(p=>p[key]===value?p:({...p,[key]:value,
  ...(['host','port','database','username','tls'].includes(key)?{password:''}:{}),
  // A different SSH server needs its own host key and password.
  ...(['sshHost','sshPort'].includes(key)?{sshHostKey:'',sshPassword:''}:key==='sshUser'?{sshPassword:''}:{})}));};
 /** Connects, asking once to trust an SSH host key the app has not seen. Returns the profile that connected. */
 async function connectTrusting(p:Profile):Promise<[string,Profile]>{
  try{return [await api.connect(p),p];}
  catch(reason){
   const fingerprint=/SSH_HOST_KEY_UNKNOWN:(\S+)/.exec(String(reason))?.[1];
   if(!fingerprint)throw reason;
   if(!await requestConfirm(tr(`SSH 서버 ${p.sshHost}의 호스트 키를 처음 봅니다. 지문 ${fingerprint}이 서버의 키와 같은지 확인한 뒤 신뢰하세요.`,`The SSH server ${p.sshHost} presented a host key this app has not seen. Trust it only if the fingerprint ${fingerprint} matches the server's key.`),{title:tr('SSH 호스트 키 확인','Verify SSH host key'),confirmLabel:tr('신뢰하고 연결','Trust and connect')}))
    throw new Error(tr('SSH 호스트 키를 신뢰하지 않아 연결하지 않았습니다.','Not connected: the SSH host key was not trusted.'));
   const next={...p,sshHostKey:fingerprint};touched.current=true;setProfile(next);
   return [await api.connect(next),next];
  }
 }
 const sslMode=sslModeOf(profile);
 const setSslMode=(mode:SslMode)=>{touched.current=true;setMessage('');setProfile(p=>({...p,sslMode:mode,tls:mode!=='disable',...((p.tls!==(mode!=='disable'))?{password:''}:{})}));};
 const sslLabels:Record<SslMode,[string,string]>={disable:['사용 안 함 (disable)','Disabled (disable)'],prefer:['가능하면 사용 (prefer)','Prefer (prefer)'],require:['필수 · 인증서 검증 안 함 (require)','Require · no verification (require)'],'verify-ca':['CA 검증 (verify-ca)','Verify CA (verify-ca)'],'verify-full':['CA·호스트 이름 검증 (verify-full)','Verify CA and host (verify-full)']};
 const sslHint:Record<SslMode,[string,string]>={disable:['암호화하지 않고 연결합니다.','Connects without encryption.'],prefer:['서버가 지원하면 암호화하지만 인증서는 검증하지 않습니다.','Encrypts when the server supports it, without verifying the certificate.'],require:['항상 암호화하지만 서버 인증서는 검증하지 않습니다.','Always encrypts but does not verify the server certificate.'],'verify-ca':['서버 인증서가 신뢰할 수 있는 CA로 서명됐는지 확인합니다.','Checks the server certificate is signed by a trusted CA.'],'verify-full':['CA 서명과 호스트 이름까지 확인합니다. 가장 안전합니다.','Checks the CA signature and the host name. Most secure.']};
 const sslFiles:[keyof Profile,string,string][]= [['sslCa','CA 인증서','CA certificate'],['sslCert','클라이언트 인증서','Client certificate'],['sslKey','클라이언트 키','Client key']];
 const chooseCertificate=(key:keyof Profile)=>void invoke<string|null>('choose_certificate_file').then(path=>{if(path)field(key,path);}).catch(e=>setMessage(String(e)));
 async function forget(){
  setLoading(true);setMessage('');
  try{await api.forgetPassword(profile.id);touched.current=false;setProfile(p=>({...p,password:'',rememberPassword:false}));setCredential(s=>({...s,saved:false,available:false}));onPasswordForgotten?.(profile.id);setMessage(tr('저장된 비밀번호를 삭제했습니다.','Saved password deleted.'),'success');}
  catch(e){setMessage(String(e));}finally{setLoading(false);}
 }
 async function save(){
  if(!onSave||loading||saveDisabled)return;
  setLoading(true);setMessage('');
  try{
   if(profile.engine!=='sqlite'&&profile.rememberPassword&&(profile.password||!credential.saved)){
    const [id,next]=await connectTrusting(profile);await api.disconnect(id);
    touched.current=false;
    await onSave(withoutSecrets(next));return;
   }else if(!profile.rememberPassword&&credential.saved){await api.forgetPassword(profile.id);onPasswordForgotten?.(profile.id);}
   touched.current=false;
   await onSave(withoutSecrets(profile));
  }catch(e){setMessage(String(e));}finally{setLoading(false);}
 }
 async function submit(test:boolean){
  if(!api.desktop||loading)return;
  if(!profile.name.trim()||(profile.engine==='sqlite'&&!profile.database.trim())||(profile.engine!=='sqlite'&&(!profile.host.trim()||!profile.username.trim()||!Number.isInteger(profile.port)||profile.port<1||profile.port>65535))){setMessage(t('연결 이름, 호스트, DB, 사용자와 유효한 포트를 입력하세요.'));return;}
  setLoading(true);setMessage('');
  try{const [id,next]=await connectTrusting(profile);touched.current=false;setProfile(p=>({...p,password:''}));if(test){await api.disconnect(id);setCredential(await api.credentialStatus(next));setMessage(t('연결에 성공했습니다.'),'success');}else await onConnected(withoutSecrets(next),id);}
  catch(reason){setMessage(String(reason));}finally{setLoading(false);}
 }
 const unavailable=!api.desktop||loading;
 const sqlite=profile.engine==='sqlite';
 const formId=useId();
 // Rows are built by plain functions (not components) so inputs keep focus across renders.
 const section=(key:string,label:string)=><tr key={'section-'+key} className="connection-section"><th colSpan={2} scope="colgroup">{label}</th></tr>;
 const row=(label:string,value:ReactNode,hint?:ReactNode)=><tr key={label}><th scope="row">{label}</th><td><div className="connection-value">{value}</div>{hint&&<div className="field-hint">{hint}</div>}</td></tr>;
 const browse=(key:keyof Profile)=>api.desktop&&<Button type="button" variant="outline" size="sm" onClick={()=>chooseCertificate(key)}>{tr('찾기','Browse')}</Button>;
 const checkbox=(key:keyof Profile,label:string,disabled=false)=><label className="checkbox-label"><Input type="checkbox" checked={!!profile[key]} disabled={disabled} onChange={e=>field(key,e.target.checked)}/>{label}</label>;
 const sshAuth=profile.sshAuth??'password';
 const rows=[
  section('general',tr('일반','General')),
  row(tr('엔진','Engine'),<div className="engine-options" role="group" aria-label={tr('엔진','Engine')}>{(['postgres','mysql','mariadb','sqlite'] as Engine[]).map(engine=><Button type="button" variant="ghost" size="bare" key={engine} className={profile.engine===engine?'active':''} aria-pressed={profile.engine===engine} onClick={()=>{touched.current=true;setMessage('');setProfile(p=>switchEngine(p,engine));}}><Database size={14}/>{engine==='sqlite'?'SQLite':engine==='postgres'?'PostgreSQL':engine==='mysql'?'MySQL':'MariaDB'}</Button>)}</div>),
  row(t('연결 이름'),<Input aria-label={t('연결 이름')} autoFocus value={profile.name} onChange={e=>field('name',e.target.value)}/>),
  row(tr('그룹','Group'),<Input aria-label={tr('그룹','Group')} placeholder={tr('선택 사항','Optional')} value={profile.group??''} onChange={e=>field('group',e.target.value)}/>),
  row(tr('환경','Environment'),<NativeSelect aria-label={tr('환경','Environment')} value={profile.environment??'development'} onChange={e=>field('environment',e.target.value)}><NativeSelectOption value="development">{tr('개발 (Development)','Development')}</NativeSelectOption><NativeSelectOption value="staging">{tr('스테이징 (Staging)','Staging')}</NativeSelectOption><NativeSelectOption value="production">{tr('운영 (Production)','Production')}</NativeSelectOption></NativeSelect>,
   profile.environment==='production'&&tr('운영 연결은 상단에 PRODUCTION 표시가 나오고, 데이터를 바꾸는 SQL은 실행 전에 확인합니다.','Production connections show a PRODUCTION banner and confirm SQL that changes data.')),
  row(tr('읽기 전용','Read-only'),checkbox('readOnly',tr('읽기 전용 연결','Read-only connection'))),
  ...(profile.engine==='postgres'?[row(tr('쿼리 제한 시간(초)','Query timeout (seconds)'),<Input aria-label={tr('쿼리 제한 시간(초)','Query timeout (seconds)')} type="number" min={0} value={profile.queryTimeoutSeconds??30} onChange={e=>field('queryTimeoutSeconds',Math.max(0,Math.floor(Number(e.target.value)||0)))}/>,tr('0은 제한 없음 · 다음 연결부터 적용','0 means no limit · applies on next connect'))]:[]),
  ...(sqlite?[
   section('file',tr('파일','File')),
   row(tr('SQLite 파일 경로','SQLite file path'),<><Input aria-label={t('데이터베이스')} value={profile.database} onChange={e=>field('database',e.target.value)}/>{api.desktop&&<><Button type="button" variant="outline" size="sm" onClick={()=>void invoke<string|null>('choose_sqlite_file',{create:false}).then(path=>{if(path)field('database',path);}).catch(e=>setMessage(String(e)))}>{tr('파일 선택','Choose file')}</Button><Button type="button" variant="outline" size="sm" onClick={()=>void invoke<string|null>('choose_sqlite_file',{create:true}).then(path=>{if(path)field('database',path);}).catch(e=>setMessage(String(e)))}>{tr('새 파일','New file')}</Button></>}</>),
  ]:[
   section('server',tr('서버','Server')),
   row(t('호스트'),<Input aria-label={t('호스트')} value={profile.host} onChange={e=>field('host',e.target.value)}/>),
   row(t('포트'),<Input className="connection-port" aria-label={t('포트')} type="number" value={profile.port} onChange={e=>field('port',Number(e.target.value))}/>),
   row(t('데이터베이스'),<Input aria-label={t('데이터베이스')} value={profile.database} onChange={e=>field('database',e.target.value)}/>,profile.engine==='postgres'?tr('선택 사항 · 비워두면 postgres DB에 연결하여 해당 DB의 스키마를 조회합니다.','Optional · Leave blank to connect to postgres and browse its schemas.'):tr('선택 사항 · 비워두면 기본 DB 없이 연결하여 접근 가능한 모든 스키마를 조회합니다.','Optional · Leave blank to browse all accessible schemas without a default database.')),
   section('auth',tr('인증','Authentication')),
   row(t('사용자'),<Input aria-label={t('사용자')} value={profile.username} onChange={e=>field('username',e.target.value)}/>),
   row(t('비밀번호'),<Input aria-label={t('비밀번호')} type="password" autoComplete="off" placeholder={credential.saved?tr('저장된 비밀번호 사용','Use saved password'):credential.available?tr('이번 실행에서 기억한 비밀번호 사용','Use password from this session'):''} value={profile.password} onChange={e=>field('password',e.target.value)}/>),
   row(tr('비밀번호 저장','Remember password'),<>{checkbox('rememberPassword',tr('이 PC에 비밀번호 기억','Remember password on this PC'),!credential.supported&&!profile.rememberPassword)}{(credential.saved||credential.available||profile.rememberPassword)&&<Button type="button" variant="ghost" className="text-destructive" size="sm" onClick={()=>void forget()}>{tr('저장된 비밀번호 삭제','Delete saved password')}</Button>}</>,
    credential.saved?tr('비밀번호 저장됨 · 다음 실행 시 마지막 연결에 자동 접속합니다.','Password saved · Reconnects to the last connection on startup.'):tr('연결 성공 후 이 PC에 안전하게 저장합니다.','Stored securely on this PC after a successful connection.')),
   section('ssl','SSL'),
   row(tr('SSL 모드','SSL mode'),<NativeSelect aria-label={tr('SSL 모드','SSL mode')} value={sslMode} onChange={e=>setSslMode(e.target.value as SslMode)}>{SSL_MODES.map(mode=><NativeSelectOption key={mode} value={mode}>{tr(...sslLabels[mode])}</NativeSelectOption>)}</NativeSelect>,tr(...sslHint[sslMode])),
   ...(sslMode!=='disable'?sslFiles.map(([key,ko,en])=>row(tr(ko,en),<><Input aria-label={tr(ko,en)} placeholder={key==='sslCa'?tr('선택 사항 · 비우면 시스템 기본 CA 사용','Optional · system CAs when empty'):tr('선택 사항 · 상호 TLS','Optional · mutual TLS')} value={String(profile[key]??'')} onChange={e=>field(key,e.target.value)}/>{browse(key)}</>,key==='sslKey'&&tr('PEM 형식 파일 · 클라이언트 인증서와 키는 함께 지정합니다.','PEM files · Set the client certificate and key together.'))):[]),
   section('ssh',tr('SSH 터널','SSH tunnel')),
   row(tr('SSH 터널','SSH tunnel'),checkbox('sshEnabled',tr('SSH 터널 사용','Use SSH tunnel')),
    profile.sshEnabled&&sslMode==='verify-full'?<span role="note" className="connection-warning">{tr('SSH 터널에서는 서버 인증서의 호스트 이름을 확인할 수 없습니다. SSL 모드를 verify-ca 이하로 바꾸세요.','Host names cannot be verified through an SSH tunnel. Choose verify-ca or a lower SSL mode.')}</span>:!profile.sshEnabled&&tr('DB 서버에 직접 접근할 수 없을 때 SSH 서버를 거쳐 연결합니다.','Connect through an SSH server when the database is not directly reachable.')),
   ...(profile.sshEnabled?[
    row(tr('SSH 호스트','SSH host'),<Input aria-label={tr('SSH 호스트','SSH host')} value={profile.sshHost??''} onChange={e=>field('sshHost',e.target.value)}/>),
    row(tr('SSH 포트','SSH port'),<Input className="connection-port" aria-label={tr('SSH 포트','SSH port')} type="number" value={profile.sshPort??22} onChange={e=>field('sshPort',Number(e.target.value))}/>),
    row(tr('SSH 사용자','SSH user'),<Input aria-label={tr('SSH 사용자','SSH user')} value={profile.sshUser??''} onChange={e=>field('sshUser',e.target.value)}/>),
    row(tr('SSH 인증','SSH authentication'),<NativeSelect aria-label={tr('SSH 인증','SSH authentication')} value={sshAuth} onChange={e=>field('sshAuth',e.target.value)}><NativeSelectOption value="password">{tr('비밀번호','Password')}</NativeSelectOption><NativeSelectOption value="key">{tr('개인 키','Private key')}</NativeSelectOption></NativeSelect>),
    ...(sshAuth==='password'
     ?[row(tr('SSH 비밀번호','SSH password'),<Input aria-label={tr('SSH 비밀번호','SSH password')} type="password" autoComplete="off" value={profile.sshPassword??''} onChange={e=>field('sshPassword',e.target.value)}/>,tr('저장하지 않습니다. 연결할 때마다 입력하세요.','Never saved. Enter it each time you connect.'))]
     :[row(tr('개인 키 파일','Private key file'),<><Input aria-label={tr('개인 키 파일','Private key file')} placeholder="~/.ssh/id_ed25519" value={profile.sshKeyPath??''} onChange={e=>field('sshKeyPath',e.target.value)}/>{browse('sshKeyPath')}</>),
       row(tr('키 암호','Key passphrase'),<Input aria-label={tr('키 암호','Key passphrase')} type="password" autoComplete="off" placeholder={tr('선택 사항','Optional')} value={profile.sshPassphrase??''} onChange={e=>field('sshPassphrase',e.target.value)}/>,tr('저장하지 않습니다. 자동 연결에는 암호 없는 키를 쓰세요.','Never saved. Use a key without a passphrase for automatic reconnection.'))]),
    row(tr('호스트 키','Host key'),profile.sshHostKey?<code>{profile.sshHostKey}</code>:<span className="details-empty">{tr('아직 신뢰한 키 없음','No trusted key yet')}</span>,tr('처음 연결할 때 SSH 서버의 호스트 키를 확인합니다. ~/.ssh/known_hosts에 있는 키는 그대로 신뢰합니다.','The SSH host key is confirmed on first connect. Keys in ~/.ssh/known_hosts are trusted as they are.')),
   ]:[]),
  ]),
 ];
 // Actions sit at the right of the view bar, like Edit table on a table's Details view.
 const actions=<div className="object-actions connection-actions">
  <Button type="button" variant="outline" size="sm" disabled={unavailable} onClick={()=>void submit(true)}><PlugZap size={14}/>{t('연결 테스트')}</Button>
  <span className="action-separator" aria-hidden="true"/>
  <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={onCancel}>{tr('취소','Cancel')}</Button>
  {onSave&&<Button type="button" variant="outline" size="sm" disabled={(!api.desktop&&!!profile.rememberPassword)||loading||saveDisabled||!profile.name.trim()||(sqlite&&!profile.database.trim())} title={saveDisabled?tr('연결 중인 프로필은 다시 연결하여 변경 내용을 적용하세요.','Reconnect to apply changes to an active profile.'):undefined} onClick={()=>void save()}><Save size={14}/>{tr('프로필 저장','Save profile')}</Button>}
  <Button type="submit" form={formId} variant="default" size="sm" disabled={unavailable}>{loading?<Loader2 size={14} className="spin"/>:<Play size={14}/>}{t('연결하기')}</Button>
 </div>;
 return <div className="connection-editor">
  <div className="object-view-bar" role="group" aria-label={tr('보기','View')}>{views??<span className="view-title">{title}</span>}<div className="view-bar-slot">{actions}</div></div>
  <form id={formId} aria-label={title} className="object-page compact-object-page connection-form" onSubmit={event=>{event.preventDefault();void submit(false);}}>
   {!api.desktop&&<div className="connection-banner connection-availability" role="note">{tr('데이터베이스 연결은 데스크톱 앱에서 사용할 수 있습니다.','Database connections are available in the desktop app.')}</div>}
   {message&&<div role={messageKind==='error'?'alert':'status'} className={messageKind==='error'?'error-banner dialog-message':'connection-banner dialog-message'} data-kind={messageKind}>{message}</div>}
   <div className="object-table-scroll">
    <fieldset className="connection-fields" disabled={loading}>
     <table className="details-table connection-table" aria-label={title}><tbody>{rows}</tbody></table>
    </fieldset>
   </div>
  </form>
 </div>;
}
