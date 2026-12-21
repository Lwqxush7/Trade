# Prop Journal

Türkçe **Liquid Glass** arayüzlü işlem günlüğü, Prop Firm risk takibi, performans analitiği, Playbook disiplin akışı ve grafik tekrar (Replay) uygulaması.

## Özellikler

- **Ana Sayfa & Demo Modu (`#/`, `#/demo`)**: Hesap açmadan 60 örnek işlem, 2 prop hesabı, 3 strateji ve 10 günlük planla bellekte izole demo deneyimi (`localStorage` / `IndexedDB` / Firestore'a yazmaz).
- **İşlem Günlüğü & İçe Aktarım**: MT4, MT5, cTrader, TradeLocker, TradingView (CSV & Webhook JSON), DXtrade, Match-Trader, Tradovate, TopstepX, Prop Journal CSV ve Genel CSV otomatik sütun tanıma; kısmi kapatma (Partial TP), komisyon/swap net P/L ve formül enjeksiyonu korumalı CSV dışa aktarımı.
- **Prop Firm Risk Takibi**: Sabit (Static), Trailing HWM ve Gün Sonu (EOD) Trailing drawdown modları, günlük kayıp limiti, en iyi gün tutarlılık kuralı, minimum işlem günü, challenge ücreti & payout ROI hesabı.
- **Raporlar Merkezi & Analitik**: Sembol, strateji, saat, gün, etiket, hesap ve piyasa seanslarına göre 7 boyutlu raporlar; Expectancy, SQN, Sharpe, Sortino, Recovery Factor, Monte Carlo simülatörü, hata maliyeti & tiltmeter, What-If R:R ve Backtest vs Canlı sapma analizi.
- **Playbook & Günlük Döngü**: 4 kural grubuyla strateji kontrol listeleri, A+ örnek işlemler, seans öncesi plan ve gün sonu kapanış değerlendirmesi.
- **Grafik Replay (TradingView `lightweight-charts`)**: Kendi OHLCV CSV mum verinle çoklu zaman dilimi (MTF), sanal emir, SL/TP sürükleme, FVG/MSB/BOS, Seans Hacim Profili, VWAP ve ekonomik takvim (.ics / .json) uyarıları.
- **İsteğe Bağlı Yapay Zekâ Araçları**:
  - Grafik görseli okuma (`/api/analyze-trade-image`)
  - Bağlamsal AI Koç çekmecesi (`/api/coach`, SSE akış + JSON fallback). AI Koç **varsayılan olarak kapalıdır**; izin tercihi **yalnızca bu cihazda** (`pj_settings_data` içinde) tutulur ve Firestore tercihlerine senkronize edilmez. Yalnızca açık onay verdiğinizde ve soru gönderdiğinizde seçili aralıktaki toplu özet metrikler ile son 60 işlemin temel alanları (ekran görüntüleri hariç) sunucuya iletilir.

## Gereksinimler

- **Node.js**: `>= 22.18.0` (`package.json` `engines.node` ile uyumlu)
- **Paket Yöneticisi**: `npm` (`package.json` betikleri `npm` üzerinden çalışır; depoda mevcut `bun.lock` dosyası da yer alır)

## Kurulum ve Geliştirme

```bash
npm install
npm run dev
```

Uygulama sunucusu varsayılan olarak `http://localhost:3000` adresinde başlar.

### Kullanılabilir Betikler

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | Express API + Vite geliştirme sunucusunu başlatır (`port 3000`). |
| `npm run build` | `dist/` üretim paketini ve PWA çıktılarını (`sw.js`, `manifest.webmanifest`) oluşturur. |
| `npm run typecheck` | TypeScript strict tip denetimini çalıştırır (`tsc --noEmit`). |
| `npm run lint` | Önce `npm run typecheck`, ardından `vite build` çalıştırır. |
| `npm test` | Tüm birim testlerini çalıştırır (`*.test.ts`, `src/*.test.ts`, `src/features/*.test.ts`). |
| `npm start` | Derlenmiş/sunucu uygulamasını üretim modunda çalıştırır. |

## Ortam Değişkenleri (`.env.example`)

Hassas anahtarları istemciye eklemeyin. `.env.example` içinde tanımlı değişkenler:

- `GEMINI_API_KEY`: Yalnızca sunucuda (`server.ts`) kullanılır. Görsel tarama ve AI Koç uç noktaları için gereklidir; tanımlı değilse uygulama temel günlük özellikleriyle çalışmaya devam eder ve `/api/health` üzerinde `aiConfigured: false` döner.
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_MEASUREMENT_ID`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`

## Rotalar

- `#/` — Ziyaretçi ana sayfası (landing page)
- `#/app` veya `#/app/<sekme>` — Çalışma alanı (`overview`, `journal`, `calendar`, `analytics`, `reports`, `strategy`, `gallery`, `backtest`, `chart`, `settings`)
- `#/demo` — Bellekte izole 60 işlemli demo modu

## Firebase Auth Yetkili Alan Adları Uyarısı

Google ile giriş (`signInWithPopup`) özelliğinin yerelde veya canlı/önizleme ortamlarında çalışabilmesi için **Firebase Console → Authentication → Settings → Authorized domains** listesine kullandığınız tüm alan adlarının ekli olduğundan emin olun:

- `localhost` (yerel geliştirme)
- Kullandığınız barındırma / önizleme alan adları (ör. Cloud Run `ais-dev-*` / `ais-pre-*` veya özel domain)

Alan adı yetkili değilse tarayıcı popup girişinde `auth/unauthorized-domain` hatası verir; uygulama yine de yerel modda (`LocalStorage` + `IndexedDB`) çalışmayı sürdürür.

## PWA Notları

- `vite.config.js` göreli dağıtım (`base: './'`) ve Türkçe PWA manifest (`lang: 'tr'`, `start_url: './'`, `scope: './'`) kullanacak şekilde yapılandırılmıştır.
- Geliştirme modunda servis çalışanının önbellek çakışması ve `dev-dist/` artığı üretmemesi için `devOptions.enabled` kapalıdır (`false`); tam PWA çıktısı `npm run build` ile `dist/` altına üretilir.
