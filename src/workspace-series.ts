export interface WorkspaceTrade {
  id?: string;
  pair?: string;
  direction?: string;
  type?: string;
  datetime?: string;
  date?: string;
  result?: string;
  status?: string;
  pnl?: number | string;
}

export type WorkspacePeriod = 'all' | '30d' | '7d';
export interface WorkspacePoint { value: number; label: string }

/** Builds a cumulative closed-trade series using the journal's result conventions. */
export function buildWorkspaceSeries(trades: readonly WorkspaceTrade[], period: WorkspacePeriod, now = new Date()): WorkspacePoint[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period !== 'all') start.setDate(start.getDate() - (period === '7d' ? 6 : 29));
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const dated = trades.flatMap(t => {
    if (t.result === 'Open' || t.status === 'OPEN') return [];
    const rawDate = t.datetime || t.date || '';
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T12:00:00` : rawDate);
    const time = date.getTime();
    if (!Number.isFinite(time) || (period !== 'all' && (time < start.getTime() || time >= end))) return [];
    return [{ trade: t, date, time }];
  }).sort((a, b) => a.time - b.time);
  if (!dated.length) return [];
  const label = (d: Date) => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
  let total = 0;
  const points: WorkspacePoint[] = [{ value: 0, label: label(dated[0].date) }];
  for (const { trade, date } of dated) {
    const raw = Number(trade.pnl);
    const pnl = Number.isFinite(raw) ? raw : 0;
    total += trade.result === 'Loss' ? -Math.abs(pnl) : trade.result === 'Win' ? Math.abs(pnl) : trade.result === 'BE' ? 0 : pnl;
    points.push({ value: total, label: label(date) });
  }
  return points;
}
