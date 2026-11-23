import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

export interface ModelAttempt {
  model: string;
  thinkingLevel: ThinkingLevel | null;
  delayMs: number;
  timeoutMs?: number;
}

export const ANALYZE_SERVER_BUDGET_MS = 32_000;

export const MODEL_ATTEMPTS: readonly ModelAttempt[] = [
  { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 0, timeoutMs: 10_000 },
  { model: 'gemini-3.8-flash', thinkingLevel: ThinkingLevel.LOW, delayMs: 100, timeoutMs: 8_500 },
  { model: 'gemini-3.5-flash-lite', thinkingLevel: null, delayMs: 100, timeoutMs: 6_500 },
  { model: 'gemini-3.1-flash-lite', thinkingLevel: null, delayMs: 100, timeoutMs: 6_500 },
];

export interface GeminiErrorInfo {
  status: number;
  statusText: string;
  message: string;
}

export function parseGeminiErrorInfo(err: unknown): GeminiErrorInfo {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    status?: unknown;
    code?: unknown;
    statusText?: unknown;
    message?: unknown;
  };
  let status = Number(errObj.status) || Number(errObj.code) || 500;
  let statusText = typeof errObj.statusText === 'string' ? errObj.statusText : '';
  let message = typeof errObj.message === 'string' ? errObj.message.trim() : String(err || '');

  const jsonStart = message.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(message.slice(jsonStart)) as {
        error?: { code?: unknown; message?: unknown; status?: unknown };
      };
      if (parsed?.error) {
        const innerCode = Number(parsed.error.code);
        if (Number.isFinite(innerCode) && innerCode >= 400) status = innerCode;
        if (typeof parsed.error.status === 'string') statusText = parsed.error.status;
        if (typeof parsed.error.message === 'string') message = parsed.error.message;
      }
    } catch {
      // Ham mesajı koru
    }
  }

  return {
    status: status >= 400 && status < 600 ? status : 500,
    statusText,
    message: message || 'Görsel analizi sırasında bir hata oluştu.',
  };
}

export function isTransientGeminiError(err: unknown): boolean {
  const info = parseGeminiErrorInfo(err);
  if ([408, 429, 500, 502, 503, 504].includes(info.status)) return true;
  const combined = `${info.statusText} ${info.message}`;
  return /UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|INTERNAL|TIMEOUT|TIMED_OUT|ABORT|high demand|overloaded|temporarily|try again|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|empty response/i.test(
    combined
  );
}

export function isFallthroughGeminiError(err: unknown): boolean {
  if (isTransientGeminiError(err)) return true;
  const info = parseGeminiErrorInfo(err);
  if (info.status === 404 || info.status === 400) return true;
  const combined = `${info.statusText} ${info.message}`;
  return /NOT_FOUND|not found|is not supported|unsupported|INVALID_ARGUMENT/i.test(combined);
}

