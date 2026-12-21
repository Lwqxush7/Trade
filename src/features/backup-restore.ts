export type BackupRestoreMode = 'replace' | 'merge';

export interface ValidatedBackupSummary {
  version: string;
  exportedAt: string | null;
  tradesCount: number;
  backtestCount: number;
  strategiesCount: number;
  accountsCount: number;
  dailyPlansCount: number;
  favoritesCount: number;
  hasSettings: boolean;
}

export interface ParsedBackupPayload {
  version: string;
  exportedAt?: string;
  settings?: Record<string, unknown>;
  favorites?: string[];
  strategies?: Array<Record<string, unknown>>;
  trades?: Array<Record<string, unknown>>;
  backtestTrades?: Array<Record<string, unknown>>;
  accounts?: Array<Record<string, unknown>>;
  activeAccountId?: string;
  indicatorPresets?: Array<Record<string, unknown>>;
  dailyPlans?: Record<string, Record<string, unknown>>;
}

export type BackupValidationResult =
  | {
      ok: true;
      summary: ValidatedBackupSummary;
      payload: ParsedBackupPayload;
    }
  | {
      ok: false;
      error: string;
    };

const SUPPORTED_MAJOR_VERSIONS = new Set(['2', '3']);

export function validateBackupJsonText(rawText: string): BackupValidationResult {
  const txt = String(rawText || '').trim();
  if (!txt) {
    return { ok: false, error: 'Seçilen yedek dosyası boş görünüyor.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(txt);
  } catch {
    return {
      ok: false,
      error: 'Dosya geçerli bir JSON formatında değil. Mevcut verilerinizde değişiklik yapılmadı.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Geçersiz yedek yapısı: kök nesne bekleniyordu.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const rawVersion = obj.version !== undefined && obj.version !== null ? String(obj.version).trim() : '';
  const hasKnownKey =
    'trades' in obj ||
    'backtestTrades' in obj ||
    'strategies' in obj ||
    'accounts' in obj ||
    'settings' in obj ||
    'dailyPlans' in obj;

  if (!rawVersion || !hasKnownKey) {
    return {
      ok: false,
      error: 'Bu dosya geçerli bir Prop Journal yedeği değil (şema sürümü veya veri alanları eksik).',
    };
  }

  const major = rawVersion.split('.')[0];
  if (!SUPPORTED_MAJOR_VERSIONS.has(major)) {
    return {
      ok: false,
      error: `Desteklenmeyen yedek şema sürümü: v${rawVersion}. Beklenen sürüm: 2.x veya 3.x.`,
    };
  }

  const arrayFields = ['trades', 'backtestTrades', 'strategies', 'accounts', 'favorites', 'indicatorPresets'] as const;
  for (const field of arrayFields) {
    if (obj[field] !== undefined && !Array.isArray(obj[field])) {
      return {
        ok: false,
        error: `Yedek dosyası bozuk: "${field}" alanı bir liste olmalıdır.`,
      };
    }
  }
  if (obj.settings !== undefined && (typeof obj.settings !== 'object' || obj.settings === null || Array.isArray(obj.settings))) {
    return { ok: false, error: 'Yedek dosyası bozuk: "settings" nesne olmalıdır.' };
  }
  if (obj.dailyPlans !== undefined && (typeof obj.dailyPlans !== 'object' || obj.dailyPlans === null || Array.isArray(obj.dailyPlans))) {
    return { ok: false, error: 'Yedek dosyası bozuk: "dailyPlans" nesne olmalıdır.' };
  }

  const trades = Array.isArray(obj.trades)
    ? obj.trades.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    : undefined;
  const backtestTrades = Array.isArray(obj.backtestTrades)
    ? obj.backtestTrades.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    : undefined;
  const strategies = Array.isArray(obj.strategies)
    ? obj.strategies.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    : undefined;
  const accounts = Array.isArray(obj.accounts)
    ? obj.accounts.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    : undefined;
  const favorites = Array.isArray(obj.favorites)
    ? obj.favorites.map((x) => String(x || '').trim()).filter(Boolean)
    : undefined;
  const indicatorPresets = Array.isArray(obj.indicatorPresets)
    ? obj.indicatorPresets.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    : undefined;
  const dailyPlans =
    obj.dailyPlans && typeof obj.dailyPlans === 'object'
      ? (obj.dailyPlans as Record<string, Record<string, unknown>>)
      : undefined;

  const validPlansCount = dailyPlans
    ? Object.keys(dailyPlans).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).length
    : 0;

  return {
    ok: true,
    summary: {
      version: rawVersion,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : null,
      tradesCount: trades?.length || 0,
      backtestCount: backtestTrades?.length || 0,
      strategiesCount: strategies?.length || 0,
      accountsCount: accounts?.length || 0,
      dailyPlansCount: validPlansCount,
      favoritesCount: favorites?.length || 0,
      hasSettings: Boolean(obj.settings),
    },
    payload: {
      version: rawVersion,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : undefined,
      settings: obj.settings as Record<string, unknown> | undefined,
      favorites,
      strategies,
      trades,
      backtestTrades,
      accounts,
      activeAccountId: typeof obj.activeAccountId === 'string' ? obj.activeAccountId : undefined,
      indicatorPresets,
      dailyPlans,
    },
  };
}

export function mergeByIdList<T extends Record<string, unknown>>(
  existing: ReadonlyArray<T>,
  incoming: ReadonlyArray<T>,
  mode: BackupRestoreMode
): T[] {
  if (mode === 'replace') {
    return incoming.map((x) => ({ ...x }));
  }
  const byId = new Map<string, T>();
  const noId: T[] = [];
  for (const item of existing) {
    const id = item && typeof item.id === 'string' ? item.id : '';
    if (id) byId.set(id, { ...item });
    else noId.push({ ...item });
  }
  for (const item of incoming) {
    const id = item && typeof item.id === 'string' ? item.id : '';
    if (id) byId.set(id, { ...item });
    else noId.push({ ...item });
  }
  return [...byId.values(), ...noId];
}
