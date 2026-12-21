import type { CoachRequestPayload } from './coach-client.ts';

export function buildLocalCoachReply(payload: CoachRequestPayload): string {
  const s = payload.summary;
  const count = Number(s.totalTrades) || 0;
  if (!count) return '## Yerel inceleme\nSeçili filtrelerde kapalı işlem bulunmuyor. Günlüğe kayıt eklediğinde özet oluşturabilirim.';
  const question = payload.question.toLocaleLowerCase('tr-TR');
  const lines = ['## Yerel günlük incelemesi',
    'Seçili aralık: ' + (s.dateRangeLabel || 'Tüm zamanlar') + ' · ' + count + ' kapalı işlem.',
    '- Kazanma oranı: %' + s.winRate + ' · Net sonuç: ' + s.currency + ' ' + Number(s.netPnl).toFixed(2) + '.',
    '- Kâr faktörü: ' + s.profitFactor + ' · Ortalama R: ' + s.avgRR + '.'];
  const group = /seans|saat/.test(question) ? s.sessionBreakdown :
    /strateji|setup/.test(question) ? s.strategyBreakdown :
    /parite|sembol/.test(question) ? s.pairBreakdown :
    /etiket|hata/.test(question) ? s.tagBreakdown : undefined;
  if (group?.length) {
    const rows = [...group].sort((a,b) => b.count - a.count).slice(0, 5);
    lines.push('## Grup karşılaştırması');
    for (const row of rows) {
      lines.push('- ' + row.name + ': ' + row.count + ' işlem, %' + row.winRate + ' kazanma oranı, net ' + s.currency + ' ' + Number(row.netPnl).toFixed(2) + '.');
    }
  }
  if (/risk|drawdown|düşüş|limit/.test(question) && s.streaksAndDrawdown) {
    const d = s.streaksAndDrawdown;
    lines.push('## Risk özeti', '- Maksimum düşüş: ' + s.currency + ' ' + d.maxDrawdownUsd + ' · En uzun kayıp serisi: ' + d.maxLossStreak + '.');
    if (s.propRules) lines.push('- Günlük limit kullanımı: %' + s.propRules.dailyLossUsedPctOfLimit + ' · Maksimum düşüş limiti kullanımı: %' + s.propRules.drawdownUsedPctOfLimit + '.');
  }
  if (/disiplin|kural|plan/.test(question) && s.disciplineStats) {
    const d = s.disciplineStats;
    lines.push('## Disiplin kaydı', '- Puanlanan işlem: ' + d.scoredCount + ' · Ortalama puan: ' + (d.avgScore ?? 'Veri yok') + '.');
  }
  lines.push('## Günlük için sorular', '- Sonuçları etkileyen hangi koşulları işlem notlarına kaydetmiştim?',
    '- Planımla gerçekleşen işlem arasında tekrar eden bir fark var mı?',
    'Bu yanıt cihazda kurallarla oluşturuldu. Küçük örneklemler yanıltıcı olabilir. Geleceğe yönelik tahmin içermez.');
  return lines.join('\n');
}