export function formatFriendlyGeminiError(err: unknown): { status: number; error: string } {
  const info = parseGeminiErrorInfo(err);
  const combined = `${info.statusText} ${info.message}`;

  if (info.status === 403 || info.status === 401 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(combined)) {
    return {
      status: info.status,
      error: 'Gemini API anahtarı geçersiz veya yetkisiz. Settings > Secrets üzerinden kontrol edin.',
    };
  }
  if (info.status === 429 || /RESOURCE_EXHAUSTED/i.test(combined)) {
    return {
      status: 429,
      error: 'API istek limitine ulaşıldı. Birkaç saniye sonra "Tekrar Dene" ile yeniden tarayın.',
    };
  }
  if (
    info.status === 408 ||
    info.status === 504 ||
    /DEADLINE_EXCEEDED|TIMEOUT|TIMED_OUT|ABORT/i.test(combined)
  ) {
    return {
      status: 504,
      error: 'Görsel analizi zaman aşımına ulaştı. "Tekrar Dene" veya "Elle Tamamla" kullanabilirsiniz.',
    };
  }
  if (
    info.status === 503 ||
    /UNAVAILABLE|high demand|overloaded|temporarily|try again/i.test(combined)
  ) {
    return {
      status: 503,
      error: 'Yapay zekâ servisi şu an geçici olarak yoğun. "Tekrar Dene" ile yeniden tarayabilir veya "Elle Tamamla" kullanabilirsiniz.',
    };
  }
  if (info.status === 404 || /NOT_FOUND|not found/i.test(combined)) {
    return {
      status: 404,
      error: 'Seçili analiz modeline erişilemedi. "Tekrar Dene" veya "Elle Tamamla" kullanabilirsiniz.',
    };
  }
  return {
    status: info.status,
    error: `Görsel analiz edilemedi (${info.status}). "Tekrar Dene" veya "Elle Tamamla" seçeneğini kullanın.`,
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RunFallbackOptions {
  totalBudgetMs?: number;
  parentSignal?: AbortSignal;
}

export interface AttemptDiagnostic {
  model: string;
  status: number;
  statusText: string;
}

export async function runWithModelFallback<T>(
  invokeFn: (attempt: ModelAttempt, signal?: AbortSignal) => Promise<T>,
  attempts: readonly ModelAttempt[] = MODEL_ATTEMPTS,
  sleepFn: (ms: number) => Promise<void> = defaultSleep,
  options: RunFallbackOptions = {}
): Promise<{ result: T; modelUsed: string; attemptCount: number }> {
  let lastError: unknown = null;
  const attemptDiagnostics: AttemptDiagnostic[] = [];
  const totalBudgetMs = options.totalBudgetMs ?? ANALYZE_SERVER_BUDGET_MS;
  const startedAt = Date.now();

  const attachDiagnostics = (err: unknown): unknown => {
    if (err && typeof err === 'object') {
      try {
        (err as { attemptDiagnostics?: AttemptDiagnostic[] }).attemptDiagnostics = attemptDiagnostics;
      } catch {
        // Read-only error object
      }
    }
    return err;
  };

  for (let i = 0; i < attempts.length; i++) {
    if (options.parentSignal?.aborted) {
      throw attachDiagnostics(Object.assign(new Error('Client aborted request (ABORT)'), { status: 499 }));
    }
    const elapsedMs = Date.now() - startedAt;
    const remainingBudgetMs = totalBudgetMs - elapsedMs;
    if (remainingBudgetMs <= 500) {
      throw attachDiagnostics(
        lastError ||
        Object.assign(new Error('Server analysis deadline exceeded (TIMEOUT)'), { status: 504 })
      );
    }

    const attempt = attempts[i];
    if (attempt.delayMs > 0) {
      const waitMs = Math.min(attempt.delayMs, Math.max(0, remainingBudgetMs - 1000));
      if (waitMs > 0) {
        await sleepFn(waitMs);
      }
    }

    const remainingAfterDelayMs = totalBudgetMs - (Date.now() - startedAt);
    if (remainingAfterDelayMs <= 400) {
      throw attachDiagnostics(
        lastError ||
        Object.assign(new Error('Server analysis deadline exceeded (TIMEOUT)'), { status: 504 })
      );
    }

    const isLastAttempt = i === attempts.length - 1;
    const attemptTimeoutMs = isLastAttempt
      ? remainingAfterDelayMs
      : Math.min(attempt.timeoutMs ?? remainingAfterDelayMs, remainingAfterDelayMs);
    const attemptController = new AbortController();
    let onParentAbort: (() => void) | null = null;
    if (options.parentSignal) {
      onParentAbort = () => attemptController.abort(options.parentSignal?.reason);
      options.parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        attemptController.abort(new Error('Attempt TIMEOUT'));
        reject(Object.assign(new Error(`Model ${attempt.model} timed out after ${attemptTimeoutMs}ms (TIMEOUT)`), { status: 504 }));
      }, attemptTimeoutMs);
    });

    try {
      const invokeWithGuard = async () => {
        try {
          return await invokeFn(attempt, attemptController.signal);
        } catch (firstErr) {
          const firstInfo = parseGeminiErrorInfo(firstErr);
          const isThinkingCompatErr =
            attempt.thinkingLevel !== null &&
            firstInfo.status === 400 &&
            /thinking/i.test(`${firstInfo.statusText} ${firstInfo.message}`);
          if (isThinkingCompatErr && !attemptController.signal.aborted) {
            return await invokeFn({ ...attempt, thinkingLevel: null }, attemptController.signal);
          }
          throw firstErr;
        }
      };
      const result = await Promise.race([
        invokeWithGuard(),
        timeoutPromise,
      ]);
      return { result, modelUsed: attempt.model, attemptCount: i + 1 };
    } catch (err) {
      lastError = err;
      const canFallthrough = isFallthroughGeminiError(err);
      const info = parseGeminiErrorInfo(err);
      attemptDiagnostics.push({
        model: attempt.model,
        status: info.status,
        statusText: info.statusText || info.message.slice(0, 80),
      });
      const timeLeft = totalBudgetMs - (Date.now() - startedAt);
      if (canFallthrough && !options.parentSignal?.aborted && timeLeft > 1200 && i < attempts.length - 1) {
        console.warn(
          `[analyze-trade-image retry]: ${attempt.model} (${info.status} ${info.statusText || 'FALLTHROUGH'}), sonraki modele geçiliyor...`
        );
        continue;
      }
      throw attachDiagnostics(err);
    } finally {
      if (timer) clearTimeout(timer);
      if (options.parentSignal && onParentAbort) {
        options.parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  }
  throw attachDiagnostics(lastError);
}

const VALID_TIMEFRAMES = new Set([
  'M1', 'M3', 'M5', 'M15', 'M30', 'H1', 'H2', 'H4', 'D1', 'W1', 'MN1'
]);

const VALID_SESSIONS = new Set(['London', 'New York', 'Asia', 'Overlap']);

export function normalizePair(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().toUpperCase();
  if (!cleaned) return null;
  if (cleaned.includes(':')) {
    cleaned = cleaned.split(':').pop() || '';
  }
  cleaned = cleaned.replace(/\s+/g, '').replace(/\.P$/i, '');
  if (!cleaned || cleaned.length > 24) return null;
  return cleaned;
}

export function normalizeTimeframe(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return null;
  if (VALID_TIMEFRAMES.has(s)) return s;

  const aliases: Record<string, string> = {
    '1': 'M1', '1M': 'M1', '1DK': 'M1', '1MIN': 'M1',
    '3': 'M3', '3M': 'M3', '3DK': 'M3', '3MIN': 'M3',
    '5': 'M5', '5M': 'M5', '5DK': 'M5', '5MIN': 'M5',
    '15': 'M15', '15M': 'M15', '15DK': 'M15', '15MIN': 'M15',
    '30': 'M30', '30M': 'M30', '30DK': 'M30', '30MIN': 'M30',
    '60': 'H1', '1H': 'H1', '1S': 'H1', '1SA': 'H1', '1SAAT': 'H1',
    '120': 'H2', '2H': 'H2', '2S': 'H2', '2SA': 'H2', '2SAAT': 'H2',
    '240': 'H4', '4H': 'H4', '4S': 'H4', '4SA': 'H4', '4SAAT': 'H4',
    'D': 'D1', '1D': 'D1', '1G': 'D1', 'DAILY': 'D1',
    'W': 'W1', '1W': 'W1', 'WEEKLY': 'W1',
    'M': 'MN1', 'MN': 'MN1', '1MO': 'MN1', 'MONTHLY': 'MN1'
  };
  return aliases[s] || null;
}

export function normalizeDirection(raw: unknown): 'Long' | 'Short' | null {
  if (typeof raw !== 'string') return null;
  const u = raw.trim().toLowerCase();
  if (u === 'long' || u === 'buy' || u === 'alış' || u === 'alis') return 'Long';
  if (u === 'short' || u === 'sell' || u === 'satış' || u === 'satis') return 'Short';
  return null;
}

export function normalizeResult(raw: unknown): 'Win' | 'Loss' | 'BE' | null {
  if (typeof raw !== 'string') return null;
  const u = raw.trim().toLowerCase();
  if (u === 'win' || u === 'kazan' || u === 'tp' || u === 'profit') return 'Win';
  if (u === 'loss' || u === 'kayıp' || u === 'kayip' || u === 'sl') return 'Loss';
  if (u === 'be' || u === 'breakeven' || u === 'başabaş' || u === 'basabas') return 'BE';
  return null;
}

export function normalizeSession(raw: unknown, hhmm: string | null): string | null {
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s.includes('overlap')) return 'Overlap';
    if (s.includes('new york') || s === 'ny') return 'New York';
    if (s.includes('london') || s.includes('londra')) return 'London';
    if (s.includes('asia') || s.includes('asya') || s.includes('tokyo')) return 'Asia';
    if (VALID_SESSIONS.has(raw.trim())) return raw.trim();
  }
  if (hhmm) {
    const parts = hhmm.split(':').map(Number);
    const h = parts[0];
    if (Number.isFinite(h)) {
      if (h >= 0 && h < 8) return 'Asia';
      if (h >= 8 && h < 13) return 'London';
      if (h >= 13 && h < 17) return 'Overlap';
      return 'New York';
    }
  }
  return null;
}

