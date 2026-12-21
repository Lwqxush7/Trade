export interface ShortcutEntry {
  keys: string[];
  description: string;
  scope: 'Genel' | 'İşlem Detayı' | 'Chart & Replay';
}

export const APP_KEYBOARD_SHORTCUTS: readonly ShortcutEntry[] = [
  { keys: ['Ctrl / ⌘', 'K'], description: 'Komut paleti ve hızlı arama penceresini aç / kapat', scope: 'Genel' },
  { keys: ['?'], description: 'Klavye kısayolları penceresini aç', scope: 'Genel' },
  { keys: ['Esc'], description: 'Açık pencereyi, çekmeceyi veya aktif çizim aracını kapat', scope: 'Genel' },
  { keys: ['←', '→'], description: 'İşlem detayı penceresinde önceki / sonraki işleme geç', scope: 'İşlem Detayı' },
  { keys: ['Space'], description: 'Replay oynatımını başlat / duraklat', scope: 'Chart & Replay' },
  { keys: ['←', '→'], description: 'Replay sırasında mumları geri / ileri sar (çizim seçili değilken)', scope: 'Chart & Replay' },
  { keys: ['1', '–', '4'], description: 'Replay oynatma hızını değiştir (1x, 2x, 5x, 10x)', scope: 'Chart & Replay' },
  { keys: ['Ctrl / ⌘', 'Z / Y'], description: 'Grafik çizimlerini geri al / yinele', scope: 'Chart & Replay' },
  { keys: ['Del'], description: 'Seçili grafik çizimini sil', scope: 'Chart & Replay' },
] as const;

let shortcutsBackdropEl: HTMLElement | null = null;
let previousFocusEl: HTMLElement | null = null;

function closeShortcutsModal(): void {
  if (!shortcutsBackdropEl) return;
  shortcutsBackdropEl.classList.remove('active');
  shortcutsBackdropEl.setAttribute('aria-hidden', 'true');
  if (previousFocusEl && typeof previousFocusEl.focus === 'function') {
    previousFocusEl.focus();
  }
  previousFocusEl = null;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function openShortcutsModal(): void {
  if (typeof document === 'undefined') return;
  previousFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  if (!shortcutsBackdropEl) {
    const bd = document.createElement('div');
    bd.id = 'pjShortcutsModalBackdrop';
    bd.className = 'modal-backdrop';
    bd.setAttribute('aria-hidden', 'true');

    const dialog = document.createElement('div');
    dialog.className = 'glass-surface modal-content-panel pj-shortcuts-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'pjShortcutsTitle');
    dialog.style.maxWidth = '560px';

    const head = document.createElement('div');
    head.className = 'modal-header';
    const title = document.createElement('h3');
    title.id = 'pjShortcutsTitle';
    title.style.cssText = 'font-size:1.12rem;font-weight:800;margin:0;';
    title.textContent = 'Klavye Kısayolları';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'pjShortcutsCloseBtn';
    closeBtn.className = 'modal-close-btn';
    closeBtn.setAttribute('aria-label', 'Kapat');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', closeShortcutsModal);
    head.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'pj-shortcuts-body';

    const groups: Array<ShortcutEntry['scope']> = ['Genel', 'İşlem Detayı', 'Chart & Replay'];
    for (const grp of groups) {
      const grpItems = APP_KEYBOARD_SHORTCUTS.filter((s) => s.scope === grp);
      if (grpItems.length === 0) continue;

      const sec = document.createElement('div');
      sec.className = 'pj-shortcuts-group';
      const secTitle = document.createElement('div');
      secTitle.className = 'pj-shortcuts-group-title';
      secTitle.textContent = grp;
      sec.appendChild(secTitle);

      for (const item of grpItems) {
        const row = document.createElement('div');
        row.className = 'pj-shortcuts-row';
        const desc = document.createElement('span');
        desc.textContent = item.description;
        const keysWrap = document.createElement('span');
        keysWrap.className = 'pj-shortcuts-keys';
        item.keys.forEach((k) => {
          if (k === '–') {
            const sep = document.createElement('span');
            sep.textContent = '–';
            keysWrap.appendChild(sep);
          } else {
            const kbd = document.createElement('kbd');
            kbd.className = 'pj-kbd';
            kbd.textContent = k;
            keysWrap.appendChild(kbd);
          }
        });
        row.append(desc, keysWrap);
        sec.appendChild(row);
      }
      body.appendChild(sec);
    }

    dialog.append(head, body);
    bd.appendChild(dialog);
    document.body.appendChild(bd);

    bd.addEventListener('click', (e) => {
      if (e.target === bd) closeShortcutsModal();
    });

    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeShortcutsModal();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = getFocusableElements(dialog);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    shortcutsBackdropEl = bd;
  }

  shortcutsBackdropEl.classList.add('active');
  shortcutsBackdropEl.setAttribute('aria-hidden', 'false');
  const focusBtn = document.getElementById('pjShortcutsCloseBtn');
  setTimeout(() => focusBtn?.focus(), 15);
}

export function initKeyboardShortcutsModalTrigger(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
    const ae = document.activeElement as HTMLElement | null;
    const isTyping = Boolean(
      ae &&
        (ae.tagName === 'INPUT' ||
          ae.tagName === 'TEXTAREA' ||
          ae.tagName === 'SELECT' ||
          ae.isContentEditable)
    );
    if (isTyping) return;
    e.preventDefault();
    if (shortcutsBackdropEl?.classList.contains('active')) {
      closeShortcutsModal();
    } else {
      openShortcutsModal();
    }
  });
}
