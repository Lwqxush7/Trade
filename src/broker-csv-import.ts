export type BrokerCsvFormat =
  | 'prop_journal'
  | 'mt4'
  | 'mt5'
  | 'ctrader'
  | 'tradelocker'
  | 'tradingview'
  | 'dxtrade'
  | 'matchtrader'
  | 'tradovate'
  | 'topstepx'
  | 'generic';

export interface ImportedTradeDraft {
  pair: string;
  direction: 'Long' | 'Short';
  datetime: string;
  timeframe: string;
  session: string;
  strategy: string;
  entryPrice: number | null;
  exitPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  lot: number | null;
  commission: number;
  swap: number;
  pnl: number;
  result: 'Win' | 'Loss' | 'BE';
  rMultiple: number | null;
  riskPct?: number | null;
  notes: string;
  tags: string[];
  externalTicket?: string;
  duplicateFingerprint: string;
}

export interface DetectedColumnMapping {
  role: string;
  columnName: string;
}

export interface SkippedRowDetail {
  rowNumber: number;
  reason: string;
  snippet: string;
}

export interface BrokerCsvParseResult {
  format: BrokerCsvFormat;
  formatLabel: string;
  delimiter: string;
  rowsTotal: number;
  trades: ImportedTradeDraft[];
  skippedRows: number;
  detectedColumns: DetectedColumnMapping[];
  skippedRowDetails: SkippedRowDetail[];
}

const FORMAT_LABELS: Record<BrokerCsvFormat, string> = {
  prop_journal: 'Prop Journal CSV',
  mt4: 'MetaTrader 4 (MT4)',
  mt5: 'MetaTrader 5 (MT5)',
  ctrader: 'cTrader',
  tradelocker: 'TradeLocker',
  tradingview: 'TradingView',
  dxtrade: 'DXtrade',
  matchtrader: 'Match-Trader',
  tradovate: 'Tradovate',
  topstepx: 'TopstepX',
  generic: 'Genel CSV',
};

function detectDelimiter(headerLine: string): string {
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < headerLine.length; i++) {
      const ch = headerLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === delim) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

function splitCsvLines(text: string): string[] {
  const clean = text.replace(/^\uFEFF/, '');
  const lines: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      if (current.trim().length > 0) lines.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) lines.push(current);
  return lines;
}

function parseCsvRow(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseLocaleNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s0 = String(raw ?? '').trim();
  if (!s0 || s0 === '-' || s0 === '—') return null;
  let s = s0.replace(/[\s$€£₺%]/g, '');
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function normalizePairSymbol(raw: unknown): string {
  let s = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (!s) return '';
  if (s.includes(':')) s = s.split(':').pop() || '';
  s = s.replace(/\.P$/i, '').replace(/[/\-_\s]+/g, '');
  return s;
}

function normalizeDateTimeLocal(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  // If string includes explicit UTC 'Z' or +/-HH:MM timezone offset, parse and normalize to local YYYY-MM-DDTHH:mm
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const parsedTz = new Date(s);
    if (Number.isFinite(parsedTz.getTime())) {
      const y = parsedTz.getFullYear();
      const mo = String(parsedTz.getMonth() + 1).padStart(2, '0');
      const d = String(parsedTz.getDate()).padStart(2, '0');
      const hh = String(parsedTz.getHours()).padStart(2, '0');
      const mm = String(parsedTz.getMinutes()).padStart(2, '0');
      return `${y}-${mo}-${d}T${hh}:${mm}`;
    }
  }
  // Match YYYY.MM.DD HH:MM(:SS) or YYYY-MM-DD(T| )HH:MM(:SS)
  const iso = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?)?/);
  if (iso) {
    const y = iso[1];
    const mo = iso[2].padStart(2, '0');
    const d = iso[3].padStart(2, '0');
    const hh = (iso[4] || '12').padStart(2, '0');
    const mm = (iso[5] || '00').padStart(2, '0');
    return `${y}-${mo}-${d}T${hh}:${mm}`;
  }
  // Match DD.MM.YYYY HH:MM or MM/DD/YYYY HH:MM
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?)?/);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    let day = a;
    let mon = b;
    if (b > 12 && a <= 12) {
      mon = a;
      day = b;
    }
    const y = dmy[3];
    const hh = (dmy[4] || '12').padStart(2, '0');
    const mm = (dmy[5] || '00').padStart(2, '0');
    return `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}T${hh}:${mm}`;
  }
  const parsed = new Date(s);
  if (Number.isFinite(parsed.getTime())) {
    const y = parsed.getFullYear();
    const mo = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    const hh = String(parsed.getHours()).padStart(2, '0');
    const mm = String(parsed.getMinutes()).padStart(2, '0');
    return `${y}-${mo}-${d}T${hh}:${mm}`;
  }
  return '';
}

