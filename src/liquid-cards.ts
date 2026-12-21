import './liquid-cards.css';

const selector = [
  '.lp-spotlight-card', '.lp-bento-card', '.lp-workflow-card',
  '#sec-overview .glass-surface', '#sec-overview .pw-panel',
  '.app-section .stat-card', '.app-section .chart-container-card',
  '.app-section .glass-surface'
].join(',');

function decorate(el: Element): void {
  if (!(el instanceof HTMLElement) || el.classList.contains('pj-liquid-card')) return;
  el.classList.add('pj-liquid-card');
  const film = document.createElement('span');
  film.className = 'pj-liquid-film';
  film.setAttribute('aria-hidden', 'true');
  el.appendChild(film);
}

function scan(root: ParentNode): void {
  const stage = root instanceof Element && root.matches('.lp-hero-stage') ? root : root.querySelector('.lp-hero-stage');
  if (stage && !stage.querySelector('.pj-water-orb')) {
    const orb = document.createElement('div');
    orb.className = 'pj-water-orb';
    orb.setAttribute('aria-hidden', 'true');
    orb.innerHTML = '<span class="pj-orb-core"></span><span class="pj-orb-rim"></span>';
    stage.appendChild(orb);
  }
  if (root instanceof Element && root.matches(selector)) decorate(root);
  root.querySelectorAll(selector).forEach(decorate);
}

function start(): void {
  scan(document);

  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof Element && !node.classList.contains('pj-liquid-film')) scan(node);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const motion = window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)');
  let active: HTMLElement | null = null;
  let frame = 0;
  let point = { x: 0, y: 0 };
  const reset = () => {
    if (!active) return;
    active.classList.remove('pj-liquid-hover');
    active.style.removeProperty('--lx'); active.style.removeProperty('--ly');
    active.style.removeProperty('--rx'); active.style.removeProperty('--ry');
    active = null;
  };
  document.addEventListener('pointermove', e => {
    if (!motion.matches || !(e.target instanceof Element)) return;
    const card = e.target.closest<HTMLElement>('.pj-liquid-card');
    if (card !== active) { reset(); active = card; }
    if (!card) return;
    point = { x: e.clientX, y: e.clientY };
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!active || !active.isConnected) return;
      const r = active.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = Math.max(0, Math.min(1, (point.x - r.left) / r.width));
      const y = Math.max(0, Math.min(1, (point.y - r.top) / r.height));
      active.style.setProperty('--lx', (x * 100) + '%');
      active.style.setProperty('--ly', (y * 100) + '%');
      active.style.setProperty('--rx', ((.5 - y) * 3).toFixed(2) + 'deg');
      active.style.setProperty('--ry', ((x - .5) * 3).toFixed(2) + 'deg');
      active.classList.add('pj-liquid-hover');
    });
  }, { passive: true });
  document.addEventListener('pointerout', e => {
    if (active && (!(e.relatedTarget instanceof Node) || !active.contains(e.relatedTarget))) reset();
  }, { passive: true });
  window.addEventListener('blur', reset);
  motion.addEventListener('change', reset);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
