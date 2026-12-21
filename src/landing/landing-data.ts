export const SUPPORTED_PLATFORMS: readonly string[] = [
  'MetaTrader 4 (MT4)',
  'MetaTrader 5 (MT5)',
  'cTrader',
  'TradeLocker',
  'TradingView (CSV & JSON)',
  'DXtrade',
  'Match-Trader',
  'Tradovate',
  'TopstepX',
  'Prop Journal CSV',
  'Genel CSV',
];

export interface AiModeDemoSpec {
  id: 'plan' | 'review' | 'weekly' | 'trade';
  label: string;
  headline: string;
  scopeSummary: string;
  userPrompt: string;
  coachBullets: string[];
  actionLabel: string;
}

export const AI_MODE_SHOWCASE: readonly AiModeDemoSpec[] = [
  {
    id: 'plan',
    label: 'Günü Başlat (Plan)',
    headline: 'Seans Açılmadan Risk ve Kural Çerçeveni Netleştir',
    scopeSummary: 'Gönderilen veri: Bugünkü yön beklentisi · kilit seviyeler · maksimum işlem limiti · aktif prop drawdown oranı (görseller hariç)',
    userPrompt: 'Planımı ve aktif prop limitimi kontrol et; bugün nereye dikkat etmeliyim?',
    coachBullets: [
      'Aktif prop hesabında günlük kayıp limiti %18 kullanılmış; kalan günlük tampon güvenli aralıkta.',
      'Maksimum işlem sınırın 3 olarak tanımlı; düşük R:R (<1R) kurulumlardan kaçınmak için yalnızca Londra/NY örtüşmesini bekle.',
      'Önceki kayıp sonrasında boyut büyütme yapmadan standart risk yüzdesini koru.',
    ],
    actionLabel: 'Plana Ekle',
  },
  {
    id: 'review',
    label: 'Gün Sonu İnceleme',
    headline: 'Günün İşlemlerini Günlük Planınla Karşılaştır',
    scopeSummary: 'Gönderilen veri: O günkü en fazla 20 işlem · günlük plan notları · gerçekleşen net P/L ve R toplamı (görseller hariç)',
    userPrompt: 'Bugünkü seansım planımla ne kadar örtüştü? Tek bir geliştirme dersi çıkar.',
    coachBullets: [
      'İlk iki işlem planlanan kilit seviyelerden açıldı ve +1.8R ile kapatıldı.',
      'Üçüncü işlem NY kapanışına doğru plansız eklendi; tek kayıp gün kârının %42’sini geri verdi.',
      'Yarın için ders: Günlük hedefe yaklaşıldığında kapanış penceresinde yeni işlem açma.',
    ],
    actionLabel: 'Derse Ekle',
  },
  {
    id: 'weekly',
    label: 'Haftalık Özet',
    headline: 'Bu Hafta ile Geçen Haftayı Yan Yana Değerlendir',
    scopeSummary: 'Gönderilen veri: Pazartesi–Pazar kapalı işlem istatistikleri · önceki hafta farkı · disiplin skoru ortalaması (görseller hariç)',
    userPrompt: 'Bu haftaki performansımı geçen haftayla karşılaştır ve odak noktasını özetle.',
    coachBullets: [
      'Haftalık net sonuç +3.4R; ortalama disiplin skoru %74’ten %86’ya yükseldi.',
      'Asya seansı işlemlerinde beklenti negatif (-0.4R); NY seansı ise +3.8R ile haftayı taşıdı.',
      'Örnek sayısı henüz sınırlı (12 işlem); haftaya aynı risk boyutunu koruyarak devam et.',
    ],
    actionLabel: 'Derse Ekle',
  },
  {
    id: 'trade',
    label: 'Tek İşlem Yorumu',
    headline: 'Playbook Kontrol Listesi, Etiketler ve R:R Bağlamını Analiz Et',
    scopeSummary: 'Gönderilen veri: Tek işlemin giriş/çıkış/SL/R alanları · etiketler · checklist sonucu · ilk 400 karakter not (görselsiz)',
    userPrompt: 'Bu XAUUSD Short işleminde kural uyumumu ve R:R yapısını değerlendir.',
    coachBullets: [
      'Playbook kontrol listesindeki 5 kuraldan 4’ü işaretli (%80 uyum); giriş öncesi likidite alımı teyit edilmiş.',
      'Gerçekleşen R (+2.15R), tanımlanan stop mesafesiyle tutarlı; erken kısmi çıkış yerine hedefe sadık kalınmış.',
      'Psikoloji notunda belirtilen acele giriş eğilimini bir sonraki benzer kurulumda etiket olarak işaretle.',
    ],
    actionLabel: 'Derse Ekle',
  },
];

