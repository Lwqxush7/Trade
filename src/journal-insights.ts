import type { WorkspaceTrade } from './workspace-series.ts';

type InsightTrade = WorkspaceTrade & { strategy?: string; session?: string };
export interface JournalInsight {
  label: string;
  title: string;
  evidence: string;
  question: string;
}

function signedPnl(t: InsightTrade): number {
  const raw = Number(t.pnl);
  const n = Number.isFinite(raw) ? raw : 0;
  return t.result === 'Loss' ? -Math.abs(n) : t.result === 'Win' ? Math.abs(n) : t.result === 'BE' ? 0 : n;
}

/** Descriptive observations computed on this device from the current filter. */
export function buildJournalInsights(trades: readonly InsightTrade[]): JournalInsight[] {
  const closed = trades.filter(t => t.result !== 'Open' && t.status !== 'OPEN');
  if (closed.length < 5) return [];
  const wins = closed.filter(t => signedPnl(t) > 0).length;
  const losses = closed.filter(t => signedPnl(t) < 0).length;
  const insights: JournalInsight[] = [{
    label: 'SONUÇ DAĞILIMI',
    title: 'Kazanç ve kayıp dengesi',
    evidence: closed.length + ' kapalı işlemde ' + wins + ' pozitif, ' + losses + ' negatif sonuç var.',
    question: 'Seçili işlemlerimde kazanç ve kayıp dağılımını özetle. Örneklem sınırlarını belirt ve günlük incelemesi için sorular hazırla.'
  }];
  for (const [field, label] of [['strategy', 'Strateji'], ['session', 'Seans']] as const) {
    const groups = new Map<string, { count: number; pnl: number }>();
    for (const t of closed) {
      const name = String(t[field] || '').trim();
      if (!name) continue;
      const group = groups.get(name) || { count: 0, pnl: 0 };
      group.count++; group.pnl += signedPnl(t); groups.set(name, group);
    }
    const eligible = [...groups.entries()].filter(([, g]) => g.count >= 5);
    if (eligible.length < 2) continue;
    eligible.sort((a, b) => b[1].pnl / b[1].count - a[1].pnl / a[1].count);
    const [topName, top] = eligible[0];
    const [bottomName, bottom] = eligible[eligible.length - 1];
    const diff = top.pnl / top.count - bottom.pnl / bottom.count;
    if (diff <= 0) continue;
    insights.push({
      label: label.toLocaleUpperCase('tr-TR') + ' KARŞILAŞTIRMASI',
      title: topName + ' / ' + bottomName,
      evidence: 'İşlem başına ortalama sonuçlar farklı. Örneklem ' + top.count + ' ve ' + bottom.count + ' işlem. Geçmiş sonuçlar geleceği göstermez.',
      question: 'Seçili günlüğümde ' + label.toLocaleLowerCase('tr-TR') + ' gruplarının sonuçlarını örneklem büyüklükleriyle karşılaştır. Gözlemleri ve belirsizlikleri açıkla.'
    });
  }
  return insights.slice(0, 3);
}

export function renderJournalInsights(trades: readonly InsightTrade[]): HTMLElement {
  const panel = document.createElement('article');
  panel.className = 'pw-panel pw-insight-panel';
  const head = document.createElement('div');
  head.className = 'pw-insight-header';
  const title = document.createElement('div');
  const eyebrow = document.createElement('div');
  eyebrow.className = 'pw-label'; eyebrow.textContent = 'GÜNLÜK İÇGÖRÜLERİ';
  const h = document.createElement('h2');
  h.className = 'pw-section-title'; h.textContent = 'Koç ile incele';
  title.append(eyebrow, h);
  const note = document.createElement('span');
  note.className = 'pw-muted'; note.textContent = 'Cihazda hesaplanan gözlemler';
  head.append(title, note); panel.append(head);
  const grid = document.createElement('div'); grid.className = 'pw-insight-grid';
  const insights = buildJournalInsights(trades);
  if (!insights.length) {
    const empty = document.createElement('p');
    empty.className = 'pw-muted'; empty.textContent = 'İçgörüler için en az 5 kapalı işlem gerekiyor.';
    panel.append(empty);
    return panel;
  }
  for (const insight of insights) {
    const card = document.createElement('div'); card.className = 'pw-insight-card';
    const label = document.createElement('div'); label.className = 'pw-label'; label.textContent = insight.label;
    const heading = document.createElement('strong'); heading.textContent = insight.title;
    const evidence = document.createElement('p'); evidence.textContent = insight.evidence;
    const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'AI Koç’ta incele →';
    btn.onclick = () => {
      const opener = document.getElementById('pjCoachHeaderBtn');
      if (!opener) return;
      opener.click();
      const input = document.getElementById('pjCoachQuestionInput') as HTMLTextAreaElement | null;
      if (input) {
        input.value = insight.question.slice(0, 500);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
    };
    card.append(label, heading, evidence, btn); grid.append(card);
  }
  panel.append(grid);
  return panel;
}