function inferSessionFromDatetime(dt: string): string {
  const m = dt.match(/T(\d{2}):(\d{2})/);
  if (!m) return 'New York';
  const h = Number(m[1]);
  if (h >= 0 && h < 8) return 'Asia';
  if (h >= 8 && h < 13) return 'London';
  if (h >= 13 && h < 17) return 'Overlap';
  return 'New York';
}

function detectFormat(headersLower: string[]): BrokerCsvFormat {
  const joined = headersLower.join('|');
  if (
    joined.includes('parite') &&
    (joined.includes('net p/l') || joined.includes('sonuç') || joined.includes('sonuc') || joined.includes('r_multiple') || joined.includes('pnl'))
  ) {
    return 'prop_journal';
  }
  if (joined.includes('boughttimestamp') || joined.includes('soldtimestamp') || (joined.includes('buyprice') && joined.includes('sellprice'))) {
    return 'tradovate';
  }
  if (joined.includes('contractname') && (joined.includes('enteredat') || joined.includes('exitedat') || joined.includes('fees'))) {
    return 'topstepx';
  }
  if (joined.includes('s / l') || joined.includes('t / p') || (joined.includes('position') && joined.includes('volume'))) {
    return 'mt5';
  }
  if (
    (joined.includes('ticket') || joined.includes('order')) &&
    (joined.includes('open time') || joined.includes('close time')) &&
    joined.includes('profit')
  ) {
    return joined.includes('net profit') ? 'matchtrader' : 'mt4';
  }
  if (joined.includes('closing time') && (joined.includes('net') || joined.includes('gross') || joined.includes('closing direction'))) {
    return 'ctrader';
  }
  if (joined.includes('opening time') && joined.includes('closing price') && (joined.includes('realized pnl') || joined.includes('side'))) {
    return 'tradelocker';
  }
  if ((joined.includes('instrument') && joined.includes('net pl')) || (joined.includes('position id') && joined.includes('pl'))) {
    return 'dxtrade';
  }
  if (joined.includes('net profit') && (joined.includes('symbol') || joined.includes('instrument')) && (joined.includes('side') || joined.includes('type'))) {
    return 'matchtrader';
  }
  if (joined.includes('trade #') || (joined.includes('signal') && joined.includes('profit usd')) || joined.includes('exit price') && joined.includes('entry price') && joined.includes('type')) {
    return 'tradingview';
  }
  return 'generic';
}

function parseDirection(raw: unknown): 'Long' | 'Short' | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/\b(buy|long|alış|alis|entry long|exit long)\b/.test(s)) return 'Long';
  if (/\b(sell|short|satış|satis|entry short|exit short)\b/.test(s)) return 'Short';
  return null;
}

export function computeTradeDuplicateFingerprint(trade: {
  pair?: string;
  direction?: string;
  datetime?: string;
  pnl?: number;
}): string {
  const pair = normalizePairSymbol(trade.pair || '');
  const dir = String(trade.direction || 'Long');
  const dt = String(trade.datetime || '').slice(0, 16);
  const pnl = Number(trade.pnl || 0).toFixed(2);
  return `${pair}|${dir}|${dt}|${pnl}`;
}