export function normalizeDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let y = 0;
  let mo = 0;
  let d = 0;

  const isoMatch = trimmed.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    y = Number(isoMatch[1]);
    mo = Number(isoMatch[2]);
    d = Number(isoMatch[3]);
  } else {
    const euMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[T\s].*)?$/);
    if (!euMatch) return null;
    const first = Number(euMatch[1]);
    const second = Number(euMatch[2]);
    y = Number(euMatch[3]);
    if (second > 12 && first <= 12) {
      mo = first;
      d = second;
    } else {
      d = first;
      mo = second;
    }
  }

  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function normalizeTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const m = trimmed.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = Number(m[2]);
  const meridiem = m[3] ? m[3].toUpperCase() : null;
  if (meridiem) {
    if (h < 1 || h > 12) return null;
    if (meridiem === 'AM') {
      if (h === 12) h = 0;
    } else if (meridiem === 'PM') {
      if (h !== 12) h += 12;
    }
  }
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

export function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const hasCurrencySymbol = /[$€₺]/.test(raw);
    let cleaned = raw.replace(/[\s$€₺+]/g, '');
    if (!cleaned) return null;

    const hasComma = cleaned.includes(',');
    const hasDot = cleaned.includes('.');

    if (hasComma && hasDot) {
      if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        cleaned = cleaned.replace(/,/g, '');
      }
    } else if (hasComma) {
      if (/^-?\d{1,3}(,\d{3}){2,}$/.test(cleaned) || (hasCurrencySymbol && /^-?\d{1,3},\d{3}$/.test(cleaned))) {
        cleaned = cleaned.replace(/,/g, '');
      } else {
        cleaned = cleaned.replace(',', '.');
      }
    } else if (hasDot && /^-?\d{1,3}(\.\d{3}){2,}$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    }

    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const VALID_UNCERTAIN_FIELDS = new Set([
  'pair',
  'direction',
  'datetime',
  'timeframe',
  'session',
  'entry',
  'exit',
  'sl',
  'risk',
  'pnl',
  'result',
]);

