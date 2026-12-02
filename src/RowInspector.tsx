import { cellType } from './cell-data';
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronDown, ChevronUp, Copy, Pencil, Search, X } from 'lucide-react';
import type { Column, Row } from './model';
import { useLanguage } from './i18n';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { formatInspectorValue } from './row-inspector';
import './row-inspector.css';

type Props = {
  columns: Column[];
  row: Row;
  draft: Record<string, string | null>;
  rowIndex: number;
  position: number;
  total: number;
  canEdit: boolean;
  busy: boolean;
  onMove: (step: 1 | -1) => void;
  onClose: () => void;
  onCopy: (text: string) => void;
  onEdit: (column: Column, value: string | null) => void;
};

const WIDTH_KEY = 'woojoo-row-inspector-width';
const MIN_WIDTH = 240;
const readWidth = () => { try { const value = Number(localStorage.getItem(WIDTH_KEY)); return value >= MIN_WIDTH ? value : undefined; } catch { return undefined; } };
const saveWidth = (value: number | undefined) => { try { if (value === undefined) localStorage.removeItem(WIDTH_KEY); else localStorage.setItem(WIDTH_KEY, String(value)); } catch { /* storage unavailable */ } };

export function RowInspector({ columns, row, draft, rowIndex, position, total, canEdit, busy, onMove, onClose, onCopy, onEdit }: Props) {
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => language === 'ko' ? ko : en;
  const [query, setQuery] = useState('');
  // The panel's width is shared by every tab and kept across restarts.
  const [width, setWidth] = useState(readWidth);
  const clamp = (value: number, panel: HTMLElement) => {
    const room = (panel.parentElement?.getBoundingClientRect().width ?? 1200) * 0.75;
    return Math.round(Math.max(MIN_WIDTH, Math.min(room, value)));
  };
  const startResize = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const panel = event.currentTarget.parentElement as HTMLElement;
    const startX = event.clientX, startWidth = panel.getBoundingClientRect().width;
    let latest = startWidth;
    document.body.classList.add('column-resizing');
    const move = (e: globalThis.PointerEvent) => { latest = clamp(startWidth - (e.clientX - startX), panel); setWidth(latest); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); document.body.classList.remove('column-resizing'); saveWidth(latest); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const resizeKey = (event: KeyboardEvent<HTMLSpanElement>) => {
    const panel = event.currentTarget.parentElement as HTMLElement;
    const step = event.shiftKey ? 64 : 16;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = clamp(panel.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? step : -step), panel);
      setWidth(next); saveWidth(next);
    } else if (event.key === 'Escape' || event.key === 'Delete') { event.preventDefault(); setWidth(undefined); saveWidth(undefined); }
  };
  const fields = useMemo(() => columns.map(column => {
    const key = `${rowIndex}:${column.name}`;
    const value = key in draft ? draft[key] : row[column.name];
    return { column, value, changed: key in draft && draft[key] !== row[column.name] };
  }), [columns, row, draft, rowIndex]);
  const needle = query.trim().toLowerCase();
  const shown = needle ? fields.filter(({ column, value }) => column.name.toLowerCase().includes(needle) || (column.comment ?? '').toLowerCase().includes(needle) || (value ?? 'null').toLowerCase().includes(needle)) : fields;
  return <aside id="row-inspector" className="row-inspector" aria-label={tr('행 상세', 'Row details')} style={width ? { width } : undefined}>
    <span className="row-inspector-resizer" role="separator" aria-orientation="vertical" tabIndex={0} aria-label={tr('행 상세 패널 너비 조절', 'Resize row details panel')} aria-valuenow={width} title={tr('드래그해 너비 조절 · 더블클릭으로 기본 너비', 'Drag to resize · Double-click to reset')} onPointerDown={startResize} onDoubleClick={() => { setWidth(undefined); saveWidth(undefined); }} onKeyDown={resizeKey}/>
    <header className="row-inspector-head">
      <strong aria-live="polite">{tr(`행 ${position + 1} / ${total}`, `Row ${position + 1} of ${total}`)}</strong>
      <span className="tabs-spacer"/>
      <Button variant="ghost" size="bare" className="icon-button" title={tr('이전 행', 'Previous row')} aria-label={tr('이전 행', 'Previous row')} disabled={position <= 0} onClick={() => onMove(-1)}><ChevronUp size={15}/></Button>
      <Button variant="ghost" size="bare" className="icon-button" title={tr('다음 행', 'Next row')} aria-label={tr('다음 행', 'Next row')} disabled={position >= total - 1} onClick={() => onMove(1)}><ChevronDown size={15}/></Button>
      <Button variant="ghost" size="bare" className="icon-button" title={tr('행 상세 닫기', 'Close row details')} aria-label={tr('행 상세 닫기', 'Close row details')} onClick={onClose}><X size={15}/></Button>
    </header>
    <label className="row-inspector-search"><Search size={13} aria-hidden="true"/><Input aria-label={tr('열과 값 검색', 'Filter columns and values')} placeholder={tr('열과 값 검색', 'Filter columns and values')} value={query} onChange={event => setQuery(event.target.value)}/></label>
    <dl className="row-inspector-fields">
      {shown.map(({ column, value, changed }) => {
        const formatted = value === null ? null : formatInspectorValue(value);
        const editable = canEdit && column.editable && !busy;
        return <div key={column.name} className="row-inspector-field" data-changed={changed || undefined}>
          <dt><span className="row-inspector-name" title={column.name}>{column.name}</span><span className="row-inspector-type">{column.dataType}</span>
            <span className="row-inspector-actions">
              <Button variant="ghost" size="bare" className="icon-button" title={tr('값 복사', 'Copy value')} aria-label={`${tr('값 복사', 'Copy value')}: ${column.name}`} onClick={() => onCopy(value ?? 'NULL')}><Copy size={12}/></Button>
              {editable && <Button variant="ghost" size="bare" className="icon-button" title={tr('셀 편집', 'Edit cell')} aria-label={`${tr('셀 편집', 'Edit cell')}: ${column.name}`} onClick={() => onEdit(column, value)}><Pencil size={12}/></Button>}
            </span>
          </dt>
          {column.comment && <p className="row-inspector-comment">{column.comment}</p>}
          <dd data-value-type={cellType(column.dataType,value)} className={`data-cell ${formatted?.json ? 'is-json' : ''}`}>{formatted === null ? <span className="null-value">NULL</span> : formatted.text === '' ? <span className="empty-value">{tr('(빈 문자열)', '(empty string)')}</span> : formatted.text}</dd>
        </div>;
      })}
      {!shown.length && <p className="row-inspector-empty">{tr('일치하는 열이 없습니다.', 'No matching columns.')}</p>}
    </dl>
  </aside>;
}
