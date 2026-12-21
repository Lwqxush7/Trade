import './liquid-cards.ts';
import './liquid-glass.css';
import './studio-layout.css';
import './studio.css';
import { createStudio } from './studio.ts';
import type { WorkspaceTrade } from './workspace-series.ts';

interface Snapshot {
  trades: WorkspaceTrade[];
  currency: string;
  account: string;
  actions: { add: () => void; importCsv: () => void; open: (id: string) => void };
}
let root: HTMLElement | null = null;
let legacyVisible = false;

window.addEventListener('pj:workspace-snapshot', (event: Event) => {
  const data = (event as CustomEvent<Snapshot>).detail;
  const section = document.getElementById('sec-overview');
  const filter = document.getElementById('overviewFilterBar');
  if (!section || !filter) return;
  if (!root?.isConnected) {
    root = document.createElement('div');
    root.className = 'studio-host';
    filter.insertAdjacentElement('afterend', root);
  }
  const toggle = (show: boolean) => {
    legacyVisible = show;
    section.classList.toggle('studio-focus', !show);
    window.dispatchEvent(new Event('resize'));
  };
  section.classList.add('pw-enhanced');
  section.classList.toggle('studio-focus', !legacyVisible);
  root.replaceChildren(createStudio(data, toggle));
});
