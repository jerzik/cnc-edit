/* CNC Edit – NC funkce, makra, transformace, porovnání souborů, DNC přenos, rozšíření backplotu.
   Vrstva nad KlarView (editor CodeMirror 6 + parser Heidenhain Klartext). */
(function(){
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const K=()=>window.__kvCmd||{};
const ed=()=>{ const c=document.querySelector('#editor .cm-content'); return c&&c.cmTile&&c.cmTile.view; };
const toast=(m,bad)=>{ const t=K()._toast; t? t(m,bad) : alert(m); };
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const LS={ get(k,d){ try{ const v=localStorage.getItem('klarview.'+k); return v==null?d:JSON.parse(v); }catch(e){ return d; } }, set(k,v){ try{ localStorage.setItem('klarview.'+k,JSON.stringify(v)); }catch(e){} } };
const ic=d=>`<svg viewBox="0 0 24 24">${d}</svg>`;
const deaccent=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'');

/* ================================================================ editor */
function text(){ return ed().state.doc.toString(); }
function lines(){ return text().split('\n'); }
function docName(){ return (($('#doc-name')||{}).textContent||'PROGRAM.H').replace(/\s*\*$/,'').trim()||'PROGRAM.H'; }
/** rozsah vybraných řádků (0-based, včetně) nebo null */
function selLines(){
  const v=ed(), s=v.state.selection.main; if(s.empty) return null;
  const a=v.state.doc.lineAt(s.from).number-1; let b=v.state.doc.lineAt(s.to).number-1;
  if(b>a && v.state.doc.line(b+1).from===s.to) b--; return [a,b];
}
function curLine(){ const v=ed(); return v.state.doc.lineAt(v.state.selection.main.head).number-1; }
/** nahradí řádky dokumentu; mění jen rozdílný úsek, aby zůstal kurzor a jeden krok Zpět */
function applyLines(nl, msg, ev){
  const v=ed(), ol=v.state.doc.toString().split('\n');
  let a=0; while(a<ol.length&&a<nl.length&&ol[a]===nl[a]) a++;
  if(a===ol.length&&a===nl.length){ if(msg) toast('Beze změny'); return false; }
  let b=0; while(b<ol.length-a&&b<nl.length-a&&ol[ol.length-1-b]===nl[nl.length-1-b]) b++;
  const doc=v.state.doc, from= a<ol.length? doc.line(a+1).from : doc.length;
  const oEnd=ol.length-b, to= oEnd>a? doc.line(oEnd).to : from;
  let ins=nl.slice(a,nl.length-b).join('\n');
  if(oEnd===a && nl.length-b>a){ if(a<ol.length) ins+='\n'; else ins='\n'+ins; }
  else if(oEnd>a && nl.length-b===a){ // smazání celých řádků i s koncem řádku
    if(oEnd<ol.length) return v.dispatch({changes:{from, to:doc.line(oEnd+1).from, insert:''}, userEvent:ev||'input.edit'}), msg&&toast(msg), true;
    if(a>0) return v.dispatch({changes:{from:doc.line(a).to, to, insert:''}, userEvent:ev||'input.edit'}), msg&&toast(msg), true;
  }
  v.dispatch({changes:{from,to,insert:ins}, userEvent:ev||'input.edit'}); if(msg) toast(msg); return true;
}
function gotoLine(i, sel){
  const v=ed(), d=v.state.doc; i=Math.max(0,Math.min(d.lines-1,i)); const L=d.line(i+1);
  v.dispatch({selection: sel? {anchor:d.line(Math.max(1,Math.min(d.lines,sel[0]+1))).from, head:d.line(Math.max(1,Math.min(d.lines,sel[1]+1))).to} : {anchor:L.from}, scrollIntoView:true}); v.focus();
}
function insertAtCursor(t){ const v=ed(), s=v.state.selection.main; v.dispatch({changes:{from:s.from,to:s.to,insert:t}, selection:{anchor:s.from+t.length}, scrollIntoView:true}); v.focus(); }
function renumber(){ const r=K().renum; if(r) r(); }
const isHH=()=>/BEGIN\s+PGM/i.test(text().slice(0,4000)) || /^\s*\d+\s+(L|CC|C|CR|CT|TOOL|CYCL|BLK)\b/m.test(text().slice(0,20000));
/** rozdělí řádek Heidenhain: {skip,num,code,comment} */
function splitHH(l){
  const m=/^(\s*)(\/?)(\s*)(\d+)(\s+)(.*)$/.exec(l); let pre='', body=l, num=null, skip='';
  if(m){ pre=m[1]+m[2]+m[3]+m[4]+m[5]; body=m[6]; num=+m[4]; skip=m[2]; }
  let ci=-1, q=false; for(let i=0;i<body.length;i++){ const c=body[i]; if(c==='"') q=!q; else if(c===';'&&!q){ ci=i; break; } }
  const code= ci<0? body : body.slice(0,ci), comment= ci<0? '' : body.slice(ci);
  return {pre, num, skip, code, comment};
}

/* ================================================================ dialog */
let dlgSeq=0;
function dialog(title, html, buttons, opts){
  opts=opts||{}; const d=document.createElement('dialog'); d.className='dlg ce-dlg'+(opts.small?' small':'')+(opts.wide?' ce-wide':''); d.id='ce-dlg-'+(++dlgSeq);
  d.innerHTML=`<form method="dialog"><h2>${esc(title)}</h2>${html}<div class="dlg-foot"><span class="muted ce-sum"></span></div></form>`;
  const foot=d.querySelector('.dlg-foot');
  (buttons||[]).forEach(b=>{ const e=document.createElement('button'); e.type=b.close?'submit':'button'; if(b.close) e.value='cancel'; e.textContent=b.label; if(b.primary) e.className='primary'; if(b.fn) e.addEventListener('click',ev=>{ ev.preventDefault(); const r=b.fn(d,ev); if(r!==false&&b.closeAfter) close(); }); foot.appendChild(e); });
  if(!buttons||!buttons.some(b=>b.close)){ const c=document.createElement('button'); c.value='cancel'; c.textContent='Zavřít'; foot.appendChild(c); }
  document.body.appendChild(d);
  function close(){ try{ d.close(); }catch(e){} }
  d.addEventListener('close',()=>{ setTimeout(()=>d.remove(),0); if(opts.onClose) opts.onClose(d); const v=ed(); if(v&&!opts.noFocus) v.focus(); });
  d.q=s=>d.querySelector(s); d.sum=t=>{ d.querySelector('.ce-sum').textContent=t; }; d.closeDlg=close;
  d.showModal(); const f=d.querySelector('input:not([type=checkbox]):not([type=radio]),select,textarea'); if(f&&!opts.noAutofocus) f.focus();
  return d;
}
const num=(d,s)=>{ const v=d.q(s).value.trim().replace(',','.'); return v===''? NaN : +v; };
const scopeHtml=(name,def)=>`<div class="scope" role="radiogroup" aria-label="Rozsah"><span>Rozsah:</span>
  <label><input type="radio" name="${name}" value="all"${def!=='sel'?' checked':''}> celý program</label>
  <label><input type="radio" name="${name}" value="sel"${def==='sel'?' checked':''}> jen výběr</label></div>`;
function scopeRange(d,name){
  const v=(d.q(`input[name="${name}"]:checked`)||{}).value; const L=lines().length;
  if(v==='sel'){ const r=selLines(); if(!r){ toast('Není nic vybráno – použije se celý program'); return [0,L-1]; } return r; }
  return [0,L-1];
}

/* ================================================================ čísla */
function decOf(s){ const i=s.indexOf('.'); return i<0?0:s.length-i-1; }
function fmtNum(v, o){ // o: {dec, keep, orig, trim, sign}
  let dec= o.keep&&o.orig!=null? decOf(o.orig.replace(/^[+-]/,'')) : (isFinite(o.dec)?o.dec:3);
  let s=(Math.round(v*Math.pow(10,dec))/Math.pow(10,dec)).toFixed(dec);
  if(o.trim!==false && s.indexOf('.')>=0 && !(o.keep&&o.orig!=null)) s=s.replace(/0+$/,'').replace(/\.$/,'');
  if(/^-0(\.0*)?$/.test(s)) s=s.slice(1);
  const neg=s[0]==='-'; if(neg) s=s.slice(1);
  if(o.lead===false) s=s.replace(/^0\./,'.');
  const sign= neg? '-' : (o.sign? '+' : '');
  return sign+s;
}
const hasSign=s=>/^[+-]/.test(s);

/* ================================================================ ribbon */
const ICON={
  copy:'<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  cut:'<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8 16 18 3M16 16 6 3"/>',
  paste:'<path d="M9 4h6v3H9z"/><path d="M15 5.5h3v15H6v-15h3"/><path d="M9 12h6M9 16h4"/>',
  selall:'<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3 2"/><path d="M8 9h8M8 12h8M8 15h5"/>',
  range:'<path d="M4 6h10M4 10h10M4 14h10M4 18h10"/><path d="M18 5v14M16 7l2-2 2 2M16 17l2 2 2-2"/>',
  print:'<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 14h10v6H7z"/>',
  fileins:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M12 11v6M9 14h6"/>',
  fileapp:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 17h6M12 14l3 3-3 3"/>',
  skip:'<path d="M15 4 9 20"/><path d="M4 12h3M17 12h3"/>',
  unskip:'<path d="M15 4 9 20"/><path d="M5 5l14 14"/>',
  blank:'<path d="M4 6h16M4 18h16"/><path d="M9 12h6" stroke-dasharray="2 2"/><path d="M18 10l-2 2 2 2"/>',
  nocomm:'<path d="M5 5h14v10H9l-4 4z"/><path d="M9 8l6 4M15 8l-6 4"/>',
  instext:'<path d="M5 6h14M12 6v13"/><path d="M17 14h4M19 12v4"/>',
  deltext:'<path d="M5 6h14M12 6v13"/><path d="M17 14h4"/>',
  upper:'<path d="M3 18 7 6l4 12M4.5 14h5"/><path d="M14 18V6h4a3 3 0 0 1 0 6h-4 5a3 3 0 0 1 0 6z"/>',
  lower:'<path d="M9 18v-7.5a2.5 2.5 0 0 0-5 0M9 14H6a2 2 0 0 0 0 4h3"/><path d="M13 5v13M13 13a3 3 0 1 1 6 0v1a3 3 0 1 1-6 0"/>',
  feed:'<path d="M3 17a9 9 0 0 1 18 0"/><path d="M12 17l4-6"/><circle cx="12" cy="17" r="1.3" fill="currentColor"/>',
  spindle:'<circle cx="12" cy="12" r="8"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/><path d="M12 12l3-3"/>',
  math:'<path d="M5 7h5M7.5 4.5v5M14 7h5M5 17l4-4M5 13l4 4M14 15h5M14 18h5"/>',
  rotate:'<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/><path d="M9 14l3-5 3 5z"/>',
  mirror:'<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7 4 17h5zM15 7l5 10h-5z"/>',
  shift:'<path d="M4 15l4-5 4 5z"/><path d="M12 9l4-5 4 5z" stroke-dasharray="2 1.5"/><path d="M9 12h6l-2-2M15 12l-2 2"/>',
  iso:'<path d="M4 6h7v12H4z"/><path d="M14 9h6M14 13h6M14 17h4"/><path d="M11 12h3l-1.5-1.5M14 12l-1.5 1.5"/>',
  calc:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8v3H8zM8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01M16 17.5h.01" stroke-width="2.2"/>',
  stats:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  toollist:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 5v2M4 11v2M4 17v2" stroke-width="2.5"/>',
  macro:'<path d="M4 5h16v14H4z"/><path d="M8 9l-2 3 2 3M16 9l2 3-2 3M13 8l-2 8"/>',
  macroins:'<path d="M4 5h16v14H4z"/><path d="M8 12h8M12 8v8"/>',
  macronew:'<path d="M4 5h11M4 9h11M4 13h7"/><path d="M14 13h6v6h-6zM17 15v2M16 16h2"/>',
  macrofind:'<path d="M4 5h16M4 9h8"/><circle cx="15" cy="15" r="3.5"/><path d="m18 18 3 3"/>',
  macroset:'<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  zoomin:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M8 10.5h5M10.5 8v5"/>',
  zoomout:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M8 10.5h5"/>',
  vleft:'<path d="M12 3 4 7.5v9L12 21V12z" fill="currentColor" fill-opacity=".25"/><path d="M12 3l8 4.5v9L12 21 4 16.5v-9z"/>',
  vback:'<path d="M12 3l8 4.5L12 12 4 7.5z" fill="currentColor" fill-opacity=".25"/><path d="M12 3l8 4.5v9L12 21 4 16.5v-9z"/>',
  vbottom:'<path d="M12 12l8 4.5L12 21l-8-4.5z" fill="currentColor" fill-opacity=".25"/><path d="M12 3l8 4.5v9L12 21 4 16.5v-9z"/>',
  measure:'<path d="M3 17 17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  bbox:'<path d="M4 4h16v16H4z" stroke-dasharray="3 2"/><path d="M8 15l4-6 4 6z"/>',
  simctl:'<rect x="3" y="14" width="18" height="6" rx="1"/><path d="M8 17h8M3 5h18M3 9h12"/>',
  full:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  dxf:'<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 17l3-6 3 6"/>',
  nmove:'<path d="M5 12h12M13 8l4 4-4 4"/><path d="M20 6v12"/>',
  ncut:'<path d="M4 12h10M10 8l4 4-4 4" /><path d="M16 6l4 6-4 6" stroke-dasharray="2 1.5"/>',
  nz:'<path d="M12 4v13M8 13l4 4 4-4"/><path d="M5 20h14"/>',
  ntool:'<path d="M9 3h6v6H9zM10 9h4v7l-2 3-2-3z"/><path d="M17 12h4M19 10l2 2-2 2"/>',
  toolvis:'<path d="M9 3h6v6H9zM10 9h4v7l-2 3-2-3z"/>',
  toolglass:'<path d="M9 3h6v6H9zM10 9h4v7l-2 3-2-3z" stroke-dasharray="2 1.6"/>',
  stockset:'<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/><path d="M17 17.5h4M19 15.5v4"/>',
  regen:'<path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  cmpfile:'<path d="M3 4h7v16H3zM14 4h7v16h-7z"/><path d="M5 8h3M5 11h3M16 8h3M16 11h2" /><path d="M16 14h3" stroke="#e5484d"/>',
  cmporig:'<path d="M3 4h7v16H3zM14 4h7v16h-7z"/><path d="M17.5 9v4l2 1"/>',
  next:'<path d="M12 5v14M6 13l6 6 6-6"/>', prev:'<path d="M12 19V5M6 11l6-6 6 6"/>',
  first:'<path d="M12 19V7M6 13l6-6 6 6M5 4h14"/>', last:'<path d="M12 5v12M6 11l6 6 6-6M5 20h14"/>',
  syncl:'<path d="M20 12H5M10 7l-5 5 5 5"/>', syncr:'<path d="M4 12h15M14 7l5 5-5 5"/>',
  close:'<path d="M6 6l12 12M18 6 6 18"/>',
  send:'<path d="M4 12h12M12 8l4 4-4 4"/><rect x="17" y="5" width="4" height="14" rx="1"/>',
  recv:'<path d="M20 12H8M12 8l-4 4 4 4"/><rect x="3" y="5" width="4" height="14" rx="1"/>',
  port:'<path d="M5 8h14l-2 8H7z"/><path d="M9 11h.01M12 11h.01M15 11h.01M10 14h.01M14 14h.01" stroke-width="2.4"/>',
  stop:'<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  keys:'<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M8 14h8" stroke-width="2"/>',
  hmm:'<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>'
};
function mkBtn(b){
  const e=document.createElement('button'); e.type='button'; if(b.cmd) e.dataset.cmd=b.cmd; if(b.id) e.id=b.id; e.title=b.title||b.label; e.innerHTML=ic(ICON[b.icon]||ICON.hmm)+(b.label?`<span>${esc(b.label)}</span>`:''); if(b.cls) e.className=b.cls; return e;
}
function group(caption, items){
  const g=document.createElement('div'); g.className='rgroup'; const bt=document.createElement('div'); bt.className='rbtns'; g.appendChild(bt);
  for(const it of items){
    if(Array.isArray(it)){ const col=document.createElement('div'); col.className='ce-col'; it.forEach(b=>col.appendChild(mkBtn(b))); bt.appendChild(col); }
    else bt.appendChild(mkBtn(it));
  }
  const c=document.createElement('div'); c.className='rcap'; c.textContent=caption; g.appendChild(c); return g;
}
function panel(name){ return $(`.rpanel[data-panel="${name}"]`); }
function addTab(name,label,beforeSel){
  const t=document.createElement('button'); t.className='tab'; t.dataset.tab=name; t.setAttribute('role','tab'); t.textContent=label;
  const sp=$('#tabs .spacer'); $('#tabs').insertBefore(t,sp); t.addEventListener('click',()=>K()._tab&&K()._tab(name,true));
  const p=document.createElement('div'); p.className='rpanel'; p.dataset.panel=name; $('#panels').appendChild(p); return p;
}
function reg(cmds){ Object.assign(K(), cmds); }

/* ================================================================ Editor – soubor, editace, rozsah */
function doPrint(){
  const r=selLines(), L=lines(), part= r? L.slice(r[0],r[1]+1) : L, from= r? r[0]:0;
  const w=String(from+part.length).length;
  const html=`<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName())}</title><style>body{font:10pt/1.3 "Courier New",monospace;margin:12mm}h1{font:bold 11pt sans-serif;margin:0 0 6mm;border-bottom:1px solid #000;padding-bottom:2mm}pre{margin:0;white-space:pre-wrap}.n{color:#777}</style></head><body><h1>${esc(docName())} – ${new Date().toLocaleString('cs-CZ')}${r?' (výběr '+(r[0]+1)+'–'+(r[1]+1)+')':''}</h1><pre>${part.map((l,i)=>`<span class="n">${String(from+i+1).padStart(w)}</span>  ${esc(l)}`).join('\n')}</pre></body></html>`;
  const f=document.createElement('iframe'); f.style.cssText='position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
  setTimeout(()=>{ try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){ toast('Tisk se nepodařil',true); } setTimeout(()=>f.remove(),1500); },150);
}
function decode(buf){
  let b=new Uint8Array(buf); if(b[0]===0xef&&b[1]===0xbb&&b[2]===0xbf) b=b.subarray(3);
  try{ return new TextDecoder('utf-8',{fatal:true}).decode(b); }catch(e){ try{ return new TextDecoder('windows-1250').decode(b); }catch(e2){ return new TextDecoder('latin1').decode(b); } }
}
function pickFile(accept){ return new Promise(res=>{ const i=document.createElement('input'); i.type='file'; if(accept) i.accept=accept; i.onchange=async()=>{ const f=i.files[0]; if(!f) return res(null); res({name:f.name, text:decode(await f.arrayBuffer())}); }; i.click(); }); }
async function insertFile(append){
  const f=await pickFile(); if(!f) return; const t=f.text.replace(/\r\n?/g,'\n').replace(/\n$/,'');
  const v=ed(), d=v.state.doc;
  if(append){ const sep=d.length&&!d.toString().endsWith('\n')?'\n':''; v.dispatch({changes:{from:d.length,insert:sep+t}, scrollIntoView:true}); }
  else { const L=d.lineAt(v.state.selection.main.head); v.dispatch({changes:{from:L.from,insert:t+'\n'}, scrollIntoView:true}); }
  toast((append?'Připojeno: ':'Vloženo: ')+f.name+' ('+t.split('\n').length+' ř.)');
  if(isHH()) askRenumber();
}
function askRenumber(){ setTimeout(()=>{ if(confirm('Přečíslovat bloky programu?')) renumber(); },50); }
async function clip(op){
  const v=ed(), s=v.state.selection.main;
  if(op==='all'){ v.dispatch({selection:{anchor:0,head:v.state.doc.length}}); v.focus(); return; }
  if(op==='paste'){ try{ const t=await navigator.clipboard.readText(); insertAtCursor(t.replace(/\r\n?/g,'\n')); }catch(e){ toast('Vložení ze schránky prohlížeč nepovolil – použij Ctrl+V',true); } return; }
  if(s.empty){ toast('Není nic vybráno'); return; }
  const t=v.state.sliceDoc(s.from,s.to); try{ await navigator.clipboard.writeText(t); }catch(e){ toast('Schránka není dostupná – použij Ctrl+C',true); return; }
  if(op==='cut') v.dispatch({changes:{from:s.from,to:s.to,insert:''}}); v.focus();
}
/** najde řádek podle zápisu: "120" = řádek, "N45" = číslo bloku */
function findRef(s,L){
  s=String(s).trim(); if(!s) return -1; const m=/^N\s*(\d+)$/i.exec(s);
  if(m){ const n=+m[1]; for(let i=0;i<L.length;i++){ const h=splitHH(L[i]); if(h.num===n) return i; const g=/^\s*N(\d+)/i.exec(L[i]); if(g&&+g[1]===n) return i; } return -1; }
  const n=parseInt(s,10); return isFinite(n)? Math.max(0,Math.min(L.length-1,n-1)) : -1;
}
function dlgRange(){
  const L=lines(), r=selLines()||[curLine(),curLine()];
  const d=dialog('Označit / smazat rozsah',`<p class="muted">Zadej číslo řádku (např. 120) nebo číslo bloku s N (např. N45).</p>
   <div class="grid2"><label>Od<input id="rg-a" value="${r[0]+1}" autocomplete="off"></label><label>Do<input id="rg-b" value="${r[1]+1}" autocomplete="off"></label></div>
   <div class="opts"><label><input type="checkbox" id="rg-tool"> od aktuálního TOOL CALL po další výměnu nástroje</label><label><input type="checkbox" id="rg-ren" checked> po smazání přečíslovat bloky</label></div>`,
   [{label:'Označit',primary:true,fn:()=>{ const x=rng(); if(x){ gotoLine(x[0],x); d.closeDlg(); } }},
    {label:'Smazat',fn:()=>{ const x=rng(); if(!x) return; const nl=lines(); nl.splice(x[0],x[1]-x[0]+1); applyLines(nl,'Smazáno '+(x[1]-x[0]+1)+' řádků'); d.closeDlg(); if(d.q('#rg-ren').checked&&isHH()) renumber(); }}]);
  function rng(){
    const L=lines(); let a,b;
    if(d.q('#rg-tool').checked){ const c=curLine(); a=c; while(a>0&&!/TOOL\s+CALL/i.test(L[a])) a--; b=a+1; while(b<L.length&&!/TOOL\s+CALL/i.test(L[b])&&!/END\s+PGM/i.test(L[b])) b++; b--; }
    else { a=findRef(d.q('#rg-a').value,L); b=findRef(d.q('#rg-b').value,L); }
    if(a<0||b<0){ d.sum('Řádek nebo blok nenalezen'); return null; } if(b<a){ const t=a; a=b; b=t; } return [a,b];
  }
}