export function normalizeUncertainFields(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim();
    if (!key) continue;
    const lower = key.toLowerCase();
    if (lower === 'date' || lower === 'time' || lower === 'datetime') {
      out.add('datetime');
    } else if (lower === 'riskpct' || lower === 'risk') {
      out.add('risk');
    } else if (VALID_UNCERTAIN_FIELDS.has(lower)) {
      out.add(lower);
    }
  }
  return Array.from(out);
}

export function sanitizeTradeNotes(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';

  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => s.trim())
    .filter(Boolean);

  const kept: string[] = [];
  for (let s of sentences) {
    if (/\b(kullanıcı|kullanicı|kullanici|trader|yatırımcı|yatirimci)\b/i.test(s)) {
      if (/paritesinde|zaman diliminde|risk[- ]?kazanç|pozisyon\s+kur|pozisyon\s+aç/i.test(s)) {
        continue;
      }
      s = s
        .replace(/^(kullanıcı|trader|yatırımcı)(nın|nun|n)?[,:\s]+/i, '')
        .replace(/\b(kullanıcı|trader|yatırımcı)(ya|ye|yı|yi|nın|nun|dan|den|lar|ler)?\b/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }
    if (/paritesinde\b.*\bzaman diliminde\b/i.test(s)) continue;
    if (/risk[- ]?kazanç\s+oranına\s+sahip\s+(bir\s+)?(long|short)\s+pozisyon/i.test(s)) continue;
    if (!s || s.length < 4) continue;
    kept.push(s.charAt(0).toUpperCase() + s.slice(1));
  }

  return kept.join(' ').trim();
}

