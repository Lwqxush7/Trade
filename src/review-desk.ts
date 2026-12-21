import type { WorkspaceTrade } from './workspace-series.ts';

export function createReviewDesk(trades: readonly WorkspaceTrade[]): HTMLElement {
  const now = new Date();
  const date = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
  const key = 'pj_review_draft_' + date;
  const panel = document.createElement('article'); panel.className = 'rd-panel pw-panel';
  const today = trades.filter(t => (t.datetime || t.date || '').slice(0,10) === date && t.result !== 'Open' && t.status !== 'OPEN');
  const head = document.createElement('div'); head.className = 'rd-head';
  const heading = document.createElement('div');
  const label = document.createElement('div'); label.className = 'pw-label'; label.textContent = 'GÜNLÜK İNCELEME';
  const title = document.createElement('h2'); title.className = 'pw-section-title'; title.textContent = 'Bugünün not defteri';
  heading.append(label,title);
  const badge = document.createElement('span'); badge.className = 'rd-badge'; badge.textContent = today.length + ' kapalı işlem';
  head.append(heading,badge); panel.append(head);
  const help = document.createElement('p'); help.className = 'pw-muted'; help.textContent = 'Günlük değerlendirme taslağın bu sekmede tutulur.';
  panel.append(help);
  let saved: { checks?: boolean[]; note?: string } = {};
  try { saved = JSON.parse(sessionStorage.getItem(key) || '{}'); } catch { /* empty draft */ }
  const checks = Array.isArray(saved.checks) ? [...saved.checks] : [false,false,false];
  const note = document.createElement('textarea'); note.className = 'rd-note'; note.rows = 4;
  note.placeholder = 'Bugün ne öğrendim? Planımla gerçekleşen arasında ne değişti?';
  note.setAttribute('aria-label','Günlük değerlendirme notu'); note.value = typeof saved.note === 'string' ? saved.note : '';
  const progress = document.createElement('span'); progress.className = 'rd-progress';
  const update = () => {
    progress.textContent = checks.filter(Boolean).length + ' / 3 tamamlandı';
    try { sessionStorage.setItem(key, JSON.stringify({checks, note:note.value})); } catch { progress.textContent += ' · Taslak saklanamadı'; }
  };
  const list = document.createElement('div'); list.className = 'rd-checks';
  ['İşlem notlarını gözden geçirdim','Plan ve gerçekleşeni karşılaştırdım','Günün dersini yazdım'].forEach((text,i) => {
    const row = document.createElement('label');
    const check = document.createElement('input'); check.type = 'checkbox'; check.checked = Boolean(checks[i]);
    check.onchange = () => { checks[i] = check.checked; update(); };
    row.append(check,document.createTextNode(text)); list.append(row);
  });
  note.oninput = update;
  const foot = document.createElement('div'); foot.className = 'rd-foot';
  const exportBtn = document.createElement('button'); exportBtn.type = 'button'; exportBtn.className = 'pw-button pw-secondary'; exportBtn.textContent = 'Notu indir';
  exportBtn.onclick = () => {
    const newline = String.fromCharCode(10);
    const items = Array.from(list.querySelectorAll('label')).map((row,i) => '- [' + (checks[i] ? 'x' : ' ') + '] ' + row.textContent);
    const text = ['# Günlük inceleme · ' + date, '', ...items, '', note.value].join(newline);
    const url = URL.createObjectURL(new Blob([text], {type:'text/markdown;charset=utf-8'}));
    const a = document.createElement('a'); a.href = url; a.download = 'gunluk-inceleme-' + date + '.md'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  foot.append(progress,exportBtn); panel.append(list,note,foot); update();
  return panel;
}