export interface TourChapterSpec {
  id: string;
  indexLabel: string;
  category: string;
  engineType: 'AI & Yerel' | 'Kural tabanlı' | 'Yerel';
  title: string;
  summary: string;
  points: string[];
  previewTitle: string;
  previewBadge: string;
  previewRows: Array<{ label: string; value: string; tone?: 'green' | 'cyan' | 'warn' | 'neutral' }>;
}

export const TOUR_CHAPTERS: readonly TourChapterSpec[] = [
  {
    id: 'tour-journal',
    indexLabel: '01',
    category: 'İşlem Günlüğü',
    engineType: 'AI & Yerel',
    title: 'Grafik Görselinden Alan Çıkarımı ve 11 Platformdan Tek Tıkla Aktarım',
    summary:
      'İstersen MT4, MT5, cTrader, TradeLocker, TradingView veya Tradovate CSV dosyanı aktar; istersen ekran görüntüsü yükleyip isteğe bağlı Gemini tarama ile parite, yön ve fiyat seviyelerini forma aktar.',
    points: [
      'Kısmi kapatma (Partial TP), komisyon ve swap düşülmüş gerçek net P/L',
      'Kayıtlı filtre görünümleri, özelleştirilebilir kolonlar ve toplu etiketleme',
      'Otomatik seans, düşük R:R (<1R) ve plansız gün kural tabanlı etiket önerileri',
    ],
    previewTitle: 'İşlem Kaydı · XAUUSD Short',
    previewBadge: 'WebP Sıkıştırma · CSV + Görsel',
    previewRows: [
      { label: 'Giriş / Çıkış / SL', value: '2658.40 → 2641.20 / 2665.00' },
      { label: 'Net R Çarpanı', value: '+2.61 R', tone: 'green' },
      { label: 'Kural Tabanlı Öneri', value: 'New York Seansı', tone: 'cyan' },
      { label: 'Kayıtlı Görünüm', value: 'A+ Short Kurulumlar' },
    ],
  },
  {
    id: 'tour-prop',
    indexLabel: '02',
    category: 'Risk Yönetimi',
    engineType: 'Kural tabanlı',
    title: 'Prop Skoru (0–100) ve Gerçek Zamanlı Risk Koruyucu Uyarıları',
    summary:
      'Kendi işlem geçmişinden 6 eksenli Prop Skoru çıkar; günlük kayıp eşiğine yaklaşma, art arda kayıp serisi veya gün sonu eksik inceleme durumlarında aynı gün tekrarlamayan net uyarılar al.',
    points: [
      'Win Rate, Profit Factor, Ort. K/Z, Maks. DD (ters), Tutarlılık ve Disiplin radarı',
      'Static, Trailing HWM ve EOD Trailing drawdown hesaplama motorları',
      'Eşikleri Ayarlar’dan düzenlenebilir, bildirimler gün bazlı ertelenebilir',
    ],
    previewTitle: 'Prop Skoru & Risk Koruyucu',
    previewBadge: 'Kural tabanlı · Açık Formül',
    previewRows: [
      { label: 'Bileşik Prop Skoru', value: '82 / 100 · Sağlıklı', tone: 'green' },
      { label: 'Günlük Kayıp Kullanımı', value: '%24.0 / %80 Uyarı Eşiği', tone: 'cyan' },
      { label: 'Art Arda Kayıp Kontrolü', value: '0 / 3 Eşik Altında', tone: 'green' },
      { label: 'Tutarlılık Oranı', value: '%31.2 (< %40 Sınırı)' },
    ],
  },
  {
    id: 'tour-playbook',
    indexLabel: '03',
    category: 'Disiplin Döngüsü',
    engineType: 'Yerel',
    title: 'Playbook Kuralları, Günü Başlat Planı ve Takvim Gün Çekmecesi',
    summary:
      'Her stratejiye Giriş, Risk, Yönetim ve Çıkış kuralları tanımla. Takvimdeki herhangi bir güne tıklayarak günlük P&L, plan/inceleme durumu ve hedef uyumunu tek çekmecede gör.',
    points: [
      'İşlem detay penceresinde ← / → tuşlarıyla hızlı tarama ve odaklı inceleme',
      'A+ örnek işlem galerisi ve en sık ihlal edilen kural takibi',
      'Tek tıkla AI Koç önerilerini günün planına veya ders notuna ekleme',
    ],
    previewTitle: 'Günlük Döngü & Playbook',
    previewBadge: 'Takvim Senkronlu',
    previewRows: [
      { label: 'Günü Başlat Planı', value: 'Tamamlandı · NY Bias', tone: 'green' },
      { label: 'Checklist Disiplini', value: '%88 (4 / 5 Kural)', tone: 'cyan' },
      { label: 'Gün Sonu İncelemesi', value: 'Kaydedildi · 1 Ders', tone: 'green' },
      { label: 'Günlük Hedef Sınırı', value: '2 / 3 Maks. İşlem' },
    ],
  },
  {
    id: 'tour-replay',
    indexLabel: '04',
    category: 'Grafik Replay',
    engineType: 'Yerel',
    title: 'Kendi OHLCV Mumlarınla Çoklu Zaman Dilimli Piyasa Tekrarı',
    summary:
      'Dışa aktardığın CSV mum verisini tarayıcıda aç; 1x–10x hız kontrolüyle mum-mum ilerle, grafik üzerinde sürüklenebilir SL/TP ile sanal emir aç ve backtest defterine kaydet.',
    points: [
      'Tek tıkla “Replay’de Aç”: günlükteki bir işlemi doğrudan grafik zamanına taşı',
      'VWAP, FVG, MSB/BOS ve Seans Hacim Profili göstergeleri',
      'Çizimler ve son yüklenen CSV verisi tarayıcı önbelleğinde korunur',
    ],
    previewTitle: 'Grafik Replay Motoru',
    previewBadge: 'Çoklu TF · Klavye Kısayollu',
    previewRows: [
      { label: 'Görünüm Düzeni', value: 'M15 Ana + H4 Yapı', tone: 'cyan' },
      { label: 'Sanal Pozisyon Riski', value: '%1.0 (1.25 Lot)', tone: 'green' },
      { label: 'Kısayollar', value: 'Space Oynat · 1–4 Hız · ← →' },
      { label: 'Ekonomik Takvim', value: 'Yüksek Etki Uyarısı Aktif', tone: 'warn' },
    ],
  },
  {
    id: 'tour-reports',
    indexLabel: '05',
    category: 'Analiz & Raporlar',
    engineType: 'Kural tabanlı',
    title: 'Hata Maliyeti, SQN ve Backtest vs Canlı Sapma Raporları',
    summary:
      'FOMO, intikam işlemi veya erken çıkış gibi duygusal hataların kaç dolar ve kaç R kaybettirdiğini net gör. Backtest sonuçlarınla canlı performansını aynı eksende karşılaştır.',
    points: [
      '7 ayrı analiz boyutu: Saat, Gün, Seans, Parite, Strateji, Etiket ve Süre',
      'What-If -1R Stop ve sabit 2.0R / 2.5R hedef simülasyonları',
      'JSON Tam Yedek (önizlemeli Birleştir / Değiştir) ve formül korumalı CSV dışa aktarım',
    ],
    previewTitle: 'Hata Maliyeti & Kalite',
    previewBadge: '7 Rapor Boyutu',
    previewRows: [
      { label: 'FOMO / İntikam Etkisi', value: '-$420 (-2.1R)', tone: 'warn' },
      { label: 'Hatasız Senaryo Farkı', value: '+$420 Kurtarılabilir', tone: 'green' },
      { label: 'Van Tharp SQN', value: '2.35 · Güçlü Sistem', tone: 'cyan' },
      { label: 'Canlı vs Backtest Sapma', value: '-0.18R Uygulama Farkı' },
    ],
  },
];