/* ================================================================ NC funkce – vložit / vyjmout */
function forRange(r, fn){ const L=lines(); for(let i=r[0];i<=r[1];i++){ const x=fn(L[i],i); if(x!==undefined) L[i]=x; } return L; }
function addSkip(){
  const r=selLines()||[curLine(),curLine()];
  applyLines(forRange(r,l=>{ if(!l.trim()||/^\s*\//.test(l)||/BEGIN\s+PGM|END\s+PGM/i.test(l)) return; return l.replace(/^(\s*)/,'$1/'); }),'Přeskočení bloků vloženo');
}
function delSkip(){
  const r=selLines()||[0,lines().length-1];
  applyLines(forRange(r,l=>l.replace(/^(\s*)\/\s?/,'$1')),'Znaky přeskočení odstraněny');
}
function delBlank(){
  const L=lines(), r=selLines()||[0,L.length-1]; const nl=L.filter((l,i)=>i<r[0]||i>r[1]||l.trim()!=='');
  const n=L.length-nl.length; if(!n){ toast('Žádné prázdné řádky'); return; } applyLines(nl,'Odstraněno prázdných řádků: '+n);
}
function delComments(){
  const L=lines(), r=selLines()||[0,L.length-1]; let cnt=0, del=0; const out=[];
  L.forEach((l,i)=>{
    if(i<r[0]||i>r[1]){ out.push(l); return; }
    const h=splitHH(l), code=h.code.trim();
    if(/^\*/.test(code) || (code===''&&h.comment)){ if(h.num!=null||code===''){ del++; cnt++; return; } }
    if(h.comment){ const tilde=/~\s*$/.test(h.comment); cnt++; out.push((h.pre+h.code).replace(/\s+$/,'')+(tilde?' ~':'')); return; }
    const m=/^(.*?)\s*\([^()]*\)\s*$/.exec(l); if(m&&!isHH()){ cnt++; out.push(m[1]); return; }
    out.push(l);
  });
  if(!cnt){ toast('Žádné komentáře'); return; }
  applyLines(out,'Odstraněno komentářů: '+cnt+(del?' (smazáno řádků: '+del+')':'')); if(del&&isHH()) renumber();
}
function dlgText(remove){
  const d=dialog(remove?'Vymazat text':'Vložit text', `
    <div class="grid2"><label>Text<input id="tx-t" autocomplete="off" spellcheck="false" placeholder="${remove?'např. M8':'např. M8'}"></label>
    ${remove?'':`<label>Kam<select id="tx-pos"><option value="end">na konec řádku (před komentář)</option><option value="eol">úplně na konec řádku</option><option value="start">na začátek (za číslo bloku)</option></select></label>`}
    <label>Jen řádky obsahující<input id="tx-f" autocomplete="off" spellcheck="false" placeholder="prázdné = všechny, např. TOOL CALL"></label></div>
    <div class="opts"><label><input type="checkbox" id="tx-case"> rozlišovat velikost písmen</label><label><input type="checkbox" id="tx-word"${remove?' checked':''}> jen celé slovo</label></div>
    ${scopeHtml('tx-sc', selLines()?'sel':'all')}`,
    [{label: remove?'Vymazat':'Vložit', primary:true, fn:()=>{
      const t=d.q('#tx-t').value; if(!t.trim()){ d.sum('Zadej text'); return; }
      const f=d.q('#tx-f').value, cs=d.q('#tx-case').checked, r=scopeRange(d,'tx-sc');
      const has=l=>!f|| (cs? l.includes(f) : l.toUpperCase().includes(f.toUpperCase()));
      let n=0;
      const L=forRange(r,l=>{
        if(!l.trim()||!has(l)||/BEGIN\s+PGM|END\s+PGM/i.test(l)&&!remove) return;
        const h=splitHH(l);
        if(remove){ const re=new RegExp((d.q('#tx-word').checked?'(^|\\s)':'()')+t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+(d.q('#tx-word').checked?'(?=\\s|$)':''), cs?'g':'gi');
          const c2=h.code.replace(re,(m,p)=>{ n++; return p; }).replace(/\s{2,}/g,' '); if(c2===h.code) return; return (h.pre+c2).replace(/\s+$/,'')+(h.comment?' '+h.comment:''); }
        n++; const pos=d.q('#tx-pos').value;
        if(pos==='start') return h.pre+t+' '+h.code+h.comment;
        if(pos==='eol') return l.replace(/\s*$/,'')+' '+t;
        return (h.pre+h.code).replace(/\s+$/,'')+' '+t+(h.comment?' '+h.comment:'');
      });
      if(!n){ d.sum('Nic k úpravě'); return; } applyLines(L,(remove?'Vymazáno ':'Vloženo ')+n+'×'); d.closeDlg();
    }}]);
}
function setCase(up){
  const v=ed(), s=v.state.selection.main;
  if(!s.empty){ const t=v.state.sliceDoc(s.from,s.to); v.dispatch({changes:{from:s.from,to:s.to,insert:up?t.toUpperCase():t.toLowerCase()}, selection:{anchor:s.from,head:s.to}}); return; }
  const t=text(); const n=up?t.toUpperCase():t.toLowerCase(); if(n===t){ toast('Beze změny'); return; } applyLines(n.split('\n'), up?'Převedeno na VELKÁ písmena':'Převedeno na malá písmena');
}

/* ================================================================ Změnit – matematika, posuv, otáčky */
const FEEDQ=['Q206','Q207','Q208','Q253','Q385'];
function addrRegex(addr){
  if(/^Q\d+$/i.test(addr)) return new RegExp('(^|[\\s~])('+addr+')(\\s*=\\s*)([+-]?\\d*\\.?\\d+)(?![\\d.])','gi');
  return new RegExp('(^|[\\s(])('+addr.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')()([+-]?\\d*\\.?\\d+)(?![\\d.A-Z])','g');
}
/** obecná úprava číselných hodnot adres */
function mathApply(L, r, o){
  // o: {addrs[], op(v)->v, geq, leq, min, max, dec, keep, trim, skipBlk}
  let n=0;
  for(let i=r[0];i<=r[1];i++){
    const l=L[i]; if(!l) continue; const h=splitHH(l); let code=h.code; if(!code.trim()) continue;
    if(o.skipBlk!==false&&/BLK\s+FORM/i.test(code)) continue;
    if(/^\s*\*/.test(code)) continue;
    for(const a of o.addrs){
      if(a==='R'&&!/^\s*(CR|RND)\b/i.test(code)) continue;
      if(a==='F'&&/^\s*CYCL\b/i.test(code)) continue;
      code=code.replace(addrRegex(a),(m,p,ad,eq,val)=>{
        const v=+val; if(isFinite(o.geq)&&v<o.geq) return m; if(isFinite(o.leq)&&v>o.leq) return m;
        let nv=o.op(v,a); if(!isFinite(nv)) return m; if(isFinite(o.min)&&nv<o.min) nv=o.min; if(isFinite(o.max)&&nv>o.max) nv=o.max;
        const unsigned= a==='F'||a==='S'||/^Q\d+$/i.test(a)&&!hasSign(val) ? !hasSign(val) : false;
        const s=fmtNum(nv,{dec:o.dec,keep:o.keep,orig:val,trim:o.trim,sign:hasSign(val)||(!unsigned&&a!=='F'&&a!=='S')});
        if(s===val) return m; n++; return p+ad+eq+s;
      });
    }
    if(code!==h.code) L[i]=h.pre+code+h.comment;
  }
  return n;
}
function dlgPercent(kind){
  const F=kind==='F';
  const d=dialog(F?'Nastavení posuvu':'Upravit otáčky',`
    <p class="muted">${F?'Změní posuvy F (v blocích L, C, TOOL CALL…) o zadané procento. FMAX/FAUTO zůstávají.':'Změní otáčky S (v TOOL CALL) o zadané procento.'}</p>
    <div class="ce-pct"><input type="range" id="pc-r" min="10" max="300" step="5" value="100"><label>Nová hodnota <input id="pc-v" type="number" value="100" step="1" style="width:80px"> %</label></div>
    <div class="grid2">
      <label>Minimální hodnota<input id="pc-min" type="number" step="any" placeholder="bez omezení"></label>
      <label>Maximální hodnota<input id="pc-max" type="number" step="any" placeholder="bez omezení"></label>
      <label>Jen hodnoty ≥<input id="pc-geq" type="number" step="any"></label>
      <label>Jen hodnoty ≤<input id="pc-leq" type="number" step="any"></label>
      <label>Desetinná místa<input id="pc-dec" type="number" min="0" max="4" value="0"></label>
    </div>
    <div class="opts">${F?`<label><input type="checkbox" id="pc-q"> i posuvy v parametrech cyklů (${FEEDQ.join(', ')})</label>`:''}</div>
    ${scopeHtml('pc-sc', selLines()?'sel':'all')}`,
    [{label:'Provést',primary:true,fn:()=>{
      const p=num(d,'#pc-v'); if(!isFinite(p)||p<=0){ d.sum('Zadej procento'); return; }
      const L=lines(), r=scopeRange(d,'pc-sc'); const addrs=[kind]; if(F&&d.q('#pc-q').checked) addrs.push(...FEEDQ);
      const n=mathApply(L,r,{addrs, op:v=>v*p/100, geq:num(d,'#pc-geq'), leq:num(d,'#pc-leq'), min:num(d,'#pc-min'), max:num(d,'#pc-max'), dec:Math.max(0,num(d,'#pc-dec')|0), trim:true});
      if(!n){ d.sum('Žádná hodnota ke změně'); return; } applyLines(L,(F?'Posuvy':'Otáčky')+' změněny: '+n+'×'); d.closeDlg(); }}]);
  const R=d.q('#pc-r'), V=d.q('#pc-v'); R.oninput=()=>V.value=R.value; V.oninput=()=>R.value=V.value;
}
function dlgMath(){
  const P=['X','Y','Z','IX','IY','IZ','R','F','S','PA','PR','CCA','LEN'];
  const st=LS.get('ce.math',{p:['X'],op:'add'});
  const d=dialog('Jednoduché matematické funkce',`
    <div class="ce-params">${P.map(p=>`<label><input type="checkbox" value="${p}"${st.p.includes(p)?' checked':''}> ${p}</label>`).join('')}</div>
    <div class="grid2">
      <label>Další adresy (oddělené mezerou)<input id="mt-x" placeholder="např. Q201 Q206" value="${esc(st.x||'')}" spellcheck="false"></label>
      <label>Operace<select id="mt-op"><option value="add">sčítání (+)</option><option value="sub">odečítání (−)</option><option value="mul">násobení (×)</option><option value="div">dělení (÷)</option><option value="set">nastavit (=)</option></select></label>
      <label>Hodnota<input id="mt-v" type="number" step="any" value="${esc(st.v||'0')}"></label>
      <label>Desetinná místa<input id="mt-dec" type="number" min="0" max="5" value="${st.dec!=null?st.dec:3}"></label>
      <label>Minimální výsledek<input id="mt-min" type="number" step="any"></label>
      <label>Maximální výsledek<input id="mt-max" type="number" step="any"></label>
      <label>Jen hodnoty ≥<input id="mt-geq" type="number" step="any"></label>
      <label>Jen hodnoty ≤<input id="mt-leq" type="number" step="any"></label>
    </div>
    <div class="opts"><label><input type="checkbox" id="mt-keep"${st.keep?' checked':''}> desetinná místa jako původní hodnota</label><label><input type="checkbox" id="mt-trim"${st.trim!==false?' checked':''}> odstranit koncové nuly</label><label><input type="checkbox" id="mt-blk" checked> vynechat BLK FORM</label></div>
    ${scopeHtml('mt-sc', selLines()?'sel':'all')}`,
    [{label:'Provést',primary:true,fn:()=>{
      const addrs=$$(`#${d.id} .ce-params input:checked`).map(e=>e.value).concat(d.q('#mt-x').value.toUpperCase().split(/[\s,;]+/).filter(Boolean));
      if(!addrs.length){ d.sum('Vyber parametr'); return; }
      const v=num(d,'#mt-v'), op=d.q('#mt-op').value; if(!isFinite(v)||(op==='div'&&v===0)){ d.sum('Zadej platnou hodnotu'); return; }
      const f={add:x=>x+v, sub:x=>x-v, mul:x=>x*v, div:x=>x/v, set:()=>v}[op];
      LS.set('ce.math',{p:addrs.filter(a=>P.includes(a)), x:d.q('#mt-x').value, op, v:String(v), dec:num(d,'#mt-dec'), keep:d.q('#mt-keep').checked, trim:d.q('#mt-trim').checked});
      const L=lines(), r=scopeRange(d,'mt-sc');
      const n=mathApply(L,r,{addrs, op:f, geq:num(d,'#mt-geq'), leq:num(d,'#mt-leq'), min:num(d,'#mt-min'), max:num(d,'#mt-max'), dec:num(d,'#mt-dec'), keep:d.q('#mt-keep').checked, trim:d.q('#mt-trim').checked, skipBlk:d.q('#mt-blk').checked});
      if(!n){ d.sum('Žádná hodnota ke změně'); return; } applyLines(L,'Změněno hodnot: '+n); d.closeDlg(); }}]);
  d.q('#mt-op').value=st.op||'add';
}

/* ================================================================ Transformace Heidenhain (natočení, zrcadlení, posunutí) */
const RX=/(^|\s)(I?)(X|Y|Z)([+-]?\d*\.?\d+)(?![\d.])/g;
function getCoords(code){ const o={}; code.replace(RX,(m,p,inc,ax,v)=>{ o[(inc?'I':'')+ax]=+v; return m; }); return o; }
function hhTransform(L, r, T, o){
  // T: {xy(x,y)->[x,y], vec(dx,dy)->[dx,dy], ang(a)->a, iang(a)->a, z(z)->z, mirror:bool}
  let cur=[0,0,0], cc=[0,0], n=0, skipped=0; const fmt=v=>fmtNum(v,{dec:o.dec,trim:true,sign:true});
  for(let i=0;i<L.length;i++){
    const l=L[i], h=splitHH(l), code=h.code; const C=code.trim().toUpperCase(); if(!C) continue;
    const inR= i>=r[0]&&i<=r[1];
    const cmd=(/^(APPR|DEP)\s+\w+|^[A-Z]+/.exec(C)||[''])[0];
    const c=getCoords(code);
    // stav v původních souřadnicích
    const prev=cur.slice();
    let nx=cur[0], ny=cur[1], nz=cur[2];
    const isMove=/^(L|C|CR|CT|CC|APPR|DEP)/.test(cmd)&&cmd!=='CYCL'&&cmd!=='CALL';
    if(/^(TOOL|BLK|CYCL|BEGIN|END|LBL|CALL|FN|Q\d|\*|M\d|STOP|PLANE|FUNCTION|TCH|SEL|PATTERN|LN|FL|FC|FLT|FCT|FPOL|FSELECT|RND|CHF)/.test(cmd)){
      if(inR&&/^(CYCL|FL|FC|FLT|FCT|FPOL|LN|PATTERN|PLANE)/.test(cmd)&&o.warn) skipped++;
      continue;
    }
    if(cmd==='LP'||cmd==='CP'||cmd==='CTP'){ // polární
      const pr=/(^|\s)(I?)PR([+-]?\d*\.?\d+)/.exec(code), pa=/(^|\s)(I?)PA([+-]?\d*\.?\d+)/.exec(code);
      let R=Math.hypot(cur[0]-cc[0],cur[1]-cc[1]), A=Math.atan2(cur[1]-cc[1],cur[0]-cc[0])*180/Math.PI;
      if(pr) R= pr[2]? R+(+pr[3]) : +pr[3]; if(pa) A= pa[2]? A+(+pa[3]) : +pa[3];
      nx=cc[0]+R*Math.cos(A*Math.PI/180); ny=cc[1]+R*Math.sin(A*Math.PI/180);
      if(c.Z!=null) nz=c.Z; if(c.IZ!=null) nz+=c.IZ;
      cur=[nx,ny,nz];
      if(!inR) continue;
      let code2=code;
      code2=code2.replace(/(^|\s)(I?)PA([+-]?\d*\.?\d+)/,(m,p,inc,v)=>p+inc+'PA'+fmt(inc? T.iang(+v) : T.ang(+v)));
      if(c.Z!=null&&T.z) code2=code2.replace(/(^|\s)Z([+-]?\d*\.?\d+)(?![\d.])/,(m,p)=>p+'Z'+fmt(T.z(c.Z)));
      if(T.mirror) code2=flipDir(code2);
      if(code2!==code){ L[i]=h.pre+code2.replace(/\s+$/,'')+(h.comment?' '+h.comment:''); n++; }
      continue;
    }
    if(!isMove) continue;
    const hasXY= c.X!=null||c.Y!=null||c.IX!=null||c.IY!=null;
    if(cmd==='CC'){
      if(!hasXY){ cc=[cur[0],cur[1]]; continue; }
      const ox= c.X!=null? c.X : c.IX!=null? cur[0]+c.IX : cur[0], oy= c.Y!=null? c.Y : c.IY!=null? cur[1]+c.IY : cur[1];
      cc=[ox,oy];
      if(!inR) continue;
      const p=T.xy(ox,oy); let code2=stripXY(code); code2=insertAfterCmd(code2,'X'+fmt(p[0])+' Y'+fmt(p[1]));
      L[i]=h.pre+code2.replace(/\s+$/,'')+(h.comment?' '+h.comment:''); n++; continue;
    }
    if(c.X!=null) nx=c.X; if(c.IX!=null) nx+=c.IX; if(c.Y!=null) ny=c.Y; if(c.IY!=null) ny+=c.IY; if(c.Z!=null) nz=c.Z; if(c.IZ!=null) nz+=c.IZ;
    cur=[nx,ny,nz];
    if(!inR) continue;
    let code2=code;
    if(hasXY){
      const onlyInc= c.X==null&&c.Y==null;
      code2=stripXY(code2);
      if(onlyInc&&T.vec){ const v=T.vec(nx-prev[0], ny-prev[1]); code2=insertAfterCmd(code2, 'IX'+fmt(v[0])+' IY'+fmt(v[1])); }
      else { const p=T.xy(nx,ny); code2=insertAfterCmd(code2,'X'+fmt(p[0])+' Y'+fmt(p[1])); }
    }
    if(c.Z!=null&&T.z) code2=code2.replace(/(^|\s)Z([+-]?\d*\.?\d+)(?![\d.])/,(m,p)=>p+'Z'+fmt(T.z(c.Z)));
    if(T.mirror) code2=flipDir(code2);
    if(code2!==code){ L[i]=h.pre+code2.replace(/\s{2,}/g,' ').replace(/\s+$/,'')+(h.comment?' '+h.comment:''); n++; }
  }
  return {n, skipped};
}
function stripXY(code){ return code.replace(/(^|\s)I?[XY][+-]?\d*\.?\d+(?![\d.])/g,'$1').replace(/\s{2,}/g,' '); }
function insertAfterCmd(code,ins){
  const m=/^(\s*)((?:APPR|DEP)\s+\w+|CC|CR|CT|C|L)(\s+|$)/i.exec(code); if(!m) return ins+' '+code;
  const rest=code.slice(m[0].length).trim(); return m[1]+m[2]+' '+ins+(rest?' '+rest:'');
}
function flipDir(code){ return code.replace(/\bDR([+-])/g,(m,s)=>'DR'+(s==='+'?'-':'+')).replace(/(^|\s)R(L|R)(?=\s|$)/g,(m,p,s)=>p+'R'+(s==='L'?'R':'L')); }
function dlgTransform(kind){
  const t={rot:'Natočení',mir:'Zrcadlení',shift:'Posunutí'}[kind];
  const st=LS.get('ce.tr.'+kind,{});
  const body= kind==='shift'
   ? `<div class="grid2"><label>Posunutí X<input id="tr-x" type="number" step="any" value="${st.x||0}"></label><label>Posunutí Y<input id="tr-y" type="number" step="any" value="${st.y||0}"></label><label>Posunutí Z<input id="tr-z" type="number" step="any" value="${st.z||0}"></label></div>`
   : `<div class="grid2"><label>Střed X<input id="tr-x" type="number" step="any" value="${st.x||0}"></label><label>Střed Y<input id="tr-y" type="number" step="any" value="${st.y||0}"></label><label>${kind==='rot'?'Úhel natočení [°] (+ = proti směru hodin)':'Úhel osy zrcadlení [°] (0 = osa X, 90 = osa Y)'}<input id="tr-a" type="number" step="any" value="${st.a||(kind==='rot'?90:90)}"></label></div>`;
  const d=dialog(t,`<p class="muted">Pracuje s bloky L, CC, C, CR, CT, LP, CP, APPR/DEP (Heidenhain Klartext). Zapisuje vždy obě souřadnice X i Y. ${kind==='mir'?'Zrcadlení otočí směr oblouků DR a prohodí korekci RL/RR. ':''}Cykly (CYCL DEF), FK a BLK FORM se nemění.</p>${body}
    <div class="grid2"><label>Desetinná místa<input id="tr-dec" type="number" min="0" max="5" value="${st.dec!=null?st.dec:3}"></label></div>
    ${scopeHtml('tr-sc', selLines()?'sel':'all')}`,
    [{label:'Provést',primary:true,fn:()=>{
      const x=num(d,'#tr-x')||0, y=num(d,'#tr-y')||0, dec=Math.max(0,num(d,'#tr-dec')|0); let T;
      if(kind==='shift'){ const z=num(d,'#tr-z')||0; LS.set('ce.tr.shift',{x,y,z,dec}); T={xy:(a,b)=>[a+x,b+y], vec:null, ang:a=>a, iang:a=>a, z:z?(v=>v+z):null}; }
      else { const a=num(d,'#tr-a')||0; LS.set('ce.tr.'+kind,{x,y,a,dec}); const r=a*Math.PI/180, cs=Math.cos(r), sn=Math.sin(r);
        if(kind==='rot') T={xy:(px,py)=>[x+(px-x)*cs-(py-y)*sn, y+(px-x)*sn+(py-y)*cs], vec:(dx,dy)=>[dx*cs-dy*sn, dx*sn+dy*cs], ang:v=>norm(v+a), iang:v=>v};
        else { const c2=Math.cos(2*r), s2=Math.sin(2*r); T={mirror:true, xy:(px,py)=>[x+(px-x)*c2+(py-y)*s2, y+(px-x)*s2-(py-y)*c2], vec:(dx,dy)=>[dx*c2+dy*s2, dx*s2-dy*c2], ang:v=>norm(2*a-v), iang:v=>-v}; } }
      if(kind==='shift') T.vec=(dx,dy)=>[dx,dy];
      const L=lines(), res=hhTransform(L, scopeRange(d,'tr-sc'), T, {dec, warn:true});
      if(!res.n){ d.sum('Nic k úpravě'); return; }
      applyLines(L, t+': upraveno bloků '+res.n+(res.skipped?' · cyklů/FK beze změny: '+res.skipped:''), 'input.edit.transform'); d.closeDlg(); }}]);
}
const norm=a=>{ a=((a%360)+360)%360; return a>180? a-360 : a; };

/* ================================================================ Informace – nástroje, kalkulačka */
function toolRows(){
  const n=window.__kvLast, L=lines(); const out=[];
  const tl=n&&n.tools||[]; const seen=new Map();
  (tl.length? tl : []).forEach(t=>{ const ln=L[t.line]||''; const prevC=(L[t.line-1]||''); let note=(splitHH(ln).comment||'').replace(/^;\s*/,'');
    if(!note){ const m=/^\s*\d+\s+\*\s*-?\s*(.*)$/.exec(prevC); if(m) note=m[1]; }
    const D=(/\bD\s*=?\s*(\d+(?:\.\d+)?)/i.exec(note)||/\bD(\d+(?:\.\d+)?)/i.exec(note)||[])[1];
    out.push({id:t.id, line:t.line, s:t.s||'', f:t.f||'', note, D:D||''}); });
  if(!out.length) L.forEach((l,i)=>{ const m=/TOOL\s+CALL\s+("?[\w.-]+"?)(?:\s+([XYZ]))?/i.exec(l); if(m){ const s=(/\bS(\d+(?:\.\d+)?)/.exec(l)||[])[1]||'', f=(/\bF(\d+(?:\.\d+)?)/.exec(l)||[])[1]||''; out.push({id:m[1],line:i,s,f,note:(splitHH(l).comment||'').replace(/^;\s*/,''),D:''}); } });
  return out;
}
function dlgToolList(){
  const R=toolRows(); if(!R.length){ toast('V programu není žádný TOOL CALL'); return; }
  const rows=R.map((t,i)=>`<tr><td>${i+1}</td><td><b>T${esc(t.id)}</b></td><td>${esc(t.D)}</td><td>${esc(t.s)}</td><td>${esc(t.f)}</td><td><a href="#" data-l="${t.line}">${t.line+1}</a></td><td>${esc(t.note)}</td></tr>`).join('');
  const d=dialog('Seznam nástrojů',`<div class="ce-tbl"><table><thead><tr><th>#</th><th>Nástroj</th><th>Ø</th><th>S</th><th>F</th><th>Řádek</th><th>Poznámka</th></tr></thead><tbody>${rows}</tbody></table></div>`,
   [{label:'Kopírovat',fn:()=>{ navigator.clipboard&&navigator.clipboard.writeText(R.map(t=>`T${t.id}\tD${t.D}\tS${t.s}\tF${t.f}\t${t.note}`).join('\n')).then(()=>toast('Zkopírováno')); }},
    {label:'Vložit na začátek jako komentáře',primary:true,fn:()=>{
      const L=lines(); let at=0; for(let i=0;i<Math.min(L.length,20);i++) if(/BEGIN\s+PGM/i.test(L[i])){ at=i+1; break; }
      const hh=isHH(); const ins=['* - SEZNAM NASTROJU'].concat(R.map(t=>deaccent(`* - T${t.id}${t.D?' D'+t.D:''}${t.s?' S'+t.s:''}${t.f?' F'+t.f:''}${t.note?' '+t.note:''}`).toUpperCase())).map(s=>hh?'0 '+s:'('+s.replace(/^\* - /,'')+')');
      L.splice(at,0,...ins); applyLines(L,'Seznam nástrojů vložen'); d.closeDlg(); if(hh) renumber(); }}],{wide:true});
  d.addEventListener('click',e=>{ const a=e.target.closest('a[data-l]'); if(a){ e.preventDefault(); d.closeDlg(); gotoLine(+a.dataset.l); } });
}
function calcEval(s){
  s=s.replace(/,/g,'.').replace(/×/g,'*').replace(/÷/g,'/').replace(/\s+/g,'');
  let i=0; const D=Math.PI/180;
  const F={sin:x=>Math.sin(x*D),cos:x=>Math.cos(x*D),tan:x=>Math.tan(x*D),asin:x=>Math.asin(x)/D,acos:x=>Math.acos(x)/D,atan:x=>Math.atan(x)/D,sqrt:Math.sqrt,abs:Math.abs,round:Math.round,ln:Math.log,log:Math.log10};
  function expr(){ let v=term(); while(s[i]==='+'||s[i]==='-'){ const o=s[i++]; const w=term(); v=o==='+'?v+w:v-w; } return v; }
  function term(){ let v=pow(); while(s[i]==='*'||s[i]==='/'){ const o=s[i++]; const w=pow(); v=o==='*'?v*w:v/w; } return v; }
  function pow(){ let v=unary(); if(s[i]==='^'){ i++; v=Math.pow(v,pow()); } return v; }
  function unary(){ if(s[i]==='-'){ i++; return -unary(); } if(s[i]==='+'){ i++; return unary(); } return atom(); }
  function atom(){
    if(s[i]==='('){ i++; const v=expr(); if(s[i++]!==')') throw 0; return v; }
    const m=/^[a-z]+/i.exec(s.slice(i)); if(m){ const k=m[0].toLowerCase(); i+=m[0].length; if(k==='pi') return Math.PI; if(F[k]){ if(s[i++]!=='(') throw 0; const v=expr(); if(s[i++]!==')') throw 0; return F[k](v); } throw 0; }
    const n=/^\d*\.?\d+(e[+-]?\d+)?/i.exec(s.slice(i)); if(!n) throw 0; i+=n[0].length; return +n[0];
  }
  const v=expr(); if(i!==s.length) throw 0; return v;
}
function dlgCalc(){
  const hist=LS.get('ce.calc',[]);
  const d=dialog('Kalkulačka',`<p class="muted">Např. <code>(80-2*8)/2</code>, <code>sqrt(30^2+40^2)</code>, <code>50*cos(30)</code> – úhly ve stupních.</p>
    <label>Výraz<input id="ca-in" autocomplete="off" spellcheck="false" style="font-family:monospace"></label>
    <div id="ca-out" class="ce-calc-out">–</div><div id="ca-h" class="ce-calc-h">${hist.map(h=>`<div>${esc(h)}</div>`).join('')}</div>`,
    [{label:'Vložit do programu',primary:true,fn:()=>{ const v=compute(); if(v!=null){ d.closeDlg(); insertAtCursor(v); } }}],{small:true});
  const inp=d.q('#ca-in');
  function compute(){ try{ const v=calcEval(inp.value); if(!isFinite(v)) throw 0; const s=fmtNum(v,{dec:4,trim:true}); d.q('#ca-out').textContent='= '+s; return s; }catch(e){ d.q('#ca-out').textContent= inp.value.trim()? 'chyba ve výrazu' : '–'; return null; } }
  inp.addEventListener('input',compute);
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); const v=compute(); if(v!=null){ hist.unshift(inp.value+' = '+v); hist.length=Math.min(hist.length,8); LS.set('ce.calc',hist); d.q('#ca-h').innerHTML=hist.map(h=>`<div>${esc(h)}</div>`).join(''); inp.select(); } } });
}

