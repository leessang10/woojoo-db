import { useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useLanguage } from '../i18n';
import './ColumnResizer.css';

export const MIN_COLUMN_WIDTH = 56;
export const MAX_COLUMN_WIDTH = 2000;
const MAX_FIT_WIDTH = 800;
export const clampColumnWidth = (width: number) => Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));

// A drag can end outside its handle, which makes the browser fire a click on the heading.
// Headings check this before sorting so releasing a drag never also toggles the sort.
let resizeActive = false;
export const columnResizeActive = () => resizeActive;

/** Natural width of a column: every cell laid out on one line with no width limits. */
export function measureColumn(th: HTMLTableCellElement): number {
  const table = th.closest('table');
  if (!table) return th.getBoundingClientRect().width;
  table.classList.add('column-measuring');
  const width = th.getBoundingClientRect().width;
  table.classList.remove('column-measuring');
  return Math.min(MAX_FIT_WIDTH, Math.ceil(width));
}

type Props = {
  name: string;
  width?: number;
  /** Called with the new width, or null to return the column to its automatic width. */
  onResize: (width: number | null) => void;
  /** Lets fixed-layout tables freeze every column before the first change. */
  onStart?: (th: HTMLTableCellElement) => void;
};

/** Drag handle on a heading's right edge: drag to resize, double-click to fit, arrows to nudge, Esc to reset. */
export function ColumnResizer({ name, width, onResize, onStart }: Props) {
  const { language } = useLanguage();
  const tr = (ko: string, en: string) => language === 'ko' ? ko : en;
  const heading = (element: Element) => element.closest('th') as HTMLTableCellElement;
  const set = (value: number | null) => onResize(value === null ? null : clampColumnWidth(value));
  const down = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const th = heading(event.currentTarget);
    onStart?.(th);
    const startX = event.clientX, startWidth = th.getBoundingClientRect().width;
    resizeActive = true; document.body.classList.add('column-resizing');
    const move = (e: globalThis.PointerEvent) => set(startWidth + e.clientX - startX);
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      document.body.classList.remove('column-resizing');
      setTimeout(() => { resizeActive = false; }, 0);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const fit = (event: MouseEvent<HTMLSpanElement>) => {
    event.preventDefault(); event.stopPropagation();
    const th = heading(event.currentTarget);
    onStart?.(th);
    set(measureColumn(th));
  };
  const key = (event: KeyboardEvent<HTMLSpanElement>) => {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); event.stopPropagation();
      const th = heading(event.currentTarget);
      onStart?.(th);
      set((width ?? th.getBoundingClientRect().width) + (event.key === 'ArrowRight' ? step : -step));
    } else if (event.key === 'Escape' || event.key === 'Delete') { event.preventDefault(); event.stopPropagation(); set(null); }
    else if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  };
  return <span className="column-resizer" role="separator" aria-orientation="vertical" tabIndex={0}
    aria-label={tr(`${name} 열 너비 조절`, `Resize ${name} column`)} aria-valuenow={width}
    title={tr('드래그해 너비 조절 · 더블클릭으로 내용에 맞춤', 'Drag to resize · Double-click to fit contents')}
    onPointerDown={down} onClick={event => event.stopPropagation()} onDoubleClick={fit} onKeyDown={key}/>;
}

/**
 * Widths for a table whose cells don't cap their own width (object lists, history, API pairs).
 * The first change freezes every column at its current width and switches the table to a fixed
 * layout, so one column can shrink below its content without the others jumping around.
 */
export function useFixedColumns(scope: string) {
  const [state, setState] = useState<{ scope: string; widths: Record<string, number> }>({ scope, widths: {} });
  const widths = state.scope === scope ? state.widths : {};
  const keys = Object.keys(widths);
  const freeze = (th: HTMLTableCellElement) => {
    const row = th.parentElement as HTMLTableRowElement | null;
    if (!row || keys.length) return;
    const frozen: Record<string, number> = {};
    [...row.cells].forEach((cell, index) => { frozen[cell.dataset.columnKey ?? String(index)] = Math.round(cell.getBoundingClientRect().width); });
    setState({ scope, widths: frozen });
  };
  const resize = (key: string, width: number | null) => setState(previous => {
    const current = previous.scope === scope ? previous.widths : {};
    if (width === null) return { scope, widths: {} };
    return { scope, widths: { ...current, [key]: width } };
  });
  const total = keys.reduce((sum, key) => sum + widths[key], 0);
  const tableStyle: CSSProperties | undefined = keys.length ? { tableLayout: 'fixed', width: total, minWidth: total } : undefined;
  const cellStyle = (key: string): CSSProperties | undefined => widths[key] ? { width: widths[key] } : undefined;
  return { widths, freeze, resize, tableStyle, cellStyle, fixed: keys.length > 0 };
}