function buildSystemInstruction(): string {
  return [
    'Sen profesyonel bir finansal grafik veri çıkarım motorusun. Yüklenen grafik ekran görüntüsünden yalnızca kesin form alanlarını ve kısa teknik notu JSON olarak çıkar.',
    '1. PARİTE & TF: Sol üst veya grafik ortasındaki filigrandan (örn. "XAUUSD · M5", "NAS100 · H1") pair (borsa öneki/.P olmadan) ve timeframe çıkar.',
    '2. TARİH & SAAT: En alttaki X-ekseni saat/tarih etiketlerini ve crosshair saat rozetini oku. Saat okunabiliyorsa time alanını "HH:mm" olarak mutlaka doldur; yıl yoksa 2026 kabul et.',
    '3. FİYAT, TP/SL & SAĞ EKSEN KURALI:',
    '- Pozisyon kutularında yeşil bölge TP, kırmızı bölge SL, orta çizgi Entry fiyatıdır (yeşil üstteyse Long, alttaysa Short).',
    '- Sağ eksendeki etiketler: "Buy/Long Giriş" = Long entry, "Sell/Short Giriş" = Short entry, kırmızı "SL" = sl, yeşil "TP" = tp. TP/SL dışındaki aktif/son mum kapanış fiyat rozetini lastPrice alanına yaz.',
    '- KRİTİK: Yatay Entry/SL/TP çizgileri grafiğin solundaki GEÇMİŞ mumların üzerinden geçebilir. Sol taraftaki eski mumlara bakarak ASLA TP veya SL tetiklendi deme! İşlemin kâr (Win) mı zarar (Loss) mı olduğuna YALNIZCA giriş sonrasındaki EN SAĞDAKİ son mumlara ve sağ eksendeki lastPrice rozetine bakarak karar ver.',
    '- Short işlemde sağdaki son mumlar veya lastPrice yeşil TP çizgisine inmiş ya da altına geçmişse (lastPrice <= tp) exit MUTLAKA tp fiyatı ve result = "Win" olmalıdır (SL değil).',
    '- Long işlemde sağdaki son mumlar veya lastPrice yeşil TP çizgisine çıkmış ya da üstüne geçmişse (lastPrice >= tp) exit MUTLAKA tp fiyatı ve result = "Win" olmalıdır (SL değil).',
    '- Yalnızca en sağdaki güncel mumlar/lastPrice gerçekten SL çizgisine gidip SL tarafında sonlandıysa exit = sl ve result = "Loss" yaz.',
    '- Long: Win -> exit > entry, Loss -> exit < entry, sl < entry. Short: Win -> exit < entry, Loss -> exit > entry, sl > entry.',
    '- Kutu üzerindeki fiyat mesafe yüzdelerini (+0.17% vb.) riskPct alma; açık hesap riski yoksa null bırak. TP (+$...) veya SL (-$...) etiketindeki dolar değerini yalnızca işlem gerçekten o seviyede kapandıysa pnl al, emin değilsen null bırak.',
    '4. NOTLAR (notes): "Kullanıcı/Trader/Yatırımcı" kelimelerini ve parite/timeframe/R:R özetini ASLA yazma; yalnızca gerçek sonuca (Win/Loss) uygun teknik yürütmeyi 1-2 edilgen Türkçe cümlede anlat.',
    '5. EMİN OLUNAMAYANLAR (uncertainFields): Yalnızca silik, kesik veya belirsiz alan adlarını ekle ("pair", "direction", "date", "time", "timeframe", "session", "entry", "exit", "sl", "riskPct", "pnl", "result").',
  ].join('\n');
}