/* ================================================================ Makra */
const BUILTIN_MACROS=[
 {name:'Zacatek a konec programu', text:`BEGIN PGM {NAZEV=NOVY} MM
BLK FORM 0.1 Z X{XMIN:s=0} Y{YMIN:s=0} Z{ZMIN:s=-20}
BLK FORM 0.2 X{XMAX:s=100} Y{YMAX:s=100} Z{ZMAX:s=0}
* - {*POPIS=PROGRAM}
L Z{ZBEZ:s=100} R0 FMAX M5
END PGM {NAZEV} MM`},
 {name:'Vymena nastroje', text:`* - {*POPIS=FREZA D10}
TOOL CALL {T=1} Z S{S=3000} F{F=500}
L Z{ZBEZ:s=100} R0 FMAX M{SMER=3}`},
 {name:'Najeti nad obrobek', text:`L X{X:s=0} Y{Y:s=0} R0 FMAX
L Z{Z:s=2} R0 FMAX M{CHL=8}`},
 {name:'Odjeti a konec', text:`L Z{Z:s=100} R0 FMAX M9
L X{X:s=0} Y{Y:s=200} R0 FMAX M5
STOP M30`},
 {name:'Cyklus 200 vrtani', text:`CYCL DEF 200 VRTANI ~
  Q200={BEZ:s=2} ;BEZPECNA VZDALENOST ~
  Q201={HLOUBKA:s=-15} ;HLOUBKA ~
  Q206={FPRIS:s=150} ;POSUV NA HLOUBKU ~
  Q202={PRISUV:s=5} ;HLOUBKA PRISUVU ~
  Q210=+0 ;CAS VYDRZE NAHORE ~
  Q203={POVRCH:s=0} ;SOUR. POVRCHU ~
  Q204={BEZ2:s=50} ;2. BEZPEC. VZDALENOST ~
  Q211=+0 ;CAS VYDRZE DOLE
L X{X:s=0} Y{Y:s=0} R0 FMAX M99`},
 {name:'Cyklus 251 pravouhla kapsa', text:`CYCL DEF 251 PRAVOUHLA KAPSA ~
  Q215=+0 ;ROZSAH OBRABENI ~
  Q218={DELKA1:s=60} ;DELKA 1. STRANY ~
  Q219={DELKA2:s=40} ;DELKA 2. STRANY ~
  Q220={RADIUS=8} ;RADIUS ROHU ~
  Q368=+0 ;PRIDAVEK NA STRANU ~
  Q224=+0 ;NATOCENI ~
  Q367=+0 ;POLOHA KAPSY ~
  Q207={FFREZ:s=500} ;POSUV FREZOVANI ~
  Q351=+1 ;ZPUSOB FREZOVANI ~
  Q201={HLOUBKA:s=-10} ;HLOUBKA ~
  Q202={PRISUV:s=2} ;HLOUBKA PRISUVU ~
  Q369=+0 ;PRIDAVEK NA DNO ~
  Q206={FPRIS:s=150} ;POSUV NA HLOUBKU ~
  Q338=+0 ;PRISUV NA CISTO ~
  Q200=+2 ;BEZPECNA VZDALENOST ~
  Q203=+0 ;SOUR. POVRCHU ~
  Q204=+50 ;2. BEZPEC. VZDALENOST ~
  Q370=+1 ;PREKRYTI DRAHY ~
  Q366=+1 ;ZANORENI ~
  Q385=+500 ;POSUV NA CISTO
L X{X:s=0} Y{Y:s=0} R0 FMAX M99`},
 {name:'Kontura s korekci (najeti/odjeti)', text:`L X{XS:s=-20} Y{YS:s=0} R0 FMAX
L Z{Z:s=-5} R0 F{FPRIS=200}
APPR LCT X{X1:s=0} Y{Y1:s=0} R{RNAJ=5} R{KOR=L} F{F=500}
* - SEM KONTURA
DEP LCT X{XS} Y{YS} R{RNAJ}
L Z+100 R0 FMAX`}
];
const macros=()=>BUILTIN_MACROS.map(m=>Object.assign({builtin:true},m)).concat(LS.get('macros',[]));
const PH=/\{(\*?)(\w+)(?::(s))?(?:=([^}]*))?\}/g;
function macroParams(t){ const o=new Map(); t.replace(PH,(m,opt,n,s,def)=>{ if(!o.has(n)) o.set(n,{name:n,opt:!!opt,signed:!!s,def:def||''}); else if(def&&!o.get(n).def) o.get(n).def=def; return m; }); return [...o.values()]; }
function macroExpand(t,vals){
  const P=new Map(macroParams(t).map(p=>[p.name,p]));
  return t.split('\n').filter(l=>{ let ok=true; l.replace(PH,(m,o,n)=>{ if(P.get(n).opt&&!String(vals[n]||'').trim()) ok=false; return m; }); return ok; })
    .map(l=>l.replace(PH,(m,o,n,s)=>{ let v=String(vals[n]!=null?vals[n]:P.get(n).def).trim(); if(P.get(n).signed&&/^\d*\.?\d+$/.test(v)) v='+'+v; return v; })).join('\n');
}
function insertMacroText(t){
  const hh=isHH(), v=ed(), d=v.state.doc, L=d.lineAt(v.state.selection.main.head);
  let ls=t.split('\n'); if(hh) ls=ls.map(l=>/^\s*\d+\s/.test(l)?l:'0 '+l.replace(/^\s+/,(m)=>m.length>1?m:''));
  const at= L.text.trim()===''? L.from : L.to; const ins=(L.text.trim()===''?'':'\n')+ls.join('\n');
  v.dispatch({changes:{from:at,insert:ins}, selection:{anchor:at+ins.length}, scrollIntoView:true, userEvent:'input.macro'});
  if(hh) renumber(); v.focus(); toast('Makro vloženo ('+ls.length+' ř.)');
}
function macroSelect(sel){ const ms=macros(); sel.innerHTML=ms.map((m,i)=>`<option value="${i}">${esc(m.name)}${m.builtin?'':' ★'}</option>`).join(''); const last=LS.get('ce.macro',0); if(last<ms.length) sel.value=last; }
function dlgMacroInsert(idx){
  const ms=macros(); let m=ms[idx!=null?idx:(+($('#ce-macro')||{}).value||0)]; if(!m){ toast('Makro nenalezeno'); return; }
  const P=macroParams(m.text); if(!P.length){ insertMacroText(m.text); return; }
  const mem=LS.get('ce.macroval.'+m.name,{});
  const d=dialog('Makro: '+m.name,`<p class="muted">Parametry označené * jsou volitelné – prázdné vynechají celý řádek.</p><div class="grid2">${P.map(p=>`<label>${esc(p.name)}${p.opt?' *':''}<input data-p="${p.name}" value="${esc(mem[p.name]!=null?mem[p.name]:p.def)}" autocomplete="off" spellcheck="false"></label>`).join('')}</div><pre class="ce-prev" id="mc-prev"></pre>`,
   [{label:'Vložit',primary:true,fn:()=>{ const v=vals(); LS.set('ce.macroval.'+m.name,v); d.closeDlg(); insertMacroText(macroExpand(m.text,v)); }}],{wide:true});
  function vals(){ const o={}; d.querySelectorAll('input[data-p]').forEach(i=>o[i.dataset.p]=i.value); return o; }
  const pv=()=>d.q('#mc-prev').textContent=macroExpand(m.text,vals()); d.addEventListener('input',pv); pv();
}
function macroFromSel(){
  const r=selLines(); if(!r){ toast('Nejdřív vyber řádky, ze kterých se má makro vytvořit'); return; }
  const t=lines().slice(r[0],r[1]+1).map(l=>l.replace(/^(\s*)\/?\s*\d+\s+/,'')).join('\n');
  const name=prompt('Název nového makra:',''); if(!name) return;
  const u=LS.get('macros',[]); u.push({name:deaccent(name), text:t}); LS.set('macros',u); refreshMacroSel(); toast('Makro „'+name+'“ uloženo – parametry doplníš v Nastavení maker jako {NAZEV=vychozi}');
}
function macroFind(){
  const ms=macros(), m=ms[+($('#ce-macro')||{}).value||0]; if(!m) return;
  const first=m.text.split('\n').map(l=>l.replace(PH,'').trim()).find(l=>l.length>2); if(!first){ toast('Makro nelze vyhledat'); return; }
  const key=first.split(/\s+/).slice(0,3).join(' ').toUpperCase(); const L=lines(), c=curLine();
  for(let k=1;k<=L.length;k++){ const i=(c+k)%L.length; if(L[i].toUpperCase().replace(/\s+/g,' ').includes(key)){ gotoLine(i,[i,i]); return; } }
  toast('Makro v programu nenalezeno: '+key,true);
}
function dlgMacroSettings(){
  const d=dialog('Nastavení maker',`<p class="muted">Vlastní makra se ukládají v prohlížeči. Parametr zapiš jako <code>{NAZEV=vychozi}</code>, se znaménkem <code>{X:s=0}</code> (doplní +), volitelný <code>{*POPIS}</code>. Čísla bloků se doplní a přečíslují automaticky.</p>
   <div class="grid2"><label>Makro<select id="ms-sel"></select></label><label>Název<input id="ms-name" autocomplete="off"></label></div>
   <label>Definice makra<textarea id="ms-text" rows="10" spellcheck="false" style="width:100%;font-family:monospace"></textarea></label>`,
   [{label:'Nové',fn:()=>{ d.q('#ms-sel').value=''; d.q('#ms-name').value='NOVE MAKRO'; d.q('#ms-text').value=''; cur=-1; }},
    {label:'Smazat',fn:()=>{ const ms=macros(); const m=ms[cur]; if(!m||m.builtin){ d.sum('Vestavěná makra nelze smazat'); return; } const u=LS.get('macros',[]); u.splice(cur-BUILTIN_MACROS.length,1); LS.set('macros',u); fill(); refreshMacroSel(); d.sum('Smazáno'); }},
    {label:'Uložit',primary:true,fn:()=>{ const name=deaccent(d.q('#ms-name').value.trim()), t=d.q('#ms-text').value.replace(/\s+$/,''); if(!name||!t){ d.sum('Vyplň název a definici'); return; }
      const u=LS.get('macros',[]); const ms=macros(); if(cur>=BUILTIN_MACROS.length) u[cur-BUILTIN_MACROS.length]={name,text:t}; else u.push({name,text:t}); LS.set('macros',u); refreshMacroSel(); fill(name); d.sum('Uloženo'+(ms[cur]&&ms[cur].builtin?' jako nové vlastní makro':'')); }}],{wide:true});
  let cur=0; const sel=d.q('#ms-sel');
  function fill(name){ macroSelect(sel); const ms=macros(); if(name){ const i=ms.findIndex(m=>m.name===name&&!m.builtin); if(i>=0) sel.value=i; } show(); }
  function show(){ cur=+sel.value; const m=macros()[cur]; if(!m) return; d.q('#ms-name').value=m.name; d.q('#ms-text').value=m.text; }
  sel.onchange=show; fill();
}
function refreshMacroSel(){ const s=$('#ce-macro'); if(s) macroSelect(s); }

