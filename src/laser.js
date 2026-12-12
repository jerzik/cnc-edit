/* CNC Edit – náhled G-code pro GRBL laser (LaserGRBL, LightBurn, Inkscape, vlastní programy).
   2 osy X Y, G0 přejezd, G1/G2/G3 pálení, M3/M4 laser zapnut, M5 vypnut, S = výkon (S max = 100 %, výchozí 1000 jako $30),
   G92 nastaví polohu (výchozí bod), G90/G91, G20/G21, G17, G91.1/G90.1. Kreslí 2D pohled shora do plátna (zoom, posun),
   barvy nebo „pálení na dřevo“ podle výkonu, přejezdy čárkovaně, průběh/simulace, proklik na řádek. */
(function(){
'use strict';
const $=s=>document.querySelector(s);
const ed=()=>{ const c=document.querySelector('#editor .cm-content'); return c&&c.cmTile&&c.cmTile.view; };
const LSK='klarview.lsr';
const lsGet=(k,d)=>{ try{ const v=localStorage.getItem(LSK+'.'+k); return v==null?d:JSON.parse(v); }catch(e){ return d; } };
const lsSet=(k,v)=>{ try{ localStorage.setItem(LSK+'.'+k,JSON.stringify(v)); }catch(e){} };
const S=Object.assign({smax:1000, color:'power', travel:true, beam:0.15, rapid:3000, hidden:[]}, lsGet('opts',{}));
const save=()=>lsSet('opts',S);

/* ---------------------------------------------------------------- rozpoznání */
function isLaser(t){
  const h=t.slice(0,300000);
  if(/BEGIN\s+PGM/i.test(h.slice(0,3000))) return false;
  if(window.CNCPrint3D&&CNCPrint3D.is3dPrint(t)) return false;
  if(window.CNCLathe&&CNCLathe.isLathe(t)) return false;
  const lines=h.split('\n'); let mv=0, z=0, m34=0, sw=0, smax=0, e=0;
  for(const raw of lines){
    const s=raw.replace(/\([^)]*\)|;.*$/g,'').toUpperCase(); if(!s.trim()) continue;
    if(/(^|[^A-Z])G0*[0-3](?![\d.])/.test(s)||/^\s*(N\d+\s*)?[XY]\s*[-+]?[\d.]/.test(s)) mv++;
    if(/Z\s*[-+]?[\d.]/.test(s)) z++;
    if(/(^|[^A-Z])E\s*[-+]?[\d.]/.test(s)) e++;
    if(/M0*[34](?![\d.])/.test(s)) m34++;
    let m; const re=/S\s*([-+]?\d*\.?\d+)/g; while((m=re.exec(s))){ sw++; if(+m[1]>smax) smax=+m[1]; }
  }
  if(mv<2||!m34||!sw||e>mv*0.2) return false;
  const tagged=/laser|grbl|lightburn|\$32\s*=\s*1/i.test(h);
  return z<=mv*0.1 || tagged;
}

/* ---------------------------------------------------------------- parser */
function Grow(T,n){ let a=new T(n||4096), len=0; return { push(v){ if(len>=a.length){ const b=new T(a.length*2); b.set(a); a=b; } a[len++]=v; }, get len(){ return len; }, get arr(){ return a.subarray(0,len); } }; }
function parse(text){
  const t0=performance.now(), smax=Math.max(1,+S.smax||1000);
  const P=Grow(Float32Array,16384), K=Grow(Uint8Array), W=Grow(Float32Array), Sv=Grow(Float32Array), Ln=Grow(Uint32Array), Fd=Grow(Float32Array), Gc=Grow(Uint8Array);
  let x=0,y=0, abs=true, arcAbs=false, unit=1, motion=0, plane=17, laser=0, s=0, f=0;
  let burnLen=0, travLen=0, offLen=0, timeS=0, nBurn=0;
  let bx0=1e9,by0=1e9,bx1=-1e9,by1=-1e9, ax0=1e9,ay0=1e9,ax1=-1e9,ay1=-1e9;
  const warns=[], sUsed=new Map(), g92L=[]; let mode='';
  const L=text.split('\n');
  const add=(x1,y1,kind,li,len,pw)=>{
    P.push(x); P.push(y); P.push(x1); P.push(y1); K.push(kind); Sv.push(s); W.push(pw); Ln.push(li); Fd.push(f); Gc.push(motion);
    for(const [px,py] of [[x,y],[x1,y1]]){ if(px<ax0)ax0=px; if(px>ax1)ax1=px; if(py<ay0)ay0=py; if(py>ay1)ay1=py;
      if(kind===1){ if(px<bx0)bx0=px; if(px>bx1)bx1=px; if(py<by0)by0=py; if(py>by1)by1=py; } }
    if(kind===1){ burnLen+=len; nBurn++; const k=Math.round(s); sUsed.set(k,(sUsed.get(k)||0)+len); timeS+=len/(Math.max(f,1)/60); }
    else if(kind===0){ travLen+=len; timeS+=len/(Math.max(+S.rapid||3000,1)/60); }
    else { offLen+=len; timeS+=len/(Math.max(f,1)/60); }
  };
  for(let li=0;li<L.length;li++){
    let raw=L[li]; const cm=/\(([^)]*)\)|;(.*)$/.exec(raw);
    if(!mode&&cm){ const c=(cm[1]||cm[2]||''); const mm=/(LaserGRBL|LightBurn|Inkscape|J Tech|LaserWeb|Lightburn)[^,)]*/i.exec(c); if(mm) mode=mm[0].trim().slice(0,40); }
    let s0=raw.replace(/\([^)]*\)/g,' ').replace(/;.*$/,'').trim(); if(!s0) continue;
    if(s0[0]==='$'||s0[0]==='%') continue;
    const up=s0.toUpperCase(); const re=/([A-Z])\s*([-+]?\d*\.?\d+)/g; let m;
    const G=[], M=[]; let X=null,Y=null,I=null,J=null,R=null,Fw=null,Sw=null,Z=null,P_=null;
    while((m=re.exec(up))){ const v=+m[2];
      switch(m[1]){ case 'G':G.push(v);break; case 'M':M.push(v);break; case 'X':X=v;break; case 'Y':Y=v;break; case 'Z':Z=v;break;
        case 'I':I=v;break; case 'J':J=v;break; case 'R':R=v;break; case 'F':Fw=v;break; case 'S':Sw=v;break; case 'P':P_=v;break; case 'N':break; } }
    let g92=false, g28=false, g53=false;
    for(const g of G){ const gi=Math.round(g*10);
      if(gi===0||gi===10||gi===20||gi===30) motion=gi/10;
      else if(gi===170||gi===180||gi===190) plane=gi/10;
      else if(gi===200) unit=25.4; else if(gi===210) unit=1;
      else if(gi===900) abs=true; else if(gi===910) abs=false;
      else if(gi===911) arcAbs=false; else if(gi===901) arcAbs=true;
      else if(gi===920) g92=true;
      else if(gi===280||gi===300) g28=true;
      else if(gi===530) g53=true;
      else if(gi===800) motion=-1;
      else if([40,540,550,560,570,580,590,921,930,940,400,430,490,610,640,383,382,384,385].includes(gi)) {}
      else warns.push({line:li,msg:'Neznámý kód G'+g}); }
    for(const mc of M){ if(mc===3||mc===4) laser=mc; else if(mc===5||mc===2||mc===30) laser=0; else if(![0,1,7,8,9,56].includes(mc)) warns.push({line:li,msg:'Neznámý kód M'+mc}); }
    if(Sw!=null) s=Sw; if(Fw!=null&&Fw>0) f=Fw*unit;
    if(g92){ if(X!=null) x=X*unit; if(Y!=null) y=Y*unit; g92L.length<20&&g92L.push(li); continue; }
    if(g28){ if(x!==0||y!==0){ add(0,0,0,li,Math.hypot(x,y),0); x=0; y=0; } continue; }
    if(motion<0||(X==null&&Y==null&&!((motion===2||motion===3)&&(I!=null||J!=null)))) continue;
    if(g53){ /* strojní souřadnice – zobrazit jako zadané */ }
    const nx= X==null? x : abs? X*unit : x+X*unit, ny= Y==null? y : abs? Y*unit : y+Y*unit;
    const pw= laser&&s>0? Math.min(1,s/smax) : 0;
    const kind= motion===0? 0 : pw>0? 1 : 2;
    if(kind===1&&f<=0) warns.push({line:li,msg:'Pálení bez posuvu F'});
    if(motion===2||motion===3){
      if(plane!==17){ warns.push({line:li,msg:'Oblouk mimo rovinu G17 – zobrazen jako přímka'}); add(nx,ny,kind,li,Math.hypot(nx-x,ny-y),pw); x=nx; y=ny; continue; }
      let cx,cy;
      if(R!=null&&I==null&&J==null){ const dx=nx-x, dy=ny-y, q=Math.hypot(dx,dy); if(q<1e-9){ warns.push({line:li,msg:'Oblouk R se shodným začátkem a koncem'}); continue; }
        const r=R*unit, h=Math.sqrt(Math.max(0,r*r-q*q/4)); if(Math.abs(r)<q/2-1e-3) warns.push({line:li,msg:'Poloměr R je menší než polovina tětivy'});
        const sgn=((motion===2)===(r>0))?-1:1; cx=(x+nx)/2+sgn*h*(-dy)/q; cy=(y+ny)/2+sgn*h*dx/q; }
      else { cx= arcAbs? (I==null?x:I*unit) : x+(I||0)*unit; cy= arcAbs? (J==null?y:J*unit) : y+(J||0)*unit; }
      const r=Math.hypot(x-cx,y-cy), r2=Math.hypot(nx-cx,ny-cy);
      if(Math.abs(r-r2)>0.005+r*0.001) warns.push({line:li,msg:`Koncový bod neleží na oblouku (rozdíl ${Math.abs(r-r2).toFixed(3)} mm)`});
      let a0=Math.atan2(y-cy,x-cx), a1=Math.atan2(ny-cy,nx-cx), da=a1-a0;
      if(motion===2){ if(da>=-1e-9) da-=2*Math.PI; } else { if(da<=1e-9) da+=2*Math.PI; }
      const arcLen=Math.abs(da)*r, n=Math.max(2,Math.min(360,Math.ceil(arcLen/0.25)));
      for(let k=1;k<=n;k++){ const a=a0+da*k/n, px= k===n? nx : cx+r*Math.cos(a), py= k===n? ny : cy+r*Math.sin(a); add(px,py,kind,li,arcLen/n,pw); x=px; y=py; }
      continue;
    }
    if(nx===x&&ny===y) continue;
    add(nx,ny,kind,li,Math.hypot(nx-x,ny-y),pw); x=nx; y=ny;
  }
  const n=K.len;
  return { pos:P.arr, kind:K.arr, pw:W.arr, s:Sv.arr, line:Ln.arr, feed:Fd.arr, g:Gc.arr, n, nBurn, burnLen, travLen, offLen, timeS, warns, g92:g92L,
    sUsed:[...sUsed.entries()].sort((a,b)=>a[0]-b[0]), smax,
    bbox: nBurn? {x0:bx0,y0:by0,x1:bx1,y1:by1} : null, all: n? {x0:Math.min(ax0,0),y0:Math.min(ay0,0),x1:Math.max(ax1,0),y1:Math.max(ay1,0)} : null,
    mode, lines:L.length, ms:performance.now()-t0 };
}