export function reconcileExtractedExitPrice(params: {
  direction: 'Long' | 'Short' | null;
  entry: number | null;
  exit: number | null;
  sl: number | null;
  tp: number | null;
  lastPrice?: number | null;
  result: 'Win' | 'Loss' | 'BE' | null;
}): { exit: number | null; result: 'Win' | 'Loss' | 'BE' | null } {
  const { direction, entry, sl, tp } = params;
  const lastPrice = params.lastPrice ?? null;
  let exit = params.exit;
  let result = params.result;

  if (direction === 'Short' && entry !== null) {
    const validTp = tp !== null && tp < entry;
    const validSl = sl !== null && sl > entry;
    const tpTol = validTp ? (entry - tp) * 0.003 : 0;
    const slTol = validSl ? (sl - entry) * 0.003 : 0;

    const lastHitTp = validTp && lastPrice !== null && lastPrice <= tp + tpTol;
    const exitHitTp = validTp && exit !== null && exit <= tp + tpTol;
    const lastHitSl = validSl && lastPrice !== null && lastPrice >= sl - slTol;
    const exitHitSl = validSl && exit !== null && exit >= sl - slTol;

    if (lastHitTp) {
      exit = tp;
      result = 'Win';
    } else if (exitHitTp && !lastHitSl) {
      exit = tp;
      result = 'Win';
    } else if (lastHitSl) {
      exit = sl;
      result = 'Loss';
    } else if (exitHitSl) {
      exit = sl;
      result = 'Loss';
    } else if (exit === null && result === 'Win' && validTp) {
      exit = tp;
    } else if (exit === null && result === 'Loss' && validSl) {
      exit = sl;
    }
  } else if (direction === 'Long' && entry !== null) {
    const validTp = tp !== null && tp > entry;
    const validSl = sl !== null && sl < entry;
    const tpTol = validTp ? (tp - entry) * 0.003 : 0;
    const slTol = validSl ? (entry - sl) * 0.003 : 0;

    const lastHitTp = validTp && lastPrice !== null && lastPrice >= tp - tpTol;
    const exitHitTp = validTp && exit !== null && exit >= tp - tpTol;
    const lastHitSl = validSl && lastPrice !== null && lastPrice <= sl + slTol;
    const exitHitSl = validSl && exit !== null && exit <= sl + slTol;

    if (lastHitTp) {
      exit = tp;
      result = 'Win';
    } else if (exitHitTp && !lastHitSl) {
      exit = tp;
      result = 'Win';
    } else if (lastHitSl) {
      exit = sl;
      result = 'Loss';
    } else if (exitHitSl) {
      exit = sl;
      result = 'Loss';
    } else if (exit === null && result === 'Win' && validTp) {
      exit = tp;
    } else if (exit === null && result === 'Loss' && validSl) {
      exit = sl;
    }
  }

  return { exit, result };
}

const TRADE_IMAGE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    pair: {
      type: Type.STRING,
      nullable: true,
      description: 'Büyük harfli parite veya enstrüman sembolü (örn. XAUUSD, NAS100, EURUSD, US30). Borsa öneki olmadan.'
    },
    direction: {
      type: Type.STRING,
      nullable: true,
      description: 'Yalnızca "Long" veya "Short". Okunamıyorsa null.'
    },
    date: {
      type: Type.STRING,
      nullable: true,
      description: 'Alt zaman ekseninden okunan işlem tarihi YYYY-MM-DD formatında. Tarih okunamıyorsa null.'
    },
    time: {
      type: Type.STRING,
      nullable: true,
      description: 'Alt zaman ekseninden, crosshair rozetinden, giriş hizasından veya sağ alt saatten okunan 24 saatlik saat (HH:mm). Altta saat varsa mutlaka doldur.'
    },
    timeframe: {
      type: Type.STRING,
      nullable: true,
      description: 'Yalnızca şunlardan biri: M1, M3, M5, M15, M30, H1, H2, H4, D1, W1, MN1. Okunamıyorsa null.'
    },
    session: {
      type: Type.STRING,
      nullable: true,
      description: 'Yalnızca şunlardan biri: Asia, London, Overlap, New York. Okunamıyorsa null.'
    },
    entry: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Giriş fiyatı (sayısal). Okunamıyorsa null.'
    },
    lastPrice: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Sağ eksende en sağdaki son/güncel mumun kapanış fiyatını gösteren renkli fiyat rozeti (örn. TP/SL etiketi dışındaki pembe/yeşil/kırmızı/mavi son fiyat etiketi). Yoksa null.'
    },
    exit: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Çıkış / Kapanış fiyatı (sayısal). En sağdaki son mumlar veya lastPrice TP çizgisine değdiyse/geçtiyse MUTLAKA TP fiyatı; SL çizgisine değdiyse/geçtiyse MUTLAKA SL fiyatı.'
    },
    tp: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Grafikteki yeşil TP / Take Profit hedef seviyesi fiyatı (sayısal). Yoksa null.'
    },
    sl: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Stop Loss fiyatı (sayısal). Okunamıyorsa null.'
    },
    riskPct: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Yalnızca açıkça hesap risk yüzdesi etiketi varsa döndür (TradingView hedef/stop fiyat mesafe yüzdelerini ASLA alma); yoksa null.'
    },
    pnl: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Ekranda açıkça dolar kâr/zarar yazıyorsa sayısal değeri (kayıpsa negatif), yazmıyorsa null.'
    },
    result: {
      type: Type.STRING,
      nullable: true,
      description: 'Yalnızca "Win", "Loss" veya "BE". Okunamıyorsa null.'
    },
    notes: {
      type: Type.STRING,
      nullable: true,
      description: '"Kullanıcı" kelimesi ve parite/timeframe/R:R tekrarı OLMADAN yalnızca grafikte teknik olarak ne yapıldığını anlatan kısa 1-2 cümlelik not.'
    },
    uncertainFields: {
      type: Type.ARRAY,
      nullable: true,
      items: { type: Type.STRING },
      description: 'Görselde silik, kesik veya belirsiz olduğu için kullanıcının kontrol etmesi gereken alan adları listesi (örn. pair, direction, date, time, timeframe, session, entry, exit, sl, riskPct, pnl, result).'
    }
  }
};

