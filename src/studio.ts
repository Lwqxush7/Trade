import type { WorkspaceTrade } from './workspace-series.ts';

type Trade = WorkspaceTrade & { strategy?: string; session?: string; notes?: string; rMultiple?: number | string; tags?: unknown };
type View = 'overview' | 'explorer' | 'calendar' | 'compare' | 'review' | 'quality';
type Dimension = 'strategy' | 'session' | 'pair' | 'direction';
interface StudioData {
  trades: Trade[];
  currency: string;
  account: string;
  actions: { add: () => void; importCsv: () => void; open: (id: string) => void };
}
const state = {
  view: 'overview' as View, period: 'all', query: '', result: 'all', sort: 'newest',
  page: 0, dimension: 'strategy' as Dimension, min: 1, monthOffset: 0, day: '',
  privateAmounts: false, dense: false, showLegacy: false, groupSort: 'net'
};
const views: Array<[View,string,string]> = [
  ['overview','Genel bakış','01'], ['explorer','İşlem keşfi','02'],
  ['calendar','Takvim','03'], ['compare','Karşılaştır','04'],
  ['review','Günlük inceleme','05'], ['quality','Veri kontrolü','06']
];
const dims: Array<[Dimension,string]> = [['strategy','Strateji'],['session','Seans'],['pair','Sembol'],['direction','Yön']];
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag); n.className = cls;
  if (text !== undefined) n.textContent = text; return n;
}
function btn(text: string, fn: () => void, cls = 'st-btn'): HTMLButtonElement {
  const b = el('button',cls,text); b.type = 'button'; b.onclick = fn; return b;
}
function signed(t: Trade): number {
  const n = Number(t.pnl); const v = Number.isFinite(n) ? n : 0;
  return t.result === 'Loss' ? -Math.abs(v) : t.result === 'Win' ? Math.abs(v) : t.result === 'BE' ? 0 : v;
}
function dateKey(t: Trade): string { return String(t.datetime || t.date || '').slice(0,10); }
function closed(t: Trade): boolean { return t.result !== 'Open' && t.status !== 'OPEN'; }
function money(v: number, currency: string): string {
  return state.privateAmounts ? '••••' : (v < 0 ? '−' : '') + currency + Math.abs(v).toLocaleString('en-US',{maximumFractionDigits:2,minimumFractionDigits:2});
}
function stats(ts: Trade[]) {
  let net=0, wins=0, losses=0, grossWin=0, grossLoss=0, peak=0, dd=0, run=0;
  for (const t of ts) {
    const v=signed(t); net+=v; run+=v; peak=Math.max(peak,run); dd=Math.max(dd,peak-run);
    if(v>0){wins++;grossWin+=v;} else if(v<0){losses++;grossLoss-=v;}
  }
  return {net,wins,losses,dd,wr:wins+losses ? wins/(wins+losses)*100 : 0,pf:grossLoss ? grossWin/grossLoss : null};
}
function sorted(ts: Trade[]): Trade[] { return [...ts].sort((a,b) => dateKey(a).localeCompare(dateKey(b)) || String(a.datetime||'').localeCompare(String(b.datetime||''))); }
function shiftDate(days: number): string {
  const d=new Date(); d.setDate(d.getDate()-days);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function periodTrades(ts: Trade[], period: string, previous=false): Trade[] {
  if(period==='all') return previous ? [] : ts;
  const n=Number(period); const start=shiftDate(previous ? 2*n-1 : n-1), end=shiftDate(previous ? n : 0);
  return ts.filter(t=>dateKey(t)>=start && dateKey(t)<=end);
}
function download(name: string, body: string, type: string) {
  const url=URL.createObjectURL(new Blob([body],{type})); const a=el('a'); a.href=url; a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function section(title: string, subtitle?: string): HTMLElement {
  const p=el('article','st-card'); const h=el('div','st-card-heading');
  h.append(el('h2','st-h2',title)); if(subtitle) h.append(el('p','st-muted',subtitle)); p.append(h); return p;
}
function select(label: string, options: Array<[string,string]>, value: string, change: (v:string)=>void): HTMLElement {
  const wrap=el('label','st-field'); wrap.append(el('span','st-label',label));
  const input=el('select','st-select'); for(const [v,l] of options){const o=el('option','',l);o.value=v;input.append(o);}
  input.value=value; input.onchange=()=>change(input.value); wrap.append(input); return wrap;
}
function chart(ts: Trade[], currency: string, drawdown=false): HTMLElement {
  const box=el('div','st-chart');
  if(!ts.length){box.append(el('p','st-empty','Bu dönem için kapalı işlem yok.'));return box;}
  let sum=0,peak=0; const values=[0];
  for(const t of sorted(ts)){sum+=signed(t);peak=Math.max(peak,sum);values.push(drawdown ? sum-peak : sum);}
  let lo=0,hi=0;for(const v of values){lo=Math.min(lo,v);hi=Math.max(hi,v);}
  const range=hi-lo || 1; const x=(i:number)=>10+i/(values.length-1)*680;
  const y=(v:number)=>16+(hi-v)/range*150;
  const points=values.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1));
  const color=drawdown ? '#e18b99' : '#73d8be';
  const svg=el('div','st-svg');
  svg.innerHTML='<svg viewBox="0 0 700 185" preserveAspectRatio="none" role="img" aria-label="'+(drawdown?'Düşüş':'Kümülatif sonuç')+' grafiği">'+
    [16,53,91,128,166].map(v=>'<path d="M10 '+v+' H690" stroke="currentColor" stroke-opacity=".12" stroke-dasharray="4 5"/>').join('')+
    '<path d="M'+points.join(' L')+' L690 178 L10 178 Z" fill="'+color+'" opacity=".13"/>'+
    '<path d="M'+points.join(' L')+'" stroke="'+color+'" stroke-width="2.5" vector-effect="non-scaling-stroke" fill="none" stroke-linejoin="round"/>'+
    '<circle cx="690" cy="'+y(values[values.length-1])+'" r="4" fill="'+color+'"/></svg>';
  const tip=el('div','st-chart-tip','Grafikte gezinmek için üzerine gel veya ok tuşlarını kullan.');
  let selected=values.length-1;
  const ordered=sorted(ts);
  const show=(i:number)=>{
    selected=Math.max(0,Math.min(values.length-1,i));
    tip.textContent=(selected ? dateKey(ordered[selected-1]) : 'Başlangıç')+' · '+money(values[selected],currency);
  };
  svg.tabIndex=0; svg.setAttribute('aria-label','Grafik noktalarını ok tuşlarıyla incele');
  svg.onpointermove=e=>{const r=svg.getBoundingClientRect();if(r.width)show(Math.round((e.clientX-r.left)/r.width*(values.length-1)));};
  svg.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();show(selected+(e.key==='ArrowLeft'?-1:1));}};
  tip.setAttribute('aria-live','polite');
  box.append(svg,tip); const foot=el('div','st-chart-foot');
  foot.append(el('span','st-muted',dateKey(sorted(ts)[0])),el('strong','',money(values[values.length-1],currency)),el('span','st-muted',dateKey(sorted(ts).at(-1)!)));
  box.append(foot);return box;
}
function table(ts: Trade[], data: StudioData): HTMLElement {
  const wrap=el('div','st-table-wrap'); const table=el('table','st-table');
  const head=el('thead');const hr=el('tr');
  for(const h of ['Sembol','Tarih','Strateji','Sonuç','Net sonuç',''])hr.append(el('th','',h));
  head.append(hr);table.append(head);const body=el('tbody');
  for(const t of ts){
    const row=el('tr');const vals=[t.pair||'—',dateKey(t)||'—',t.strategy||'—',t.result||'—',money(signed(t),data.currency)];
    vals.forEach((v,i)=>row.append(el('td',i===4?(signed(t)<0?'st-loss':'st-gain'):'',v)));
    const cell=el('td');const b=btn('Aç',()=>{if(t.id)data.actions.open(t.id);},'st-link');b.disabled=!t.id;cell.append(b);row.append(cell);body.append(row);
  }
  table.append(body);wrap.append(table);if(!ts.length)wrap.append(el('p','st-empty','Eşleşen işlem bulunamadı.'));return wrap;
}