/* ================================================================ Heidenhain → ISO / Sinumerik */
function hhToIso(src, o){
  const L=src.split('\n'), out=[], warn=[]; const SIN=o.dialect==='sin';
  const cm=t=>{ t=deaccent(t).replace(/[()]/g,'').trim(); return SIN? '; '+t : '('+t.toUpperCase()+')'; };
  let cur=[0,0,0], cc=[0,0], feed=null, lastF=null, comp='R0', compOut='G40', motion=null, tool=null, spindleS=null, dir=null, lastMoveIdx=-1, ended=false, name='PROGRAM';
  let blk={}; let lastDir=null;
  const f=v=>fmtNum(v,{dec:3,trim:true,sign:false});
  const emit=s=>{ out.push(s); };
  const W=(i,m)=>warn.push(`ř. ${i+1}: ${m}`);
  const axes=(p,which)=>which.map(a=>a+f(p['XYZ'.indexOf(a)])).join(' ');
  const motionTxt=g=>{ const r=(g!==motion)? g : ''; motion=g; return r; };
  for(let i=0;i<L.length;i++){
    const h=splitHH(L[i]); let code=h.code.trim(); const C=code.toUpperCase(); const cmt=h.comment.replace(/^;\s*/,'').replace(/~\s*$/,'').trim();
    if(!C){ if(cmt) emit(cm(cmt)); continue; }
    if(/^\*/.test(C)){ emit(cm(code.replace(/^\*\s*-?\s*/,''))); continue; }
    let m;
    if(m=/^BEGIN\s+PGM\s+(\S+)/.exec(C)){ name=m[1]; if(SIN){ emit('; PROGRAM '+name+' – prevedeno z Heidenhain'); emit('G17 G90 G71 G40 G94'); } else { emit('%'); emit('O0001 ('+name+')'); emit('G21 G17 G90 G40 G80 G94'); } continue; }
    if(m=/^END\s+PGM/.exec(C)){ if(!ended) emit('M30'); if(!SIN) emit('%'); ended=true; continue; }
    if(m=/^BLK\s+FORM\s+0\.(1|2)\s+(.*)$/.exec(C)){ const c=getCoords(m[2]); blk[m[1]]=c; if(m[1]==='2'&&blk[1]){ const a=blk[1], b=blk[2]; emit(cm(`POLOTOVAR X${f(a.X||0)} Y${f(a.Y||0)} Z${f(a.Z||0)} / X${f(b.X!=null?b.X:(a.X||0)+(b.IX||0))} Y${f(b.Y!=null?b.Y:(a.Y||0)+(b.IY||0))} Z${f(b.Z!=null?b.Z:(a.Z||0)+(b.IZ||0))}`)); } continue; }
    if(m=/^TOOL\s+CALL\s+("[^"]*"|\d+)?\s*([XYZ])?(.*)$/.exec(C)){
      const t=m[1]; const S=/\bS(\d+(?:\.\d+)?)/.exec(m[3]), F=/\bF(\d+(?:\.\d+)?)/.exec(m[3]);
      if(t){ tool=t; if(cmt) emit(cm(cmt)); if(SIN) emit((t[0]==='"'?'T='+t:'T'+t)+' D1'), emit('M6'); else emit('T'+t.replace(/"/g,'')+' M6'); }
      if(S){ spindleS=S[1]; emit('S'+S[1]+(dir?' '+dir:'')); }
      if(F){ feed=+F[1]; }
      continue;
    }
    if(/^CYCL\s+DEF/.test(C)){ const parts=[code.replace(/~\s*$/,'').trim()]; let j=i; while(/~\s*$/.test(L[j]||'')&&j+1<L.length){ j++; parts.push(splitHH(L[j]).code.replace(/~\s*$/,'').trim()); } i=j;
      emit(cm('NEPREVEDENO: '+parts[0])); if(parts.length>1) emit(cm('  '+parts.slice(1).join(' '))); W(i,'cyklus nepřeveden – '+parts[0].slice(0,40)); continue; }
    if(/\bM(91|92)\b/.test(C)){ emit(cm('NEPREVEDENO (strojni souradnice): '+code)); W(i,'blok s M91/M92 (strojní souřadnice) – doplň ručně, např. SUPA / G53'); continue; }
    if(/^(TOOL\s+DEF|LBL|CALL|FN|Q\d|CYCL|PLANE|M\d+\s*$|STOP|FUNCTION|TCH|PATTERN|SEL|FL|FC|FPOL|FSELECT|LN)/.test(C)){
      if(/^STOP/.test(C)||/^M\d/.test(C)){ const ms=C.match(/\bM\d+/g)||[]; const s=ms.filter(x=>x!=='M30'&&x!=='M2'||(ended=true)).join(' '); if(/STOP/.test(C)&&!ms.length) emit('M0'); else if(ms.length) emit(ms.map(x=>x==='M2'?'M30':x).join(' ')); continue; }
      emit(cm('NEPREVEDENO: '+code)); W(i,'nepřevedeno – '+code.slice(0,40)); continue;
    }
    if(/^(RND|CHF)\b/.test(C)){
      const v=(/(?:R|CHF\s*)\s*([+-]?\d*\.?\d+)/.exec(C)||[])[1]; if(lastMoveIdx<0||v==null){ W(i,'RND/CHF bez předchozího pohybu'); continue; }
      out[lastMoveIdx]+= C.startsWith('RND')? (SIN?' RND='+f(+v):' ,R'+f(+v)) : (SIN?' CHR='+f(+v):' ,C'+f(+v));
      if(!SIN) W(i,'zaoblení/sražení zapsáno jako ,R/,C – ověř podporu řídicího systému');
      continue;
    }
    // korekce, M, posuv
    const ms=(C.match(/\bM\d+\b/g)||[]); const pre=[], post=[];
    ms.forEach(x=>{ if(x==='M99'||x==='M89'){ post.push(cm('VOLANI CYKLU '+x+' - DOPLNIT')); W(i,'volání cyklu '+x+' – v ISO znamená M99 konec podprogramu, převeď ručně'); return; } if(x==='M3'||x==='M4'||x==='M5'){ dir=x==='M5'?null:x; } if(x==='M30'||x==='M2'){ ended=true; post.push('M30'); return; } if(x==='M91'||x==='M92'){ W(i,x+' (strojní souřadnice) – zkontroluj ručně'); post.push(cm(x+' - STROJNI SOURADNICE')); return; } (x==='M3'||x==='M4'||x==='M6'?pre:post).push(x); });
    const rc=/(^|\s)R([LR0])(?=\s|$)/.exec(C); let compStr='';
    if(rc){ const g={L:'G41',R:'G42','0':'G40'}[rc[2]]; if(g!==compOut){ compStr=g+' '; compOut=g; } }
    const fm=/(^|\s)F(\d*\.?\d+)(?![\w.])/.exec(C), fmax=/\bFMAX\b/.test(C);
    if(fm) feed=+fm[2];
    let fstr=''; const rapid=fmax; if(!rapid&&feed!=null&&feed!==lastF){ fstr=' F'+f(feed); lastF=feed; }
    const c=getCoords(code);
    const cmd=(/^(APPR|DEP)\s+\w+|^[A-Z]+/.exec(C)||[''])[0];
    const newPos=()=>{ const p=cur.slice(); if(c.X!=null) p[0]=c.X; if(c.IX!=null) p[0]+=c.IX; if(c.Y!=null) p[1]=c.Y; if(c.IY!=null) p[1]+=c.IY; if(c.Z!=null) p[2]=c.Z; if(c.IZ!=null) p[2]+=c.IZ; return p; };
    const which=()=>['X','Y','Z'].filter(a=>c[a]!=null||c['I'+a]!=null);
    const mstr=(pre.length?' '+pre.join(' '):'')+(post.filter(x=>!x.startsWith('(')&&!x.startsWith(';')).length?' '+post.filter(x=>!x.startsWith('(')&&!x.startsWith(';')).join(' '):'');
    const cmtTail= cmt? ' '+cm(cmt) : '';
    const extraC=post.filter(x=>x.startsWith('(')||x.startsWith(';'));
    if(cmd==='CC'){ const p=newPos(); cc=[c.X!=null||c.IX!=null?p[0]:cur[0], c.Y!=null||c.IY!=null?p[1]:cur[1]]; if(!(c.X!=null||c.Y!=null||c.IX!=null||c.IY!=null)) cc=[cur[0],cur[1]]; continue; }
    if(cmd==='L'){
      const w=which(); const p=newPos();
      if(!w.length){ if(mstr.trim()||compStr) emit((compStr+mstr).trim()); extraC.forEach(emit); cur=p; continue; }
      const g=rapid?'G0':'G1'; emit((compStr+motionTxt(g)+' '+axes(p,w)+(rapid?'':fstr)+mstr).replace(/\s+/g,' ').trim()+cmtTail); lastMoveIdx=out.length-1; extraC.forEach(emit); setDir(cur,p); cur=p; continue;
    }
    if(cmd==='C'||cmd==='CR'||cmd==='CT'||cmd==='CP'){
      let p=newPos(), I, J, R=null, cw;
      if(cmd==='CP'){ const pa=/(^|\s)(I?)PA([+-]?\d*\.?\d+)/.exec(C); const r0=Math.hypot(cur[0]-cc[0],cur[1]-cc[1]); let A=Math.atan2(cur[1]-cc[1],cur[0]-cc[0])*180/Math.PI; if(pa) A= pa[2]? A+(+pa[3]) : +pa[3]; p=[cc[0]+r0*Math.cos(A*Math.PI/180), cc[1]+r0*Math.sin(A*Math.PI/180), c.Z!=null?c.Z:c.IZ!=null?cur[2]+c.IZ:cur[2]]; }
      const dr=/\bDR([+-])/.exec(C);
      if(cmd==='C'||cmd==='CP'){ I=cc[0]-cur[0]; J=cc[1]-cur[1]; cw= dr? dr[1]==='-' : true; }
      else if(cmd==='CR'){ const rr=/(^|\s)R([+-]?\d*\.?\d+)/.exec(C); R=rr?+rr[2]:0; cw= dr? dr[1]==='-' : true; }
      else { // CT – tečný oblouk z předchozího směru
        const t=lastDir; if(!t){ W(i,'CT bez předchozího směru – převedeno jako přímka'); emit((compStr+motionTxt('G1')+' '+axes(p,['X','Y'])+fstr+mstr).trim()); lastMoveIdx=out.length-1; cur=p; continue; }
        const dx=p[0]-cur[0], dy=p[1]-cur[1], nL=[-t[1],t[0]], dn=dx*nL[0]+dy*nL[1];
        if(Math.abs(dn)<1e-9){ emit((compStr+motionTxt('G1')+' '+axes(p,['X','Y'])+fstr+mstr).trim()); lastMoveIdx=out.length-1; cur=p; continue; }
        const r=(dx*dx+dy*dy)/(2*dn); I=nL[0]*r; J=nL[1]*r; cw= r<0;
      }
      const g=cw?'G2':'G3'; const w=['X','Y'].concat(p[2]!==cur[2]?['Z']:[]);
      let s=compStr+motionTxt(g)+' '+axes(p,w);
      s+= R!=null ? (SIN?' CR='+fmtNum(R,{dec:3,trim:true}):' R'+fmtNum(R,{dec:3,trim:true})) : (SIN?' I='+f(I)+' J='+f(J):' I'+f(I)+' J'+f(J));
      emit((s+fstr+mstr).replace(/\s+/g,' ').trim()+cmtTail); lastMoveIdx=out.length-1; extraC.forEach(emit);
      // tečna na konci oblouku
      let cx,cy; if(R!=null){ const mx=(cur[0]+p[0])/2, my=(cur[1]+p[1])/2, dx=p[0]-cur[0], dy=p[1]-cur[1], q=Math.hypot(dx,dy), hh=Math.sqrt(Math.max(0,R*R-q*q/4)); const sgn=((R>0)!==cw)?1:-1; cx=mx-sgn*hh*dy/q; cy=my+sgn*hh*dx/q; } else { cx=cur[0]+I; cy=cur[1]+J; }
      const rx=p[0]-cx, ry=p[1]-cy, rl=Math.hypot(rx,ry)||1; lastDir= cw? [ry/rl,-rx/rl] : [-ry/rl,rx/rl];
      cur=p; continue;
    }
    if(cmd==='LP'){ const pr=/(^|\s)(I?)PR([+-]?\d*\.?\d+)/.exec(C), pa=/(^|\s)(I?)PA([+-]?\d*\.?\d+)/.exec(C); let R=Math.hypot(cur[0]-cc[0],cur[1]-cc[1]), A=Math.atan2(cur[1]-cc[1],cur[0]-cc[0])*180/Math.PI; if(pr) R=pr[2]?R+(+pr[3]):+pr[3]; if(pa) A=pa[2]?A+(+pa[3]):+pa[3];
      const p=[cc[0]+R*Math.cos(A*Math.PI/180), cc[1]+R*Math.sin(A*Math.PI/180), c.Z!=null?c.Z:c.IZ!=null?cur[2]+c.IZ:cur[2]];
      emit((compStr+motionTxt(rapid?'G0':'G1')+' '+axes(p,['X','Y'].concat(p[2]!==cur[2]?['Z']:[]))+(rapid?'':fstr)+mstr).replace(/\s+/g,' ').trim()+cmtTail); lastMoveIdx=out.length-1;
      setDir(cur,p); cur=p; continue; }
    if(/^(APPR|DEP)/.test(cmd)){ emit(cm('NEPREVEDENO: '+code)); W(i,'APPR/DEP – převeď ručně (G41/G42 nájezd)'); const p=newPos(); cur=p; continue; }
    emit(cm('NEPREVEDENO: '+code)); W(i,'neznámý blok – '+code.slice(0,40));
  }
  function setDir(a,b){ const dx=b[0]-a[0], dy=b[1]-a[1], l=Math.hypot(dx,dy); if(l>1e-9) lastDir=[dx/l,dy/l]; }
  // dopočet směrů pro CT: druhý průchod není potřeba, směr se aktualizuje v L
  if(o.numbers){ let n=0; for(let i=0;i<out.length;i++){ if(/^[%O;(]/.test(out[i])) continue; n+=o.step||10; out[i]='N'+n+' '+out[i]; } }
  return {text:out.join('\n'), warn};
}
function dlgIso(){
  if(!isHH()){ toast('Převod funguje pro programy Heidenhain Klartext',true); return; }
  const st=LS.get('ce.iso',{dialect:'sin',numbers:false});
  const d=dialog('Převést Heidenhain → ISO',`<div class="grid2"><label>Cílový systém<select id="is-d"><option value="sin">Sinumerik (840D/828D)</option><option value="iso">ISO / Fanuc</option></select></label><label><span>&nbsp;</span><span><input type="checkbox" id="is-n"${st.numbers?' checked':''}> čísla bloků N10, N20…</span></label></div>
    <textarea id="is-out" rows="16" spellcheck="false" style="width:100%;font-family:monospace;font-size:12px"></textarea><div id="is-w" class="ce-warn"></div>`,
    [{label:'Kopírovat',fn:()=>{ navigator.clipboard.writeText(d.q('#is-out').value).then(()=>toast('Zkopírováno')); }},
     {label:'Stáhnout',primary:true,fn:()=>{ const sin=d.q('#is-d').value==='sin'; download(d.q('#is-out').value.replace(/\n/g,'\r\n'), docName().replace(/\.[^.]*$/,'')+(sin?'.MPF':'.NC'), 'text/plain'); }}],{wide:true});
  d.q('#is-d').value=st.dialect;
  const run=()=>{ const o={dialect:d.q('#is-d').value, numbers:d.q('#is-n').checked}; LS.set('ce.iso',o); const r=hhToIso(text(),o); d.q('#is-out').value=r.text; d.q('#is-w').innerHTML= r.warn.length? `<b>Ke kontrole (${r.warn.length}):</b><br>`+r.warn.slice(0,30).map(esc).join('<br>')+(r.warn.length>30?'<br>…':'') : 'Bez varování.'; d.sum('Převod je pomůcka – před spuštěním na stroji vždy zkontroluj.'); };
  d.q('#is-d').onchange=run; d.q('#is-n').onchange=run; run();
}
function download(data,name,type){ const b=new Blob([data],{type:type||'application/octet-stream'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },500); }

/* ================================================================ Backplot */
const solidOn=()=>{ const w=$('#kvs-wrap'); return w&&!w.hidden; };
function zoom(f){
  const c= solidOn()? $('#kvs-canvas') : $('#view'); if(!c) return; const r=c.getBoundingClientRect();
  c.dispatchEvent(new WheelEvent('wheel',{deltaY:f>0?-240:240, deltaMode:0, clientX:r.left+r.width/2, clientY:r.top+r.height/2, bubbles:true, cancelable:true}));
}
function segEnd(n,k){ const e=(n.segStart[k]+n.segLen[k]-1)*3; return [n.pts[e],n.pts[e+1],n.pts[e+2]]; }
function segBeg(n,k){ const e=n.segStart[k]*3; return [n.pts[e],n.pts[e+1],n.pts[e+2]]; }
let measure=null;
function toggleMeasure(){
  const b=$('#ce-measure'); if(measure){ measure=null; b&&b.classList.remove('kvs-on'); hud(''); return; }
  if(solidOn()) toast('Měření funguje v okně dráhy – Solid model se vypne'), window.KlarViewSolid&&window.KlarViewSolid.setOn(false);
  measure={pts:[]}; b&&b.classList.add('kvs-on'); hud('Měření: klikni na první bod dráhy (konec bloku)');
}
function onPickWrap(){
  const mt=K()._mt&&K()._mt(); if(!mt||mt.__ceWrapped) return; mt.__ceWrapped=true; const orig=mt.cb.onPick;
  mt.cb.onPick=function(k){
    if(measure&&k>=0&&window.__kvLast){
      const n=window.__kvLast, p=segEnd(n,k); measure.pts.push(p); if(measure.pts.length>2) measure.pts.shift();
      if(measure.pts.length===1) hud(`Bod 1: X${fmtNum(p[0],{dec:3,sign:true})} Y${fmtNum(p[1],{dec:3,sign:true})} Z${fmtNum(p[2],{dec:3,sign:true})} – klikni na druhý bod`);
      else { const [a,b]=measure.pts, dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
        hud(`<b>Vzdálenost ${fmtNum(Math.hypot(dx,dy,dz),{dec:3})}</b> · XY ${fmtNum(Math.hypot(dx,dy),{dec:3})} · XZ ${fmtNum(Math.hypot(dx,dz),{dec:3})}<br>ΔX ${fmtNum(dx,{dec:3,sign:true})} ΔY ${fmtNum(dy,{dec:3,sign:true})} ΔZ ${fmtNum(dz,{dec:3,sign:true})} · úhel XY ${fmtNum(Math.atan2(dy,dx)*180/Math.PI,{dec:2})}°`); }
    }
    return orig.call(this,k);
  };
}
function hud(html){
  let e=$('#ce-hud'); if(!e){ e=document.createElement('div'); e.id='ce-hud'; $('#canvasWrap').appendChild(e); }
  e.innerHTML=html; e.hidden=!html;
}
let bboxOn=false;
function toggleBBox(){
  bboxOn=!bboxOn; $('#ce-bbox')&&$('#ce-bbox').classList.toggle('kvs-on',bboxOn); showBBox();
}
function showBBox(){
  let e=$('#ce-bb'); if(!bboxOn){ if(e) e.hidden=true; return; } const n=window.__kvLast; if(!n) return;
  if(!e){ e=document.createElement('div'); e.id='ce-bb'; $('#canvasWrap').appendChild(e); }
  const b=n.pathBounds||n.bounds, f=v=>fmtNum(v,{dec:3,sign:true}), g=v=>fmtNum(v,{dec:3});
  if(!b||!isFinite(b.min[0])){ e.textContent='Bez drah'; e.hidden=false; return; }
  e.innerHTML=`<b>Rozsah drah</b><table>${[0,1,2].map(i=>`<tr><td>${'XYZ'[i]}</td><td>${f(b.min[i])}</td><td>${f(b.max[i])}</td><td>${g(b.max[i]-b.min[i])}</td></tr>`).join('')}</table>`; e.hidden=false;
}
function simTo(k){ const s=K()._simTo; if(s) s(k); else { const r=$('#sim'); r.value=k; r.dispatchEvent(new Event('input',{bubbles:true})); } }
function stepTo(kind){
  const n=window.__kvLast; if(!n){ return; } const N=n.segStart.length; let k=+$('#sim').value|0; if(k>=N){ toast('Konec programu'); return; }
  if(kind==='move'){ simTo(k+1); return; }
  if(kind==='cut'){ let j=k; while(j<N&&n.segKind[j]===0) j++; simTo(Math.min(N,j+1)); return; }
  if(kind==='tool'){ const t=n.segTool[Math.min(k,N-1)]; let j=k; while(j<N&&n.segTool[j]===t) j++; while(j<N&&n.segKind[j]===0) j++; simTo(j<N?j:N); if(j>=N) toast('Poslední nástroj'); return; }
  if(kind==='z'){ const z0= k>0? segEnd(n,k-1)[2] : segBeg(n,0)[2]; let j=k; while(j<N){ const e=segEnd(n,j); if(n.segKind[j]!==0&&Math.abs(e[2]-z0)>1e-4&&Math.abs(segBeg(n,j)[2]-e[2])>1e-4) break; j++; } simTo(Math.min(N,j+1)); if(j>=N) toast('Žádná další úroveň Z'); }
}
function exportDXF(){
  const n=window.__kvLast; if(!n||!n.segStart.length){ toast('Žádné dráhy k exportu'); return; }
  const lay=['RAPID','FEED','ARC','CYCLE'], col=[2,7,4,6]; const o=['0','SECTION','2','HEADER','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','TABLES','0','TABLE','2','LAYER','70',String(lay.length)];
  lay.forEach((l,i)=>o.push('0','LAYER','2',l,'70','0','62',String(col[i]),'6','CONTINUOUS')); o.push('0','ENDTAB','0','ENDSEC','0','SECTION','2','ENTITIES');
  const P=n.pts, r=v=>(Math.round(v*10000)/10000).toString(); let cnt=0;
  for(let k=0;k<n.segStart.length;k++){ const s=n.segStart[k], L=n.segLen[k], ly=lay[n.segKind[k]]||'FEED';
    for(let j=1;j<L;j++){ const a=(s+j-1)*3, b=(s+j)*3; if(P[a]===P[b]&&P[a+1]===P[b+1]&&P[a+2]===P[b+2]) continue; o.push('0','LINE','8',ly,'10',r(P[a]),'20',r(P[a+1]),'30',r(P[a+2]),'11',r(P[b]),'21',r(P[b+1]),'31',r(P[b+2])); cnt++; } }
  o.push('0','ENDSEC','0','EOF'); download(o.join('\r\n'), docName().replace(/\.[^.]*$/,'')+'.dxf','application/dxf'); toast('DXF: '+cnt+' úseček (vrstvy RAPID, FEED, ARC, CYCLE)');
}
function fullScreen(){ const p=$('#viewPane'); if(document.fullscreenElement) document.exitFullscreen(); else if(p.requestFullscreen) p.requestFullscreen().catch(()=>toast('Celá obrazovka není dostupná',true)); }
function toggleSimCtl(){ const d=$('#dro'); d.hidden=!d.hidden; $('#ce-simctl')&&$('#ce-simctl').classList.toggle('kvs-on',!d.hidden); window.dispatchEvent(new Event('resize')); }
let toolHidden=false, toolGlass=false;
function toolLook(){ window.KlarViewSolid&&window.KlarViewSolid.setToolLook&&window.KlarViewSolid.setToolLook(toolHidden,toolGlass); $('#ce-toolvis')&&$('#ce-toolvis').classList.toggle('kvs-on',!toolHidden); $('#ce-toolglass')&&$('#ce-toolglass').classList.toggle('kvs-on',toolGlass); LS.set('ce.toollook',[toolHidden,toolGlass]); }
function dlgStock(){
  const S=window.KlarViewSolid, n=window.__kvLast; let st= S&&S.stockNow&&S.stockNow();
  if(!st&&n){ if(n.stock&&n.stock.min) st={min:n.stock.min.slice(),max:n.stock.max.slice()}; else if(n.pathBounds) st={min:n.pathBounds.min.slice(),max:n.pathBounds.max.slice(),guess:true}; }
  if(!st) st={min:[0,0,-20],max:[100,100,0]};
  const ov=S&&S.state&&S.state.stockOverride;
  const F=(id,v)=>`<input id="${id}" type="number" step="any" value="${+(+v).toFixed(3)}">`;
  const d=dialog('Nastavení obrobku',`<p class="muted">Rozměry polotovaru pro Solid model. ${ov?'<b>Používá se ruční nastavení.</b>':st.guess?'Polotovar není v programu (BLK FORM) – navržen podle drah.':'Načteno z BLK FORM.'}</p>
    <table class="ce-stock"><tr><th></th><th>min</th><th>max</th></tr>${[0,1,2].map(i=>`<tr><td>${'XYZ'[i]}</td><td>${F('sk-a'+i,st.min[i])}</td><td>${F('sk-b'+i,st.max[i])}</td></tr>`).join('')}</table>
    <div class="ce-row"><button type="button" id="sk-p">+5 %</button><button type="button" id="sk-m">−5 %</button><button type="button" id="sk-r">Zaokrouhlit</button><button type="button" id="sk-blk">Z programu (BLK FORM)</button></div>`,
    [{label:'Použít',primary:true,fn:()=>{ const g=(p,i)=>num(d,'#sk-'+p+i); const o={min:[0,1,2].map(i=>g('a',i)),max:[0,1,2].map(i=>g('b',i))}; if(o.min.some(v=>!isFinite(v))||o.max.some(v=>!isFinite(v))||[0,1,2].some(i=>o.max[i]<=o.min[i])){ d.sum('Neplatné rozměry'); return; } S.setStock(o); if(!solidOn()) S.setOn(true); d.closeDlg(); toast('Polotovar nastaven'); }}]);
  const get=()=>[0,1,2].map(i=>[num(d,'#sk-a'+i),num(d,'#sk-b'+i)]), set=v=>v.forEach((p,i)=>{ d.q('#sk-a'+i).value=+p[0].toFixed(3); d.q('#sk-b'+i).value=+p[1].toFixed(3); });
  const scale=k=>set(get().map(([a,b],i)=>{ const c=(a+b)/2, h=(b-a)/2*k; return i===2? [b-(b-a)*k, b] : [c-h,c+h]; }));
  d.q('#sk-p').onclick=()=>scale(1.05); d.q('#sk-m').onclick=()=>scale(0.95);
  d.q('#sk-r').onclick=()=>set(get().map(([a,b])=>[Math.floor(a),Math.ceil(b)]));
  d.q('#sk-blk').onclick=()=>{ S.setStock(null); d.closeDlg(); toast('Polotovar podle programu'); };
}

/* ================================================================ Porovnání souborů */
function diffLines(a,b){ // Myers – vrací pole operací {t:'=',a,b} | {t:'-',a} | {t:'+',b}
  const N=a.length, M=b.length, MAX=N+M, V=new Int32Array(2*MAX+2), trace=[]; const off=MAX+1;
  let found=false;
  for(let D=0;D<=MAX;D++){
    trace.push(V.slice());
    for(let k=-D;k<=D;k+=2){
      let x= (k===-D||(k!==D&&V[off+k-1]<V[off+k+1]))? V[off+k+1] : V[off+k-1]+1; let y=x-k;
      while(x<N&&y<M&&a[x]===b[y]){ x++; y++; } V[off+k]=x;
      if(x>=N&&y>=M){ found=true; break; }
    }
    if(found){ trace.push(V.slice()); break; }
    if(D>4000){ return null; }
  }
  const ops=[]; let x=N, y=M;
  for(let D=trace.length-2;D>=0;D--){
    const Vd=trace[D], k=x-y; let pk;
    if(k===-D||(k!==D&&Vd[off+k-1]<Vd[off+k+1])) pk=k+1; else pk=k-1;
    const px=Vd[off+pk], py=px-pk;
    while(x>px&&y>py){ ops.push({t:'=',a:x-1,b:y-1}); x--; y--; }
    if(D>0){ if(x===px) ops.push({t:'+',b:y-1}); else ops.push({t:'-',a:x-1}); }
    x=px; y=py;
  }
  return ops.reverse();
}
let cmp=null;
function startCompare(right, rightName){
  if(cmp) endCompare();
  const ov=document.createElement('div'); ov.id='ce-cmp'; ov.innerHTML=`<div class="ce-cmp-bar"><b>Porovnání</b><span id="ce-cmp-names"></span><span id="ce-cmp-cnt" class="muted"></span>
     <span class="sp"></span><button data-c="first" title="První rozdíl">${ic(ICON.first)}</button><button data-c="prev" title="Předchozí rozdíl (Ctrl+↑)">${ic(ICON.prev)}</button><button data-c="next" title="Další rozdíl (Ctrl+↓)">${ic(ICON.next)}</button><button data-c="last" title="Poslední rozdíl">${ic(ICON.last)}</button>
     <button data-c="left" title="Převzít rozdíl zprava do programu (Ctrl+←)">${ic(ICON.syncl)} Převzít</button><button data-c="right" title="Přepsat rozdíl vpravo podle programu (Ctrl+→)">${ic(ICON.syncr)}</button><button data-c="save" title="Uložit pravý soubor">Uložit pravý</button><button data-c="end" title="Konec porovnání (Esc)">${ic(ICON.close)} Konec</button></div>
     <div class="ce-cmp-body"><div class="ce-cmp-pane" id="ce-cmp-l"></div><div class="ce-cmp-pane" id="ce-cmp-r"></div></div>`;
  $('#main').appendChild(ov);
  cmp={right:right.replace(/\r\n?/g,'\n').split('\n'), name:rightName, cur:-1, ov};
  ov.querySelector('#ce-cmp-names').textContent=`${docName()} ⟷ ${rightName}`;
  ov.addEventListener('click',e=>{ const b=e.target.closest('button[data-c]'); if(!b) return; ({first:()=>go(0),last:()=>go(cmp.hunks.length-1),prev:()=>go(cmp.cur-1),next:()=>go(cmp.cur+1),left:()=>sync('L'),right:()=>sync('R'),save:()=>download(cmp.right.join('\r\n'),cmp.name),end:endCompare})[b.dataset.c](); });
  const l=ov.querySelector('#ce-cmp-l'), r=ov.querySelector('#ce-cmp-r'); let lock=false;
  l.addEventListener('scroll',()=>{ if(lock) return; lock=true; r.scrollTop=l.scrollTop; r.scrollLeft=l.scrollLeft; requestAnimationFrame(()=>lock=false); });
  r.addEventListener('scroll',()=>{ if(lock) return; lock=true; l.scrollTop=r.scrollTop; l.scrollLeft=r.scrollLeft; requestAnimationFrame(()=>lock=false); });
  render(); if(cmp.hunks.length) go(0); else toast('Soubory jsou shodné');
  function go(i){ if(!cmp.hunks.length) return; cmp.cur=Math.max(0,Math.min(cmp.hunks.length-1,i)); render(true); }
  cmp.go=go;
}
function render(scroll){
  const a=lines(), b=cmp.right; const ops=diffLines(a,b); if(!ops){ toast('Soubory se liší příliš – porovnání vzdáno',true); endCompare(); return; }
  // zarovnané řádky + bloky rozdílů
  const rows=[]; const hunks=[]; let h=null;
  for(let i=0;i<ops.length;i++){ const o=ops[i];
    if(o.t==='='){ h=null; rows.push({l:o.a,r:o.b}); continue; }
    if(!h){ h={row:rows.length, a0:o.t==='-'?o.a:null, b0:o.t==='+'?o.b:null, la:[], lb:[]}; hunks.push(h); }
    if(o.t==='-'){ if(h.a0==null) h.a0=o.a; h.la.push(o.a); } else { if(h.b0==null) h.b0=o.b; h.lb.push(o.b); }
  }
  // přepočet řádků: v bloku spáruj - a +
  const rows2=[]; let hi=0; let ri=0; const hrow=[];
  for(let i=0;i<ops.length;){ const o=ops[i];
    if(o.t==='='){ rows2.push({l:o.a,r:o.b}); i++; continue; }
    const la=[], lb=[]; while(i<ops.length&&ops[i].t!=='='){ (ops[i].t==='-'?la:lb).push(ops[i].t==='-'?ops[i].a:ops[i].b); i++; }
    const H=hunks[hi++]; H.row=rows2.length; const n=Math.max(la.length,lb.length); for(let j=0;j<n;j++) rows2.push({l:la[j],r:lb[j],d:true,h:hi-1});
    // kotvy pro synchronizaci
    H.aStart= la.length? la[0] : (rows2.slice().reverse().find(x=>x.l!=null&&!x.d)||{l:-1}).l+1; H.aLen=la.length;
    H.bStart= lb.length? lb[0] : (rows2.slice().reverse().find(x=>x.r!=null&&!x.d)||{r:-1}).r+1; H.bLen=lb.length;
  }
  cmp.hunks=hunks; if(cmp.cur>=hunks.length) cmp.cur=hunks.length-1;
  const cell=(arr,i,side,row)=>{ if(i==null) return `<div class="ce-r ce-gap${row.d&&row.h===cmp.cur?' cur':''}">&nbsp;</div>`;
    const t=arr[i]; let cls='ce-r'; if(row.d){ cls+=' diff'; if(row.h===cmp.cur) cls+=' cur'; }
    let html=esc(t); if(row.d&&row.l!=null&&row.r!=null){ const o=side==='l'?b[row.r]:a[row.l]; html=wordDiff(t,o); }
    return `<div class="${cls}"><i>${i+1}</i>${html||'&nbsp;'}</div>`; };
  const L=cmp.ov.querySelector('#ce-cmp-l'), R=cmp.ov.querySelector('#ce-cmp-r');
  L.innerHTML=rows2.map(r=>cell(a,r.l,'l',r)).join(''); R.innerHTML=rows2.map(r=>cell(b,r.r,'r',r)).join('');
  cmp.ov.querySelector('#ce-cmp-cnt').textContent= hunks.length? `rozdíl ${cmp.cur+1} / ${hunks.length}` : 'shodné';
  if(scroll&&cmp.cur>=0){ const el=L.children[hunks[cmp.cur].row]; if(el){ L.scrollTop=Math.max(0,el.offsetTop-L.clientHeight/3); } }
}
function wordDiff(t,o){ // zvýrazní odlišná slova
  const A=t.split(/(\s+)/), B=new Set(o.split(/\s+/)); return A.map(w=>/^\s+$/.test(w)||!w? esc(w) : B.has(w)? esc(w) : `<mark>${esc(w)}</mark>`).join('');
}
function sync(dir){
  if(!cmp||cmp.cur<0||!cmp.hunks[cmp.cur]) return; const H=cmp.hunks[cmp.cur];
  if(dir==='L'){ const a=lines(); a.splice(H.aStart,H.aLen,...cmp.right.slice(H.bStart,H.bStart+H.bLen)); applyLines(a); }
  else { const a=lines(); cmp.right.splice(H.bStart,H.bLen,...a.slice(H.aStart,H.aStart+H.aLen)); }
  render(true); if(cmp.hunks.length) cmp.go(cmp.cur); else toast('Soubory jsou shodné');
}
function endCompare(){ if(!cmp) return; cmp.ov.remove(); cmp=null; }
let original={name:'',text:''};
async function compareFile(){ const f=await pickFile(); if(f) startCompare(f.text, f.name); }
function compareOrig(){ if(!original.text){ toast('Původní verze není k dispozici'); return; } startCompare(original.text, docName()+' (při otevření)'); }

/* ================================================================ DNC – přenos přes sériový port (Web Serial) */
const DNC_DEF={baud:9600, dataBits:7, parity:'even', stopBits:2, flow:'xon', eol:'crlf', start:'', end:'', idle:5, upper:false, ascii:true};
const dncCfg=()=>Object.assign({},DNC_DEF,LS.get('dnc',{}));
let port=null;
async function getPort(){
  if(!('serial' in navigator)){ toast('Prohlížeč nepodporuje sériový port – použij Chrome nebo Edge na počítači (https)',true); return null; }
  if(port) return port; const ps=await navigator.serial.getPorts(); port= ps[0] || await navigator.serial.requestPort().catch(()=>null); return port;
}
function ctrlChars(s){ return String(s||'').replace(/\\x([0-9a-f]{2})/gi,(m,h)=>String.fromCharCode(parseInt(h,16))).replace(/\bDC([1-4])\b/g,(m,n)=>String.fromCharCode(16+ +n)).replace(/\b%\b/g,'%'); }
async function openPort(c){ const p=await getPort(); if(!p) return null; try{ await p.open({baudRate:+c.baud, dataBits:+c.dataBits, parity:c.parity, stopBits:+c.stopBits, flowControl:c.flow==='hw'?'hardware':'none', bufferSize:4096}); }catch(e){ if(!/already open/i.test(e.message)){ toast('Port nelze otevřít: '+e.message,true); return null; } } return p; }
function progressDlg(title){ const d=dialog(title,`<div class="ce-prog"><div id="pg-bar"></div></div><p id="pg-t" class="muted">Připravuji…</p>`,[{label:'Stop',fn:()=>{ d.stop=true; }}],{small:true, noAutofocus:true}); d.stop=false; d.set=(t,f)=>{ d.q('#pg-t').textContent=t; if(f!=null) d.q('#pg-bar').style.width=(f*100).toFixed(1)+'%'; }; return d; }
async function dncSend(){
  const c=dncCfg(); let t=text(); if(c.upper) t=t.toUpperCase(); if(c.ascii) t=deaccent(t);
  t=t.replace(/\n/g, c.eol==='crlf'?'\r\n':c.eol==='cr'?'\r':'\n'); t=ctrlChars(c.start)+t+(t.endsWith('\n')||t.endsWith('\r')?'':(c.eol==='crlf'?'\r\n':'\n'))+ctrlChars(c.end);
  const p=await openPort(c); if(!p) return; const d=progressDlg('Odesílání – '+docName());
  const data=new TextEncoder().encode(t); let paused=false, reader=null;
  try{
    if(c.flow==='xon'&&p.readable){ reader=p.readable.getReader(); (async()=>{ try{ for(;;){ const {value,done}=await reader.read(); if(done) break; for(const b of value){ if(b===0x13) paused=true; else if(b===0x11) paused=false; } } }catch(e){} })(); }
    const w=p.writable.getWriter(); const chunk=Math.max(16,Math.round(+c.baud/100)); let i=0; const t0=Date.now();
    while(i<data.length&&!d.stop){ if(paused){ d.set('Pozastaveno strojem (XOFF)…'); await new Promise(r=>setTimeout(r,50)); continue; }
      const part=data.subarray(i,i+chunk); await w.write(part); i+=part.length; d.set(`Odesláno ${i} / ${data.length} B`, i/data.length);
      const ideal=(i*10)/(+c.baud)*1000; const ahead=ideal-(Date.now()-t0); if(ahead>20) await new Promise(r=>setTimeout(r,ahead)); }
    w.releaseLock(); d.set(d.stop?'Přerušeno':'Hotovo – odesláno '+data.length+' B', 1);
  }catch(e){ d.set('Chyba: '+e.message); }
  finally{ try{ if(reader){ await reader.cancel(); reader.releaseLock(); } }catch(e){} try{ await p.close(); }catch(e){} }
}
async function dncRecv(){
  const c=dncCfg(); const p=await openPort(c); if(!p) return; const d=progressDlg('Příjem programu');
  const chunks=[]; let total=0, last=Date.now(), started=false; const reader=p.readable.getReader();
  d.set('Čekám na data – spusť odesílání na stroji…');
  const timer=setInterval(()=>{ if(started&&Date.now()-last>c.idle*1000) d.stop=true; if(d.stop) reader.cancel().catch(()=>{}); },200);
  try{ for(;;){ const {value,done}=await reader.read(); if(done||d.stop) break; if(value&&value.length){ started=true; last=Date.now(); chunks.push(value); total+=value.length; d.set('Přijato '+total+' B'); } } }catch(e){}
  clearInterval(timer); try{ reader.releaseLock(); await p.close(); }catch(e){}
  if(!total){ d.set('Nic nepřijato'); return; }
  const buf=new Uint8Array(total); let o=0; chunks.forEach(ch=>{ buf.set(ch,o); o+=ch.length; });
  let s=decode(buf).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').replace(/\r\n?/g,'\n'); const m=/BEGIN\s+PGM\s+(\S+)/i.exec(s); const name=(m?m[1]:'PRIJEM')+(m?'.H':'.NC');
  d.set('Přijato '+total+' B – otevírám jako '+name,1); setTimeout(()=>d.closeDlg(),600);
  const ld=K()._load; if(ld) ld(new TextEncoder().encode(s), name); else applyLines(s.split('\n'));
}
function dlgDnc(){
  const c=dncCfg();
  const d=dialog('Nastavení přenosu (RS-232)',`<p class="muted">Přenos běží přímo z prohlížeče přes USB–RS232 převodník (Chrome/Edge na počítači, stránka přes https). Nastavení musí odpovídat stroji.</p>
   <div class="grid2">
    <label>Rychlost [Bd]<select id="dn-baud">${[1200,2400,4800,9600,19200,38400,57600,115200].map(b=>`<option${b==c.baud?' selected':''}>${b}</option>`).join('')}</select></label>
    <label>Datové bity<select id="dn-db"><option${c.dataBits==7?' selected':''}>7</option><option${c.dataBits==8?' selected':''}>8</option></select></label>
    <label>Parita<select id="dn-par"><option value="none">žádná</option><option value="even">sudá (even)</option><option value="odd">lichá (odd)</option></select></label>
    <label>Stop bity<select id="dn-sb"><option${c.stopBits==1?' selected':''}>1</option><option${c.stopBits==2?' selected':''}>2</option></select></label>
    <label>Řízení toku<select id="dn-flow"><option value="xon">XON/XOFF (software)</option><option value="hw">RTS/CTS (hardware)</option><option value="none">žádné</option></select></label>
    <label>Konec řádku<select id="dn-eol"><option value="crlf">CR LF</option><option value="lf">LF</option><option value="cr">CR</option></select></label>
    <label>Znaky na začátek<input id="dn-st" value="${esc(c.start)}" placeholder="např. %  nebo \\x12"></label>
    <label>Znaky na konec<input id="dn-en" value="${esc(c.end)}" placeholder="např. \\x03 nebo \\x14"></label>
    <label>Konec příjmu po nečinnosti [s]<input id="dn-idle" type="number" min="1" max="120" value="${c.idle}"></label>
   </div>
   <div class="opts"><label><input type="checkbox" id="dn-asc"${c.ascii?' checked':''}> odeslat bez diakritiky</label><label><input type="checkbox" id="dn-up"${c.upper?' checked':''}> převést na velká písmena</label></div>`,
   [{label:'Vybrat port…',fn:async()=>{ if(!('serial' in navigator)){ d.sum('Prohlížeč nepodporuje Web Serial'); return; } try{ port=await navigator.serial.requestPort(); const i=port.getInfo(); d.sum('Port vybrán'+(i.usbVendorId?` (USB ${i.usbVendorId.toString(16)}:${(i.usbProductId||0).toString(16)})`:'')); }catch(e){ d.sum('Port nevybrán'); } }},
    {label:'Uložit',primary:true,fn:()=>{ LS.set('dnc',{baud:+d.q('#dn-baud').value, dataBits:+d.q('#dn-db').value, parity:d.q('#dn-par').value, stopBits:+d.q('#dn-sb').value, flow:d.q('#dn-flow').value, eol:d.q('#dn-eol').value, start:d.q('#dn-st').value, end:d.q('#dn-en').value, idle:Math.max(1,num(d,'#dn-idle')||5), ascii:d.q('#dn-asc').checked, upper:d.q('#dn-up').checked}); toast('Nastavení přenosu uloženo'); d.closeDlg(); }}],{wide:true});
  d.q('#dn-par').value=c.parity; d.q('#dn-flow').value=c.flow; d.q('#dn-eol').value=c.eol;
}

/* ================================================================ klávesové zkratky */
function keys(e){
  const k=e.key, ctl=e.ctrlKey||e.metaKey, inDlg=e.target.closest&&e.target.closest('dialog');
  if(cmp&&!inDlg){
    if(k==='Escape'){ e.preventDefault(); endCompare(); return; }
    if(ctl&&k==='ArrowDown'){ e.preventDefault(); cmp.go(cmp.cur+1); return; } if(ctl&&k==='ArrowUp'){ e.preventDefault(); cmp.go(cmp.cur-1); return; }
    if(ctl&&k==='ArrowLeft'){ e.preventDefault(); sync('L'); return; } if(ctl&&k==='ArrowRight'){ e.preventDefault(); sync('R'); return; }
  }
  if(inDlg) return;
  const lk=k.length===1?k.toLowerCase():k;
  const map= ctl&&e.shiftKey ? {u:()=>setCase(false), p:()=>$('#ce-plotwin')&&$('#ce-plotwin').click(), l:dlgToolList, m:dlgMath}
           : ctl&&e.altKey ? {}
           : ctl ? {p:doPrint, m:dlgRange, j:()=>K().goto&&K().goto(), u:()=>setCase(true), e:()=>renumber(), k:dlgCalc}
           : e.altKey ? {}
           : {F1:dlgKeys, F2:dlgMacroInsertCur, F9:()=>$('#ce-plotwin')&&$('#ce-plotwin').click()};
  const f=map[lk]; if(f){ e.preventDefault(); e.stopPropagation(); f(); }
}
function dlgMacroInsertCur(){ dlgMacroInsert(); }
function dlgKeys(){
  const K=[['Soubor',[['Ctrl+O','Otevřít'],['Ctrl+S','Uložit'],['Ctrl+Shift+S','Uložit jako'],['Ctrl+P','Tisk programu / výběru'],['F1','Tento přehled']]],
    ['Editace',[['Ctrl+Z / Ctrl+Y','Zpět / znovu'],['Ctrl+C / X / V','Kopírovat / vyjmout / vložit'],['Ctrl+A','Vybrat vše'],['Ctrl+M','Označit / smazat rozsah'],['Ctrl+U','VELKÁ písmena'],['Ctrl+Shift+U','malá písmena']]],
    ['Hledání',[['Ctrl+F','Najít'],['F3 / Shift+F3','Další / předchozí výskyt'],['Ctrl+H','Nahradit'],['Ctrl+Shift+H','Hromadné nahrazení'],['Ctrl+G / Ctrl+J','Přejít na řádek / blok N'],['Alt+PgDn / Alt+PgUp','Další / předchozí TOOL CALL']]],
    ['NC funkce',[['Ctrl+E','Přečíslovat bloky (Ctrl+T si prohlížeč nechává pro novou záložku)'],['Ctrl+Shift+M','Matematické funkce'],['Ctrl+Shift+L','Seznam nástrojů'],['Ctrl+K','Kalkulačka'],['F2','Vložit vybrané makro']]],
    ['Backplot',[['F9 / Ctrl+Shift+P','Okno backplotu zobrazit / skrýt'],['Mezerník','Spustit / zastavit simulaci'],['F, dvojklik','Celý program do okna'],['Kolečko myši','Přiblížit / oddálit']]],
    ['Porovnání',[['Ctrl+↓ / Ctrl+↑','Další / předchozí rozdíl'],['Ctrl+←','Převzít rozdíl zprava do programu'],['Ctrl+→','Přepsat rozdíl vpravo'],['Esc','Konec porovnání']]]];
  dialog('Klávesové zkratky',`<div class="ce-keys">${K.map(([h,r])=>`<div><h3>${h}</h3><table>${r.map(([k,t])=>`<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t)}</td></tr>`).join('')}</table></div>`).join('')}</div>`,[],{wide:true,noAutofocus:true});
}

/* ================================================================ sestavení UI */
function build(){
  const pE=panel('edit'), pN=panel('nc'), pP=panel('plot'), pF=panel('file');
  if(!pE||!pN||!pP) return false;
  // Soubor
  pF.appendChild(group('Nápověda',[{cmd:'ceKeys',icon:'keys',label:'Zkratky',title:'Přehled klávesových zkratek (F1)'}]));
  pF.insertBefore(group('Tisk a vložení',[[{cmd:'cePrint',icon:'print',label:'Tisk',title:'Tisk programu nebo výběru (Ctrl+P)'},{cmd:'ceInsFile',icon:'fileins',label:'Vložit soubor',title:'Vložit soubor na pozici kurzoru'},{cmd:'ceAppFile',icon:'fileapp',label:'Připojit soubor',title:'Připojit soubor na konec programu'}]]), pF.lastChild);
  // Editor
  const first=pE.querySelector('.rgroup');
  pE.insertBefore(group('Schránka',[[{cmd:'ceCopy',icon:'copy',label:'Kopírovat',title:'Kopírovat (Ctrl+C)'},{cmd:'ceCut',icon:'cut',label:'Vyjmout',title:'Vyjmout (Ctrl+X)'},{cmd:'cePaste',icon:'paste',label:'Vložit',title:'Vložit (Ctrl+V)'}],[{cmd:'ceSelAll',icon:'selall',label:'Vybrat vše',title:'Vybrat vše (Ctrl+A)'},{cmd:'ceRange',icon:'range',label:'Rozsah…',title:'Označit / smazat rozsah (Ctrl+M)'},{cmd:'cePrint',icon:'print',label:'Tisk',title:'Tisk (Ctrl+P)'}]]), first.nextSibling);
  // NC funkce
  const ncFirst=pN.querySelector('.rgroup');
  pN.insertBefore(group('Vložit / vyjmout',[[{cmd:'ceSkip',icon:'skip',label:'Přeskočit bloky',title:'Vložit znak přeskočení / před vybrané bloky'},{cmd:'ceUnskip',icon:'unskip',label:'Zrušit přeskočení',title:'Odstranit znaky přeskočení bloku (výběr nebo celý program)'},{cmd:'ceBlank',icon:'blank',label:'Prázdné řádky',title:'Odstranit prázdné řádky'}],[{cmd:'ceNoComm',icon:'nocomm',label:'Vymazat komentáře',title:'Odstranit komentáře ; a řádky * -'},{cmd:'ceInsText',icon:'instext',label:'Vložit text',title:'Vložit text do řádků'},{cmd:'ceDelText',icon:'deltext',label:'Vymazat text',title:'Vymazat text z řádků'}],[{cmd:'ceUpper',icon:'upper',label:'VELKÁ',title:'Velká písmena (Ctrl+U)'},{cmd:'ceLower',icon:'lower',label:'malá',title:'Malá písmena (Ctrl+Shift+U)'}]]), ncFirst.nextSibling);
  pN.appendChild(group('Změnit',[[{cmd:'ceMath',icon:'math',label:'Matematika',title:'Jednoduché matematické funkce (Ctrl+Shift+M)'},{cmd:'ceFeed',icon:'feed',label:'Posuv %',title:'Nastavení posuvu v procentech'},{cmd:'ceSpeed',icon:'spindle',label:'Otáčky %',title:'Upravit otáčky v procentech'}],[{cmd:'ceRot',icon:'rotate',label:'Natočení',title:'Natočit konturu kolem středu'},{cmd:'ceMir',icon:'mirror',label:'Zrcadlení',title:'Zrcadlit konturu podle osy'},{cmd:'ceShift',icon:'shift',label:'Posunutí',title:'Posunout konturu o X/Y/Z'}],[{cmd:'ceIso',icon:'iso',label:'Na ISO',title:'Převést program Heidenhain na Sinumerik / ISO'},{cmd:'ceCalc',icon:'calc',label:'Kalkulačka',title:'Kalkulačka (Ctrl+K)'}]]));
  pN.appendChild(group('Informace',[[{cmd:'info',icon:'stats',label:'Statistiky drah',title:'Rozsah X/Y/Z, čas obrábění, varování'},{cmd:'ceTools',icon:'toollist',label:'Seznam nástrojů',title:'Vytvořit seznam nástrojů (Ctrl+Shift+L)'}]]));
  const mg=group('Makra',[{cmd:'ceMacroIns',icon:'macroins',label:'Vložit makro',title:'Vložit vybrané makro (F2)'},[{cmd:'ceMacroNew',icon:'macronew',label:'Z textu',title:'Vytvořit makro z vybraného textu'},{cmd:'ceMacroFind',icon:'macrofind',label:'Vyhledat',title:'Vyhledat makro v programu'},{cmd:'ceMacroSet',icon:'macroset',label:'Nastavení',title:'Nastavení maker'}]]);
  const lab=document.createElement('label'); lab.className='rsel'; lab.title='Vybrané makro'; lab.innerHTML='<select id="ce-macro" aria-label="Makro"></select><span>Název makra</span>'; mg.querySelector('.rbtns').insertBefore(lab,mg.querySelector('.rbtns').firstChild);
  pN.appendChild(mg);
  // Backplot
  const view=[...pP.querySelectorAll('.rgroup')].find(g=>g.querySelector('[data-cmd="view-iso"]'));
  if(view){ const rb=view.querySelector('.rbtns'); const col=document.createElement('div'); col.className='ce-col';
    [{cmd:'view-left',icon:'vleft',label:'Zleva',title:'Pohled zleva (YZ)'},{cmd:'view-back',icon:'vback',label:'Zezadu',title:'Pohled zezadu (XZ)'},{cmd:'view-bottom',icon:'vbottom',label:'Zespodu',title:'Pohled zespodu (XY)'}].forEach(b=>col.appendChild(mkBtn(b)));
    const col2=document.createElement('div'); col2.className='ce-col'; [{cmd:'ceZoomIn',icon:'zoomin',label:'Přiblížit',title:'Přiblížit (kolečko myši)'},{cmd:'ceZoomOut',icon:'zoomout',label:'Oddálit',title:'Oddálit (kolečko myši)'},{cmd:'ceFull',icon:'full',label:'Celá obrazovka',title:'Backplot na celou obrazovku'}].forEach(b=>col2.appendChild(mkBtn(b)));
    rb.appendChild(col); rb.appendChild(col2); }
  const solidG=$('#kvs-toggle')&&$('#kvs-toggle').closest('.rgroup');
  const anal=group('Analýza',[[{id:'ce-measure',cmd:'ceMeasure',icon:'measure',label:'Změřit',title:'Změřit vzdálenost mezi dvěma body dráhy (konce bloků)'},{id:'ce-bbox',cmd:'ceBBox',icon:'bbox',label:'Rozsah drah',title:'Zobrazit rozsah (hraniční box) drah'},{cmd:'ceDxf',icon:'dxf',label:'Export DXF',title:'Exportovat dráhy jako DXF'}],[{cmd:'ceNMove',icon:'nmove',label:'Další pohyb',title:'Přejít na další pohyb'},{cmd:'ceNCut',icon:'ncut',label:'Další řez',title:'Přejít na další řezný pohyb'},{cmd:'ceNZ',icon:'nz',label:'Další Z',title:'Přejít na další úroveň Z'}],[{cmd:'ceNTool',icon:'ntool',label:'Další nástroj',title:'Přejít na další nástroj'},{id:'ce-simctl',cmd:'ceSimCtl',icon:'simctl',label:'Ovládání',title:'Zobrazit / skrýt panel ovládání simulace',cls:'kvs-on'}]]);
  if(solidG){ pP.insertBefore(anal,solidG); const rb=solidG.querySelector('.rbtns'); const col=document.createElement('div'); col.className='ce-col';
    [{id:'ce-toolvis',cmd:'ceToolVis',icon:'toolvis',label:'Nástroj',title:'Zobrazit / skrýt nástroj v Solid modelu',cls:'kvs-on'},{id:'ce-toolglass',cmd:'ceToolGlass',icon:'toolglass',label:'Průhledný',title:'Zobrazit nástroj průhledně'},{cmd:'ceRegen',icon:'regen',label:'Přepočítat',title:'Přepočítat Solid model'}].forEach(b=>col.appendChild(mkBtn(b)));
    rb.appendChild(col); const st=mkBtn({cmd:'ceStock',icon:'stockset',label:'Obrobek',title:'Nastavení obrobku (polotovaru) pro Solid'}); rb.appendChild(st); }
  else pP.appendChild(anal);
  // Porovnání
  const pC=addTab('cmp','Porovnání');
  pC.appendChild(group('Porovnání souborů',[{cmd:'ceCmpFile',icon:'cmpfile',label:'Se souborem',title:'Porovnat program s jiným souborem'},{cmd:'ceCmpOrig',icon:'cmporig',label:'S otevřenou verzí',title:'Porovnat se stavem při otevření (co jsem změnil)'}]));
  pC.appendChild(group('Přejít',[[{cmd:'ceCmpFirst',icon:'first',label:'První rozdíl'},{cmd:'ceCmpPrev',icon:'prev',label:'Předchozí',title:'Předchozí rozdíl (Ctrl+↑)'},{cmd:'ceCmpNext',icon:'next',label:'Další',title:'Další rozdíl (Ctrl+↓)'}],[{cmd:'ceCmpLast',icon:'last',label:'Poslední rozdíl'}]]));
  pC.appendChild(group('Synchronizace',[{cmd:'ceCmpL',icon:'syncl',label:'Převzít zprava',title:'Převzít rozdíl z pravého souboru do programu (Ctrl+←)'},{cmd:'ceCmpR',icon:'syncr',label:'Přepsat vpravo',title:'Přepsat rozdíl v pravém souboru (Ctrl+→)'},{cmd:'ceCmpEnd',icon:'close',label:'Konec',title:'Konec porovnání (Esc)'}]));
  // Přenos
  const pT=addTab('dnc','Přenos');
  pT.appendChild(group('Přenos RS-232',[{cmd:'ceSend',icon:'send',label:'Odeslat',title:'Odeslat program do stroje'},{cmd:'ceRecv',icon:'recv',label:'Přijmout',title:'Přijmout program ze stroje'},{cmd:'ceDncSet',icon:'port',label:'Nastavení',title:'Nastavení sériového přenosu'}]));
  pT.appendChild(group('Převod',[{cmd:'ceIso',icon:'iso',label:'Heidenhain → ISO',title:'Převést program na Sinumerik / ISO'}]));
  refreshMacroSel(); $('#ce-macro').addEventListener('change',e=>LS.set('ce.macro',+e.target.value));
  return true;
}
function commands(){
  reg({cePrint:doPrint, ceInsFile:()=>insertFile(false), ceAppFile:()=>insertFile(true), ceCopy:()=>clip('copy'), ceCut:()=>clip('cut'), cePaste:()=>clip('paste'), ceSelAll:()=>clip('all'), ceRange:dlgRange,
    ceSkip:addSkip, ceUnskip:delSkip, ceBlank:delBlank, ceNoComm:delComments, ceInsText:()=>dlgText(false), ceDelText:()=>dlgText(true), ceUpper:()=>setCase(true), ceLower:()=>setCase(false),
    ceMath:dlgMath, ceFeed:()=>dlgPercent('F'), ceSpeed:()=>dlgPercent('S'), ceCalc:dlgCalc, ceRot:()=>dlgTransform('rot'), ceMir:()=>dlgTransform('mir'), ceShift:()=>dlgTransform('shift'), ceIso:dlgIso,
    ceTools:dlgToolList, ceMacroIns:()=>dlgMacroInsert(), ceMacroNew:macroFromSel, ceMacroFind:macroFind, ceMacroSet:dlgMacroSettings,
    ceZoomIn:()=>zoom(1), ceZoomOut:()=>zoom(-1), ceFull:fullScreen, ceMeasure:toggleMeasure, ceBBox:toggleBBox, ceDxf:exportDXF, ceNMove:()=>stepTo('move'), ceNCut:()=>stepTo('cut'), ceNZ:()=>stepTo('z'), ceNTool:()=>stepTo('tool'), ceSimCtl:toggleSimCtl,
    ceToolVis:()=>{ toolHidden=!toolHidden; toolLook(); }, ceToolGlass:()=>{ toolGlass=!toolGlass; toolLook(); }, ceRegen:()=>{ const S=window.KlarViewSolid; if(S){ if(!solidOn()) S.setOn(true); S.rebuild(); toast('Solid přepočítán'); } }, ceStock:dlgStock,
    ceCmpFile:compareFile, ceCmpOrig:compareOrig, ceCmpFirst:()=>cmp&&cmp.go(0), ceCmpPrev:()=>cmp&&cmp.go(cmp.cur-1), ceCmpNext:()=>cmp&&cmp.go(cmp.cur+1), ceCmpLast:()=>cmp&&cmp.go(cmp.hunks.length-1), ceCmpL:()=>sync('L'), ceCmpR:()=>sync('R'), ceCmpEnd:endCompare,
    ceKeys:dlgKeys, ceSend:dncSend, ceRecv:dncRecv, ceDncSet:dlgDnc});
}
function boot(){
  if(!window.__kvCmd||!ed()){ return setTimeout(boot,100); }
  commands(); if(!build()) return;
  // tlačítka ve stejném stylu jako ostatní (ikony z KlarView se nevkládají – máme vlastní)
  document.addEventListener('keydown',keys,true);
  // zapamatovat stav souboru při otevření (pro porovnání)
  const snap=()=>{ original={name:docName(), text:text()}; };
  snap(); window.addEventListener('kv:loaded',()=>setTimeout(snap,30));
  window.addEventListener('kv:parsed',()=>{ if(bboxOn) showBBox(); setTimeout(onPickWrap,0); });
  onPickWrap();
  const tl=LS.get('ce.toollook',[false,false]); toolHidden=!!tl[0]; toolGlass=!!tl[1]; setTimeout(toolLook,500);
  if(!$('.rpanel.on')) K()._tab&&K()._tab('edit');
  // tlačítko krokování i v panelu simulace
  const sb=$('#simbar .simbtns'); if(sb){ [['ceNCut','ncut','Další řezný pohyb'],['ceNZ','nz','Další úroveň Z'],['ceNTool','ntool','Další nástroj']].forEach(([c,i,t])=>{ const b=document.createElement('button'); b.type='button'; b.dataset.cmd=c; b.title=t; b.className='ce-sb'; b.innerHTML=ic(ICON[i]); sb.insertBefore(b,$('#sim-speed')); }); }
}
window.CNCEdit={hhTransform, hhToIso, mathApply, diffLines, calcEval, macroExpand, splitHH, fmtNum};
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>setTimeout(boot,0)); else setTimeout(boot,0);
})();