export function parseBrokerTradesCsv(
  csvText: string,
  options: { defaultStrategy?: string; defaultTimeframe?: string; defaultPair?: string } = {}
): BrokerCsvParseResult {
  const lines = splitCsvLines(csvText || '');
  if (lines.length < 2) {
    return {
      format: 'generic',
      formatLabel: FORMAT_LABELS.generic,
      delimiter: ',',
      rowsTotal: 0,
      trades: [],
      skippedRows: 0,
      detectedColumns: [],
      skippedRowDetails: [],
    };
  }

  // Find first row that looks like a header (some MT4/MT5 exports put metadata lines first)
  let headerIdx = 0;
  for (let i = 0; i < Math.min(8, lines.length - 1); i++) {
    const low = lines[i].toLowerCase();
    if (
      /(symbol|parite|instrument|pair)/.test(low) ||
      /(ticket|order|position|trade #)/.test(low) ||
      /(profit|pnl|p\/l|sonuç|sonuc)/.test(low)
    ) {
      headerIdx = i;
      break;
    }
  }

  const delimiter = detectDelimiter(lines[headerIdx]);
  const headers = parseCsvRow(lines[headerIdx], delimiter);
  const headersLower = headers.map((h) => h.toLowerCase().trim());
  const format = detectFormat(headersLower);

  const findCol = (...patterns: RegExp[]): number => {
    for (const pat of patterns) {
      const idx = headersLower.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colPair = findCol(/^(symbol|parite|pair|instrument|ticker|contract|contractname|contract\s*name)$/, /symbol|parite|pair|instrument|ticker|\bcontract\b(?!s)|contractname/);
  const colType = findCol(/^(type|yön|direction|side|action|signal)$/, /type|direction|side|yön/);
  const colOpenTime = findCol(/^(open time|opening time|entry time|enteredat|date\/time|datetime|created|boughttimestamp)$/, /open.*time|entry.*time|date.*time|entered/);
  const colCloseTime = findCol(/^(close time|closing time|exit time|exitedat|soldtimestamp)$/, /close.*time|exit.*time|exited/);
  const colDateOnly = findCol(/^(date|tarih|close date|open date)$/, /\bdate\b|\btarih\b/);
  const colTimeOnly = findCol(/^(time|saat|close time|open time)$/, /\btime\b|\bsaat\b/);
  const colLot = findCol(/^(size|volume|lots|lot|qty|quantity|amount|contracts)$/, /lot|volume|qty|quantity|size|contracts/);
  const colEntry = findCol(/^(open price|opening price|entry price|entryprice|entry|giriş|buyprice)$/, /open.*price|entry.*price|giriş/);
  const colExit = findCol(/^(close price|closing price|exit price|exitprice|exit|çıkış|sellprice)$/, /close.*price|exit.*price|çıkış/);
  const colBuyTimestamp = findCol(/^boughttimestamp$/);
  const colSellTimestamp = findCol(/^soldtimestamp$/);
  const colBuyPrice = findCol(/^buyprice$/);
  const colSellPrice = findCol(/^sellprice$/);
  const colSl = findCol(/^(s \/ l|sl|stop loss|stoploss|stop)$/, /s \/ l|stop\s*loss|\bsl\b/);
  const colTp = findCol(/^(t \/ p|tp|take profit|takeprofit)$/, /t \/ p|take\s*profit|\btp\b/);
  const colComm = findCol(/^(commission|commissions|komisyon|fee|fees)$/, /commission|komisyon|\bfee/);
  const colSwap = findCol(/^(swap|rollover|overnight)$/, /swap|rollover/);
  const colPnl = findCol(/^(net p\/l|net profit|net pl|net \$|realized pnl|profit usd|profit|pnl|pl|kâr\/zarar|kar\/zarar)$/, /net.*p|realized.*pnl|profit|pnl|p\/l/);
  const colResult = findCol(/^(result|sonuç|sonuc|outcome)$/);
  const colRMultiple = findCol(/^(r_multiple|r multiple|r:r|r)$/);
  const colRiskPct = findCol(/^(riskpct|risk %|risk)$/);
  const colTf = findCol(/^(timeframe|tf|zaman dilimi)$/);
  const colStrategy = findCol(/^(strategy|strateji|setup|model)$/);
  const colSession = findCol(/^(session|seans)$/);
  const colNotes = findCol(/^(notes|comment|notlar|açıklama)$/, /comment|not/);
  const colTicket = findCol(/^(ticket|order|position|position id|deal|trade #|tradeid|id)$/);
  const colTags = findCol(/^(tags|etiketler)$/);

  const detectedColumns: DetectedColumnMapping[] = [];
  const registerMappedCol = (role: string, idx: number) => {
    if (idx >= 0 && headers[idx]) {
      detectedColumns.push({ role, columnName: headers[idx] });
    }
  };
  registerMappedCol('Parite', colPair);
  registerMappedCol('Yön', colType);
  registerMappedCol('Açılış Zamanı', colOpenTime);
  registerMappedCol('Kapanış Zamanı', colCloseTime);
  if (colCloseTime < 0 && colOpenTime < 0) {
    registerMappedCol('Tarih', colDateOnly);
    registerMappedCol('Saat', colTimeOnly);
  }
  registerMappedCol('Lot / Miktar', colLot);
  registerMappedCol('Giriş Fiyatı', colEntry >= 0 ? colEntry : colBuyPrice);
  registerMappedCol('Çıkış Fiyatı', colExit >= 0 ? colExit : colSellPrice);
  registerMappedCol('Stop Loss', colSl);
  registerMappedCol('Take Profit', colTp);
  registerMappedCol('Komisyon', colComm);
  registerMappedCol('Swap', colSwap);
  registerMappedCol('Net / Brüt P/L', colPnl);
  registerMappedCol('Strateji', colStrategy);

  // TradingView Strategy Tester list of trades often emits two rows per trade (Entry Long/Short + Exit Long/Short) or 1 row per trade.
  const trades: ImportedTradeDraft[] = [];
  const pendingTvEntries = new Map<string, {
    entryPrice: number | null;
    direction: 'Long' | 'Short' | null;
    lot: number | null;
    pair: string;
    datetime: string;
  }>();
  let skippedRows = 0;
  const skippedRowDetails: SkippedRowDetail[] = [];
  const pushSkipped = (lineIdx: number, reason: string, rowCells: string[]) => {
    skippedRows++;
    if (skippedRowDetails.length < 50) {
      skippedRowDetails.push({
        rowNumber: lineIdx + 1,
        reason,
        snippet: rowCells.slice(0, 4).filter(Boolean).join(' · ').slice(0, 72) || 'Boş satır',
      });
    }
  };

  for (let r = headerIdx + 1; r < lines.length; r++) {
    const cells = parseCsvRow(lines[r], delimiter);
    if (cells.length < 2) {
      pushSkipped(r, 'Yetersiz sütun sayısı (en az 2 sütun bekleniyor)', cells);
      continue;
    }

    const rawType = colType >= 0 ? cells[colType] : '';
    const rawTypeLow = rawType.toLowerCase();
    if (/(balance|credit|deposit|withdrawal|cancelled|canceled|correction|total|summary)/.test(rawTypeLow)) {
      pushSkipped(r, 'Bakiye, yatırma/çekim, iptal veya özet satırı', cells);
      continue;
    }

    const rowTicket = colTicket >= 0 && cells[colTicket] ? cells[colTicket].trim() : '';
    const rowPair = normalizePairSymbol((colPair >= 0 ? cells[colPair] : '') || options.defaultPair || '');

    // In TradingView paired rows, cache Entry row fields and merge into matching Exit row!
    const tvEntryPnl = colPnl >= 0 ? parseLocaleNumber(cells[colPnl]) : null;
    if (format === 'tradingview' && rawTypeLow.startsWith('entry') && (tvEntryPnl === null || tvEntryPnl === 0)) {
      const tvEntryPrice = colEntry >= 0 ? parseLocaleNumber(cells[colEntry]) : null;
      const tvPriceFallback = tvEntryPrice !== null ? tvEntryPrice : (findCol(/^price$/) >= 0 ? parseLocaleNumber(cells[findCol(/^price$/)]) : null);
      const tvKey = rowTicket || rowPair || String(r);
      const tvDtRaw = (colOpenTime >= 0 && cells[colOpenTime]) || (colDateOnly >= 0 ? cells[colDateOnly] : '');
      pendingTvEntries.set(tvKey, {
        entryPrice: tvPriceFallback,
        direction: parseDirection(rawType),
        lot: colLot >= 0 ? parseLocaleNumber(cells[colLot]) : null,
        pair: rowPair,
        datetime: normalizeDateTimeLocal(tvDtRaw),
      });
      skippedRows++;
      continue;
    }

    const tvMatch = format === 'tradingview'
      ? (pendingTvEntries.get(rowTicket) || pendingTvEntries.get(rowPair))
      : undefined;
    if (tvMatch && rowTicket) pendingTvEntries.delete(rowTicket);
    else if (tvMatch && rowPair) pendingTvEntries.delete(rowPair);

    const pair = rowPair || (tvMatch?.pair || '');
    let direction = parseDirection(rawType) || tvMatch?.direction || (rawTypeLow.includes('short') ? 'Short' : 'Long');
    if (format === 'tradovate' && !parseDirection(rawType) && colBuyTimestamp >= 0 && colSellTimestamp >= 0) {
      const bMs = Date.parse(cells[colBuyTimestamp] || '');
      const sMs = Date.parse(cells[colSellTimestamp] || '');
      if (Number.isFinite(bMs) && Number.isFinite(sMs)) {
        direction = bMs <= sMs ? 'Long' : 'Short';
      }
    }

    let rawDt = (colCloseTime >= 0 && cells[colCloseTime]) || (colOpenTime >= 0 ? cells[colOpenTime] : '');
    if (format === 'tradovate' && colBuyTimestamp >= 0 && colSellTimestamp >= 0) {
      const bMs = Date.parse(cells[colBuyTimestamp] || '');
      const sMs = Date.parse(cells[colSellTimestamp] || '');
      if (Number.isFinite(bMs) && Number.isFinite(sMs)) {
        rawDt = sMs >= bMs ? cells[colSellTimestamp] : cells[colBuyTimestamp];
      }
    }
    let datetime = normalizeDateTimeLocal(rawDt);
    if (!datetime && colDateOnly >= 0 && cells[colDateOnly]) {
      const datePart = cells[colDateOnly].trim();
      const timePart = colTimeOnly >= 0 && cells[colTimeOnly] ? cells[colTimeOnly].trim() : '';
      const combined = timePart && /^\d{1,2}:\d{2}/.test(timePart) ? `${datePart} ${timePart}` : datePart;
      datetime = normalizeDateTimeLocal(combined);
    }

    const rawPnlVal = colPnl >= 0 ? parseLocaleNumber(cells[colPnl]) : null;
    if (!pair || !datetime || rawPnlVal === null) {
      const missingParts: string[] = [];
      if (!pair) missingParts.push('Parite/Sembol eksik');
      if (!datetime) missingParts.push('Tarih/Saat okunamadı');
      if (rawPnlVal === null) missingParts.push('P/L sayısal değeri eksik');
      pushSkipped(r, missingParts.join(', '), cells);
      continue;
    }

    const commRaw = colComm >= 0 ? parseLocaleNumber(cells[colComm]) || 0 : 0;
    const swapRaw = colSwap >= 0 ? parseLocaleNumber(cells[colSwap]) || 0 : 0;

    // MT4/MT5/TradeLocker/Tradovate/TopstepX "Profit"/"PnL" columns are gross before commission & swap, whereas Prop Journal/Match-Trader Net Profit is already net.
    const alreadyNet =
      format === 'prop_journal' ||
      format === 'matchtrader' ||
      format === 'dxtrade' ||
      (colPnl >= 0 && /net/i.test(headersLower[colPnl] || ''));
    const netPnl = alreadyNet
      ? Number(rawPnlVal.toFixed(2))
      : Number((rawPnlVal - Math.abs(commRaw) + swapRaw).toFixed(2));

    let result: 'Win' | 'Loss' | 'BE' = netPnl > 0 ? 'Win' : netPnl < 0 ? 'Loss' : 'BE';
    if (colResult >= 0 && cells[colResult]) {
      const rl = cells[colResult].trim().toLowerCase();
      if (rl === 'win') result = 'Win';
      else if (rl === 'loss') result = 'Loss';
      else if (rl === 'be' || rl === 'breakeven') result = 'BE';
    }

    let entryPrice = colEntry >= 0 ? parseLocaleNumber(cells[colEntry]) : null;
    if (entryPrice === null && tvMatch?.entryPrice !== undefined) entryPrice = tvMatch.entryPrice;
    let exitPrice = colExit >= 0 ? parseLocaleNumber(cells[colExit]) : null;
    if (format === 'tradovate' && colBuyPrice >= 0 && colSellPrice >= 0) {
      const bp = parseLocaleNumber(cells[colBuyPrice]);
      const sp = parseLocaleNumber(cells[colSellPrice]);
      if (bp !== null && sp !== null) {
        entryPrice = direction === 'Long' ? bp : sp;
        exitPrice = direction === 'Long' ? sp : bp;
      }
    }
    if (format === 'tradingview' && exitPrice === null) {
      const colGenericPrice = findCol(/^price$/);
      if (colGenericPrice >= 0) exitPrice = parseLocaleNumber(cells[colGenericPrice]);
    }
    const stopLoss = colSl >= 0 ? parseLocaleNumber(cells[colSl]) : null;
    const takeProfit = colTp >= 0 ? parseLocaleNumber(cells[colTp]) : null;
    const lot = (colLot >= 0 ? parseLocaleNumber(cells[colLot]) : null) ?? tvMatch?.lot ?? null;
    const riskPct = colRiskPct >= 0 ? parseLocaleNumber(cells[colRiskPct]) : null;

    let rMultiple: number | null = colRMultiple >= 0 ? parseLocaleNumber(cells[colRMultiple]) : null;
    if (rMultiple === null && entryPrice !== null && exitPrice !== null && stopLoss !== null) {
      const riskDist = direction === 'Long' ? entryPrice - stopLoss : stopLoss - entryPrice;
      if (riskDist > 0) {
        const rewardDist = direction === 'Long' ? exitPrice - entryPrice : entryPrice - exitPrice;
        rMultiple = Number((rewardDist / riskDist).toFixed(2));
      }
    }

    const timeframe = (colTf >= 0 && cells[colTf] ? cells[colTf].trim().toUpperCase() : '') || options.defaultTimeframe || 'M15';
    const strategy = (colStrategy >= 0 && cells[colStrategy] ? cells[colStrategy].trim() : '') || options.defaultStrategy || 'Varsayılan Setup';
    const session = (colSession >= 0 && cells[colSession] ? cells[colSession].trim() : '') || inferSessionFromDatetime(datetime);
    const notes = colNotes >= 0 && cells[colNotes] ? cells[colNotes].trim() : '';
    const externalTicket = rowTicket || undefined;
    const tags =
      colTags >= 0 && cells[colTags]
        ? cells[colTags]
            .split(/[|;,]/)
            .map((t) => t.trim())
            .filter(Boolean)
        : [];

    const draft: ImportedTradeDraft = {
      pair,
      direction,
      datetime,
      timeframe,
      session,
      strategy,
      entryPrice,
      exitPrice,
      stopLoss,
      takeProfit,
      lot,
      commission: Math.abs(commRaw),
      swap: swapRaw,
      pnl: netPnl,
      result,
      rMultiple,
      riskPct,
      notes,
      tags,
      externalTicket,
      duplicateFingerprint: computeTradeDuplicateFingerprint({
        pair,
        direction,
        datetime,
        pnl: netPnl,
      }),
    };

    trades.push(draft);
  }

  return {
    format,
    formatLabel: FORMAT_LABELS[format],
    delimiter,
    rowsTotal: Math.max(0, lines.length - headerIdx - 1),
    trades,
    skippedRows,
    detectedColumns,
    skippedRowDetails,
  };
}

export function parseTradingViewWebhookJson(
  jsonText: string,
  options: { defaultStrategy?: string; defaultTimeframe?: string; defaultPair?: string } = {}
): BrokerCsvParseResult {
  let rawParsed: any;
  try {
    rawParsed = JSON.parse(String(jsonText || '').trim());
  } catch {
    return {
      format: 'tradingview',
      formatLabel: 'TradingView JSON',
      delimiter: 'json',
      rowsTotal: 0,
      trades: [],
      skippedRows: 1,
      detectedColumns: [],
      skippedRowDetails: [{ rowNumber: 1, reason: 'Geçersiz JSON sözdizimi', snippet: String(jsonText || '').slice(0, 60) }],
    };
  }

  const items: any[] = Array.isArray(rawParsed)
    ? rawParsed
    : Array.isArray(rawParsed?.trades)
    ? rawParsed.trades
    : rawParsed && typeof rawParsed === 'object'
    ? [rawParsed]
    : [];

  const trades: ImportedTradeDraft[] = [];
  let skippedRows = 0;
  const skippedRowDetails: SkippedRowDetail[] = [];

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    if (!item || typeof item !== 'object') {
      skippedRows++;
      if (skippedRowDetails.length < 50) {
        skippedRowDetails.push({ rowNumber: idx + 1, reason: 'Geçersiz JSON nesnesi', snippet: String(item ?? '') });
      }
      continue;
    }
    const pair = normalizePairSymbol(item.pair || item.symbol || item.ticker || options.defaultPair || '');
    const direction = parseDirection(item.direction || item.side || item.action || item.type || 'Long') || 'Long';
    const datetime = normalizeDateTimeLocal(item.datetime || item.time || item.closeTime || item.timestamp || new Date().toISOString());
    const comm = Math.abs(parseLocaleNumber(item.commission ?? item.fee ?? 0) || 0);
    const swap = parseLocaleNumber(item.swap ?? 0) || 0;
    const rawPnl = parseLocaleNumber(item.pnl ?? item.netPnl ?? item.profit ?? item.profitUsd ?? 0);

    if (!pair || !datetime || rawPnl === null) {
      skippedRows++;
      if (skippedRowDetails.length < 50) {
        const parts: string[] = [];
        if (!pair) parts.push('Sembol eksik');
        if (!datetime) parts.push('Tarih okunamadı');
        if (rawPnl === null) parts.push('P/L değeri eksik');
        skippedRowDetails.push({
          rowNumber: idx + 1,
          reason: parts.join(', '),
          snippet: JSON.stringify(item).slice(0, 72),
        });
      }
      continue;
    }

    const netPnl = item.netPnl !== undefined ? Number(rawPnl.toFixed(2)) : Number((rawPnl - comm + swap).toFixed(2));
    const result: 'Win' | 'Loss' | 'BE' = netPnl > 0 ? 'Win' : netPnl < 0 ? 'Loss' : 'BE';
    const entryPrice = parseLocaleNumber(item.entryPrice ?? item.entry ?? item.openPrice ?? item.price);
    const exitPrice = parseLocaleNumber(item.exitPrice ?? item.exit ?? item.closePrice);
    const stopLoss = parseLocaleNumber(item.stopLoss ?? item.sl);
    const takeProfit = parseLocaleNumber(item.takeProfit ?? item.tp);
    const lot = parseLocaleNumber(item.lot ?? item.qty ?? item.quantity ?? item.volume);
    const riskPct = parseLocaleNumber(item.riskPct ?? item.risk);
    let rMultiple = parseLocaleNumber(item.rMultiple ?? item.r);
    if (rMultiple === null && entryPrice !== null && exitPrice !== null && stopLoss !== null) {
      const riskDist = direction === 'Long' ? entryPrice - stopLoss : stopLoss - entryPrice;
      if (riskDist > 0) {
        const rewardDist = direction === 'Long' ? exitPrice - entryPrice : entryPrice - exitPrice;
        rMultiple = Number((rewardDist / riskDist).toFixed(2));
      }
    }

    const tags = Array.isArray(item.tags)
      ? item.tags.map((t: unknown) => String(t || '').trim()).filter(Boolean)
      : [];

    trades.push({
      pair,
      direction,
      datetime,
      timeframe: String(item.timeframe || item.tf || options.defaultTimeframe || 'M15').toUpperCase(),
      session: String(item.session || '').trim() || inferSessionFromDatetime(datetime),
      strategy: String(item.strategy || item.setup || '').trim() || options.defaultStrategy || 'Varsayılan Setup',
      entryPrice,
      exitPrice,
      stopLoss,
      takeProfit,
      lot,
      commission: comm,
      swap,
      pnl: netPnl,
      result,
      rMultiple,
      riskPct,
      notes: String(item.notes || item.comment || '').trim(),
      tags,
      externalTicket: item.id || item.ticket ? String(item.id || item.ticket) : undefined,
      duplicateFingerprint: computeTradeDuplicateFingerprint({ pair, direction, datetime, pnl: netPnl }),
    });
  }

  return {
    format: 'tradingview',
    formatLabel: 'TradingView JSON',
    delimiter: 'json',
    rowsTotal: items.length,
    trades,
    skippedRows,
    detectedColumns: [
      { role: 'Parite', columnName: 'pair / symbol / ticker' },
      { role: 'Yön', columnName: 'direction / side / action' },
      { role: 'Net P/L', columnName: 'pnl / netPnl / profit' },
    ],
    skippedRowDetails,
  };
}

export function formatSafeTradeCsvCell(val: unknown, allowSignedNumber = false): string {
  if (allowSignedNumber && typeof val === 'number' && Number.isFinite(val)) {
    return String(val);
  }
  let str = String(val ?? '');
  if (allowSignedNumber && /^-?\d+(?:\.\d+)?$/.test(str.trim())) {
    return str.trim();
  }
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