async function startServer() {
  const app = express();
  app.use('/api', (req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.headers['access-control-request-private-network'] === 'true') {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });
  app.use(express.json({ limit: '14mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'prop-journal-api',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.post('/api/analyze-trade-image', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        error: 'Sunucuda GEMINI_API_KEY tanımlı değil. Ayarlar > Secrets panelinden anahtarı kontrol edin.'
      });
    }

    const { imageBase64, mimeType } = req.body || {};
    if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 32) {
      return res.status(400).json({ error: 'Geçersiz görsel verisi gönderildi.' });
    }

    const safeMime =
      typeof mimeType === 'string' && mimeType.startsWith('image/')
        ? mimeType
        : 'image/png';
    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

    const requestController = new AbortController();
    const onResClose = () => {
      if (!res.writableEnded) {
        requestController.abort(new Error('Client closed connection'));
      }
    };
    res.on('close', onResClose);

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          timeout: ANALYZE_SERVER_BUDGET_MS,
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const invokeFallbackRound = (budgetMs: number) =>
        runWithModelFallback(
          async (attempt, signal) => {
            const config: {
              systemInstruction: string;
              thinkingConfig?: { thinkingLevel: ThinkingLevel };
              responseMimeType: string;
              responseSchema: typeof TRADE_IMAGE_RESPONSE_SCHEMA;
              abortSignal?: AbortSignal;
            } = {
              systemInstruction: buildSystemInstruction(),
              responseMimeType: 'application/json',
              responseSchema: TRADE_IMAGE_RESPONSE_SCHEMA,
              abortSignal: signal,
            };
            if (attempt.thinkingLevel) {
              config.thinkingConfig = { thinkingLevel: attempt.thinkingLevel };
            }
            const gen = await ai.models.generateContent({
              model: attempt.model,
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: safeMime,
                      data: cleanBase64,
                    },
                  },
                  {
                    text:
                      'Grafikteki parite·timeframe filigranını, sağ eksendeki Giriş/SL/TP fiyatlarını, en sağdaki son mum fiyat rozetini (lastPrice) ve alt eksendeki tarih/saati çıkar. Sol taraftaki eski mumlara değil, giriş sonrası en sağdaki son muma ve lastPrice rozetine bakarak TP veya SL vurulduğunu belirle. notes alanını edilgen ve kısa yaz.',
                  },
                ],
              },
              config,
            });
            if (!gen.text || !gen.text.trim()) {
              throw new Error('empty response');
            }
            return gen;
          },
          MODEL_ATTEMPTS,
          defaultSleep,
          { totalBudgetMs: budgetMs, parentSignal: requestController.signal }
        );

      const analyzeStartedAt = Date.now();
      let fallbackOutcome;
      try {
        fallbackOutcome = await invokeFallbackRound(ANALYZE_SERVER_BUDGET_MS);
      } catch (firstRoundErr) {
        const elapsedMs = Date.now() - analyzeStartedAt;
        const remainingMs = ANALYZE_SERVER_BUDGET_MS - elapsedMs - 700;
        if (
          !requestController.signal.aborted &&
          isTransientGeminiError(firstRoundErr) &&
          remainingMs >= 6_000
        ) {
          await defaultSleep(700);
          fallbackOutcome = await invokeFallbackRound(remainingMs);
        } else {
          throw firstRoundErr;
        }
      }
      const { result: response, modelUsed } = fallbackOutcome;

      const rawText = (response.text ?? '{}').trim();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
        }
      }

      const pair = normalizePair(parsed.pair);
      let direction = normalizeDirection(parsed.direction);
      const date = normalizeDate(parsed.date);
      const time = normalizeTime(parsed.time) || normalizeTime(parsed.date);
      const datetime = date && time ? `${date}T${time}` : null;
      const timeframe = normalizeTimeframe(parsed.timeframe);
      const session = normalizeSession(parsed.session, time);
      const entry = toFiniteNumber(parsed.entry);
      const rawExit = toFiniteNumber(parsed.exit);
      const sl = toFiniteNumber(parsed.sl);
      const tp = toFiniteNumber(parsed.tp);
      const lastPrice = toFiniteNumber(parsed.lastPrice);
      const riskPct = toFiniteNumber(parsed.riskPct);
      let pnl = toFiniteNumber(parsed.pnl);
      const initialResult = normalizeResult(parsed.result);
      let result = initialResult;

      if (!direction && entry !== null) {
        if (sl !== null && entry !== sl) {
          direction = sl < entry ? 'Long' : 'Short';
        } else if (tp !== null && entry !== tp) {
          direction = tp > entry ? 'Long' : 'Short';
        }
      }

      const reconciled = reconcileExtractedExitPrice({
        direction,
        entry,
        exit: rawExit,
        sl,
        tp,
        lastPrice,
        result,
      });
      let exit = reconciled.exit;
      result = reconciled.result;

      if (exit === null && result === 'BE' && entry !== null) {
        exit = entry;
      }

      if (!result && entry !== null && exit !== null && direction) {
        if (Math.abs(exit - entry) === 0) {
          result = 'BE';
        } else if (direction === 'Long') {
          result = exit > entry ? 'Win' : 'Loss';
        } else {
          result = exit < entry ? 'Win' : 'Loss';
        }
      }

      if (pnl !== null) {
        if (result === 'Win' && pnl < 0) {
          pnl = null;
        } else if (result === 'Loss' && pnl > 0) {
          pnl = null;
        } else if (result === 'BE') {
          pnl = 0;
        }
      }

      let notes = sanitizeTradeNotes(parsed.notes);
      if (initialResult && result && initialResult !== result) {
        if (result === 'Win' && /stop|zarar|sl\b/i.test(notes)) {
          notes = 'Belirlenen giriş seviyesinden açılan pozisyon hedef (TP) seviyesine ulaşarak kârla sonuçlanmıştır.';
        } else if (result === 'Loss' && /hedef|kâr|karla|tp\b/i.test(notes)) {
          notes = 'Belirlenen giriş seviyesinden açılan pozisyon stop (SL) seviyesine ulaşarak zararla sonuçlanmıştır.';
        }
      }
      const uncertainFields = normalizeUncertainFields(parsed.uncertainFields);

      return res.json({
        modelUsed,
        extracted: {
          pair,
          direction,
          date,
          time,
          datetime,
          timeframe,
          session,
          entry,
          exit,
          sl,
          tp,
          lastPrice,
          riskPct: riskPct !== null && riskPct > 0 ? riskPct : null,
          pnl,
          result,
          notes,
          uncertainFields,
        },
      });
    } catch (err: unknown) {
      if (requestController.signal.aborted || res.headersSent) {
        return;
      }
      const info = parseGeminiErrorInfo(err);
      const friendly = formatFriendlyGeminiError(err);
      const attempts = Array.isArray((err as { attemptDiagnostics?: AttemptDiagnostic[] })?.attemptDiagnostics)
        ? (err as { attemptDiagnostics?: AttemptDiagnostic[] }).attemptDiagnostics
        : undefined;
      console.error(`[analyze-trade-image error] (${info.status} ${info.statusText}):`, info.message, attempts || '');
      return res.status(friendly.status).json({
        error: friendly.error,
        retryable: isTransientGeminiError(err),
        attempts,
      });
    } finally {
      res.off('close', onResClose);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
export class ErrorOverlay {}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function updateStyle(id, content) {
  let style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (style) style.remove();
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
`);
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Prop Journal server running on http://0.0.0.0:${PORT}`);
  });
}

const isDirectRun = Boolean(
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)
);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Server failed to start:', err);
    process.exit(1);
  });
}
