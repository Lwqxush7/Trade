import type { WorkspaceTrade } from './workspace-series.ts';

export function createActivityCalendar(trades: readonly WorkspaceTrade[], currency: string, open: (id: string) => void): HTMLElement {
  const panel = document.createElement('article');
  panel.className = 'pw-panel wc-calendar';
  const now = new Date();
  let month = new Date(now.getFullYear(), now.getMonth(), 1);
  let selected = '';
  const key = (d: Date) => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  const byDay = new Map<string, WorkspaceTrade[]>();
  for (const t of trades) {
    if (t.result === 'Open' || t.status === 'OPEN') continue;
    const raw = t.datetime || t.date || '';
    const date = /^\d{4}-\d{2}-\d{2}/.exec(raw)?.[0];
    if (!date) continue;
    byDay.set(date, [...(byDay.get(date) || []), t]);
  }
  const pnl = (t: WorkspaceTrade) => {
    const n = Number(t.pnl) || 0;
    return t.result === 'Loss' ? -Math.abs(n) : t.result === 'Win' ? Math.abs(n) : t.result === 'BE' ? 0 : n;
  };
  const render = () => {
    panel.replaceChildren();
    const head = document.createElement('div'); head.className = 'wc-head';
    const title = document.createElement('div');
    const eyebrow = document.createElement('div'); eyebrow.className = 'pw-label'; eyebrow.textContent = 'GÜNLÜK AKIŞ';
    const h = document.createElement('h2'); h.className = 'pw-section-title'; h.textContent = 'Performans takvimi';
    title.append(eyebrow, h);
    const nav = document.createElement('div'); nav.className = 'wc-nav';
    for (const [step, label] of [[-1,'Önceki ay'], [1,'Sonraki ay']] as const) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = step < 0 ? '‹' : '›'; b.setAttribute('aria-label', label);
      b.onclick = () => { month = new Date(month.getFullYear(), month.getMonth()+step, 1); selected = ''; render(); };
      if (step < 0) nav.append(b); else { const labelEl = document.createElement('strong'); labelEl.textContent = month.toLocaleDateString('tr-TR',{month:'long',year:'numeric'}); nav.append(labelEl,b); }
    }
    head.append(title,nav); panel.append(head);
    const grid = document.createElement('div'); grid.className = 'wc-grid';
    for (const day of ['Pzt','Sal','Çar','Per','Cum','Cmt','Paz']) {
      const label = document.createElement('span'); label.className = 'wc-weekday'; label.textContent = day; grid.append(label);
    }
    const offset = (month.getDay()+6)%7;
    for (let i=0;i<offset;i++) grid.append(document.createElement('span'));
    const days = new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
    for (let i=1;i<=days;i++) {
      const k = key(new Date(month.getFullYear(),month.getMonth(),i));
      const rows = byDay.get(k) || [];
      const total = rows.reduce((a,t) => a+pnl(t),0);
      const b = document.createElement('button'); b.type = 'button';
      b.className = 'wc-day' + (rows.length ? total > 0 ? ' gain' : total < 0 ? ' loss' : ' flat' : '') + (selected === k ? ' selected' : '');
      b.disabled = !rows.length;
      const n = document.createElement('span'); n.textContent = String(i); b.append(n);
      if (rows.length) {
        const v = document.createElement('small'); v.textContent = (total > 0 ? '+' : '') + new Intl.NumberFormat('tr-TR',{notation:'compact',maximumFractionDigits:1}).format(total) + ' ' + currency;
        b.append(v); b.setAttribute('aria-label', k + ', ' + rows.length + ' işlem, net ' + total + ' ' + currency);
        b.onclick = () => { selected = selected === k ? '' : k; render(); };
      }
      grid.append(b);
    }
    panel.append(grid);
    if (selected) {
      const list = document.createElement('div'); list.className = 'wc-selection';
      for (const t of byDay.get(selected) || []) {
        const b = document.createElement('button'); b.type = 'button'; b.disabled = !t.id;
        b.textContent = (t.pair || 'İşlem') + ' · ' + pnl(t).toFixed(2) + ' ' + currency;
        b.onclick = () => { if (t.id) open(t.id); }; list.append(b);
      }
      panel.append(list);
    }
  };
  render();
  return panel;
}
