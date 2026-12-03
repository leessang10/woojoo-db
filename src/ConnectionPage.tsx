import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Layers3, Pencil, PlugZap, RefreshCw, Search, Unplug } from 'lucide-react';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { DetailsTable } from './components/DetailsTable';
import { SortableTable } from './components/SortableTable';
import { useLanguage } from './i18n';
import { sslModeOf, type Profile } from './model';
import * as api from './api';

export const engineLabel = (engine: Profile['engine']) => engine === 'sqlite' ? 'SQLite' : engine === 'postgres' ? 'PostgreSQL' : engine === 'mariadb' ? 'MariaDB' : 'MySQL';

type Props = {
  tabId: string;
  profile: Profile;
  session: string;
  connected: boolean;
  view: 'details' | 'schemas';
  schemas: { name: string; tables: number; hidden: boolean }[];
  loading: boolean;
  error: string;
  revision: number;
  actionSlot: HTMLElement | null;
  reconnecting: boolean;
  onOpenSchema: (schema: string) => void;
  onEdit: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
  onRefresh: () => void;
};

/** A connection's own tab: its profile and server as a key/value list, and the schemas it holds. */
export function ConnectionPage({ tabId, profile, session, connected, view, schemas, loading, error, revision, actionSlot, reconnecting, onOpenSchema, onEdit, onReconnect, onDisconnect, onRefresh }: Props) {
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => language === 'ko' ? ko : en;
  const [filter, setFilter] = useState('');
  const [server, setServer] = useState<{ version?: string; charset?: string | null; collation?: string | null } | null>(null);
  const probe = schemas[0]?.name;
  // The server version comes with schema metadata, so ask for the first schema once.
  useEffect(() => {
    let cancelled = false; setServer(null);
    if (!connected || !probe || view !== 'details') return;
    api.schemaInfo(session, probe).then(info => { if (!cancelled) setServer(info.info); }).catch(() => { if (!cancelled) setServer({}); });
    return () => { cancelled = true; };
  }, [session, connected, probe, view, revision]);
  const environment = profile.environment === 'production' ? tr('운영', 'Production') : profile.environment === 'staging' ? tr('스테이징', 'Staging') : profile.environment === 'development' ? tr('개발', 'Development') : '';
  const sqlite = profile.engine === 'sqlite';
  const shown = schemas.filter(item => item.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const demo = session === 'demo';
  return <section className="object-page compact-object-page connection-page" role="tabpanel" id="query-panel" aria-labelledby={`tab-${tabId}`}>
    {actionSlot && createPortal(<>
      {view === 'schemas' && <label className="search-field"><Search size={14}/><Input aria-label={tr('스키마 검색', 'Search schemas')} placeholder={tr('검색', 'Search')} value={filter} onChange={event => setFilter(event.target.value)}/></label>}
      <div className="object-actions object-section-actions">
        <Button variant="ghost" size="icon-sm" aria-label={tr('새로고침', 'Refresh')} title={tr('새로고침', 'Refresh')} disabled={!connected || loading} onClick={onRefresh}><RefreshCw size={15} className={loading ? 'spin' : ''}/></Button>
        {view === 'details' && <>
          {connected
            ? <Button variant="outline" size="sm" disabled={demo} onClick={onDisconnect}><Unplug size={14}/>{tr('연결 끊기', 'Disconnect')}</Button>
            : <Button variant="outline" size="sm" disabled={reconnecting} onClick={onReconnect}><PlugZap size={14}/>{reconnecting ? tr('연결 중…', 'Connecting…') : tr('다시 연결', 'Reconnect')}</Button>}
          <Button variant="outline" size="sm" disabled={demo} onClick={onEdit}><Pencil size={14}/>{tr('연결 수정', 'Edit connection')}</Button>
        </>}
      </div>
    </>, actionSlot)}
    {error && <div className="error-banner" role="alert">{error}</div>}
    <div className="object-table-scroll">
      {view === 'details' ? <DetailsTable label={tr('연결 상세', 'Connection details')} rows={[
        { label: tr('이름', 'Name'), value: profile.name },
        { label: tr('상태', 'Status'), value: connected ? tr('연결됨', 'Connected') : tr('연결 안 됨', 'Not connected') },
        { label: tr('엔진', 'Engine'), value: engineLabel(profile.engine) },
        { label: tr('서버 버전', 'Server version'), value: server?.version ?? (connected ? (server ? '' : tr('불러오는 중…', 'Loading…')) : '') },
        ...(sqlite ? [{ label: tr('파일', 'File'), value: <code>{profile.database || profile.host}</code> }] : [
          { label: tr('호스트', 'Host'), value: <code>{demo ? 'Demo' : profile.host}</code> },
          { label: tr('포트', 'Port'), value: demo ? '' : String(profile.port) },
          { label: tr('데이터베이스', 'Database'), value: profile.database },
          { label: tr('사용자', 'User'), value: profile.username },
          { label: 'SSL', value: sslModeOf(profile) === 'disable' ? tr('사용 안 함', 'Off') : sslModeOf(profile) },
          { label: tr('SSH 터널', 'SSH tunnel'), value: profile.sshEnabled ? <code>{`${profile.sshUser ?? ''}@${profile.sshHost ?? ''}:${profile.sshPort ?? 22}`}</code> : tr('사용 안 함', 'Off') },
          ...(sslModeOf(profile) !== 'disable' && profile.sslCa ? [{ label: tr('CA 인증서', 'CA certificate'), value: <code>{profile.sslCa}</code> }] : []),
          ...(sslModeOf(profile) !== 'disable' && profile.sslCert ? [{ label: tr('클라이언트 인증서', 'Client certificate'), value: <code>{profile.sslCert}</code> }] : []),
        ]),
        { label: tr('문자셋', 'Charset'), value: server?.charset ?? '' },
        { label: 'Collation', value: server?.collation ?? '' },
        { label: tr('그룹', 'Group'), value: profile.group ?? '' },
        { label: tr('환경', 'Environment'), value: environment },
        { label: tr('읽기 전용', 'Read-only'), value: profile.readOnly ? tr('예', 'Yes') : tr('아니요', 'No') },
        { label: tr('쿼리 제한 시간', 'Query timeout'), value: profile.queryTimeoutSeconds ? tr(`${profile.queryTimeoutSeconds}초`, `${profile.queryTimeoutSeconds}s`) : tr('기본값', 'Default') },
        { label: tr('비밀번호 저장', 'Remember password'), value: profile.rememberPassword ? tr('예', 'Yes') : tr('아니요', 'No') },
      ]}/>
      : !connected ? <div className="object-empty">{tr('연결하면 스키마 목록을 볼 수 있습니다.', 'Connect to see the schemas.')}</div>
      : <>
        <SortableTable className="object-table"><thead><tr><th>{tr('이름', 'Name')}</th><th>{tr('테이블 수', 'Tables')}</th><th>{tr('사이드바', 'Sidebar')}</th></tr></thead>
          <tbody>{shown.map(item => <tr key={item.name} onDoubleClick={() => onOpenSchema(item.name)}>
            <td><Button variant="ghost" size="bare" className="object-name" onClick={() => onOpenSchema(item.name)}><Layers3 size={15}/>{item.name}</Button></td>
            <td data-sort-value={item.tables}>{item.tables.toLocaleString()}</td>
            <td>{item.hidden ? tr('숨김', 'Hidden') : tr('표시', 'Shown')}</td>
          </tr>)}</tbody></SortableTable>
        {!shown.length && <div className="object-empty">{loading ? tr('불러오는 중…', 'Loading…') : tr('일치하는 스키마가 없습니다.', 'No matching schemas.')}</div>}
      </>}
    </div>
  </section>;
}
