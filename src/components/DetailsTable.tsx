import type { ReactNode } from 'react';
import './DetailsTable.css';

export type DetailRow = { label: string; value: ReactNode; action?: ReactNode };

/** Properties as a plain two-column key/value table: easy to scan, and long values (comments) wrap in place. */
export function DetailsTable({ rows, label }: { rows: DetailRow[]; label: string }) {
  return <table className="details-table" aria-label={label}><tbody>
    {rows.map(row => <tr key={row.label}>
      <th scope="row">{row.label}</th>
      <td><div className="details-value"><span>{row.value === null || row.value === undefined || row.value === '' ? <span className="details-empty">—</span> : row.value}</span>{row.action}</div></td>
    </tr>)}
  </tbody></table>;
}