/* ---------------------------------------------------------------- barvy */
function ramp(t){ t=Math.max(0,Math.min(1,t)); const st=[[40,90,245],[25,200,120],[240,225,50],[240,60,35]]; const k=Math.min(2,Math.floor(t*3)), u=t*3-k, a=st[k], b=st[k+1]; return [0,1,2].map(i=>Math.round(a[i]+(b[i]-a[i])*u)); }
function colOf(pw){ if(S.color==='wood'){ const a=0.18+0.82*pw; return `rgba(${Math.round(70-40*pw)},${Math.round(40-25*pw)},${Math.round(20-15*pw)},${a.toFixed(3)})`; }
  if(S.color==='mono') return '#e8eef8';
  const c=ramp(pw); return `rgb(${c[0]},${c[1]},${c[2]})`; }

/* ---------------------------------------------------------------- UI */
let D=null, on=false, lastText='', reparseT=0, forceCnc=false, forceLaser=false;
let V={sc:1,ox:0,oy:0}, prog=null, head=null, playT=0, cv=null, ctx=null, dirty=true, dpr=1;
const B={}; // buckety podle S: {s, pw, idx:Uint32Array}
function ui(){
  if($('#lsr-wrap')) return true;
  const cw=$('#canvasWrap'); if(!cw) return false;
  const st=document.createElement('style'); st.textContent=`
#lsr-wrap{position:absolute;inset:0;z-index:5;background:#1b1f26;display:flex;flex-direction:column}
#lsr-wrap.wood{background:#e9d5ad}
#lsr-wrap[hidden]{display:none}
#lsr-cv{flex:1;min-height:0;width:100%;display:block;touch-action:none;cursor:crosshair}
#lsr-legend{position:absolute;top:8px;right:8px;background:var(--overlay,rgba(255,255,255,.92));color:var(--overlay-fg,#222);border-radius:6px;padding:6px 8px;font-size:12px;max-height:calc(100% - 140px);overflow:auto}
#lsr-legend label{display:flex;align-items:center;gap:6px;white-space:nowrap;cursor:pointer;line-height:1.55}#lsr-legend i{width:12px;height:12px;border-radius:2px;display:inline-block;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25)}
#lsr-legend b{display:block;margin-bottom:2px}#lsr-legend small{opacity:.7;margin-left:auto;padding-left:8px}
#lsr-info{position:absolute;top:8px;left:8px;background:var(--overlay,rgba(255,255,255,.92));color:var(--overlay-fg,#222);border-radius:6px;padding:5px 9px;font-size:12px;max-width:calc(100% - 240px);line-height:1.5}
#lsr-info b{font-weight:600}#lsr-info .w{color:#b45309;cursor:pointer;text-decoration:underline dotted}
#lsr-bar{background:var(--panel,#f3f4f6);border-top:1px solid var(--line,#ccd);padding:6px 10px;display:grid;grid-template-columns:auto 1fr auto;gap:4px 10px;align-items:center;font-size:12px;color:var(--fg,#222)}
#lsr-bar input[type=range]{width:100%}#lsr-bar .r{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end;grid-column:1/-1}
#lsr-bar .v{font-variant-numeric:tabular-nums;white-space:nowrap;min-width:190px}#lsr-bar label{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
#lsr-bar input[type=number]{width:64px;font-size:12px;height:22px}
#lsr-bar select,#lsr-bar button{font-size:12px;height:24px;border:1px solid var(--line,#ccd);border-radius:4px;background:var(--panel2,#fff);color:var(--fg,#222);padding:0 6px;cursor:pointer}
body.lsr .cm-warnline{text-decoration:none!important}
body.lsr #legend, body.lsr #dro, body.lsr #st-warn, body.lsr #kvs-wrap{display:none!important}
body.lsr .lsr-hide{display:none!important}
#lsr-tip{position:absolute;pointer-events:none;background:rgba(0,0,0,.8);color:#fff;font-size:11px;padding:2px 6px;border-radius:4px;white-space:nowrap;display:none}
.lsr-panel h4{margin:10px 0 4px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;opacity:.75}.lsr-panel table{border-collapse:collapse;font-size:12px}.lsr-panel td{padding:1px 8px 1px 0}
.lsr-panel ul{list-style:none;padding:0;margin:0}.lsr-panel li{cursor:pointer;padding:5px 8px;border-radius:6px;background:rgba(245,158,11,.10);margin-bottom:4px;border-left:3px solid #f59e0b}`;
  document.head.appendChild(st);
  const w=document.createElement('div'); w.id='lsr-wrap'; w.hidden=true;
  w.innerHTML=`<canvas id="lsr-cv" tabindex="0"></canvas><div id="lsr-info"></div><div id="lsr-legend"></div><div id="lsr-tip"></div>
  <div id="lsr-bar">
    <span>Průběh</span><input id="lsr-step" type="range" min="0" max="0" value="0"><span class="v" id="lsr-sv"></span>
    <span class="r">
      <button type="button" id="lsr-play" title="Simulace pálení (mezerník)">▶ Simulace</button>
      <label><input type="checkbox" id="lsr-trav"> přejezdy G0</label>
      <select id="lsr-col" title="Barvy"><option value="power">Barvy: výkon</option><option value="wood">Pálení na dřevo</option><option value="mono">Jednobarevně</option></select>
      <label title="Šířka stopy laseru v mm (kreslí se v měřítku)">paprsek <input type="number" id="lsr-beam" min="0" max="5" step="0.05"> mm</label>
      <label title="S pro 100 % výkonu (GRBL $30, obvykle 1000)">S max <input type="number" id="lsr-smax" min="1" max="100000" step="1"></label>
      <label title="Rychlost přejezdů G0 pro odhad času (GRBL $110)">G0 <input type="number" id="lsr-rapid" min="10" max="100000" step="100"> mm/min</label>
      <button type="button" id="lsr-fit" title="Celý obrazec do okna (dvojklik)">Celý obrazec</button>
      <button type="button" id="lsr-cnc" title="Zobrazit soubor ve frézovacím backplotu">Jako CNC</button></span>
  </div>`;
  cw.appendChild(w);
  cv=$('#lsr-cv'); ctx=cv.getContext('2d');
  $('#lsr-step').addEventListener('input',e=>{ stopPlay(); prog=+e.target.value; head=null; upd(); });
  $('#lsr-trav').addEventListener('change',e=>{ S.travel=e.target.checked; save(); upd(); });
  $('#lsr-col').addEventListener('change',e=>{ S.color=e.target.value; save(); styleWrap(); legend(); upd(); });
  $('#lsr-beam').addEventListener('change',e=>{ S.beam=Math.max(0,+e.target.value||0); save(); upd(); });
  $('#lsr-smax').addEventListener('change',e=>{ S.smax=Math.max(1,+e.target.value||1000); save(); load(lastText,true); });
  $('#lsr-rapid').addEventListener('change',e=>{ S.rapid=Math.max(10,+e.target.value||3000); save(); load(lastText,true); });
  $('#lsr-fit').addEventListener('click',()=>fit());
  $('#lsr-play').addEventListener('click',()=>playT?stopPlay():play());
  $('#lsr-cnc').addEventListener('click',()=>{ forceCnc=true; forceLaser=false; setOn(false); });
  new ResizeObserver(()=>resize()).observe(cv);
  // ovládání pohledu: kolečko = zoom ke kurzoru, tažení = posun, dvojklik = celé, 2 prsty = zoom
  const pts=new Map(); let drag=null, moved=false, pinch=null;
  cv.addEventListener('wheel',e=>{ e.preventDefault(); const r=cv.getBoundingClientRect(); zoomAt(e.clientX-r.left,e.clientY-r.top,Math.exp(-e.deltaY*0.0015)); },{passive:false});
  cv.addEventListener('pointerdown',e=>{ cv.setPointerCapture(e.pointerId); pts.set(e.pointerId,[e.clientX,e.clientY]); moved=false;
    if(pts.size===1) drag=[e.clientX,e.clientY,V.ox,V.oy]; else if(pts.size===2){ const [a,b]=[...pts.values()]; pinch={d:Math.hypot(a[0]-b[0],a[1]-b[1]),sc:V.sc}; drag=null; } });
  cv.addEventListener('pointermove',e=>{
    if(!pts.has(e.pointerId)){ hover(e); return; } pts.set(e.pointerId,[e.clientX,e.clientY]);
    if(pinch&&pts.size===2){ const [a,b]=[...pts.values()], r=cv.getBoundingClientRect(); const d=Math.hypot(a[0]-b[0],a[1]-b[1]); zoomAt((a[0]+b[0])/2-r.left,(a[1]+b[1])/2-r.top,(pinch.sc*d/pinch.d)/V.sc); moved=true; return; }
    if(drag){ const dx=e.clientX-drag[0], dy=e.clientY-drag[1]; if(Math.hypot(dx,dy)>3) moved=true; V.ox=drag[2]+dx; V.oy=drag[3]+dy; cv.style.cursor='grabbing'; dirty=true; } });
  const up=e=>{ pts.delete(e.pointerId); if(pts.size<2) pinch=null; if(!pts.size){ if(drag&&!moved) pick(e); drag=null; cv.style.cursor=''; } };
  cv.addEventListener('pointerup',up); cv.addEventListener('pointercancel',up);
  cv.addEventListener('pointerleave',()=>{ $('#lsr-tip').style.display='none'; });
  cv.addEventListener('dblclick',()=>fit());
  cv.addEventListener('keydown',e=>{ if(!D) return; const st=Math.max(1,Math.round(D.n/200));
    if(e.key===' '){ playT?stopPlay():play(); e.preventDefault(); }
    else if(e.key==='ArrowRight'){ stopPlay(); prog=Math.min(D.n,(prog==null?D.n:prog)+(e.shiftKey?st:1)); head=null; upd(); e.preventDefault(); }
    else if(e.key==='ArrowLeft'){ stopPlay(); prog=Math.max(0,(prog==null?D.n:prog)-(e.shiftKey?st:1)); head=null; upd(); e.preventDefault(); }
    else if(e.key==='Home'){ stopPlay(); prog=0; upd(); } else if(e.key==='End'){ stopPlay(); prog=null; upd(); } });
  (function loop(){ requestAnimationFrame(loop); if(on&&dirty){ dirty=false; draw(); } })();
  return true;
}
function styleWrap(){ const w=$('#lsr-wrap'); if(!w) return; w.classList.toggle('wood',S.color==='wood');  }
function resize(){ if(!cv) return; dpr=Math.min(2,window.devicePixelRatio||1); const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
  const first=!cv.width||cv.width===300; cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr); if(first&&D) fit(); dirty=true; }