export function createStudio(data: StudioData, toggleLegacy: (show:boolean)=>void): HTMLElement {
  const shell=el('section','st-shell');shell.setAttribute('aria-label','Studio çalışma alanı');
  const all=sorted(data.trades.filter(closed));
  const render=()=>{
    shell.replaceChildren();
    const head=el('header','st-header');const intro=el('div');
    intro.append(el('div','st-kicker','PROP JOURNAL / STUDIO'),el('h1','st-title','Çalışma masası'),el('p','st-muted',data.account+' · Günlük ve performans'));
    const actions=el('div','st-actions');
    actions.append(btn('CSV aktar',data.actions.importCsv),btn('+ İşlem ekle',data.actions.add,'st-primary'));
    head.append(intro,actions);shell.append(head);
    const nav=el('nav','st-nav');nav.setAttribute('aria-label','Studio bölümleri');
    for(const [id,label,num] of views){
      const b=btn(num+'  '+label,()=>{state.view=id;state.page=0;render();shell.querySelector<HTMLButtonElement>('[data-st-view='+id+']')?.focus();},'st-tab'+(state.view===id?' active':''));
      b.dataset.stView=id; b.title='Alt + '+Number(num);
      b.setAttribute('aria-current',state.view===id?'page':'false');nav.append(b);
    }
    shell.append(nav);
    const bar=el('div','st-toolbar');
    bar.append(select('Dönem',[['all','Tüm zamanlar'],['7','Son 7 gün'],['30','Son 30 gün'],['90','Son 90 gün']],state.period,v=>{state.period=v;state.page=0;render();}));
    const privacy=btn(state.privateAmounts?'Tutarları göster':'Tutarları gizle',()=>{state.privateAmounts=!state.privateAmounts;render();});
    privacy.setAttribute('aria-pressed',String(state.privateAmounts));bar.append(privacy);
    bar.append(btn(state.showLegacy?'Eski panelleri gizle':'Ek paneller',()=>{state.showLegacy=!state.showLegacy;toggleLegacy(state.showLegacy);render();}));
    shell.append(bar);
    const ts=periodTrades(all,state.period), s=stats(ts);
    const main=el('div','st-main');shell.append(main);
    if(state.view==='overview'){
      const metrics=el('div','st-metrics');
      const prev=stats(periodTrades(all,state.period,true));
      const delta=state.period!=='all' && periodTrades(all,state.period,true).length ? money(s.net-prev.net,data.currency)+' fark' : 'Seçili dönem';
      const items=[['Net sonuç',money(s.net,data.currency),delta],['Kazanma oranı',ts.length?s.wr.toFixed(1)+'%':'—','Başabaş hariç'],['Kapalı işlem',String(ts.length),'Seçili kayıtlar'],['Kâr faktörü',s.pf===null?'—':s.pf.toFixed(2),'Brüt kazanç / kayıp']];
      for(const [l,v,n] of items){const card=el('article','st-metric');card.append(el('div','st-label',l),el('strong','st-value',v),el('span','st-muted',n));metrics.append(card);}
      main.append(metrics);
      const grid=el('div','st-grid');const curve=section('Performans eğrisi','İşlem sırasına göre kümülatif sonuç');
      let dd=false;const chartHost=el('div');const draw=()=>{chartHost.replaceChildren(chart(ts,data.currency,dd));};
      const controls=el('div','st-actions');const eq=btn('Net sonuç',()=>{dd=false;eq.classList.add('active');dr.classList.remove('active');draw();});
      const dr=btn('Düşüş',()=>{dd=true;dr.classList.add('active');eq.classList.remove('active');draw();});eq.classList.add('active');
      controls.append(eq,dr);curve.append(controls,chartHost);draw();
      const dist=section('Sonuç dağılımı','Kapalı işlemlerin dağılım');
      const total=ts.length||1;
      for(const [label,n,cls] of [['Pozitif',s.wins,'positive'],['Negatif',s.losses,'negative'],['Başabaş',ts.length-s.wins-s.losses,'neutral']] as const){
        const row=el('div','st-dist');row.append(el('span','',label),el('strong','',String(n)));
        const track=el('div','st-track');const fill=el('span',cls);fill.style.width=(n/total*100)+'%';track.append(fill);dist.append(row,track);
      }
      dist.append(el('p','st-muted','Maksimum düşüş · '+money(s.dd,data.currency)));grid.append(curve,dist);main.append(grid);
      const recent=section('Son kayıtlar','İşlem detayına doğrudan geç');recent.append(table([...ts].reverse().slice(0,5),data),btn('Tüm işlemleri keşfet',()=>{state.view='explorer';render();}));main.append(recent);
    }
    if(state.view==='explorer'){
      const p=section('İşlem keşfi','Kayıtları ara, sırala ve detaylarını aç.');
      const tools=el('div','st-tools');
      const search=el('input','st-input');search.type='search';search.placeholder='Sembol veya strateji ara';search.value=state.query;search.setAttribute('aria-label','İşlem ara');
      search.oninput=()=>{state.query=search.value;state.page=0;const pos=search.selectionStart;render();const next=shell.querySelector<HTMLInputElement>('input[type=search]');next?.focus();if(pos!==null)next?.setSelectionRange(pos,pos);};
      tools.append(search,select('Sonuç',[['all','Tümü'],['win','Pozitif'],['loss','Negatif'],['flat','Başabaş']],state.result,v=>{state.result=v;state.page=0;render();}),
        select('Sıralama',[['newest','En yeni'],['oldest','En eski'],['best','En yüksek sonuç'],['worst','En düşük sonuç']],state.sort,v=>{state.sort=v;state.page=0;render();}));
      p.append(tools);
      let rows=ts.filter(t=>(String(t.pair||'')+' '+String(t.strategy||'')).toLocaleLowerCase('tr-TR').includes(state.query.toLocaleLowerCase('tr-TR')) &&
        (state.result==='all'||(state.result==='win'?signed(t)>0:state.result==='loss'?signed(t)<0:signed(t)===0)));
      rows=[...rows].sort((a,b)=>state.sort==='best'?signed(b)-signed(a):state.sort==='worst'?signed(a)-signed(b):state.sort==='oldest'?dateKey(a).localeCompare(dateKey(b)):dateKey(b).localeCompare(dateKey(a)));
      p.append(el('p','st-muted',rows.length+' eşleşme'),table(rows.slice(state.page*15,state.page*15+15),data));
      const nav=el('div','st-actions');const back=btn('Önceki',()=>{state.page--;render();});back.disabled=state.page===0;
      const next=btn('Sonraki',()=>{state.page++;render();});next.disabled=(state.page+1)*15>=rows.length;
      nav.append(back,el('span','st-muted','Sayfa '+(state.page+1)),next);p.append(nav);
      p.append(btn('Görünüm özetini indir',()=>download('journal-summary.json',JSON.stringify({count:rows.length,metrics:stats(rows)},null,2),'application/json')));main.append(p);
    }
    if(state.view==='calendar'){
      const d=new Date();d.setDate(1);d.setMonth(d.getMonth()+state.monthOffset);
      const p=section('Günlük takvim','Bir güne seçerek o günün kayıtlarını incele.');
      const nav=el('div','st-actions');nav.append(btn('‹ Önceki ay',()=>{state.monthOffset--;state.day='';render();}),el('strong','',d.toLocaleDateString('tr-TR',{month:'long',year:'numeric'})),btn('Sonraki ay ›',()=>{state.monthOffset++;state.day='';render();}));p.append(nav);
      const grid=el('div','st-calendar');for(const name of ['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'])grid.append(el('span','st-muted',name));
      for(let i=0;i<(d.getDay()+6)%7;i++)grid.append(el('span'));
      const days=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
      for(let i=1;i<=days;i++){
        const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(i).padStart(2,'0');
        const rows=ts.filter(t=>dateKey(t)===key), net=stats(rows).net;
        const b=btn('',()=>{state.day=key;render();},'st-day '+(rows.length?(net>0?'gain':net<0?'loss':'flat'):'')+(state.day===key?' selected':''));
        b.append(el('strong','',String(i)));if(rows.length)b.append(el('small','',money(net,data.currency)));grid.append(b);
      }
      p.append(grid);if(state.day){p.append(el('h3','',state.day),table(ts.filter(t=>dateKey(t)===state.day).reverse(),data));}main.append(p);
    }
    if(state.view==='compare'){
      const p=section('Kırılım karşılaştırması','Grupları aynı dönem ve örneklemle incele.');
      const tools=el('div','st-tools');tools.append(select('Boyut',dims,state.dimension,v=>{state.dimension=v as Dimension;render();}),
        select('En az işlem',[['1','1'],['5','5'],['10','10'],['20','20']],String(state.min),v=>{state.min=Number(v);render();}),
        select('Sıralama',[['net','Net sonuç'],['count','İşlem sayısı'],['wr','Kazanma oranı'],['avg','İşlem başı sonuç']],state.groupSort,v=>{state.groupSort=v;render();}));p.append(tools);
      const groups=new Map<string,Trade[]>();for(const t of ts){const k=String(t[state.dimension]||'Belirtilmedi');groups.set(k,[...(groups.get(k)||[]),t]);}
      const rows=[...groups.entries()].filter(([,v])=>v.length>=state.min).map(([name,v])=>({name,count:v.length,...stats(v),avg:stats(v).net/v.length})).sort((a,b)=>state.groupSort==='count'?b.count-a.count:state.groupSort==='wr'?b.wr-a.wr:state.groupSort==='avg'?b.avg-a.avg:b.net-a.net);
      for(const r of rows){const line=el('div','st-group');line.append(el('strong','',r.name),el('span','st-muted',r.count+' işlem · '+r.wr.toFixed(1)+'% · Ort. '+money(r.avg,data.currency)),el('span',r.net<0?'st-loss':'st-gain',money(r.net,data.currency)));p.append(line);}
      if(!rows.length)p.append(el('p','st-empty','Bu eşikte yeterli kayıt yok.'));
      main.append(p);
    }
    if(state.view==='review'){
      const p=section('Günlük inceleme','Bu sekmede tutulan değerlendirme taslağı.');
      const today=shiftDate(0), key='pj_studio_review_'+today;
      let saved:{checks?:boolean[];note?:string}={};try{saved=JSON.parse(sessionStorage.getItem(key)||'{}');}catch{}
      const checks=[...(saved.checks||[false,false,false])];
      const note=el('textarea','st-note');note.rows=6;note.placeholder='Bugünün gözlemleri ve öğrendiklerim…';note.value=saved.note||'';
      const progress=el('p','st-muted');const save=()=>{progress.textContent=checks.filter(Boolean).length+' / 3 tamamlandı';try{sessionStorage.setItem(key,JSON.stringify({checks,note:note.value}));}catch{progress.textContent+=' · Saklanamadı';}};
      for(const [i,label] of ['Kayıtları kontrol ettim','Plan ile sonucu karşılaştırdım','Günün dersini yazdım'].entries()){
        const row=el('label','st-check');const box=el('input');box.type='checkbox';box.checked=Boolean(checks[i]);box.onchange=()=>{checks[i]=box.checked;save();};row.append(box,document.createTextNode(label));p.append(row);
      }
      note.oninput=save;p.append(note,progress,btn('Markdown notunu indir',()=>download('inceleme-'+today+'.md','# '+today+'\n\n'+note.value,'text/markdown')));save();main.append(p);
    }
    if(state.view==='quality'){
      const p=section('Veri kontrolü','Eksik alanları bul ve ilgili kaydı aç.');
      const checks:Array<[string,(t:Trade)=>boolean]>=[['Tarih eksik',t=>!dateKey(t)],['Sembol eksik',t=>!t.pair],['Strateji eksik',t=>!t.strategy],['Seans eksik',t=>!t.session],['Not eksik',t=>!String(t.notes||'').trim()],['Tarih geçersiz',t=>Boolean(dateKey(t)) && !Number.isFinite(Date.parse(dateKey(t)))],['Sonuç eksik',t=>!t.result],['Yön eksik',t=>!t.direction]];
      for(const [label,test] of checks){
        const missing=ts.filter(test);const row=el('div','st-group');row.append(el('strong','',label),el('span','st-muted',missing.length+' kayıt'));
        row.append(btn('Listele',()=>{const host=el('div');host.append(table(missing,data));row.after(host);}));p.append(row);
      }
      main.append(p);
    }
  };
  shell.addEventListener('keydown',e=>{
    if(!e.altKey || e.ctrlKey || e.metaKey || !/^[1-6]$/.test(e.key)) return;
    e.preventDefault(); const view=views[Number(e.key)-1]; state.view=view[0];state.page=0;render();
    shell.querySelector<HTMLButtonElement>('[data-st-view='+state.view+']')?.focus();
  });
  render();return shell;
}
