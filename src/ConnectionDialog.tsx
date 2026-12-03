import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Database, Loader2, Play, X } from 'lucide-react';
import { ModalSurface } from '@/components/ModalSurface';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from './i18n';
import { SSL_MODES, sslModeOf, type Engine, type Profile, type SslMode } from './model';
import * as api from './api';
const engineDefaults=(engine:Engine)=>({port:engine==='sqlite'?0:engine==='postgres'?5432:3306,username:engine==='sqlite'?'':engine==='postgres'?'postgres':'root',database:engine==='sqlite'?'':engine==='postgres'?'postgres':'mysql',name:engine==='sqlite'?'Local SQLite':engine==='postgres'?'Local PostgreSQL':engine==='mysql'?'Local MySQL':'Local MariaDB'});
function switchEngine(p:Profile,engine:Engine):Profile{
 const before=engineDefaults(p.engine),after=engineDefaults(engine);
 const keep=<K extends keyof typeof before>(key:K)=>p[key]===''||p[key]===before[key]||(key==='port'&&!p.port)?after[key]:p[key];
 return {...p,engine,port:keep('port') as number,username:keep('username') as string,database:engine==='sqlite'||p.engine==='sqlite'?after.database:keep('database') as string,name:keep('name') as string,password:''};
}
export function ConnectionDialog({onClose,onConnected,initialProfile,onSave,onPasswordForgotten,saveDisabled=false}:{onClose:()=>void;onConnected:(p:Profile,id:string)=>void|Promise<void>;initialProfile?:Profile;onSave?:(p:Profile)=>void|Promise<void>;onPasswordForgotten?:(id:string)=>void;saveDisabled?:boolean}) {
 const {t,language}=useLanguage(); const tr=(ko:string,en:string)=>language==='ko'?ko:en;
 const [profile,setProfile]=useState<Profile>(initialProfile ?? {id:crypto.randomUUID(),name:'Local PostgreSQL',engine:'postgres',host:'localhost',port:5432,database:'postgres',username:'postgres',password:'',tls:true});
 const [loading,setLoading]=useState(false),[message,setMessageText]=useState(''),[messageKind,setMessageKind]=useState<'info'|'success'|'error'>('info');
 const setMessage=(text:string,kind:'info'|'success'|'error'='error')=>{setMessageText(text);setMessageKind(kind);};
 const editing=!!initialProfile;
 const title=editing?tr('연결 수정','Edit connection'):t('새 연결');
 const [credential,setCredential]=useState<api.CredentialStatus>({supported:false,saved:false,available:false});
 useEffect(()=>{let cancelled=false;setCredential({supported:false,saved:false,available:false});void api.credentialStatus(profile).then(status=>{if(!cancelled)setCredential(status??{supported:false,saved:false,available:false});}).catch(()=>{if(!cancelled)setMessage(tr('저장된 비밀번호를 확인하지 못했습니다. 비밀번호를 입력하거나 저장된 비밀번호를 삭제한 뒤 다시 시도하세요.','Could not check saved credentials. Enter a password or delete the saved password and try again.'));});return()=>{cancelled=true;};},[profile.id,profile.engine,profile.host,profile.port,profile.database,profile.username,profile.tls]);
 const field=(key:keyof Profile,value:string|number|boolean)=>{setMessage('');setProfile(p=>({...p,[key]:value,...(['host','port','database','username','tls'].includes(key)&&p[key]!==value?{password:''}:{})}));};
 const sslMode=sslModeOf(profile);
 const setSslMode=(mode:SslMode)=>{setMessage('');setProfile(p=>({...p,sslMode:mode,tls:mode!=='disable',...((p.tls!==(mode!=='disable'))?{password:''}:{})}));};
 const sslLabels:Record<SslMode,[string,string]>={disable:['사용 안 함 (disable)','Disabled (disable)'],prefer:['가능하면 사용 (prefer)','Prefer (prefer)'],require:['필수 · 인증서 검증 안 함 (require)','Require · no verification (require)'],'verify-ca':['CA 검증 (verify-ca)','Verify CA (verify-ca)'],'verify-full':['CA·호스트 이름 검증 (verify-full)','Verify CA and host (verify-full)']};
 const sslHint:Record<SslMode,[string,string]>={disable:['암호화하지 않고 연결합니다.','Connects without encryption.'],prefer:['서버가 지원하면 암호화하지만 인증서는 검증하지 않습니다.','Encrypts when the server supports it, without verifying the certificate.'],require:['항상 암호화하지만 서버 인증서는 검증하지 않습니다.','Always encrypts but does not verify the server certificate.'],'verify-ca':['서버 인증서가 신뢰할 수 있는 CA로 서명됐는지 확인합니다.','Checks the server certificate is signed by a trusted CA.'],'verify-full':['CA 서명과 호스트 이름까지 확인합니다. 가장 안전합니다.','Checks the CA signature and the host name. Most secure.']};
 const sslFiles:[keyof Profile,string,string][]= [['sslCa','CA 인증서','CA certificate'],['sslCert','클라이언트 인증서','Client certificate'],['sslKey','클라이언트 키','Client key']];
 const chooseCertificate=(key:keyof Profile)=>void invoke<string|null>('choose_certificate_file').then(path=>{if(path)field(key,path);}).catch(e=>setMessage(String(e)));
 async function forget(){
  setLoading(true);setMessage('');
  try{await api.forgetPassword(profile.id);setProfile(p=>({...p,password:'',rememberPassword:false}));setCredential(s=>({...s,saved:false,available:false}));onPasswordForgotten?.(profile.id);setMessage(tr('저장된 비밀번호를 삭제했습니다.','Saved password deleted.'),'success');}
  catch(e){setMessage(String(e));}finally{setLoading(false);}
 }
 async function save(){
  if(!onSave||loading||saveDisabled)return;
  setLoading(true);setMessage('');
  try{
   if(profile.engine!=='sqlite'&&profile.rememberPassword&&(profile.password||!credential.saved)){
    const id=await api.connect(profile);await api.disconnect(id);
   }else if(!profile.rememberPassword&&credential.saved){await api.forgetPassword(profile.id);onPasswordForgotten?.(profile.id);}
   await onSave({...profile,password:''});
  }catch(e){setMessage(String(e));}finally{setLoading(false);}
 }
 async function submit(test:boolean){
  if(!api.desktop||loading)return;
  if(!profile.name.trim()||(profile.engine==='sqlite'&&!profile.database.trim())||(profile.engine!=='sqlite'&&(!profile.host.trim()||!profile.username.trim()||!Number.isInteger(profile.port)||profile.port<1||profile.port>65535))){setMessage(t('연결 이름, 호스트, DB, 사용자와 유효한 포트를 입력하세요.'));return;}
  setLoading(true);setMessage('');
  try{const id=await api.connect(profile);setProfile(p=>({...p,password:''}));if(test){await api.disconnect(id);setCredential(await api.credentialStatus(profile));setMessage(t('연결에 성공했습니다.'),'success');}else await onConnected({...profile,password:''},id);}
  catch(reason){setMessage(String(reason));}finally{setLoading(false);}
 }
 const unavailable=!api.desktop||loading;
 return <ModalSurface title={title} onClose={onClose} locked={loading}><form role="dialog" aria-modal="true" aria-label={title} className="modal connection-modal" onSubmit={event=>{event.preventDefault();void submit(false);}}>
  <div className="connection-scroll">
  <div className="modal-heading"><h2>{title}</h2><Button type="button" variant="ghost" size="icon-sm" disabled={loading} onClick={onClose} aria-label={t('닫기')}><X size={20}/></Button></div>
  {editing&&<p className="modal-description">{initialProfile?.name}</p>}
  {!api.desktop&&<p className="connection-availability">{tr('데이터베이스 연결은 데스크톱 앱에서 사용할 수 있습니다.','Database connections are available in the desktop app.')}</p>}
  <fieldset className="connection-fields" disabled={loading}>
   <div className="engine-options">{(['postgres','mysql','mariadb','sqlite'] as Engine[]).map(engine=><Button type="button" variant="ghost" size="bare" key={engine} className={profile.engine===engine?'active':''} onClick={()=>{setMessage('');setProfile(p=>switchEngine(p,engine));}}><Database size={20}/>{engine==='sqlite'?'SQLite':engine==='postgres'?'PostgreSQL':engine==='mysql'?'MySQL':'MariaDB'}</Button>)}</div>
   <div className="connection-profile-grid">
    <label className={profile.engine==='postgres'?undefined:'connection-wide'}>{t('연결 이름')}<Input aria-label={t('연결 이름')} autoFocus value={profile.name} onChange={e=>field('name',e.target.value)}/></label>
    {profile.engine==='postgres'&&<label>{tr('쿼리 제한 시간(초)','Query timeout (seconds)')}<Input aria-label={tr('쿼리 제한 시간(초)','Query timeout (seconds)')} type="number" min={0} value={profile.queryTimeoutSeconds??30} onChange={e=>field('queryTimeoutSeconds',Math.max(0,Math.floor(Number(e.target.value)||0)))}/><small className="field-hint">{tr('0은 제한 없음 · 다음 연결부터 적용','0 means no limit · applies on next connect')}</small></label>}
    {profile.engine!=='sqlite'&&<div className="form-row"><label>{t('호스트')}<Input aria-label={t('호스트')} value={profile.host} onChange={e=>field('host',e.target.value)}/></label><label className="port">{t('포트')}<Input aria-label={t('포트')} type="number" value={profile.port} onChange={e=>field('port',Number(e.target.value))}/></label></div>}
    <label className="connection-wide">{profile.engine==='sqlite'?tr('SQLite 파일 경로','SQLite file path'):t('데이터베이스')}<Input aria-label={t('데이터베이스')} value={profile.database} onChange={e=>field('database',e.target.value)}/></label>{profile.engine!=='sqlite'&&<p className="credential-note">{profile.engine==='postgres'?tr('선택 사항 · 비워두면 postgres DB에 연결하여 해당 DB의 스키마를 조회합니다.','Optional · Leave blank to connect to postgres and browse its schemas.'):tr('선택 사항 · 비워두면 기본 DB 없이 연결하여 접근 가능한 모든 스키마를 조회합니다.','Optional · Leave blank to browse all accessible schemas without a default database.')}</p>}{profile.engine==='sqlite'&&api.desktop&&<div className="sqlite-file-actions"><Button type="button" variant="outline" size="sm" onClick={()=>void invoke<string|null>('choose_sqlite_file',{create:false}).then(path=>{if(path)field('database',path);}).catch(e=>setMessage(String(e)))}>{tr('파일 선택','Choose file')}</Button><Button type="button" variant="outline" size="sm" onClick={()=>void invoke<string|null>('choose_sqlite_file',{create:true}).then(path=>{if(path)field('database',path);}).catch(e=>setMessage(String(e)))}>{tr('새 파일','New file')}</Button></div>}
    {profile.engine!=='sqlite'&&<><div className="form-row"><label>{t('사용자')}<Input aria-label={t('사용자')} value={profile.username} onChange={e=>field('username',e.target.value)}/></label><label>{t('비밀번호')}<Input aria-label={t('비밀번호')} type="password" autoComplete="off" placeholder={credential.saved?tr('저장된 비밀번호 사용','Use saved password'):credential.available?tr('이번 실행에서 기억한 비밀번호 사용','Use password from this session'):''} value={profile.password} onChange={e=>field('password',e.target.value)}/></label></div>
    <label className="connection-wide">{tr('SSL 모드','SSL mode')}<NativeSelect aria-label={tr('SSL 모드','SSL mode')} value={sslMode} onChange={e=>setSslMode(e.target.value as SslMode)}>{SSL_MODES.map(mode=><NativeSelectOption key={mode} value={mode}>{tr(...sslLabels[mode])}</NativeSelectOption>)}</NativeSelect><small className="field-hint">{tr(...sslHint[sslMode])}</small></label>
    {sslMode!=='disable'&&<div className="ssl-files connection-wide">{sslFiles.map(([key,ko,en])=><label key={key}>{tr(ko,en)}<span className="ssl-file-row"><Input aria-label={tr(ko,en)} placeholder={key==='sslCa'?tr('선택 사항 · 비우면 시스템 기본 CA 사용','Optional · system CAs when empty'):tr('선택 사항 · 상호 TLS','Optional · mutual TLS')} value={String(profile[key]??'')} onChange={e=>field(key,e.target.value)}/>{api.desktop&&<Button type="button" variant="outline" size="sm" onClick={()=>chooseCertificate(key)}>{tr('찾기','Browse')}</Button>}</span></label>)}<small className="field-hint">{tr('PEM 형식 파일 · 클라이언트 인증서와 키는 함께 지정합니다.','PEM files · Set the client certificate and key together.')}</small></div>}
    <label className="checkbox-label"><Input type="checkbox" checked={profile.rememberPassword??false} disabled={!credential.supported&&!profile.rememberPassword} onChange={e=>field('rememberPassword',e.target.checked)}/>{tr('이 PC에 비밀번호 기억','Remember password on this PC')}</label>
    {credential.saved&&<p className="credential-note">{tr('비밀번호 저장됨 · 다음 실행 시 마지막 연결에 자동 접속합니다.','Password saved · Reconnects to the last connection on startup.')}</p>}
    {(credential.saved||credential.available||profile.rememberPassword)&&<Button type="button" variant="ghost" className="text-destructive" size="sm" onClick={()=>void forget()}>{tr('저장된 비밀번호 삭제','Delete saved password')}</Button>}
    <p className="credential-note"><span>{tr('연결 성공 후 이 PC에 안전하게 저장합니다.','Stored securely on this PC after a successful connection.')}</span></p></>}
    <div className="form-row"><label>{tr('그룹','Group')}<Input value={profile.group??''} onChange={e=>field('group',e.target.value)}/></label><label>{tr('환경','Environment')}<NativeSelect aria-label={tr('환경','Environment')} value={profile.environment??'development'} onChange={e=>field('environment',e.target.value)}><NativeSelectOption value="development">{tr('개발 (Development)','Development')}</NativeSelectOption><NativeSelectOption value="staging">{tr('스테이징 (Staging)','Staging')}</NativeSelectOption><NativeSelectOption value="production">{tr('운영 (Production)','Production')}</NativeSelectOption></NativeSelect></label></div>{profile.environment==='production'&&<p className="credential-note">{tr('운영 연결은 상단에 PRODUCTION 표시가 나오고, 데이터를 바꾸는 SQL은 실행 전에 확인합니다.','Production connections show a PRODUCTION banner and confirm SQL that changes data.')}</p>}<label className="checkbox-label"><Input type="checkbox" checked={profile.readOnly??false} onChange={e=>field('readOnly',e.target.checked)}/>{tr('읽기 전용 연결','Read-only connection')}</label>
   </div>
  </fieldset>
  {message&&<p role={messageKind==='error'?'alert':'status'} className="dialog-message" data-kind={messageKind}>{message}</p>}
  </div>
  <div className="modal-actions"><Button type="button" variant="outline" disabled={unavailable} onClick={()=>void submit(true)}>{t('연결 테스트')}</Button><span className="connection-action-spacer"/><Button type="button" variant="ghost" disabled={loading} onClick={onClose}>{tr('취소','Cancel')}</Button>{onSave&&<Button type="button" variant="default" disabled={(!api.desktop&&!!profile.rememberPassword)||loading||saveDisabled||!profile.name.trim()||(profile.engine==='sqlite'&&!profile.database.trim())} title={saveDisabled?tr('연결 중인 프로필은 다시 연결하여 변경 내용을 적용하세요.','Reconnect to apply changes to an active profile.'):undefined} onClick={()=>void save()}>{tr('프로필 저장','Save profile')}</Button>}<Button type="submit" variant="default" disabled={unavailable}>{loading?<Loader2 size={15} className="spin"/>:<Play size={15}/>} {t('연결하기')}</Button></div>
 </form></ModalSurface>;
}