function zoomAt(px,py,k){ const ns=Math.max(0.02,Math.min(5000,V.sc*k)); k=ns/V.sc; V.ox=px-(px-V.ox)*k; V.oy=py-(py-V.oy)*k; V.sc=ns; dirty=true; }
function fit(){ if(!D||!cv) return; const b=D.bbox||D.all; if(!b) return; const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
  const bw=Math.max(1,b.x1-b.x0), bh=Math.max(1,b.y1-b.y0); V.sc=Math.min((w-60)/bw,(h-60)/bh); V.ox=w/2-(b.x0+b.x1)/2*V.sc; V.oy=h/2+(b.y0+b.y1)/2*V.sc; dirty=true; }
const sx=x=>V.ox+x*V.sc, sy=y=>V.oy-y*V.sc;

function buckets(){
  for(const k in B) delete B[k];
  const tmp=new Map(); for(let i=0;i<D.n;i++) if(D.kind[i]===1){ const s=Math.round(D.s[i]); let a=tmp.get(s); if(!a) tmp.set(s,a=[]); a.push(i); }
  for(const [s,a] of tmp) B[s]={s, pw:Math.min(1,s/D.smax), idx:Uint32Array.from(a)};
  const tr=[], off=[]; for(let i=0;i<D.n;i++){ if(D.kind[i]===0) tr.push(i); else if(D.kind[i]===2) off.push(i); }
  D.tIdx=Uint32Array.from(tr); D.oIdx=Uint32Array.from(off);
}
const lowerBound=(a,v)=>{ let lo=0,hi=a.length; while(lo<hi){ const m=(lo+hi)>>1; if(a[m]<v) lo=m+1; else hi=m; } return lo; };
function grid(w,h){
  const dark=S.color!=='wood';
  let st=1; const tgt=40/V.sc; for(const c of [0.1,0.2,0.5,1,2,5,10,20,50,100,200,500,1000]){ st=c; if(c>=tgt) break; }
  const x0=Math.floor((0-V.ox)/V.sc/st)*st, x1=(w-V.ox)/V.sc, y0=Math.floor((V.oy-h)/V.sc/st)*st, y1=V.oy/V.sc;
  ctx.lineWidth=1; ctx.strokeStyle=dark?'rgba(255,255,255,.16)':'rgba(90,60,20,.14)'; ctx.beginPath();
  for(let x=x0;x<=x1;x+=st){ const p=Math.round(sx(x))+.5; ctx.moveTo(p,0); ctx.lineTo(p,h); }
  for(let y=y0;y<=y1;y+=st){ const p=Math.round(sy(y))+.5; ctx.moveTo(0,p); ctx.lineTo(w,p); }
  ctx.stroke();
  ctx.fillStyle=dark?'rgba(255,255,255,.7)':'rgba(70,45,15,.7)'; ctx.font='10px system-ui,sans-serif';
  const lab=st*(st<1?5:5); const dec=st<1?1:0;
  ctx.textAlign='center'; ctx.textBaseline='bottom'; for(let x=Math.ceil(x0/lab)*lab;x<=x1;x+=lab) ctx.fillText((+x.toFixed(dec)).toString(),sx(x),h-2);
  ctx.textAlign='left'; ctx.textBaseline='middle'; for(let y=Math.ceil(y0/lab)*lab;y<=y1;y+=lab) ctx.fillText((+y.toFixed(dec)).toString(),3,sy(y));
  // osy v nule (výchozí bod G92)
  const ox=sx(0), oy=sy(0); ctx.lineWidth=1.5;
  ctx.strokeStyle='#e5483b'; ctx.beginPath(); ctx.moveTo(ox,oy); ctx.lineTo(ox+40,oy); ctx.stroke(); ctx.beginPath(); ctx.moveTo(ox+40,oy); ctx.lineTo(ox+34,oy-4); ctx.lineTo(ox+34,oy+4); ctx.fillStyle='#e5483b'; ctx.fill();
  ctx.strokeStyle='#22a559'; ctx.beginPath(); ctx.moveTo(ox,oy); ctx.lineTo(ox,oy-40); ctx.stroke(); ctx.beginPath(); ctx.moveTo(ox,oy-40); ctx.lineTo(ox-4,oy-34); ctx.lineTo(ox+4,oy-34); ctx.fillStyle='#22a559'; ctx.fill();
  ctx.font='bold 10px system-ui,sans-serif'; ctx.fillStyle='#e5483b'; ctx.textAlign='left'; ctx.textBaseline='middle'; ctx.fillText('X',ox+43,oy); ctx.fillStyle='#22a559'; ctx.textAlign='center'; ctx.textBaseline='bottom'; ctx.fillText('Y',ox,oy-42);
  ctx.beginPath(); ctx.arc(ox,oy,4,0,7); ctx.fillStyle='#fff'; ctx.fill(); ctx.lineWidth=1.5; ctx.strokeStyle='#222'; ctx.stroke();
}
function draw(){
  if(!ctx||!D) return; const w=cv.clientWidth, h=cv.clientHeight; ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
  grid(w,h);
  const end= prog==null? D.n : prog, p=D.pos, hid=new Set(S.hidden);
  ctx.lineCap='round'; ctx.lineJoin='round';
  const seg=(idx,a,b)=>{ let lx=NaN,ly=NaN; for(let k=a;k<b;k++){ const o=idx[k]*4, x0=sx(p[o]), y0=sy(p[o+1]); if(!(Math.abs(x0-lx)<=0.01&&Math.abs(y0-ly)<=0.01)) ctx.moveTo(x0,y0); lx=sx(p[o+2]); ly=sy(p[o+3]); ctx.lineTo(lx,ly); } };
  if(S.travel){ ctx.setLineDash([4,4]); ctx.lineWidth=1; ctx.strokeStyle=S.color==='wood'?'rgba(30,80,200,.55)':'rgba(120,170,255,.55)';
    ctx.beginPath(); seg(D.tIdx,0,lowerBound(D.tIdx,end)); ctx.stroke();
    ctx.strokeStyle=S.color==='wood'?'rgba(120,120,120,.6)':'rgba(200,200,200,.4)'; ctx.beginPath(); seg(D.oIdx,0,lowerBound(D.oIdx,end)); ctx.stroke(); ctx.setLineDash([]); }
  const lw=Math.max(1.2, S.beam*V.sc);
  const keys=Object.keys(B).map(Number).sort((a,b)=>a-b);
  for(const s of keys){ if(hid.has(s)) continue; const b=B[s]; const e=lowerBound(b.idx,end); if(!e) continue;
    ctx.strokeStyle=colOf(b.pw); ctx.lineWidth=lw; ctx.beginPath(); seg(b.idx,0,e); ctx.stroke(); }
  // hlava laseru
  let hp=null; if(head!=null&&head<D.n){ const o=head*4; hp=[p[o+2],p[o+3],D.kind[head]===1]; }
  else if(prog!=null&&prog>0&&prog<D.n){ const o=(prog-1)*4; hp=[p[o+2],p[o+3],D.kind[prog-1]===1]; }
  if(hp){ const x=sx(hp[0]), y=sy(hp[1]);
    if(hp[2]){ const g=ctx.createRadialGradient(x,y,0,x,y,14); g.addColorStop(0,'rgba(255,60,40,.9)'); g.addColorStop(1,'rgba(255,60,40,0)'); ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,14,0,7); ctx.fill(); }
    ctx.strokeStyle='#ff2d20'; ctx.lineWidth=1.5; ctx.beginPath(); ctx.moveTo(x-10,y); ctx.lineTo(x+10,y); ctx.moveTo(x,y-10); ctx.lineTo(x,y+10); ctx.stroke();
    ctx.beginPath(); ctx.arc(x,y,5,0,7); ctx.stroke(); }
}
function upd(){
  if(!D) return; const st=$('#lsr-step'); st.max=D.n; st.value= prog==null? D.n : prog;
  const k= prog==null? D.n : prog; const i=Math.max(0,k-1);
  const L= head!=null? head : i;
  $('#lsr-sv').textContent= D.n? `${k.toLocaleString('cs-CZ')} / ${D.n.toLocaleString('cs-CZ')}  ·  ř. ${D.line[L]+1}  ·  X${fmt(D.pos[L*4+2])} Y${fmt(D.pos[L*4+3])}` : '';
  dirty=true;
}
const fmt=v=>(+v).toFixed(3).replace(/\.?0+$/,'');
function play(){ if(!D||!D.n) return; if(prog==null||prog>=D.n) prog=0; head=null; $('#lsr-play').textContent='❚❚ Pauza';
  // rychlost: celý program za ~20 s, ale aspoň 1 segment na snímek
  const per=Math.max(1,Math.round(D.n/(20*60)));
  const tick=()=>{ prog=Math.min(D.n,prog+per); upd(); if(prog>=D.n){ stopPlay(); return; } playT=requestAnimationFrame(tick); }; playT=requestAnimationFrame(tick); }
