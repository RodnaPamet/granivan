// HTML helpers for the desk pages (Step 1h). Every text a page writes goes through esc().
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export interface Column<T> {
  readonly head: string;
  readonly cell: (row: T) => string;
  /** A figure column is right-aligned with tabular digits. */
  readonly figure?: true;
}

/** A table of rows; `cell` returns text that is escaped here. An empty list says so. */
export function table<T>(columns: readonly Column<T>[], rows: readonly T[], empty: string): string {
  if (rows.length === 0) return `<p class="empty">${esc(empty)}</p>`;
  const head = columns.map((c) => `<th${c.figure === true ? ' class="fig"' : ''}>${esc(c.head)}</th>`).join('');
  const body = rows.map((r) => `<tr>${columns.map((c) => `<td${c.figure === true ? ' class="fig"' : ''}>${esc(c.cell(r))}</td>`).join('')}</tr>`).join('\n');
  return `<table><thead><tr>${head}</tr></thead><tbody>\n${body}\n</tbody></table>`;
}