export interface TraderProfileSpec {
  id: 'challenge' | 'funded' | 'backtest';
  label: string;
  headline: string;
  description: string;
  focusMetrics: Array<{ label: string; detail: string }>;
  routineSteps: string[];
}

export const TRADER_PROFILES: readonly TraderProfileSpec[] = [
  {
    id: 'challenge',
    label: 'Prop Challenge Adayı',
    headline: 'Kâr Hedefine Giderken Drawdown Kuralını Koruyan Disiplin',
    description:
      'Challenge aşamasında elenmenin ana nedeni çoğunlukla strateji eksikliği değil, art arda kayıplarda risk artırmak ve günlük kayıp tabanını gözden kaçırmaktır.',
    focusMetrics: [
      { label: 'Challenge Geçme Simülasyonu', detail: 'Kendi R dağılımınla 2000 deterministik bootstrap koşusu' },
      { label: 'Günlük %80 Kayıp Alarmı', detail: 'İhlal gelmeden uyarı kartı ve günlük maks. işlem takibi' },
      { label: 'Tutarlılık Kontrolü', detail: 'En iyi gün kârının toplam kâra oranını otomatik ölçer' },
    ],
    routineSteps: [
      'Günü Başlat sekmesinde AI Koç ile plan ve prop kalan alanını kontrol et.',
      'İşlem sonrası Playbook checklist puanını işaretle ve etiket ekle.',
      'Challenge simülatöründe risk % değişiminin ihlal olasılığına etkisini gör.',
    ],
  },
  {
    id: 'funded',
    label: 'Fonlanmış (Funded) Trader',
    headline: 'Payout Ödemelerini ve Çoklu Hesap ROI Dengesini Yönet',
    description:
      'Birden fazla fonlanmış hesapta kopya/benzer işlemler biriktikçe EOD Trailing veya HWM tabanlarını ayrı ayrı izlemek ve çekilen ödemelerin gerçek ROI katkısını görmek gerekir.',
    focusMetrics: [
      { label: 'Çoklu Hesap ROI & Payout Defteri', detail: 'Challenge maliyetleri vs çekilen toplam payout net dengesi' },
      { label: 'EOD & Trailing HWM Takibi', detail: 'Gün sonu kapanış zirvelerine göre dinamik risk tabanı' },
      { label: 'Hata Maliyeti Filtresi', detail: 'FOMO ve erken çıkış kaynaklı kâr erimesini anında ayırır' },
    ],
    routineSteps: [
      'Üst filtreden hesap bazlı görünümü seçerek Prop Skoru radarını kontrol et.',
      'Haftalık Özet kartında bu hafta vs geçen hafta verimini AI ile yorumla.',
      'Payout aldığın günleri takvim çekmecesinden ve prop defterinden arşivle.',
    ],
  },
  {
    id: 'backtest',
    label: 'Sistematik Backtester',
    headline: 'Replay Verisini Doğrudan Canlı Performansla Kıyasla',
    description:
      'Kendi tarihsel OHLCV mum verinle grafikte aldığın sanal pozisyonları ayrı Backtest defterinde tut; canlı sonuçlarınla aradaki psikolojik uygulama farkını ölç.',
    focusMetrics: [
      { label: 'Backtest vs Canlı Sapma Raporu', detail: 'Teorik sistem beklentisi ile gerçek uygulama arasındaki fark' },
      { label: 'Çoklu Zaman Dilimli Replay', detail: 'M15 + H4 eşzamanlı görünüm ve VWAP / FVG / MSB göstergeleri' },
      { label: 'A+ Playbook Örnek Galerisi', detail: 'En temiz kurulum ekran görüntülerini strateji kartına bağla' },
    ],
    routineSteps: [
      'Chart sekmesinde kendi CSV mum verini yükle ve başlangıç mumu seç.',
      'Sanal Long/Short emirleriyle 20+ backtest örneği toplayıp Prop simülasyonu çalıştır.',
      'Raporlar > Backtest vs Canlı sekmesinde zayıf kaldığın seansı kapat.',
    ],
  },
];