function stopPlay(){ if(playT) cancelAnimationFrame(playT); playT=0; const b=$('#lsr-play'); if(b) b.textContent='▶ Simulace'; }

function legend(){
  const lg=$('#lsr-legend'); const hid=new Set(S.hidden);
  if(!D.sUsed.length){ lg.innerHTML='<b>Výkon laseru</b>Žádné pálení<br><small>(M3/M4 + S&gt;0 + G1/G2/G3)</small>'; return; }
  const many=D.sUsed.length>16;
  let h='<b>Výkon laseru</b>';
  const rows= many? D.sUsed.filter((_,i,a)=>i%Math.ceil(a.length/16)===0||i===a.length-1) : D.sUsed;
  h+=rows.map(([s,len])=>`<label><input type="checkbox" data-s="${s}"${hid.has(s)?'':' checked'}${many?' disabled':''}><i style="background:${colOf(Math.min(1,s/D.smax))}"></i>S${s} · ${Math.round(Math.min(1,s/D.smax)*100)} %<small>${len>=1000?(len/1000).toFixed(2)+' m':len.toFixed(0)+' mm'}</small></label>`).join('');
  if(many) h+=`<small>${D.sUsed.length} různých výkonů</small>`;
  lg.innerHTML=h;
  lg.querySelectorAll('input[data-s]').forEach(c=>c.addEventListener('change',()=>{ const s=+c.dataset.s; S.hidden=S.hidden.filter(x=>x!==s); if(!c.checked) S.hidden.push(s); save(); dirty=true; }));
}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const hms=s=>{ s=Math.round(s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60; return h? `${h} h ${m} min` : m? `${m} min ${x} s` : `${x} s`; };
const mm=v=>v>=1000? (v/1000).toFixed(2)+' m' : v.toFixed(0)+' mm';
function info(){
  const b=D.bbox, p=[];
  p.push('<b>GRBL laser</b>'+(D.mode?' · '+esc(D.mode):''));
  if(b) p.push(`${(b.x1-b.x0).toFixed(1)} × ${(b.y1-b.y0).toFixed(1)} mm`, `X ${fmt(b.x0)}…${fmt(b.x1)}  Y ${fmt(b.y0)}…${fmt(b.y1)}`);
  p.push('pálení '+mm(D.burnLen), 'přejezdy '+mm(D.travLen+D.offLen), 'čas ≈ '+hms(D.timeS));
  let s2=`${D.nBurn.toLocaleString('cs-CZ')} pálicích úseků · S max ${D.smax} = 100 % · načteno za ${Math.round(D.ms)} ms · klik na dráhu = řádek v kódu`;
  if(D.warns.length) s2+=` · <span class="w" id="lsr-w">${D.warns.length} upozornění</span>`;
  $('#lsr-info').innerHTML=p.join(' · ')+`<br><span style="opacity:.75">${s2}</span>`;
  const wl=$('#lsr-w'); if(wl) wl.onclick=()=>{ const w=D.warns[0]; gotoLine(w.line); toast(D.warns.slice(0,6).map(w=>'ř. '+(w.line+1)+': '+w.msg).join(' · ')); };
}
function toast(m){ if(window.__kvCmd&&window.__kvCmd._toast){ try{ window.__kvCmd._toast(m); return; }catch(e){} } console.log(m); }
function gotoLine(li){ const v=ed(); if(!v) return; const L=v.state.doc.line(Math.min(v.state.doc.lines,li+1)); v.dispatch({selection:{anchor:L.from,head:L.to},scrollIntoView:true}); v.focus(); }

/* ---------------------------------------------------------------- Informace panel: místo Heidenhain varování laserový souhrn */
function panel(){
  if(!on||!D) return;
  document.querySelectorAll('ul.warns').forEach(ul=>{
    const sec=ul.parentElement; if(!sec) return;
    [...sec.children].forEach(ch=>{ if(!ch.classList.contains('lsr-panel')) ch.classList.add('lsr-hide'); });
    // sekce frézovacího backplotu (dráha, čas FMAX, TOOL CALL) pro laser neplatí
    const body=sec.parentElement; if(body) [...body.children].forEach(x=>{ const h=x.querySelector&&x.querySelector('h3'); if(h&&/^(Rozsah dráhy|Délky a čas|Nástroje)/i.test(h.textContent.trim())) x.classList.add('lsr-hide'); });
    let box=sec.querySelector('.lsr-panel'); const sig=D.n+':'+D.warns.length+':'+D.burnLen.toFixed(1); if(box&&box.dataset.sig===sig) return;
    if(!box){ box=document.createElement('div'); box.className='lsr-panel'; sec.prepend(box); }
    box.dataset.sig=sig;
    box.innerHTML=`<h4>GRBL laser</h4><table>
      <tr><td>Rozměr</td><td>${D.bbox?`${(D.bbox.x1-D.bbox.x0).toFixed(2)} × ${(D.bbox.y1-D.bbox.y0).toFixed(2)} mm`:'–'}</td></tr>
      <tr><td>Pálení</td><td>${mm(D.burnLen)}</td></tr><tr><td>Přejezdy</td><td>${mm(D.travLen+D.offLen)}</td></tr>
      <tr><td>Odhad času</td><td>${hms(D.timeS)}</td></tr><tr><td>Výkony</td><td>${D.sUsed.map(([s])=>'S'+s+' ('+Math.round(Math.min(1,s/D.smax)*100)+' %)').join(', ')||'–'}</td></tr></table>
      <h4>Upozornění (${D.warns.length})</h4>${D.warns.length?'<ul class="lsr-warns">'+D.warns.slice(0,200).map(w=>`<li data-lsr="${w.line}">ř. ${w.line+1} ${esc(w.msg)}</li>`).join('')+'</ul>':'<p>Bez upozornění.</p>'}`;
    box.querySelectorAll('li[data-lsr]').forEach(li=>li.onclick=ev=>{ ev.stopPropagation(); gotoLine(+li.dataset.lsr); });
  });
}
function unpanel(){ document.querySelectorAll('.lsr-panel').forEach(b=>b.remove()); document.querySelectorAll('.lsr-hide').forEach(e=>e.classList.remove('lsr-hide')); }

/* ---------------------------------------------------------------- výběr na dráze */
function hitAt(e){
  if(!D) return null; const r=cv.getBoundingClientRect(); const px=e.clientX-r.left, py=e.clientY-r.top; const end= prog==null? D.n : prog;
  const X=(px-V.ox)/V.sc, Y=(V.oy-py)/V.sc, tol=6/V.sc; let best=null, bd=tol*tol; const p=D.pos, hid=new Set(S.hidden);
  for(let i=0;i<end;i++){ const k=D.kind[i]; if(k!==1&&!S.travel) continue; if(k===1&&hid.has(Math.round(D.s[i]))) continue; const o=i*4, x0=p[o],y0=p[o+1],x1=p[o+2],y1=p[o+3];
    if(Math.min(x0,x1)-tol>X||Math.max(x0,x1)+tol<X||Math.min(y0,y1)-tol>Y||Math.max(y0,y1)+tol<Y) continue;
    const dx=x1-x0, dy=y1-y0, l2=dx*dx+dy*dy; let t= l2? ((X-x0)*dx+(Y-y0)*dy)/l2 : 0; t=Math.max(0,Math.min(1,t)); const ex=x0+t*dx-X, ey=y0+t*dy-Y, d=ex*ex+ey*ey;
    if(d<bd||(d<=bd&&k===1&&best!=null&&D.kind[best]!==1)){ bd=d; best=i; } }
  return best;
}
function pick(e){ const i=hitAt(e); if(i==null) return; head=i; upd(); gotoLine(D.line[i]); }
let hovT=0; function hover(e){ clearTimeout(hovT); hovT=setTimeout(()=>{ const i=hitAt(e), tip=$('#lsr-tip'); if(i==null){ tip.style.display='none'; return; }
  const cw=$('#lsr-wrap').getBoundingClientRect(); tip.style.left=(e.clientX-cw.left+12)+'px'; tip.style.top=(e.clientY-cw.top+12)+'px';
  const k=D.kind[i]; tip.textContent=`ř. ${D.line[i]+1} · G${D.g[i]} · `+(k===1? `S${Math.round(D.s[i])} (${Math.round(D.pw[i]*100)} %) · F${Math.round(D.feed[i])}` : k===0? 'přejezd' : 'laser vypnut');
  tip.style.display='block'; },40); }
function fromCursor(){ if(!on||!D||playT) return; const v=ed(); if(!v) return; const li=v.state.doc.lineAt(v.state.selection.main.head).number-1;
  let k=lowerBound(D.line,li+1)-1; if(k<0||k>=D.n){ head=null; dirty=true; return; } head=k; upd(); }

/* ---------------------------------------------------------------- přepínání */
function setOn(v){
  on=!!v; document.body.classList.toggle('lsr',on); const w=$('#lsr-wrap'); if(w) w.hidden=!on;
  if(!on){ stopPlay(); unpanel(); }
  window.dispatchEvent(new Event('resize')); if(on){ resize(); dirty=true; setTimeout(panel,50); }
}
function load(text,keepView){
  if(!ui()) return;
  D=parse(text); lastText=text;
  if(!D.n){ setOn(false); return; }
  buckets(); styleWrap();
  const wasOn=on; setOn(true); resize();
  if(!keepView||!wasOn) { prog=null; head=null; fit(); }
  $('#lsr-col').value=S.color; $('#lsr-trav').checked=S.travel; $('#lsr-beam').value=S.beam; $('#lsr-smax').value=S.smax; $('#lsr-rapid').value=S.rapid;
  legend(); info(); upd(); setTimeout(panel,60);
}
function check(){
  const v=ed(); if(!v) return; const t=v.state.doc.toString();
  if(t===lastText&&on) { setTimeout(panel,30); return; }
  if(!forceCnc&&(forceLaser||isLaser(t))) load(t,on); else { if(on) setOn(false); lastText=t; }
}
function boot(){
  if(!ed()||!$('#canvasWrap')) return setTimeout(boot,150);
  window.addEventListener('kv:loaded',()=>{ forceCnc=false; forceLaser=false; prog=null; head=null; setTimeout(()=>{ lastText=''; check(); },60); });
  window.addEventListener('kv:parsed',()=>{ clearTimeout(reparseT); reparseT=setTimeout(check,250); });
  const edEl=$('#editor'); ['mouseup','keyup'].forEach(ev=>edEl.addEventListener(ev,()=>setTimeout(fromCursor,0)));
  new MutationObserver(()=>{ if(on) { clearTimeout(boot.mo); boot.mo=setTimeout(panel,30); } }).observe(document.body,{childList:true,subtree:true});
  setTimeout(check,350);
}
window.CNCLaser={ parse, isLaser, get data(){ return D; }, get on(){ return on; }, setOn, load:t=>{ forceLaser=true; forceCnc=false; load(t); }, fit, view:V };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();
