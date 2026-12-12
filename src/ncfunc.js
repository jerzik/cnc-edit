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
  win:'<path d="M3 5.5l7-1v7H3zM11 4.4 21 3v8.5H11zM3 12.5h7v7l-7-1zM11 12.5h10V21l-10-1.4z"/>',
  folder:'<path d="M3 6h6l2 2h10v11H3z"/><path d="M3 10h18"/>',
  isohh:'<path d="M13 6h7v12h-7z"/><path d="M4 9h6M4 13h6M4 17h4"/><path d="M13 12h-3l1.5-1.5M10 12l1.5 1.5"/>',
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
/* ================================================================ ISO / Sinumerik → Heidenhain Klartext */
function isoToHh(src, o){
  o=o||{};
  const L=src.replace(/\r\n?/g,'\n').split('\n'), out=[], warn=[];
  const W=(i,m)=>warn.push(`ř. ${i+1}: ${m}`);
  const f=v=>fmtNum(v,{dec:3,trim:true,sign:true});
  const fu=v=>fmtNum(v,{dec:3,trim:true});
  const cm=t=>'; '+deaccent(String(t)).replace(/[;~]/g,' ').replace(/\s+/g,' ').trim();
  let name=(o.name||'PROGRAM').replace(/\.[^.]*$/,''), inch=false;
  const pos=[0,0,0]; let abs=true, motion=null, comp='R0', compOut=null, feed=null, lastF=null, plane=17;
  let tool=null, toolS=null, pendTool=false, spin=null, lastMove=-1, cyc=null, ended=false;
  const pendM=[]; const bb={x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity,z0:Infinity,cut:false};
  const emit=s=>{ out.push(s); return out.length-1; };
  const isMove=s=>/^(L|C|CR|CP|CC)\b/.test(s);
  function flushTool(){ if(!pendTool) return; let s='TOOL CALL '+(tool!=null? (/^\d+$/.test(tool)? tool : '"'+tool+'"')+' ' : '')+'Z'+(toolS!=null?' S'+fu(toolS):''); emit(s); pendTool=false; toolS=null; }
  function addM(s){ if(pendM.length){ s+=' '+pendM.join(' '); pendM.length=0; } return s; }
  function track(p,cut){ if(!cut) return; bb.cut=true; bb.x0=Math.min(bb.x0,p[0]); bb.x1=Math.max(bb.x1,p[0]); bb.y0=Math.min(bb.y0,p[1]); bb.y1=Math.max(bb.y1,p[1]); bb.z0=Math.min(bb.z0,p[2]); }
  // první řádky: jméno programu
  if(!o.force) for(const l of L.slice(0,6)){ let m;
    if(m=/^\s*%_N_([A-Z0-9_]+?)_(MPF|SPF)/i.exec(l)) { name=m[1]; break; }
    if(m=/^\s*O\d+\s*\(\s*([^)]+)\)/i.exec(l)) { name=m[1]; break; }
    if(m=/^\s*%\s*([A-Z_][A-Z0-9_]*)\s*$/i.exec(l)) { name=m[1]; break; } }
  name=deaccent(name).toUpperCase().replace(/[^A-Z0-9_-]+/g,'_').replace(/^_+|_+$/g,'')||'PROGRAM';
  if(/\bG20\b|\bG70\b/.test(src.replace(/\([^)]*\)|;.*$/gm,''))) inch=true;
  const hasM6=/\bM0?6\b/i.test(src.replace(/\([^)]*\)|;.*$/gm,''));
  const NUM='[+-]?(?:\\d+\\.?\\d*|\\.\\d+)';
  const RX=new RegExp('(CR|RND|CHR|CHF|TURN|[A-Z])\\s*(=)?\\s*(?:(AC|IC)\\s*\\(\\s*('+NUM+')\\s*\\)|('+NUM+'))','g');
  for(let i=0;i<L.length;i++){
    let raw=L[i]; let comment=[];
    raw=raw.replace(/(?<![A-Z_]{2}|[A-Z_]{2}\d+)\(([^)]*)\)/gi,(m,t)=>{ if(t.trim()) comment.push(t.trim()); return ' '; });
    const sc=raw.indexOf(';'); if(sc>=0){ const t=raw.slice(sc+1).trim(); if(t) comment.push(t); raw=raw.slice(0,sc); }
    raw=raw.replace(/MSG\s*\(\s*"([^"]*)"\s*\)/i,(m,t)=>{ if(t.trim()) comment.push(t.trim()); return ' '; });
    let s=raw.trim().toUpperCase();
    s=s.replace(/^\/\s*/,''); // přeskočení bloku – ztrácí se
    if(/^%|^O\d+\s*$|^\$/.test(s)){ if(comment.length) emit(cm(comment.join(' '))); continue; }
    s=s.replace(/^N\d+\s*/,'');
    if(/^[A-Z_][A-Z0-9_]*:\s*$/.test(s)){ emit(cm('ZNACKA '+s)); W(i,'návěští '+s+' – skoky převeď ručně (LBL)'); continue; }
    const cmt= comment.length? ' '+cm(comment.join(' ')) : '';
    if(!s){ if(comment.length) emit(cm(comment.join(' '))); continue; }
    // nástroj se jménem T="..."
    let tName=null; s=s.replace(/\bT\s*=\s*"([^"]+)"/,(m,t)=>{ tName=t; return ' '; });
    // Fanuc ,R ,C
    let rnd=null, chf=null; s=s.replace(/,\s*R\s*([+-]?(?:\d+\.?\d*|\.\d+))/,(m,v)=>{ rnd=+v; return ' '; }).replace(/,\s*C\s*([+-]?(?:\d+\.?\d*|\.\d+))/,(m,v)=>{ chf=+v; return ' '; });
    if(/\b(CYCLE\d+|POCKET\d|SLOT\d|HOLES\d|MCALL|CALL|IF|GOTO[FB]?|DEF|REPEAT|WHILE|FOR|TRANS|ATRANS|ROT|AROT|MIRROR|SCALE|SUPA|TRAORI|CYCLE800|L\d+\s*P)\b|#|\bM98\b|\bM99\b/.test(s)){
      emit(cm('NEPREVEDENO: '+L[i].trim())); W(i,'nepřevedeno – '+L[i].trim().slice(0,50)); continue; }
    const w={G:[],M:[]}; let left=s.replace(RX,(m,ad,eq,acic,v1,v2)=>{ const v=+(v1!=null?v1:v2); if(ad==='G') w.G.push(v); else if(ad==='M') w.M.push(v); else { w[ad]=v; if(acic) w[ad+'_'+acic]=1; } return ' '; }).trim();
    if(left){ emit(cm('NEPREVEDENO: '+L[i].trim())); W(i,'nerozpoznaný zápis „'+left.slice(0,20)+'“ – blok nepřeveden'); continue; }
    if(tName!=null) w.T=tName;
    // G kódy
    let dwell=null, refRet=false, cycNew=null;
    for(const g of w.G){
      if(g===0||g===1||g===2||g===3) motion=g;
      else if(g===90) abs=true; else if(g===91) abs=false;
      else if(g===40) comp='R0'; else if(g===41) comp='RL'; else if(g===42) comp='RR';
      else if(g===17) plane=17; else if(g===18||g===19){ plane=g; W(i,'rovina G'+g+' – převod podporuje jen G17 (XY)'); }
      else if(g===20||g===70||g===21||g===71||g===94||g===97||g===49||g===43||g===64||g===61||g===60||g===642||g===601||g===15) {}
      else if(g===4) dwell=true;
      else if(g>=54&&g<=59||g===505||(g>54&&g<60)){ emit(cm('G'+g+' - VZTAZNY BOD NASTAVIT NA STROJI')); W(i,'G'+g+' – nulový bod nastav na řízení (tabulka předvoleb / CYCL DEF 247)'); }
      else if(g===53||g===28){ refRet=true; }
      else if(g===80){ cyc=null; }
      else if(g===98||g===99){ if(cyc) cyc.ret=g; else w._ret=g; }
      else if(g===81||g===82||g===83||g===73){ cycNew=g; }
      else if(g===95){ W(i,'G95 (posuv na otáčku) – Heidenhain: FU, zkontroluj'); }
      else { W(i,'G'+g+' nepřevedeno'); }
    }
    if(dwell){ const t= w.P!=null? w.P/1000 : w.X!=null? w.X : w.F!=null? w.F : 0; emit('CYCL DEF 9.0 CASOVA PRODLEVA'); emit('CYCL DEF 9.1 V.CAS '+fu(t)+cmt); W(i,'prodleva G4 → cyklus 9 – zkontroluj jednotky (P = ms u Fanuc, F/X = s)'); continue; }
    // nástroj, otáčky
    if(w.T!=null){ tool=String(w.T); if(!hasM6) pendTool=true; }
    if(w.M.includes(6)){ if(tool==null) W(i,'M6 bez čísla nástroje'); pendTool=true; }
    if(w.S!=null){ if(pendTool) toolS=w.S; else { emit('TOOL CALL Z S'+fu(w.S)); } spin=w.S; }
    if(w.F!=null) feed=w.F;
    // M funkce
    for(const m of w.M){
      if(m===6) continue;
      if(m===0||m===1){ flushTool(); emit('STOP M'+m+cmt); continue; }
      if(m===30||m===2||m===5||m===9){ const s2='M'+m; if(m===30||m===2) ended=true;
        if(w.X!=null||w.Y!=null||w.Z!=null){ pendM.push(m===2?'M30':s2); continue; }
        if(lastMove>=0&&lastMove===out.length-1&&!/\bM\d+\b.*\bM\d+\b.*\bM\d+/.test(out[lastMove])) out[lastMove]+=' '+(m===2?'M30':s2); else pendM.push(m===2?'M30':s2); continue; }
      pendM.push('M'+m);
    }
    // vrtací cykly G81/G82/G83/G73
    if(cycNew){ const R=w.R!=null?w.R:(cyc&&cyc.R)||0, Z=w.Z!=null?w.Z:(cyc&&cyc.Z); const ret=w._ret||98;
      if(Z==null){ W(i,'vrtací cyklus bez Z'); continue; }
      const depth=Z-R, Q=w.Q!=null?Math.abs(w.Q):Math.abs(depth), dw=w.P!=null? (cycNew===82? w.P/1000 : 0) : 0, z0=pos[2];
      cyc={g:cycNew, R, Z, ret}; flushTool();
      const q=(n,v,t)=>`  Q${n}=${f(v)} ;${t}`;
      emit(['CYCL DEF 200 VRTANI ~',q(200,0,'BEZPECNA VZDALENOST')+' ~',q(201,depth,'HLOUBKA')+' ~',q(206,feed||100,'POSUV PRISUVU DO HL.')+' ~',q(202,Q,'HLOUBKA PRISUVU')+' ~',q(210,0,'ZPOZDENI NAHORE')+' ~',q(203,R,'SOURADNICE POVRCHU')+' ~',q(204,ret===98?Math.max(0,z0-R):0,'2. BEZPECNA VZDALENOST')+' ~',q(211,dw,'ZPOZDENI DOLE')].join('\n')+cmt);
      W(i,`G${cycNew} → CYCL DEF 200: Q203 = rovina R (${fu(R)}), Q200 = 0 – zkontroluj povrch a bezpečnou vzdálenost`);
      if(cycNew===73) W(i,'G73 (lámání třísky) převeden jako 200 s přísuvem Q – případně použij cyklus 203');
    }
    if(cyc && !cycNew && (w.Z!=null||w.R!=null) && w.X==null && w.Y==null){ W(i,'změna Z/R ve vrtacím cyklu – nepřevedeno'); }
    // pohyb
    const hasXY=w.X!=null||w.Y!=null, hasZ=w.Z!=null;
    if(cyc){ if(hasXY||cycNew){ const p=pos.slice(); if(w.X!=null) p[0]=abs?w.X:p[0]+w.X; if(w.Y!=null) p[1]=abs?w.Y:p[1]+w.Y;
        flushTool(); lastMove=emit(addM('L X'+f(p[0])+' Y'+f(p[1])+' R0 FMAX M99')+cmt); pos[0]=p[0]; pos[1]=p[1]; track([p[0],p[1],cyc.Z],true); compOut='R0'; } continue; }
    if(refRet){ flushTool(); lastMove=emit(addM('L Z'+f(w.Z!=null&&w.Z!==0?w.Z:0)+' R0 FMAX M91')+cmt); W(i,'G28/G53 → L … M91 (strojní souřadnice) – zkontroluj hodnotu Z'); compOut='R0'; continue; }
    if(!(hasXY||hasZ)){
      if(rnd!=null||w.RND!=null){ emit('RND R'+fu(rnd!=null?rnd:w.RND)); }
      if(chf!=null||w.CHR!=null||w.CHF!=null){ emit('CHF '+fu(chf!=null?chf:(w.CHR!=null?w.CHR:w.CHF))); }
      if(cmt) emit(cmt.trim());
      continue;
    }
    if(motion==null){ motion=0; W(i,'pohyb bez G0/G1 – bráno jako G0'); }
    flushTool();
    const val=(a,k)=>{ if(w[a]==null) return pos[k]; if(w[a+'_AC']) return w[a]; if(w[a+'_IC']) return pos[k]+w[a]; return abs? w[a] : pos[k]+w[a]; };
    const p=[val('X',0),val('Y',1),val('Z',2)];
    const ax=['X','Y','Z'].filter((a,k)=>w[a]!=null).map(a=>a+f(p['XYZ'.indexOf(a)])).join(' ');
    let cs=''; if(comp!==compOut){ cs=' '+comp; compOut=comp; }
    const fs=()=>{ if(feed!=null&&feed!==lastF){ lastF=feed; return ' F'+fu(feed); } return ''; };
    if(motion===0||motion===1){
      const fast=motion===0; lastMove=emit(addM('L '+ax+cs+(fast?' FMAX':fs()))+cmt); track(p,!fast);
    } else {
      const cw=motion===2, R=w.CR!=null?w.CR:w.R;
      if(R!=null){
        if(p[2]!==pos[2]) W(i,'šroubovice s R – Z ignorováno, zkontroluj');
        lastMove=emit(addM('CR X'+f(p[0])+' Y'+f(p[1])+' R'+f(R)+' DR'+(cw?'-':'+')+cs+fs())+cmt);
      } else {
        const cx= w.I_AC? w.I : pos[0]+(w.I||0), cy= w.J_AC? w.J : pos[1]+(w.J||0);
        if(w.I==null&&w.J==null){ W(i,'kruhový pohyb bez I/J/R – nepřeveden'); emit(cm('NEPREVEDENO: '+L[i].trim())); continue; }
        emit('CC X'+f(cx)+' Y'+f(cy));
        if(p[2]!==pos[2]||w.TURN){ // šroubovice → CP
          let a0=Math.atan2(pos[1]-cy,pos[0]-cx), a1=Math.atan2(p[1]-cy,p[0]-cx), da=(a1-a0)*180/Math.PI;
          if(cw){ while(da>=0) da-=360; } else { while(da<=0) da+=360; }
          if(w.TURN) da+= (cw?-360:360)*w.TURN;
          lastMove=emit(addM('CP IPA'+f(da)+' IZ'+f(p[2]-pos[2])+' DR'+(cw?'-':'+')+cs+fs())+cmt);
        } else lastMove=emit(addM('C X'+f(p[0])+' Y'+f(p[1])+' DR'+(cw?'-':'+')+cs+fs())+cmt);
        if(Math.abs(Math.hypot(pos[0]-cx,pos[1]-cy)-Math.hypot(p[0]-cx,p[1]-cy))>0.01) W(i,'poloměr na začátku a na konci oblouku se liší o víc než 0,01 mm');
      }
      track(p,true);
    }
    pos[0]=p[0]; pos[1]=p[1]; pos[2]=p[2];
    if(rnd!=null||w.RND!=null) emit('RND R'+fu(rnd!=null?rnd:w.RND));
    if(chf!=null||w.CHR!=null||w.CHF!=null) emit('CHF '+fu(chf!=null?chf:(w.CHR!=null?w.CHR:w.CHF)));
  }
  flushTool();
  if(pendM.length){ if(lastMove>=0&&lastMove===out.length-1) out[lastMove]+=' '+pendM.join(' '); else emit('L '+pendM.join(' ')); pendM.length=0; }
  const unit=inch?'INCH':'MM', head=['BEGIN PGM '+name+' '+unit];
  if(bb.cut&&isFinite(bb.x0)){ const m=o.margin!=null?o.margin:5; head.push('BLK FORM 0.1 Z X'+f(bb.x0-m)+' Y'+f(bb.y0-m)+' Z'+f(Math.min(bb.z0,0))); head.push('BLK FORM 0.2 X'+f(bb.x1+m)+' Y'+f(bb.y1+m)+' Z+0'); }
  const all=head.concat(out); all.push('END PGM '+name+' '+unit);
  if(!ended) warn.push('program nemá M30 / M2');
  let n=0; const res=all.map(s=>{ const parts=s.split('\n'); parts[0]=(n++)+' '+parts[0]; return parts.join('\n'); });
  return {text:res.join('\n'), warn, name};
}
function dlgIsoHh(){
  if(isHH()){ toast('Program už je v Heidenhain Klartext – pro opačný směr použij „Na ISO“',true); return; }
  const st=LS.get('ce.isohh',{margin:5});
  const d=dialog('Převést ISO / Sinumerik → Heidenhain',`<div class="grid2"><label>Název programu<input id="ih-n" spellcheck="false"></label><label>Přídavek polotovaru BLK FORM [mm]<input id="ih-m" type="number" min="0" step="1" value="${st.margin}"></label></div>
    <textarea id="ih-out" rows="16" spellcheck="false" style="width:100%;font-family:monospace;font-size:12px"></textarea><div id="ih-w" class="ce-warn"></div>`,
    [{label:'Kopírovat',fn:()=>{ navigator.clipboard.writeText(d.q('#ih-out').value).then(()=>toast('Zkopírováno')); }},
     {label:'Stáhnout .H',fn:()=>{ download(d.q('#ih-out').value.replace(/\n/g,'\r\n')+'\r\n', (r.name||'PROGRAM')+'.H','text/plain'); }},
     {label:'Otevřít v editoru',primary:true,fn:()=>{ const ld=K()._load; const nm=(r.name||'PROGRAM')+'.H'; if(ld) ld(new TextEncoder().encode(d.q('#ih-out').value+'\n'), nm); else applyLines(d.q('#ih-out').value.split('\n')); d.closeDlg(); toast('Otevřeno jako '+nm); }}],{wide:true});
  let r={}; const base=docName().replace(/\.[^.]*$/,'');
  const run=n=>{ const m=Math.max(0,num(d,'#ih-m')||0); LS.set('ce.isohh',{margin:m}); r=isoToHh(text(),{name:n||base, force:!!n, margin:m}); if(n===undefined) d.q('#ih-n').value=r.name; d.q('#ih-out').value=r.text;
    d.q('#ih-w').innerHTML= r.warn.length? `<b>Ke kontrole (${r.warn.length}):</b><br>`+r.warn.slice(0,40).map(esc).join('<br>')+(r.warn.length>40?'<br>…':'') : 'Bez varování.'; d.sum('Převod je pomůcka – před spuštěním na stroji vždy zkontroluj (simulace, test programu).'); };
  d.q('#ih-n').oninput=()=>run(d.q('#ih-n').value); d.q('#ih-m').oninput=()=>run(d.q('#ih-n').value); run();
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

/* ================================================================ DNC – přenos přes sériový port (Web Serial)
   Port TNC Link: textový přenos EXT/ME (TextTransfer) a LSV-2 po RS-232 (Lsv2SerialTransport + Lsv2Client).
   Hodnoty předvoleb = ověřené nastavení z TNC Link. */
const A={NUL:0,STX:2,ETX:3,EOT:4,ENQ:5,LF:10,CR:13,DLE:0x10,DC1:0x11,DC2:0x12,DC3:0x13,NAK:0x15,ESC:0x1b};
const DNC_PRESETS={
  itnc_ext:{label:'iTNC 530 / TNC 4xx – text EXT/ME, 9600 7E2', mode:'text', baud:9600, dataBits:7, parity:'even', stopBits:2, hw:false,
    waitDc1:true, xon:true, etx:true, eol:'crlf', lineDelay:0, startTimeout:120, rxDc1:true, idle:10, ascii:true, upper:false,
    note:'Rozhraní TNC v režimu EXT1/EXT2 nebo ME (bez LSV-2), přenosová rychlost 9600, 7 datových bitů, sudá parita, 2 stop bity. TNC posílá DC1 při „načíst“, konec programu ETX.'},
  tnc_lsv2:{label:'TNC 426/430 / iTNC 530 – LSV-2, 115200 8N1 (jako TNCremo)', mode:'lsv2', baud:115200, dataBits:8, parity:'none', stopBits:1, hw:false,
    bcc:'data', t0:10000, t1:3000, retries:3, resp:20000, startTimeout:120, idle:10, ascii:true, upper:false,
    note:'Rozhraní v režimu LSV-2 (FE1/LSV2), 115200 Bd, 8N1, bez handshaku. BCC = XOR dat + ETX. Ověřeno odposlechem TNCremo na TNC 426/430M.'}
};
const DNC_CUSTOM_DEF=Object.assign({},DNC_PRESETS.itnc_ext,{label:'Vlastní nastavení'});
function dncState(){ const s=LS.get('dnc2',{}); return {preset:DNC_PRESETS[s.preset]||s.preset==='custom'? s.preset : 'itnc_ext', custom:Object.assign({},DNC_CUSTOM_DEF,s.custom||{}), dir:s.dir||''}; }
function dncSave(p){ LS.set('dnc2',Object.assign(LS.get('dnc2',{}),p)); }
function dncCfg(){ const s=dncState(); return s.preset==='custom'? s.custom : Object.assign({},DNC_PRESETS[s.preset]); }
const latin1=s=>{ const b=new Uint8Array(s.length); for(let i=0;i<s.length;i++){ const c=s.charCodeAt(i); b[i]=c<256?c:63; } return b; };
const fromLatin1=b=>{ let s=''; for(let i=0;i<b.length;i+=8192) s+=String.fromCharCode.apply(null,b.subarray(i,i+8192)); return s; };
const hex=b=>[...b].map(x=>x>=32&&x<127&&x!==0x5c? String.fromCharCode(x) : '<'+({0:'NUL',2:'STX',3:'ETX',4:'EOT',5:'ENQ',10:'LF',13:'CR',16:'DLE',17:'DC1',18:'DC2',19:'DC3',21:'NAK',27:'ESC'}[x]||x.toString(16).padStart(2,'0'))+'>').join('');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

let port=null;
async function getPort(ask){
  if(!('serial' in navigator)){ toast('Prohlížeč nepodporuje sériový port – použij Chrome nebo Edge na počítači (stránka přes https)',true); return null; }
  if(port&&!ask) return port;
  if(!ask){ const ps=await navigator.serial.getPorts(); if(ps.length===1){ port=ps[0]; return port; } }
  try{ port=await navigator.serial.requestPort(); }catch(e){ return null; } return port;
}
/** sériová linka: čtecí smyčka do fronty, čtení s timeoutem (jako ByteLink v TNC Link) */
class SerialLink{
  constructor(p,log){ this.p=p; this.q=[]; this.h=0; this.w=[]; this.closed=false; this.stopped=false; this.log=log||(()=>{}); }
  async open(c){
    try{ await this.p.open({baudRate:+c.baud, dataBits:+c.dataBits, parity:c.parity, stopBits:+c.stopBits, flowControl:c.hw?'hardware':'none', bufferSize:8192}); }
    catch(e){ if(/already open/i.test(e.message)){ try{ await this.p.close(); }catch(e2){} await this.p.open({baudRate:+c.baud, dataBits:+c.dataBits, parity:c.parity, stopBits:+c.stopBits, flowControl:c.hw?'hardware':'none', bufferSize:8192}); } else throw e; }
    this.reader=this.p.readable.getReader(); this.writer=this.p.writable.getWriter(); this.loop();
    this.log('i',`Port otevřen: ${c.baud} Bd, ${c.dataBits}${{none:'N',even:'E',odd:'O'}[c.parity]}${c.stopBits}${c.hw?', RTS/CTS':''}`);
    return this;
  }
  async loop(){ try{ for(;;){ const {value,done}=await this.reader.read(); if(done) break; if(value&&value.length){ for(const b of value) this.q.push(b); this.log('<',value); this.wake(); } } }catch(e){} this.closed=true; this.wake(); }
  wake(){ const w=this.w; this.w=[]; w.forEach(f=>f()); }
  get avail(){ return this.q.length-this.h; }
  take(n){ const r=this.q.slice(this.h,this.h+n); this.h+=r.length; if(this.h>65536){ this.q=this.q.slice(this.h); this.h=0; } return r; }
  waitData(ms){ if(this.avail||this.closed||this.stopped) return Promise.resolve(); return new Promise(r=>{ const f=()=>{ clearTimeout(t); r(); }; const t=setTimeout(()=>{ const i=this.w.indexOf(f); if(i>=0) this.w.splice(i,1); r(); },Math.max(1,ms)); this.w.push(f); }); }
  chk(){ if(this.stopped) throw new Error('Přenos zrušen'); if(this.closed&&!this.avail) throw new Error('Sériový port byl odpojen nebo zavřen'); }
  async readByte(ms){ if(!this.avail) await this.waitData(ms); this.chk(); return this.avail? this.take(1)[0] : -1; }
  async readSome(ms){ if(!this.avail) await this.waitData(ms); this.chk(); return this.take(this.avail); }
  drain(){ this.h=this.q.length; }
  async write(b){ if(typeof b==='number') b=[b]; b=b instanceof Uint8Array? b : Uint8Array.from(b); this.log('>',b); await this.writer.write(b); }
  stop(){ this.stopped=true; this.wake(); }
  async close(){ try{ await this.reader.cancel(); }catch(e){} try{ this.reader.releaseLock(); }catch(e){} try{ this.writer.releaseLock(); }catch(e){} try{ await this.p.close(); }catch(e){} this.log('i','Port zavřen'); }
}

/* ---------- okno přenosu s protokolem komunikace ---------- */
function xferDlg(title, extra){
  const d=dialog(title,`${extra||''}<div class="ce-prog"><div id="pg-bar"></div></div><p id="pg-t" class="muted">Připravuji…</p>
    <details class="ce-log"><summary>Protokol komunikace</summary><pre id="pg-log"></pre></details>`,
    [{label:'Kopírovat protokol',fn:()=>{ navigator.clipboard.writeText(d.q('#pg-log').textContent).then(()=>toast('Protokol zkopírován')); }},{label:'Stop',fn:()=>{ d.stop=true; if(d.link) d.link.stop(); }}],{wide:true, noAutofocus:true, onClose:()=>{ d.stop=true; if(d.onEnd) d.onEnd(); else if(d.link) d.link.stop(); }});
  d.stop=false; let n=0; const pre=d.q('#pg-log');
  d.set=(t,f)=>{ d.q('#pg-t').textContent=t; if(f!=null) d.q('#pg-bar').style.width=(Math.min(1,f)*100).toFixed(1)+'%'; };
  d.log=(dir,x)=>{ if(n>4000) return; n++; const t=new Date().toLocaleTimeString('cs-CZ'); const s= dir==='i'? '— '+x : (dir==='>'?'PC → ':'TNC → ')+(x.length>96? hex(x.slice(0,96))+` …(+${x.length-96} B)` : hex(x)); pre.textContent+=t+'  '+s+'\n'; pre.scrollTop=pre.scrollHeight; };
  return d;
}
async function withLink(d, c, fn){
  const p=await getPort(); if(!p){ d.set('Port nevybrán'); return; }
  const link=new SerialLink(p,d.log); d.link=link;
  try{ await link.open(c); return await fn(link); }
  catch(e){ d.set('Chyba: '+e.message); d.log('i','CHYBA: '+e.message); d.q('.ce-log').open=true; return undefined; }
  finally{ await link.close(); }
}

/* ---------- text EXT/ME (TextTransfer.kt) ---------- */
function textPrepare(t,c){
  if(c.upper) t=t.toUpperCase(); if(c.ascii) t=deaccent(t);
  const eol={crlf:[13,10],lf:[10],cr:[13]}[c.eol]||[13,10];
  let L=t.replace(/\r\n?/g,'\n').split('\n'); if(L.length&&L[L.length-1]==='') L.pop();
  const out=[]; for(const l of L){ for(const ch of l){ const x=ch.charCodeAt(0); if(x===A.DC1||x===A.DC3||x===A.ETX||x===A.ESC||x===0) continue; out.push(x<256?x:63); } out.push(...eol); }
  return Uint8Array.from(out);
}
function guessName(t){ const f=(t.split('\n').find(l=>l.trim())||''); let m=/^\s*0\s+BEGIN\s+PGM\s+(\S+)\s+(MM|INCH)/i.exec(f); if(m) return m[1]+'.H'; m=/^\s*%(\S+)\s+G7[01]/i.exec(f); if(m) return m[1]+'.I'; return null; }
async function textSend(link,d,data,c){
  if(c.waitDc1){
    d.set('Čekám na DC1 (XON) z řízení – na TNC spusť načtení programu (EXT)…',0); link.log('i','Čekám na DC1');
    const end=Date.now()+(+c.startTimeout||120)*1000;
    for(;;){ if(Date.now()>end) throw new Error(`Řízení neposlalo DC1 do ${c.startTimeout} s`); const b=await link.readByte(250); if(b===A.DC1) break; }
  } else link.drain();
  let paused=false, i=0; const t0=Date.now();
  while(i<data.length){
    if(c.xon){ const inc=await link.readSome(paused?200:1); for(const b of inc){ if(b===A.DC3) paused=true; else if(b===A.DC1) paused=false; else if(b===A.ESC) throw new Error('Řízení přerušilo přenos (ESC)'); }
      if(paused){ d.set(`Pozastaveno řízením (DC3) – ${i} / ${data.length} B`, i/data.length); continue; } }
    let end=Math.min(i+64,data.length);
    if(+c.lineDelay>0){ let j=i; while(j<data.length&&data[j]!==10&&data[j]!==13) j++; while(j<data.length&&(data[j]===10||data[j]===13)) j++; end=j; }
    await link.write(data.subarray(i,end)); i=end;
    d.set(`Odesláno ${i} / ${data.length} B`, i/data.length);
    if(+c.lineDelay>0) await sleep(+c.lineDelay);
    else { const ideal=i*(1+(+c.dataBits)+(c.parity==='none'?0:1)+(+c.stopBits))/(+c.baud)*1000-(Date.now()-t0); if(ideal>30) await sleep(ideal-15); }
  }
  if(c.etx) await link.write(A.ETX);
  link.log('i','Odesláno '+data.length+' B'+(c.etx?' + ETX':''));
}
async function textRecv(link,d,c){
  link.drain(); if(c.rxDc1) await link.write(A.DC1);
  d.set('Čekám na data – na TNC spusť výstup programu (EXT)…',0);
  const out=[]; const startEnd=Date.now()+(+c.startTimeout||120)*1000; let last=0, dc1=!!c.rxDc1; const idle=(+c.idle||0)*1000;
  loop: for(;;){
    const now=Date.now();
    if(!out.length&&now>startEnd) throw new Error(`Řízení neposlalo data do ${c.startTimeout} s`);
    if(out.length&&idle>0&&now-last>idle){ link.log('i',`Konec příjmu (nečinnost ${c.idle} s, bez ETX)`); break; }
    const buf=await link.readSome(250); if(!buf.length) continue;
    for(const b of buf){
      if(b===A.ETX||b===A.EOT){ link.log('i','Přijat ETX – konec programu'); break loop; }
      if(b===A.NUL){ if(!dc1||!out.length){ await link.write(A.DC1); dc1=true; } continue; }
      if(b===A.DC1||b===A.DC3||b===A.DC2||b===A.STX) continue;
      if(b===A.ESC) throw new Error('Řízení přerušilo přenos (ESC)');
      out.push(b);
    }
    last=Date.now(); d.set('Přijato '+out.length+' B');
  }
  return Uint8Array.from(out);
}

/* ---------- LSV-2 po RS-232 (Lsv2SerialTransport.kt) ---------- */
class Lsv2Serial{
  constructor(link,c){ this.l=link; this.bcc=c.bcc||'data'; this.t0=+c.t0||10000; this.t1=+c.t1||3000; this.retries=+c.retries||3; this.resp=+c.resp||20000; this.bufferSize=256; }
  static frame(data,mode){ const o=[A.DLE,A.STX]; let bs=0, bd=0; for(const b of data){ o.push(b); bs^=b; bd^=b; if(b===A.DLE){ o.push(b); bs^=b; } } o.push(A.DLE,A.ETX); bs^=A.DLE^A.ETX; bd^=A.ETX; if(mode==='stuffed') o.push(bs); else if(mode!=='none') o.push(bd); return Uint8Array.from(o); }
  async waitAck(ms){ const end=Date.now()+ms; while(Date.now()<end){ const b=await this.l.readByte(Math.max(1,end-Date.now())); if(b===-1) return -1; if(b===A.NAK) return -2; if(b===A.DLE){ const c=await this.l.readByte(this.t1); if(c===48||c===49) return c; } } return -1; }
  async sendBlock(data){
    let ok=false; for(let a=0;a<this.retries&&!ok;a++){ await this.l.write(A.ENQ); ok=(await this.waitAck(this.t1))===48; }
    if(!ok) throw new Error('Řízení neodpovědělo na ENQ (chybí DLE 0) – zkontroluj režim rozhraní LSV-2, rychlost a kabel');
    const fr=Lsv2Serial.frame(data,this.bcc); ok=false;
    for(let a=0;a<this.retries&&!ok;a++){ await this.l.write(fr); ok=(await this.waitAck(this.t1))===49; }
    if(!ok) throw new Error('Řízení nepotvrdilo blok (NAK/timeout) – zkus jiný režim BCC');
    await this.l.write(A.EOT);
  }
  async readFrame(){
    let prev=-1, enq=0;
    for(;;){ const b=await this.l.readByte(this.t0); if(b===-1) throw new Error('Timeout při čekání na DLE STX');
      if(b===A.ENQ&&prev!==A.DLE){ if(++enq>5) throw new Error('Řízení opakuje ENQ, blok nepřichází'); await this.l.write([A.DLE,48]); prev=-1; continue; }
      if(prev===A.DLE&&b===A.STX) break; prev=b; }
    const data=[]; let bs=0, bd=0;
    for(;;){ const b=await this.l.readByte(this.t0); if(b===-1) throw new Error('Timeout uprostřed bloku');
      if(b===A.DLE){ const c=await this.l.readByte(this.t0); if(c===-1) throw new Error('Timeout uprostřed bloku');
        if(c===A.DLE){ data.push(A.DLE); bd^=A.DLE; } else if(c===A.ETX){ bs^=A.DLE^A.ETX; bd^=A.ETX; break; } else this.l.log('i','Neočekávané DLE 0x'+c.toString(16)); }
      else { data.push(b); bs^=b; bd^=b; } }
    if(this.bcc!=='none'){ const got=await this.l.readByte(this.t1), exp=this.bcc==='stuffed'?bs:bd; if(got!==exp){ this.l.log('i',`BCC nesouhlasí: přijato 0x${(got&255).toString(16)}, očekáváno 0x${exp.toString(16)}`); return null; } }
    return Uint8Array.from(data);
  }
  async receiveBlock(){
    const end=Date.now()+this.resp;
    for(;;){ const left=end-Date.now(); if(left<=0) throw new Error(`Řízení neposlalo odpověď (ENQ) do ${this.resp/1000} s`); if(await this.l.readByte(left)===A.ENQ) break; }
    await this.l.write([A.DLE,48]);
    for(let a=0;a<this.retries;a++){ const p=await this.readFrame();
      if(p){ await this.l.write([A.DLE,49]); const e=Date.now()+this.t1; while(Date.now()<e){ const b=await this.l.readByte(this.t1); if(b===A.EOT||b===-1) break; } return p; }
      await this.l.write(A.NAK); }
    throw new Error('Opakovaně chybný blok od řízení (BCC)');
  }
  async exchange(cmd,payload,wait){
    payload=payload||new Uint8Array(0); const raw=new Uint8Array(4+payload.length); for(let i=0;i<4;i++) raw[i]=cmd.charCodeAt(i); raw.set(payload,4);
    if(raw.length>this.bufferSize) throw new Error(`Telegram ${cmd} je delší než buffer ${this.bufferSize} B`);
    await this.sendBlock(raw); if(wait===false) return null;
    const rx=await this.receiveBlock(); if(rx.length<4) throw new Error('Odpověď kratší než 4 bajty');
    return {cmd:String.fromCharCode(rx[0],rx[1],rx[2],rx[3]), p:rx.subarray(4)};
  }
}
const LSV_ERR={1:'timeout',2:'chybí ENQ',4:'chybný znak',5:'telegram příliš dlouhý',6:'chybné BCC',7:'chybí EOT',20:'chybný formát telegramu',21:'neočekávaný telegram',22:'neznámý telegram',23:'chybí oprávnění (login)',24:'chybný parametr',25:'přerušeno obsluhou',31:'chybný název souboru',32:'soubor neexistuje',33:'soubor nelze otevřít',34:'soubor již existuje',35:'nepovolený typ souboru',36:'soubor nelze smazat',37:'nelze vytvořit soubor',45:'soubor je používán (vybrán v provozu?)',47:'nelze změnit cestu',48:'nelze přejmenovat',49:'nepřihlášeno',53:'plná paměť',54:'adresář nelze smazat',55:'adresář neexistuje',56:'nevhodný provozní režim',59:'bez práva zápisu'};
const lsvErrCode=p=>p.length<2?-1:p[1];
const lsvErr=p=>p.length<2?'neznámá chyba':`${LSV_ERR[p[1]]||'kód '+p[1]} (T_ER ${p[0]}/${p[1]})`;
const cstr=s=>{ const b=latin1(s); const o=new Uint8Array(b.length+1); o.set(b); return o; };
const cat=(...a)=>{ const n=a.reduce((s,x)=>s+x.length,0), o=new Uint8Array(n); let i=0; a.forEach(x=>{ o.set(x,i); i+=x.length; }); return o; };
const u32=(d,o)=>o+4>d.length?0:((d[o]<<24)>>>0)+(d[o+1]<<16)+(d[o+2]<<8)+d[o+3];
const u16=(d,o)=>o+2>d.length?0:(d[o]<<8)+d[o+1];
const zstr=(d,o)=>{ let e=o; while(e<d.length&&d[e]) e++; return fromLatin1(d.subarray(o,e)).trim(); };
const LSV_BIN=['.ads','.bak','.bck','.bin','.bmp','.bmx','.chm','.cyc','.cy%','.dmp','.dll','.eak','.elf','.enc','.exe','.gds','.gif','.hbi','.he','.ioc','.iocp','.jpg','.jpeg','.map','.mds','.mo','.omf','.pdf','.png','.pyc','.s','.sds','.sk','.str','.xml','.xls','.xrs','.zip'];
const isBin=n=>LSV_BIN.some(x=>n.toLowerCase().endsWith(x));
const isOldControl=t=>{ t=(t||'').replace(/ /g,'').toUpperCase(); return !t || !['TNC128','TNC320','TNC620','TNC640','TNC7','CNCPILOT','MANUALPLUS'].some(x=>t.startsWith(x)); };
const parentPath=p=>{ p=p.replace(/\//g,'\\').replace(/\\+$/,''); const i=p.lastIndexOf('\\'); return i<0?null:p.slice(0,i+1); };

/** klient LSV-2 (Lsv2Client.kt) – stejné telegramy jako TNCremo */
class Lsv2Client{
  constructor(tr,log){ this.t=tr; this.log=log; this.logins=new Set(); this.old=true; this.info={}; }
  async ex(cmd,p,w){ return this.t.exchange(cmd,p,w); }
  async expect(cmd,p,exp){ const r=await this.ex(cmd,p); if(!r) throw new Error('Bez odpovědi na '+cmd); if(r.cmd===exp) return r; if(r.cmd==='T_ER'||r.cmd==='T_BD') throw new Error(cmd+': '+lsvErr(r.p)); throw new Error(cmd+': neočekávaná odpověď '+r.cmd); }
  async tryExpect(cmd,p,exp){ try{ return await this.expect(cmd,p,exp); }catch(e){ if(/zrušen/.test(e.message)) throw e; this.log(e.message); return null; } }
  async login(n){ if(this.logins.has(n)) return; await this.expect('A_LG',cstr(n),'T_OK'); this.logins.add(n); this.log('A_LG '+n+': T_OK'); }
  async configure(){
    await this.login('INSPECT');
    const vr=await this.tryExpect('R_VR',null,'S_VR');
    if(vr){ const s=fromLatin1(vr.p).split('\0').map(x=>x.trim()).filter(Boolean); this.info={control:s[0]||'', nc:s[1]||'', plc:s[2]||''}; this.old=isOldControl(this.info.control); this.log(`Řízení: ${this.info.control} NC: ${this.info.nc}`); }
    const pr=await this.tryExpect('R_PR',null,'S_PR'); if(pr&&pr.p.length>=100){ this.info.maxBlock=u16(pr.p,98); this.log('Max. délka bloku: '+this.info.maxBlock+' B'); }
    await this.login('FILE');
  }
  async logout(){ try{ await this.ex('A_LO',null); }catch(e){} this.logins.clear(); }
  async pwd(){ const r=(await this.expect('R_DI',null,'S_DI')).p; if(r.length>164){ const p=zstr(r,164); if(p.includes(':')) return p.replace(/\//g,'\\'); } const m=/[A-Za-z]{2,6}:[\\/][\x20-\x7E]*/.exec(fromLatin1(r)); return m? m[0].trim().replace(/\//g,'\\') : ''; }
  async cdOk(path){ let r=await this.ex('C_DC',cstr(path)); if(r&&r.cmd==='T_ER'&&lsvErrCode(r.p)===23){ this.logins.delete('FILE'); try{ await this.login('FILE'); r=await this.ex('C_DC',cstr(path)); }catch(e){} }
    if(r&&r.cmd==='T_OK') return true; this.log('C_DC '+path+': '+(r? (r.cmd==='T_ER'||r.cmd==='T_BD'? lsvErr(r.p) : r.cmd) : 'bez odpovědi')); return false; }
  async cd(path){ const p=path.replace(/\//g,'\\').trim(), bare=p.replace(/\\+$/,''); if(!bare) throw new Error('C_DC: prázdná cesta'); for(const v of [...new Set([bare,bare+'\\'])]) if(await this.cdOk(v)) return; throw new Error('Nelze přejít do '+path); }
  async enter(cur,name){ const c=new Set([name]); if(cur){ const abs=/[\\:]$/.test(cur)? cur+name : cur+'\\'+name; c.add(abs); c.add(abs+'\\'); } for(const v of c) if(await this.cdOk(v)) return true; return false; }
  async up(cur){ const p=parentPath(cur); if(p){ try{ await this.cd(p); return true; }catch(e){} } return this.cdOk('..'); }
  async dirBlocks(mode){ let r=await this.ex('R_DR',Uint8Array.of(mode)); if(!r) return []; if(r.cmd==='T_ER') throw new Error('R_DR: '+lsvErr(r.p)); const out=[]; while(r&&r.cmd==='S_DR'){ out.push(r.p); r=await this.ex('T_OK',null); } if(r&&r.cmd==='T_ER') throw new Error('R_DR: '+lsvErr(r.p)); return out; }
  async list(){
    const ents=[];
    if(this.old){ for(const b of await this.dirBlocks(1)){ let o=0; while(o+13<=b.length){ let e=o+12; while(e<b.length&&b[e]) e++; if(e===o+12) break; ents.push(b.subarray(o,Math.min(e+1,b.length))); o=e+1; } } }
    else (await this.dirBlocks(0)).forEach(b=>ents.push(b));
    return ents.map(d=>{ const at=u32(d,8), name=d.length>12?zstr(d,12):'?', fSub=this.old?0x40:0x20, fProt=this.old?0x20:0x40;
      const drive=name.endsWith(':')||(!this.old&&(at&0x10)); const dir=!!(at&fSub)||(this.old&&!drive&&!name.includes('.')&&name!=='?');
      return {name, size:dir?0:u32(d,0), time:u32(d,4), dir, drive:!!drive, prot:!dir&&!!(at&fProt), hidden:!!(at&8)}; }).filter(e=>e.name&&e.name!=='.'&&e.name!=='..');
  }
  async download(path,prog){
    const bin=isBin(path); let r=await this.ex('R_FL',cat(cstr(path.replace(/\//g,'\\')),Uint8Array.of(bin?1:0))); const out=[]; let n=0;
    for(;;){ if(!r) throw new Error('R_FL bez odpovědi');
      if(r.cmd==='S_FL'){ const ch=bin? r.p : [].concat(...[...r.p].map(b=>b===0?[13,10]:[b])); out.push(Uint8Array.from(ch)); n+=ch.length; prog&&prog(n); r=await this.ex('T_OK',null); continue; }
      if(r.cmd==='T_FD') return cat(...out);
      if(r.cmd==='T_ER'||r.cmd==='T_BD') throw new Error('Čtení '+path+': '+lsvErr(r.p));
      throw new Error('Neočekávaná odpověď '+r.cmd); }
  }
  async exists(path){ const r=await this.ex('R_FI',cstr(path)); return !!r&&r.cmd==='S_FI'; }
  async upload(path,data,overwrite,prog){
    path=path.replace(/\//g,'\\'); const bin=isBin(path);
    if(await this.exists(path)){ if(!overwrite) throw new Error('Soubor '+path+' na řízení již existuje'); await this.expect('C_FD',cstr(path),'T_OK'); this.log('Smazán původní '+path); }
    await this.expect('C_FL',cat(cstr(path),Uint8Array.of(bin?1:0)),'T_OK');
    const cs=Math.max(16,this.t.bufferSize-10); let n=0;
    for(let i=0;i<data.length;i+=cs){ const r=await this.ex('S_FL',data.subarray(i,i+cs)); if(!r||r.cmd!=='T_OK') throw new Error('Zápis: '+(r&&(r.cmd==='T_ER'||r.cmd==='T_BD')? lsvErr(r.p) : 'neočekávaná odpověď '+(r?r.cmd:'–'))); n=Math.min(data.length,i+cs); prog&&prog(n); }
    await this.ex('T_FD',null,false);
  }
}
/** text programu pro LSV-2: řádky oddělené CR LF (TNC je při ukládání převede samo), latin1 */
function lsvText(c){ let t=text(); if(c.upper) t=t.toUpperCase(); if(c.ascii) t=deaccent(t); return latin1(t.replace(/\r\n?/g,'\n').replace(/\n+$/,'').replace(/\n/g,'\r\n')+'\r\n'); }
function loadReceived(bytes,name){ let s=fromLatin1(bytes).replace(/\r\n?/g,'\n'); s=s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,''); const ld=K()._load; if(ld) ld(new TextEncoder().encode(s), name); else applyLines(s.split('\n')); }

/* ---------- příkazy ---------- */
const presetLabel=()=>{ const s=dncState(); return s.preset==='custom'? 'Vlastní: '+s.custom.baud+' Bd' : DNC_PRESETS[s.preset].label; };
async function dncSend(){
  const c=dncCfg(); if(c.mode==='lsv2') return lsvBrowser('send');
  const data=textPrepare(text(),c); const d=xferDlg('Odeslat do stroje – '+docName(),`<p class="muted">${esc(presetLabel())}</p>`);
  await withLink(d,c,async link=>{ await textSend(link,d,data,c); d.set('Hotovo – odesláno '+data.length+' B'+(c.etx?' + ETX':''),1); toast('Program odeslán do stroje'); });
}
async function dncRecv(){
  const c=dncCfg(); if(c.mode==='lsv2') return lsvBrowser('recv');
  const d=xferDlg('Přijmout ze stroje',`<p class="muted">${esc(presetLabel())}</p>`);
  await withLink(d,c,async link=>{ const b=await textRecv(link,d,c); if(!b.length){ d.set('Nic nepřijato'); return; }
    const s=fromLatin1(b).replace(/\r\n?/g,'\n'); const name=guessName(s)||'PRIJEM.H'; d.set('Přijato '+b.length+' B – otevírám jako '+name,1); loadReceived(b,name); setTimeout(()=>d.closeDlg(),900); });
}
/** správce souborů TNC přes LSV-2 */
async function lsvBrowser(intent){
  const c=dncCfg(); const lc=c.mode==='lsv2'? c : Object.assign({},DNC_PRESETS.tnc_lsv2);
  const d=xferDlg('Soubory TNC (LSV-2)',`<p class="muted">${esc(c.mode==='lsv2'?presetLabel():DNC_PRESETS.tnc_lsv2.label)}</p>
    <div class="ce-lsv"><div class="ce-lsv-bar"><button type="button" data-l="up" title="O úroveň výš">..</button><input id="lv-path" spellcheck="false" placeholder="TNC:\\"><button type="button" data-l="go">Přejít</button><button type="button" data-l="ref">Obnovit</button></div>
    <div id="lv-list" class="ce-lsv-list"><p class="muted">Připojuji…</p></div>
    <div class="ce-lsv-bar"><label>Jméno na TNC <input id="lv-name" spellcheck="false"></label><button type="button" data-l="put" class="primary">Odeslat program</button><button type="button" data-l="get">Otevřít vybraný</button><button type="button" data-l="del">Smazat</button></div></div>`);
  const p=await getPort(); if(!p){ d.set('Port nevybrán'); return; }
  const link=new SerialLink(p,d.log); d.link=link; let cl, cwd='', sel=null, busy=false;
  const q=s=>d.q(s); q('#lv-name').value=(docName().replace(/\s*\*$/,''));
  const run=async(fn)=>{ if(busy) return; busy=true; d.querySelectorAll('[data-l]').forEach(b=>b.disabled=true); try{ await fn(); }catch(e){ d.set('Chyba: '+e.message); d.log('i','CHYBA: '+e.message); if(/zrušen|ENQ|Timeout/.test(e.message)) d.q('.ce-log').open=true; } finally{ busy=false; d.querySelectorAll('[data-l]').forEach(b=>b.disabled=false); } };
  const fmtT=t=>t? new Date(t*1000).toLocaleString('cs-CZ',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}) : '';
  async function refresh(){ d.set('Načítám adresář…'); cwd=await cl.pwd(); q('#lv-path').value=cwd; const L=await cl.list(); L.sort((a,b)=>(b.dir-a.dir)||a.name.localeCompare(b.name)); sel=null;
    q('#lv-list').innerHTML=`<table><thead><tr><th>Jméno</th><th>Velikost</th><th>Datum</th></tr></thead><tbody>${L.map((e,i)=>`<tr data-i="${i}" class="${e.dir?'dir':''}"><td>${e.dir?'📁 ':''}${esc(e.name)}${e.prot?' 🔒':''}</td><td>${e.dir?'':e.size}</td><td>${fmtT(e.time)}</td></tr>`).join('')||'<tr><td colspan="3" class="muted">prázdný adresář</td></tr>'}</tbody></table>`;
    q('#lv-list').querySelectorAll('tr[data-i]').forEach(tr=>{ const e=L[+tr.dataset.i];
      tr.onclick=()=>{ q('#lv-list').querySelectorAll('tr.on').forEach(x=>x.classList.remove('on')); tr.classList.add('on'); sel=e; if(!e.dir) q('#lv-name').value=e.name; };
      tr.ondblclick=()=>run(async()=>{ if(e.dir){ if(!(await cl.enter(cwd,e.name))) throw new Error('Nelze vstoupit do '+e.name); await refresh(); } else await get(e); }); });
    d.set(`${cwd}  –  ${L.length} položek`+(cl.info.control?`  ·  ${cl.info.control} ${cl.info.nc||''}`:'')); }
  const full=n=>/:/.test(n)? n : (/[\\:]$/.test(cwd)? cwd+n : cwd+'\\'+n);
  async function get(e){ const path=full(e.name); d.set('Stahuji '+path+'…',0); const b=await cl.download(path,n=>d.set(`Stahuji ${e.name}: ${n} B`, e.size? n/e.size : null)); d.set(`Staženo ${e.name} (${b.length} B) – otevřeno v editoru`,1); loadReceived(b,e.name); dncSave({dir:cwd}); }
  async function put(){ let n=q('#lv-name').value.trim(); if(!n) throw new Error('Zadej jméno souboru'); if(!/\.[A-Za-z0-9%]+$/.test(n)) n+= isHH()? '.H' : '.I';
    const data=lsvText(lc); const path=full(n); let ow=false;
    if(await cl.exists(path)){ ow=confirm(`Soubor ${path} na řízení už existuje. Přepsat?`); if(!ow){ d.set('Odeslání zrušeno'); return; } }
    d.set('Odesílám '+path+'…',0); await cl.upload(path,data,ow,k=>d.set(`Odesílám ${n}: ${k} / ${data.length} B`, k/data.length));
    d.set(`Odesláno ${path} (${data.length} B)`,1); toast('Program odeslán do TNC: '+n); dncSave({dir:cwd}); await refresh(); }
  d.addEventListener('click',ev=>{ const b=ev.target.closest('[data-l]'); if(!b||!cl) return; const a=b.dataset.l;
    if(a==='up') run(async()=>{ if(!(await cl.up(cwd))) throw new Error('Nelze o úroveň výš'); await refresh(); });
    if(a==='go') run(async()=>{ await cl.cd(q('#lv-path').value); await refresh(); });
    if(a==='ref') run(refresh);
    if(a==='get') run(async()=>{ if(!sel||sel.dir) throw new Error('Vyber soubor'); await get(sel); });
    if(a==='put') run(put);
    if(a==='del') run(async()=>{ if(!sel||sel.dir) throw new Error('Vyber soubor'); if(!confirm('Smazat '+full(sel.name)+' na řízení?')) return; await cl.expect('C_FD',cstr(full(sel.name)),'T_OK'); d.set('Smazáno '+sel.name); await refresh(); });
  });
  d.onEnd=()=>{ (async()=>{ if(cl&&!busy&&!link.stopped){ try{ await Promise.race([cl.logout(),sleep(4000)]); }catch(e){} } link.stop(); await link.close(); })(); };
  busy=true;
  try{ await link.open(lc); const tr=new Lsv2Serial(link,lc); cl=new Lsv2Client(tr,m=>d.log('i',m)); d.set('Přihlašuji (A_LG INSPECT / FILE)…');
    await cl.configure(); const st=dncState(); if(st.dir){ try{ await cl.cd(st.dir); }catch(e){} } busy=false; await run(refresh);
    if(intent==='send') q('#lv-name').focus(); }
  catch(e){ busy=false; d.set('Chyba: '+e.message); d.log('i','CHYBA: '+e.message); d.q('.ce-log').open=true; }
}
function dlgDnc(){
  const s=dncState(); const c=Object.assign({},s.preset==='custom'? s.custom : DNC_PRESETS[s.preset]);
  const opts=Object.entries(DNC_PRESETS).map(([k,v])=>`<option value="${k}">${esc(v.label)}</option>`).join('')+'<option value="custom">Vlastní nastavení</option>';
  const d=dialog('Nastavení přenosu (RS-232)',`<p class="muted">Přenos běží přímo z prohlížeče přes USB–RS232 převodník (Chrome/Edge na počítači, stránka přes https). Předvolby jsou ověřené hodnoty z TNC Link.</p>
   <label>Stroj / předvolba<select id="dn-pre">${opts}</select></label><p id="dn-note" class="muted"></p>
   <fieldset id="dn-fs"><div class="grid2">
    <label>Protokol<select id="dn-mode"><option value="text">Text EXT/ME (blokový přenos)</option><option value="lsv2">LSV-2 (soubory, jako TNCremo)</option></select></label>
    <label>Rychlost [Bd]<select id="dn-baud">${[1200,2400,4800,9600,19200,38400,57600,115200].map(b=>`<option>${b}</option>`).join('')}</select></label>
    <label>Datové bity<select id="dn-db"><option>7</option><option>8</option></select></label>
    <label>Parita<select id="dn-par"><option value="none">žádná (N)</option><option value="even">sudá (E)</option><option value="odd">lichá (O)</option></select></label>
    <label>Stop bity<select id="dn-sb"><option>1</option><option>2</option></select></label>
    <label>Konec řádku<select id="dn-eol"><option value="crlf">CR LF</option><option value="lf">LF</option><option value="cr">CR</option></select></label>
    <label>Čekat na start [s]<input id="dn-st" type="number" min="5" max="600"></label>
    <label>Konec příjmu po nečinnosti [s]<input id="dn-idle" type="number" min="0" max="120"></label>
    <label>Pauza mezi řádky [ms]<input id="dn-ld" type="number" min="0" max="2000"></label>
    <label>BCC (LSV-2)<select id="dn-bcc"><option value="data">XOR data + ETX (TNCremo)</option><option value="stuffed">XOR data + DLE ETX (DIN 66019)</option><option value="none">bez BCC</option></select></label>
   </div>
   <div class="opts"><label><input type="checkbox" id="dn-dc1"> čekat na DC1 před odesláním</label><label><input type="checkbox" id="dn-xon"> XON/XOFF (DC1/DC3)</label><label><input type="checkbox" id="dn-etx"> na konec ETX</label><label><input type="checkbox" id="dn-rx"> při příjmu poslat DC1</label><label><input type="checkbox" id="dn-hw"> RTS/CTS</label></div></fieldset>
   <div class="opts"><label><input type="checkbox" id="dn-asc"> odeslat bez diakritiky</label><label><input type="checkbox" id="dn-up"> převést na velká písmena</label></div>`,
   [{label:'Vybrat port…',fn:async()=>{ const p=await getPort(true); if(!p){ d.sum('Port nevybrán'); return; } const i=p.getInfo(); d.sum('Port vybrán'+(i.usbVendorId?` (USB ${i.usbVendorId.toString(16)}:${(i.usbProductId||0).toString(16)})`:'')); }},
    {label:'Uložit',primary:true,fn:()=>{ const pre=q('#dn-pre').value; const o={preset:pre};
      if(pre==='custom') o.custom=read(); else { const cur=read(); const po=Object.assign({},LS.get('dnc2',{}).presetOpts); po[pre]={ascii:cur.ascii,upper:cur.upper}; o.presetOpts=po; Object.assign(DNC_PRESETS[pre],po[pre]); }
      dncSave(o); refreshDncLabel(); toast('Nastavení přenosu uloženo'); d.closeDlg(); }}],{wide:true});
  const q=x=>d.q(x);
  function fill(v){ q('#dn-mode').value=v.mode; q('#dn-baud').value=v.baud; q('#dn-db').value=v.dataBits; q('#dn-par').value=v.parity; q('#dn-sb').value=v.stopBits; q('#dn-eol').value=v.eol||'crlf';
    q('#dn-st').value=v.startTimeout||120; q('#dn-idle').value=v.idle!=null?v.idle:10; q('#dn-ld').value=v.lineDelay||0; q('#dn-bcc').value=v.bcc||'data';
    q('#dn-dc1').checked=!!v.waitDc1; q('#dn-xon').checked=!!v.xon; q('#dn-etx').checked=!!v.etx; q('#dn-rx').checked=!!v.rxDc1; q('#dn-hw').checked=!!v.hw; q('#dn-asc').checked=v.ascii!==false; q('#dn-up').checked=!!v.upper; vis(); }
  function read(){ return {label:'Vlastní nastavení', mode:q('#dn-mode').value, baud:+q('#dn-baud').value, dataBits:+q('#dn-db').value, parity:q('#dn-par').value, stopBits:+q('#dn-sb').value, eol:q('#dn-eol').value,
    startTimeout:Math.max(5,num(d,'#dn-st')||120), idle:Math.max(0,num(d,'#dn-idle')||0), lineDelay:Math.max(0,num(d,'#dn-ld')||0), bcc:q('#dn-bcc').value,
    waitDc1:q('#dn-dc1').checked, xon:q('#dn-xon').checked, etx:q('#dn-etx').checked, rxDc1:q('#dn-rx').checked, hw:q('#dn-hw').checked, ascii:q('#dn-asc').checked, upper:q('#dn-up').checked}; }
  function vis(){ const lsv=q('#dn-mode').value==='lsv2'; ['#dn-eol','#dn-ld','#dn-dc1','#dn-xon','#dn-etx','#dn-rx'].forEach(x=>q(x).closest('label').style.display=lsv?'none':''); q('#dn-bcc').closest('label').style.display=lsv?'':'none'; }
  function pre(){ const k=q('#dn-pre').value; const v= k==='custom'? dncState().custom : DNC_PRESETS[k]; fill(v); q('#dn-fs').disabled= k!=='custom'; q('#dn-note').textContent= k==='custom'? 'Vlastní hodnoty – musí odpovídat nastavení rozhraní na stroji (MOD → nastavení datového rozhraní).' : v.note; }
  q('#dn-pre').value=s.preset; q('#dn-pre').onchange=pre; q('#dn-mode').onchange=vis; pre();
}
function applyPresetOpts(){ const po=LS.get('dnc2',{}).presetOpts||{}; for(const k in po) if(DNC_PRESETS[k]) Object.assign(DNC_PRESETS[k],po[k]); }
function refreshDncLabel(){ const s=$('#ce-dnc-pre'); if(s){ s.value=dncState().preset; const g=s.closest('.rgroup'); if(g&&g.refresh) g.refresh(); } }
function dncPresetSelect(){
  const g=document.createElement('div'); g.className='rgroup'; const s=dncState();
  g.innerHTML=`<div class="rbtns ce-dncsel"><label>Stroj<select id="ce-dnc-pre" title="Předvolba přenosu">${Object.entries(DNC_PRESETS).map(([k,v])=>`<option value="${k}">${esc(v.label)}</option>`).join('')}<option value="custom">Vlastní nastavení</option></select></label>
    <span class="muted" id="ce-dnc-info"></span></div><div class="rcap">Stroj</div>`;
  const sel=g.querySelector('select'); sel.value=s.preset;
  const info=()=>{ const c=dncCfg(); g.querySelector('#ce-dnc-info').textContent= c.mode==='lsv2'? `LSV-2 · ${c.baud} ${c.dataBits}${{none:'N',even:'E',odd:'O'}[c.parity]}${c.stopBits} · BCC ${c.bcc==='data'?'data+ETX':c.bcc}` : `Text · ${c.baud} ${c.dataBits}${{none:'N',even:'E',odd:'O'}[c.parity]}${c.stopBits}${c.waitDc1?' · DC1':''}${c.xon?' · XON/XOFF':''}${c.etx?' · ETX':''}`; };
  sel.onchange=()=>{ dncSave({preset:sel.value}); info(); toast('Přenos: '+presetLabel()); };
  g.refresh=info; info(); return g;
}

/* ================================================================ Varování → návrhy oprav */
const VIEW_ONLY=[/se zobrazuje jen/, /se nezobrazuje/, /^Starý cyklus/, /^Cyklus 19/, /^Funkce PLANE/, /CALL PGM/, /TRANS DATUM TABLE/, /tabulky \(#\)/, /^APPR je zobrazeno/, /^Volné programování obrysu/, /^FN 18/, /^Příliš mnoho bodů/, /PATTERN DEF: podporov/];
function blockPts(b){
  const P=window.__kvLast; if(!P||!P.segBlock) return null; const out=[];
  for(let s=0;s<P.segBlock.length;s++){ if(P.segBlock[s]!==b) continue; const a=P.segStart[s], n=P.segLen[s]; for(let i=0;i<n;i++){ const k=(a+i)*3; out.push([P.pts[k],P.pts[k+1],P.pts[k+2]]); } }
  return out.length? out : null;
}
function blockLength(b){ const P=window.__kvLast; let L=0; if(!P||!P.segLength) return 0; for(let s=0;s<P.segBlock.length;s++) if(P.segBlock[s]===b) L+=P.segLength[s]; return L; }
/** nahradí kód bloku na řádku i (zachová číslo bloku a komentář) */
function setCode(L,i,fn){ const h=splitHH(L[i]); const nc=fn(h.code.trim()); if(nc==null) return false; L[i]=(h.pre||(isHH()?'0 ':''))+nc+(h.comment?' '+h.comment:''); return true; }
const fx=v=>fmtNum(v,{dec:3,trim:true,sign:true});
const setAxis=(code,ax,v)=>{ const re=new RegExp('(^|\\s)I?'+ax+'[+-]?\\d*\\.?\\d+(?![\\d.])'); return re.test(code)? code.replace(re,'$1'+ax+fx(v)) : code.replace(/^(\S+)/,'$1 '+ax+fx(v)); };
function lastCC(L,i){ for(let j=i-1;j>=0;j--){ const c=splitHH(L[j]).code.trim().toUpperCase(); if(/^CC\b/.test(c)){ const g=getCoords(c); return (g.X!=null&&g.Y!=null&&g.IX==null&&g.IY==null)? [g.X,g.Y] : null; } if(/^(TOOL\s+CALL|CYCL\s+DEF\s+(7|10|11|26)\b|LBL)/.test(c)) return null; } return null; }
/** návrhy oprav pro jedno varování: [{label, run(L)→zpráva|false, hint}] */
function fixesFor(w){
  const m=w.msg||'', i=w.line, L0=lines(), code=(splitHH(L0[i]||'').code||'').trim(), C=code.toUpperCase(); let r;
  const out=[]; const add=(label,run,title)=>out.push({label,run,title});
  if(VIEW_ONLY.some(re=>re.test(m))) return {info:'Omezení náhledu – v programu nejde o chybu, na stroji proběhne normálně. Není co opravovat.', fixes:[]};
  if(r=/^CR: poloměr R([\d.]+) je menší než polovina tětivy \(([\d.]+)\)/.exec(m)){
    const half=+r[2], R=Math.ceil(half*1000-1e-6)/1000;
    add(`Zvětšit R na ${fmtNum(R,{dec:3,trim:true})} (půlkruh)`, L=>setCode(L,i,c=>c.replace(/(^|\s)R([+-]?)\d*\.?\d+(?![\d.])/,(x,p,s)=>p+'R'+(s==='-'?'-':'+')+fmtNum(R,{dec:3,trim:true})))&&'Poloměr upraven na '+R, 'Nejmenší poloměr, který spojí start a konec – oblouk bude půlkruh');
    add('Nahradit přímkou L', L=>setCode(L,i,c=>c.replace(/^CR\b/i,'L').replace(/\s+R[+-]?\d*\.?\d+(?![\d.])/,'').replace(/\s+DR[+-]/,''))&&'Oblouk nahrazen přímkou');
    return {info:'Oblouk s tímto poloměrem nemůže spojit start a koncový bod – zkontroluj koncový bod nebo poloměr.', fixes:out};
  }
  if(r=/^Rozdíl poloměrů oblouku ([\d.]+) \(start R([\d.]+), konec R([\d.]+)\)/.exec(m)){
    const d=+r[1], r0=+r[2], r1=+r[3]; const len=blockLength(w.block), th= len&&r0? len/((r0+r1)/2) : null; const sign= th!=null&&th>Math.PI? '-' : '+';
    const cc=lastCC(L0,i), P=blockPts(w.block), g=getCoords(code);
    const half= P&&P.length>1? Math.hypot(P[P.length-1][0]-P[0][0],P[P.length-1][1]-P[0][1])/2 : 0;
    const Rn=Math.ceil(Math.max((r0+r1)/2,half)*1000-1e-6)/1000, Rs=fmtNum(Rn,{dec:3,trim:true});
    add(`Převést na CR R${sign}${Rs}`, L=>setCode(L,i,c=>/^C\b/i.test(c)? c.replace(/^C\b/i,'CR').replace(/(\s+DR[+-])/,' R'+sign+Rs+'$1').replace(/^(CR(?:(?!\sR[+-]).)*)$/,'$1 R'+sign+Rs) : null)&&'Oblouk převeden na CR – start i konec zůstávají', 'Zachová start i koncový bod, poloměr = průměr startovního a koncového poloměru');
    if(cc&&P&&g.IX==null&&g.IY==null){ const e=P[P.length-1], vx=e[0]-cc[0], vy=e[1]-cc[1], k=r0/Math.hypot(vx,vy), nx=cc[0]+vx*k, ny=cc[1]+vy*k;
      add(`Posunout konec na kružnici (X${fx(nx)} Y${fx(ny)})`, L=>setCode(L,i,c=>setAxis(setAxis(c,'X',nx),'Y',ny))&&'Koncový bod posunut o '+fmtNum(d,{dec:3,trim:true})+' mm', 'Koncový bod se přesune na kružnici kolem CC – posune se tím i začátek dalšího prvku'); }
    return {info:'Koncový bod neleží na kružnici kolem CC (rozdíl '+d+' mm). Řízení ohlásí chybu, pokud je rozdíl větší než jeho tolerance kružnice.', fixes:out};
  }
  if(/^CR: koncový bod je shodný se startem/.test(m)){ add('Smazat blok', L=>(L.splice(i,1),'Blok smazán')); return {info:'Oblouk CR nemůže začínat a končit ve stejném bodě – pro celý kruh použij CC + C.', fixes:out}; }
  if(/^CT bez předchozího prvku/.test(m)){ add('Nahradit přímkou L', L=>setCode(L,i,c=>c.replace(/^CT\b/i,'L'))&&'CT nahrazeno přímkou'); return {info:'Tečný oblouk CT potřebuje předchozí prvek obrysu, ke kterému je tečný.', fixes:out}; }
  if(r=/^Neznámý blok „(.*)“/.exec(m)){
    add('Zakomentovat', L=>setCode(L,i,c=>'; '+deaccent(c).replace(/;/g,','))&&'Blok zakomentován', 'Řádek zůstane v programu jako komentář');
    add('Smazat řádek', L=>(L.splice(i,1),'Řádek smazán'));
    return {info:'Řízení tento zápis nezná – překlep, nebo blok z jiného systému.', fixes:out};
  }
  if(r=/^Návěští LBL (\S+) nenalezeno/.exec(m)){ const n=r[1]; const lbl=/^\d+$/.test(n)? n : '"'+n+'"';
    add(`Doplnit prázdný podprogram LBL ${n}`, L=>{ let e=L.findIndex(l=>/^\s*\d*\s*END\s+PGM/i.test(l)); if(e<0) e=L.length; let at=e; for(let j=e-1;j>0;j--){ if(/^\s*\d*\s*LBL\s+0\b/i.test(L[j])){ at=j+1; break; } if(/M30|M2\b/.test(L[j])){ at=j+1; break; } } L.splice(at,0,'0 LBL '+lbl,'0 ; DOPLNIT PODPROGRAM','0 LBL 0'); return 'Podprogram LBL '+n+' doplněn na konec – doplň jeho obsah'; }, 'Vloží LBL … LBL 0 za konec hlavního programu');
    return {info:'CALL LBL odkazuje na návěští, které v programu není.', fixes:out}; }
  if(/^Kruh C bez středu CC/.test(m)) return {info:'Před blok C doplň střed kruhu CC X… Y… (nebo použij CR s poloměrem).', fixes:[]};
  if(/^(LP|CP) bez pólu CC/.test(m)) return {info:'Před polární blok doplň pól CC X… Y….', fixes:[]};
  if(/^CR bez poloměru R/.test(m)) return {info:'Doplň do bloku poloměr R+… (R+ = oblouk do 180°, R− = větší než 180°).', fixes:[]};
  if(/bez definice CYCL DEF|bez definice cyklu/.test(m)) return {info:'Před volání (M99 / CYCL CALL) doplň definici cyklu CYCL DEF.', fixes:[]};
  if(/bez PATTERN DEF/.test(m)) return {info:'Před CYCL CALL PAT doplň PATTERN DEF s polohami.', fixes:[]};
  if(/^Nelze vyhodnotit/.test(m)) return {info:'Výraz nebo Q parametr nejde spočítat – zkontroluj závorky a jestli je Q parametr nastavený dřív.', fixes:[]};
  if(/^FN 14/.test(m)) return {info:'Program sám hlásí chybu (FN 14) – zkontroluj podmínku, která na ni vede.', fixes:[]};
  if(/nekonečná smyčka/.test(m)) return {info:'Zkontroluj skoky FN 9–12 / CALL LBL REP – podmínka možná nikdy neskončí.', fixes:[]};
  if(/^Obrys LBL/.test(m)) return {info:'CYCL DEF 14 / CONTOUR DEF odkazuje na LBL, který v programu není.', fixes:[]};
  return {info:'', fixes:[]};
}
const needRenum=(L,n0)=>isHH()&&(L.length!==n0||L.some((l,j)=>j>0&&/^0\s/.test(l)));
function applyFix(f){
  const L=lines(), hadNum=L.length; const msg=f.run(L); if(!msg) { toast('Opravu nelze použít',true); return false; }
  applyLines(L,msg); if(needRenum(L,hadNum)) setTimeout(renumber,60); return true;
}
function decorateWarns(ul){
  if(ul.closest('.lsr-panel')||(window.CNCLaser&&CNCLaser.on)) return;
  const W=(window.__kvLast&&window.__kvLast.warnings)||[];
  ul.querySelectorAll('li[data-line]').forEach(li=>{
    if(li.querySelector('.ce-fix')) return;
    const line=+li.dataset.line, w=W.find(x=>x.line===line&&li.textContent.includes(String(x.msg).slice(0,20)))||W.find(x=>x.line===line); if(!w) return;
    const r=fixesFor(w); const box=document.createElement('div'); box.className='ce-fix';
    if(r.info){ const p=document.createElement('div'); p.className='ce-fix-i'; p.textContent=(r.fixes.length?'💡 ':'ℹ ')+r.info; box.appendChild(p); }
    r.fixes.forEach((f,k)=>{ const b=document.createElement('button'); b.type='button'; b.textContent=f.label; if(f.title) b.title=f.title; if(!k) b.className='primary';
      b.addEventListener('click',ev=>{ ev.stopPropagation(); ev.preventDefault(); applyFix(f); }); box.appendChild(b); });
    if(box.childNodes.length) li.appendChild(box);
  });
  const sec=ul.parentElement; if(sec&&!sec.querySelector('.ce-fixall')){ const n=[...W].filter(w=>fixesFor(w).fixes.length).length; if(n>1){ const b=document.createElement('button'); b.type='button'; b.className='ce-fixall'; b.textContent=`Opravit vše doporučené (${n})`; b.title='U každého varování použije první (doporučenou) opravu'; b.onclick=ev=>{ ev.stopPropagation(); fixAll(); }; ul.before(b); } }
}
function fixAll(){
  if((window.CNCLaser&&CNCLaser.on)||(window.CNCPrint3D&&CNCPrint3D.on)){ toast('G-code – opravy pro Heidenhain se nepoužijí'); return; }
  const W=((window.__kvLast&&window.__kvLast.warnings)||[]).slice().sort((a,b)=>b.line-a.line); const L=lines(); let n=0, del=false; const n0=L.length;
  for(const w of W){ const r=fixesFor(w); if(!r.fixes.length) continue; if(r.fixes[0].run(L)) n++; }
  if(!n){ toast('Není co opravit'); return; }
  applyLines(L,'Opraveno varování: '+n); if(needRenum(L,n0)) setTimeout(renumber,60);
}
/** Ctrl+. – opravy pro varování na řádku s kurzorem */
function dlgFixHere(){
  const W=((window.__kvLast&&window.__kvLast.warnings)||[]); const c=curLine(); const ws=W.filter(w=>w.line===c);
  if(!ws.length){ const nx=W.find(w=>w.line>c)||W[0]; if(!nx){ toast('Program je bez varování'); return; } gotoLine(nx.line); toast('Další varování: ř. '+(nx.line+1)+' – Ctrl+. pro opravu'); return; }
  const parts=ws.map((w,j)=>{ const r=fixesFor(w); return `<div class="ce-fixdlg"><b>ř. ${w.line+1}</b> ${esc(w.msg)}${r.info?`<p class="muted">${esc(r.info)}</p>`:''}<div>${r.fixes.map((f,k)=>`<button type="button" data-w="${j}" data-f="${k}"${k?'':' class="primary"'} title="${esc(f.title||'')}">${esc(f.label)}</button>`).join('')}</div></div>`; }).join('');
  const d=dialog('Oprava varování',parts,[],{wide:true});
  d.addEventListener('click',ev=>{ const b=ev.target.closest('button[data-w]'); if(!b) return; ev.preventDefault(); const f=fixesFor(ws[+b.dataset.w]).fixes[+b.dataset.f]; if(f&&applyFix(f)) d.closeDlg(); });
}
function watchWarns(){
  new MutationObserver(()=>{ document.querySelectorAll('ul.warns').forEach(decorateWarns); }).observe(document.body,{childList:true,subtree:true});
  const sw=$('#st-warn'); if(sw) sw.title='Varování – klikni pro seznam s návrhy oprav (Ctrl+. na řádku s varováním)';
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
           : ctl ? {p:doPrint, m:dlgRange, j:()=>K().goto&&K().goto(), u:()=>setCase(true), e:()=>renumber(), k:dlgCalc, '.':dlgFixHere}
           : e.altKey ? {}
           : {F1:dlgKeys, F2:dlgMacroInsertCur, F9:()=>$('#ce-plotwin')&&$('#ce-plotwin').click()};
  const f=map[lk]; if(f){ e.preventDefault(); e.stopPropagation(); f(); }
}
function dlgMacroInsertCur(){ dlgMacroInsert(); }
function dlgKeys(){
  const K=[['Soubor',[['Ctrl+O','Otevřít'],['Ctrl+S','Uložit'],['Ctrl+Shift+S','Uložit jako'],['Ctrl+P','Tisk programu / výběru'],['F1','Tento přehled']]],
    ['Editace',[['Ctrl+Z / Ctrl+Y','Zpět / znovu'],['Ctrl+C / X / V','Kopírovat / vyjmout / vložit'],['Ctrl+A','Vybrat vše'],['Ctrl+M','Označit / smazat rozsah'],['Ctrl+U','VELKÁ písmena'],['Ctrl+Shift+U','malá písmena']]],
    ['Hledání',[['Ctrl+F','Najít'],['F3 / Shift+F3','Další / předchozí výskyt'],['Ctrl+H','Nahradit'],['Ctrl+Shift+H','Hromadné nahrazení'],['Ctrl+G / Ctrl+J','Přejít na řádek / blok N'],['Alt+PgDn / Alt+PgUp','Další / předchozí TOOL CALL']]],
    ['NC funkce',[['Ctrl+E','Přečíslovat bloky (Ctrl+T si prohlížeč nechává pro novou záložku)'],['Ctrl+Shift+M','Matematické funkce'],['Ctrl+Shift+L','Seznam nástrojů'],['Ctrl+K','Kalkulačka'],['Ctrl+.','Oprava varování na řádku (nebo skok na další varování)'],['F2','Vložit vybrané makro']]],
    ['Backplot',[['F9 / Ctrl+Shift+P','Okno backplotu zobrazit / skrýt'],['Mezerník','Spustit / zastavit simulaci'],['F, dvojklik','Celý program do okna'],['Kolečko myši','Přiblížit / oddálit']]],
    ['Porovnání',[['Ctrl+↓ / Ctrl+↑','Další / předchozí rozdíl'],['Ctrl+←','Převzít rozdíl zprava do programu'],['Ctrl+→','Přepsat rozdíl vpravo'],['Esc','Konec porovnání']]]];
  dialog('Klávesové zkratky',`<div class="ce-keys">${K.map(([h,r])=>`<div><h3>${h}</h3><table>${r.map(([k,t])=>`<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t)}</td></tr>`).join('')}</table></div>`).join('')}</div>`,[],{wide:true,noAutofocus:true});
}

/* ================================================================ sestavení UI */
function build(){
  const pE=panel('edit'), pN=panel('nc'), pP=panel('plot'), pF=panel('file');
  if(!pE||!pN||!pP) return false;
  // Soubor
  pF.appendChild(group('Nápověda',[{cmd:'ceKeys',icon:'keys',label:'Zkratky',title:'Přehled klávesových zkratek (F1)'}].concat(/Electron/.test(navigator.userAgent)?[]:[{cmd:'ceWin',icon:'win',label:'Pro Windows',title:'Stáhnout CNC Edit pro Windows 7–11 (bez instalace nebo s instalátorem)'}])));
  pF.insertBefore(group('Tisk a vložení',[[{cmd:'cePrint',icon:'print',label:'Tisk',title:'Tisk programu nebo výběru (Ctrl+P)'},{cmd:'ceInsFile',icon:'fileins',label:'Vložit soubor',title:'Vložit soubor na pozici kurzoru'},{cmd:'ceAppFile',icon:'fileapp',label:'Připojit soubor',title:'Připojit soubor na konec programu'}]]), pF.lastChild);
  // Editor
  const first=pE.querySelector('.rgroup');
  pE.insertBefore(group('Schránka',[[{cmd:'ceCopy',icon:'copy',label:'Kopírovat',title:'Kopírovat (Ctrl+C)'},{cmd:'ceCut',icon:'cut',label:'Vyjmout',title:'Vyjmout (Ctrl+X)'},{cmd:'cePaste',icon:'paste',label:'Vložit',title:'Vložit (Ctrl+V)'}],[{cmd:'ceSelAll',icon:'selall',label:'Vybrat vše',title:'Vybrat vše (Ctrl+A)'},{cmd:'ceRange',icon:'range',label:'Rozsah…',title:'Označit / smazat rozsah (Ctrl+M)'},{cmd:'cePrint',icon:'print',label:'Tisk',title:'Tisk (Ctrl+P)'}]]), first.nextSibling);
  // NC funkce
  const ncFirst=pN.querySelector('.rgroup');
  pN.insertBefore(group('Vložit / vyjmout',[[{cmd:'ceSkip',icon:'skip',label:'Přeskočit bloky',title:'Vložit znak přeskočení / před vybrané bloky'},{cmd:'ceUnskip',icon:'unskip',label:'Zrušit přeskočení',title:'Odstranit znaky přeskočení bloku (výběr nebo celý program)'},{cmd:'ceBlank',icon:'blank',label:'Prázdné řádky',title:'Odstranit prázdné řádky'}],[{cmd:'ceNoComm',icon:'nocomm',label:'Vymazat komentáře',title:'Odstranit komentáře ; a řádky * -'},{cmd:'ceInsText',icon:'instext',label:'Vložit text',title:'Vložit text do řádků'},{cmd:'ceDelText',icon:'deltext',label:'Vymazat text',title:'Vymazat text z řádků'}],[{cmd:'ceUpper',icon:'upper',label:'VELKÁ',title:'Velká písmena (Ctrl+U)'},{cmd:'ceLower',icon:'lower',label:'malá',title:'Malá písmena (Ctrl+Shift+U)'}]]), ncFirst.nextSibling);
  pN.appendChild(group('Změnit',[[{cmd:'ceMath',icon:'math',label:'Matematika',title:'Jednoduché matematické funkce (Ctrl+Shift+M)'},{cmd:'ceFeed',icon:'feed',label:'Posuv %',title:'Nastavení posuvu v procentech'},{cmd:'ceSpeed',icon:'spindle',label:'Otáčky %',title:'Upravit otáčky v procentech'}],[{cmd:'ceRot',icon:'rotate',label:'Natočení',title:'Natočit konturu kolem středu'},{cmd:'ceMir',icon:'mirror',label:'Zrcadlení',title:'Zrcadlit konturu podle osy'},{cmd:'ceShift',icon:'shift',label:'Posunutí',title:'Posunout konturu o X/Y/Z'}],[{cmd:'ceIso',icon:'iso',label:'Na ISO',title:'Převést program Heidenhain na Sinumerik / ISO'},{cmd:'ceIsoHh',icon:'isohh',label:'Na Heidenhain',title:'Převést program ISO / Sinumerik na Heidenhain Klartext'},{cmd:'ceCalc',icon:'calc',label:'Kalkulačka',title:'Kalkulačka (Ctrl+K)'}]]));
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
  applyPresetOpts(); pT.appendChild(dncPresetSelect());
  pT.appendChild(group('Přenos RS-232',[{cmd:'ceSend',icon:'send',label:'Odeslat',title:'Odeslat program do stroje (podle zvolené předvolby: text EXT/ME nebo LSV-2)'},{cmd:'ceRecv',icon:'recv',label:'Přijmout',title:'Přijmout program ze stroje'},{cmd:'ceLsv',icon:'folder',label:'Soubory TNC',title:'Správce souborů TNC přes LSV-2 (115200 8N1, jako TNCremo)'},{cmd:'ceDncSet',icon:'port',label:'Nastavení',title:'Nastavení sériového přenosu'}]));
  pT.appendChild(group('Převod',[{cmd:'ceIso',icon:'iso',label:'Heidenhain → ISO',title:'Převést program Heidenhain na Sinumerik / ISO'},{cmd:'ceIsoHh',icon:'isohh',label:'ISO → Heidenhain',title:'Převést program ISO / Sinumerik na Heidenhain Klartext'}]));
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
    ceKeys:dlgKeys, ceSend:dncSend, ceRecv:dncRecv, ceDncSet:dlgDnc, ceLsv:()=>lsvBrowser(''), ceWin:()=>window.open('https://jerzik.cz/cnc/nc-editor/download/','_blank'), ceIsoHh:dlgIsoHh});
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
  onPickWrap(); watchWarns();
  const tl=LS.get('ce.toollook',[false,false]); toolHidden=!!tl[0]; toolGlass=!!tl[1]; setTimeout(toolLook,500);
  if(!$('.rpanel.on')) K()._tab&&K()._tab('edit');
  // tlačítko krokování i v panelu simulace
  const sb=$('#simbar .simbtns'); if(sb){ [['ceNCut','ncut','Další řezný pohyb'],['ceNZ','nz','Další úroveň Z'],['ceNTool','ntool','Další nástroj']].forEach(([c,i,t])=>{ const b=document.createElement('button'); b.type='button'; b.dataset.cmd=c; b.title=t; b.className='ce-sb'; b.innerHTML=ic(ICON[i]); sb.insertBefore(b,$('#sim-speed')); }); }
}
window.CNCEdit={fixesFor, fixAll, hhTransform, hhToIso, isoToHh, Lsv2Serial, textPrepare, guessName, mathApply, diffLines, calcEval, macroExpand, splitHH, fmtNum};
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>setTimeout(boot,0)); else setTimeout(boot,0);
})();