export const DD_MODE_LANDING_DEMOS = {
  static: {
    label: 'Sabit (Static)',
    start: '$100,000',
    peak: '$104,200',
    floor: '$90,000',
    buffer: '$14,200 (%14.2)',
    note: 'Maksimum drawdown sınırı (%10) hesap boyunca başlangıç bakiyesinde sabit kalır.',
  },
  trailing: {
    label: 'Trailing HWM',
    start: '$100,000',
    peak: '$104,200',
    floor: '$93,780',
    buffer: '$10,420 (%10.0)',
    note: 'Gerçekleşen bakiye zirve yaptıkça kayıp tabanı da yukarı taşınır.',
  },
  eod_trailing: {
    label: 'EOD Trailing',
    start: '$100,000',
    peak: '$103,600 (Gün Sonu)',
    floor: '$93,240',
    buffer: '$10,960 (%10.5)',
    note: 'Yalnızca gün sonu kapanış bakiyesi yeni zirveye çıktığında taban güncellenir.',
  },
} as const;

export const LANDING_FAQ_ITEMS: ReadonlyArray<{ q: string; a: string }> = [
  {
    q: `Hangi ${SUPPORTED_PLATFORMS.length} broker ve platform formatı destekleniyor?`,
    a: `${SUPPORTED_PLATFORMS.join(', ')} formatları otomatik sütun tanıma ile içe aktarılabilir. Dışa aktarımda ise formül enjeksiyonuna karşı korumalı CSV ve şema doğrulamalı tam JSON yedeği sunulur.`,
  },
  {
    q: 'AI özellikleri verilerimi otomatik olarak sunucuya gönderir mi?',
    a: 'Hayır. AI Performans Koçu varsayılan olarak kapalıdır ve onay tercihiniz yalnızca bu cihazda (tarayıcınızda) saklanır. Açık onay vermeden hiçbir işlem verisi sunucuya iletilmez. Onay verildiğinde yalnızca talep ettiğiniz analiz modu için metin tabanlı özetler ve temel alanlar (ekran görüntüleri hariç) işlenir.',
  },
  {
    q: 'AI Koç al-sat sinyali veya yatırım tavsiyesi verir mi?',
    a: 'Kesinlikle hayır. AI Koç yalnızca sizin gönderdiğiniz işlem günlüğü, plan ve risk verilerini özetler; kural uyumu ve disiplin noktalarını vurgular. Al-sat sinyali veya fiyat tahmini üretmez ve her sonuç kartında “AI hata yapabilir; yatırım tavsiyesi değildir” uyarısı yer alır.',
  },
  {
    q: '“Kural tabanlı” ve “AI” özellikler arasındaki fark nedir?',
    a: 'Prop Skoru, Risk Koruyucu uyarıları, Challenge geçme simülasyonu, hesaplayıcılar ve Raporlar tamamen cihazınızda deterministik formüllerle çalışır (Kural tabanlı; onay gerektirmez). AI Koç ve görsel tarama ise isteğe bağlı Gemini sunucu çağrısı kullanır (AI; açık cihaz onayı gerektirir).',
  },
  {
    q: 'Hesap açmadan ve çevrimdışı kullanabilir miyim?',
    a: 'Evet. Uygulamayı doğrudan açtığınızda verileriniz LocalStorage ve IndexedDB içinde saklanır; PWA desteği sayesinde çevrimdışı da çalışır. İsterseniz Google hesabınızla giriş yapıp verilerinizi yalnızca kendi UID alanınıza Firebase Firestore üzerinden senkronize edebilirsiniz.',
  },
  {
    q: 'Verilerimi istediğim zaman yedekleyebilir veya taşıyabilir miyim?',
    a: 'Evet. Ayarlar bölümünden şema sürümlü Tam JSON yedeği alabilir, başka bir cihazda “Mevcut Verilerle Birleştir” veya “Üzerine Yaz” seçeneğiyle önizlemeli olarak geri yükleyebilirsiniz.',
  },
];
