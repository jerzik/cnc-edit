/* CNC Edit – náhled programu pro soustruh (2 osy X/Z).
   X = průměr (výchozí), Z = podélná osa. G0 rychloposuv, G1 posuv, G2/G3 oblouky v rovině XZ (R nebo I/K), U/W přírůstkově,
   G96/G97 řezná rychlost / otáčky, G95/G94 posuv na otáčku / za minutu, T01 + komentář s rádiusem špičky „R0.8“.
   Dialekt MT/H4110 (postprocesor .GPP): hlavička <!$~...~$>, %11.nc, komentáře v [ ], G20 X80 Z118 B10 = polotovar,
   řádek „[ Pol.: povrch X: 80 horni Z: 2 ] [ otvor X: 0 dolni Z: -108 ]“ = rozměr polotovaru, G14 = výměnné místo, M06/M15.
   Kreslí 2D řez (Z vodorovně, poloměr nahoru) s úběrem materiálu (opsaná špička nože), simulaci, proklik na řádek
   a 3D model rotačního dílu (three.js). */
(function(){
'use strict';
const $=s=>document.querySelector(s);
const ed=()=>{ const c=document.querySelector('#editor .cm-content'); return c&&c.cmTile&&c.cmTile.view; };
const LSK='klarview.lth';
const lsGet=(k,d)=>{ try{ const v=localStorage.getItem(LSK+'.'+k); return v==null?d:JSON.parse(v); }catch(e){ return d; } };
const lsSet=(k,v)=>{ try{ localStorage.setItem(LSK+'.'+k,JSON.stringify(v)); }catch(e){} };
const S=Object.assign({travel:true, full:true, stock:true, tip:true, diam:true, smax:3000, rapid:10000, hidden:[]}, lsGet('opts',{}));
const save=()=>lsSet('opts',S);
const PAL=['#2f80ed','#e5483b','#22a559','#f59e0b','#9b51e0','#00a3a3','#d6336c','#8d6e63'];

/* ---------------------------------------------------------------- rozpoznání */
function strip(raw){ return raw.replace(/<!\$~.*?~\$>/g,' ').replace(/\[[^\]]*\]?/g,' ').replace(/\([^)]*\)/g,' ').replace(/;.*$/,''); }
function isLathe(t){
  const h=t.slice(0,300000);
  if(/BEGIN\s+PGM/i.test(h.slice(0,3000))) return false;
  if(window.CNCPrint3D&&CNCPrint3D.is3dPrint(t)) return false;
  let xz=0, y=0, hint=0, e=0;
  if(/<!\$~POSTPROCESOR~\$>/i.test(h.slice(0,3000))) hint+=2;
  if(/\bDIAMON\b|\bDIAM90\b|\bLIMS\s*=|\bCYCLE95\b/i.test(h)) hint+=2;
  for(const raw of h.split('\n')){
    const s=strip(raw).toUpperCase(); if(!s.trim()) continue;
    if(/(^|[^A-Z])Y\s*[-+]?[\d.]/.test(s)) y++;
    if(/(^|[^A-Z])E\s*[-+]?[\d.]/.test(s)) e++;
    if(/(^|[^A-Z])[XUZW]\s*[-+]?[\d.]/.test(s)) xz++;
    if(/G0*9[56](?![\d.])/.test(s)) hint+=2;
    if(/G0*18(?![\d.])/.test(s)) hint++;
    if(/G20\s.*X.*Z.*\bB/.test(s)) hint+=2;
  }
  return xz>=3 && y===0 && e===0 && hint>=2;
}

/* ---------------------------------------------------------------- parser */
function parse(text){
  const t0=performance.now();
  const seg=[]; // {z0,r0,z1,r1,k:0 G0 / 1 posuv, t:index nástroje, li, f(mm/min), g}
  const tools=[]; const tmap=new Map(); let tool=-1;
  const getTool=n=>{ if(!tmap.has(n)){ tmap.set(n,tools.length); tools.push({n, name:'', R:0, len:0, col:PAL[tools.length%PAL.length]}); } return tmap.get(n); };
  const warns=[]; let name='', stock=null, polTop=null, polBot=null, polOut=null, polIn=null, g20=null;
  let smaxProg=0, noS=false; let z=null, r=null, abs=true, motion=0, cssOn=false, Vc=0, rpm=0, fRev=true, F=0, unit=1;
  let cutLen=0, travLen=0, timeS=0, pendingName='', pendingR=0;
  let z0=1e9,z1=-1e9,r1=-1e9;
  const L=text.split('\n');
  const rpmAt=rr=>{ if(!cssOn) return rpm||0; const d=Math.max(1,2*Math.abs(rr)); return Math.min(smaxProg||+S.smax||3000, 1000*Vc/(Math.PI*d)); };
  const add=(nz,nr,k,li,len)=>{
    if(z==null||r==null){ z=nz; r=nr; return; }
    const fmm= k? (fRev? F*rpmAt((r+nr)/2) : F) : 0;
    seg.push({z0:z,r0:r,z1:nz,r1:nr,k,t:tool,li,f:fmm,g:motion});
    if(k){ cutLen+=len; timeS+= len/Math.max(fmm,1)*60; if(tool>=0) tools[tool].len+=len;
      for(const [a,b] of [[z,r],[nz,nr]]){ if(a<z0)z0=a; if(a>z1)z1=a; if(b>r1)r1=b; } }
    else { travLen+=len; timeS+= len/Math.max(+S.rapid||10000,1)*60; }
    z=nz; r=nr;
  };
  for(let li=0;li<L.length;li++){
    const raw=L[li];
    if(/^\s*<!\$~/.test(raw)) continue;
    // komentáře [ ... ] a ( ... )
    const cms=[]; raw.replace(/\[([^\]]*)\]?|\(([^)]*)\)|;(.*)$/g,(m,a,b,c)=>{ cms.push((a||b||c||'').trim()); return ''; });
    for(const c of cms){
      let m;
      if((m=/povrch\s*X\s*:?\s*([-\d.]+).*?horn[ií]\s*Z\s*:?\s*([-\d.]+)/i.exec(c))){ polOut=+m[1]; polTop=+m[2]; continue; }
      if((m=/otvor\s*X\s*:?\s*([-\d.]+).*?doln[ií]\s*Z\s*:?\s*([-\d.]+)/i.exec(c))){ polIn=+m[1]; polBot=+m[2]; continue; }
      if((m=/^T\s*0*(\d+)\b\s*(.*)$/i.exec(c))){ const ti=getTool(+m[1]); const rest=m[2].replace(/[,\s]+$/,''); const rm=/\bR\s*(\d*\.?\d+)/i.exec(rest);
        tools[ti].name=rest.replace(/\bR\s*\d*\.?\d+\s*,?/gi,'').replace(/\s+/g,' ').trim(); if(rm) tools[ti].R=+rm[1]; continue; }
      if(!name&&li<40&&/[A-Z0-9]/i.test(c)&&!/^-+$/.test(c)&&!/Pol\.|otvor/i.test(c)) name=c.slice(0,60);
      const rm=/\bR\s*(0?\.\d+|\d(?:\.\d+)?)\b/i.exec(c); if(rm&&/nůž|nuz|hrub|sl[ií]cht|dokon|insert|VBMT|DNMG|CNMG|TNMG|VCMT|DCMT/i.test(c)){ pendingR=+rm[1]; pendingName=c.slice(0,40); }
    }
    const s0=strip(raw).trim(); if(!s0||s0[0]==='%'||s0[0]==='$') continue;
    const up=s0.toUpperCase(); const re=/([A-Z])\s*([-+]?\d*\.?\d+)/g; let m;
    const G=[], M=[]; let X=null,Z=null,U=null,W=null,I=null,K=null,R=null,Fw=null,Sw=null,T=null,B=null;
    while((m=re.exec(up))){ const v=+m[2];
      switch(m[1]){ case 'G':G.push(v);break; case 'M':M.push(v);break; case 'X':X=v;break; case 'Z':Z=v;break; case 'U':U=v;break; case 'W':W=v;break;
        case 'I':I=v;break; case 'K':K=v;break; case 'R':R=v;break; case 'F':Fw=v;break; case 'S':Sw=v;break; case 'T':T=m[2];break; case 'B':B=v;break; } }
    if(T!=null){ const n=parseInt(T.length>=4? T.slice(0,T.length-2) : T,10); if(n>0){ tool=getTool(n);
      if(pendingR&&!tools[tool].R){ tools[tool].R=pendingR; if(!tools[tool].name) tools[tool].name=pendingName; } pendingR=0; } }
    let skip=false, g14=false;
    for(const g of G){ const gi=Math.round(g*10);
      if(gi===0||gi===10||gi===20||gi===30) motion=gi/10;
      // G20 s X/Z (B, J) = definice polotovaru v dialektu MT; samotné G20 (palce) se na soustruhu ignoruje
      else if(gi===200){ if(X!=null||Z!=null||B!=null) g20={X,Z,B}; skip=true; }
      else if(gi===960) cssOn=true; else if(gi===970) cssOn=false;
      else if(gi===950) fRev=true; else if(gi===940) fRev=false;
      else if(gi===900) abs=true; else if(gi===910) abs=false;
      else if(gi===140||gi===280||gi===270||gi===300) g14=true;
      else if(gi===500||gi===920){ if(Sw!=null) smaxProg=Sw; skip=true; }
      else if([40,41,42,180,170,190,210,400,410,420,530,540,550,560,570,580,590,640,610,330,320,760,700,710].includes(gi)) {}
      else warns.push({line:li,msg:'Neznámý kód G'+g});
    }
    if(skip) continue;
    if(Sw!=null){ if(cssOn) Vc=Sw; else rpm=Sw; }
    if(Fw!=null&&Fw>0) F=Fw;
    for(const mc of M) if(![0,1,2,3,4,5,6,7,8,9,10,11,13,14,15,30,98,99].includes(mc)) warns.push({line:li,msg:'Neznámý kód M'+mc});
    if(g14) continue; // návrat na výměnné místo – poloha neznámá, další blok začne od nové polohy
    const dk=S.diam?2:1;
    let nz=z, nr=r;
    if(Z!=null) nz= abs||z==null? Z*unit : z+Z*unit; if(W!=null&&z!=null) nz=z+W*unit;
    if(X!=null) nr= abs||r==null? X*unit/dk : r+X*unit/dk; if(U!=null&&r!=null) nr=r+U*unit/dk;
    if(nz===z&&nr===r) continue;
    if(nz==null||nr==null){ z=nz; r=nr; continue; }
    if(z==null||r==null){ z=nz; r=nr; continue; }
    const k= motion===0? 0 : 1;
    if(k&&F<=0) warns.push({line:li,msg:'Posuv bez F'});
    if(k&&((cssOn&&!Vc)||(!cssOn&&fRev&&!rpm))) { if(!noS){ noS=true; warns.push({line:li,msg:'Posuv bez otáček S'}); } }
    if(motion===2||motion===3){
      let cz,cr; const dz=nz-z, dr=nr-r, q=Math.hypot(dz,dr);
      if(R!=null&&I==null&&K==null){ if(q<1e-9){ warns.push({line:li,msg:'Oblouk R se shodným začátkem a koncem'}); continue; }
        const rr=R*unit, hh=Math.sqrt(Math.max(0,rr*rr-q*q/4)); if(Math.abs(rr)<q/2-1e-3) warns.push({line:li,msg:'Poloměr R je menší než polovina tětivy'});
        const sgn=((motion===2)===(rr>0))?-1:1; cz=(z+nz)/2+sgn*hh*(-dr)/q; cr=(r+nr)/2+sgn*hh*dz/q; }
      else if(I!=null||K!=null){ cz=z+(K||0)*unit; cr=r+(I||0)*unit; }
      else { warns.push({line:li,msg:'Oblouk bez R / I K – zobrazen jako přímka'}); add(nz,nr,1,li,q); continue; }
      const ra=Math.hypot(z-cz,r-cr), rb=Math.hypot(nz-cz,nr-cr);
      if(Math.abs(ra-rb)>0.005+ra*0.001) warns.push({line:li,msg:`Koncový bod neleží na oblouku (rozdíl ${Math.abs(ra-rb).toFixed(3)} mm)`});
      let a0=Math.atan2(r-cr,z-cz), a1=Math.atan2(nr-cr,nz-cz), da=a1-a0;
      if(motion===2){ if(da>=-1e-9) da-=2*Math.PI; } else { if(da<=1e-9) da+=2*Math.PI; }
      const al=Math.abs(da)*ra, n=Math.max(4,Math.min(360,Math.ceil(al/0.05)));
      for(let j=1;j<=n;j++){ const a=a0+da*j/n, pz= j===n? nz : cz+ra*Math.cos(a), pr= j===n? nr : cr+ra*Math.sin(a); add(pz,pr,1,li,al/n); }
      continue;
    }
    add(nz,nr,k,li,Math.hypot(nz-z,nr-r));
  }
  // polotovar: komentář „Pol.:“ > G20 X Z B > obálka dráhy
  if(polOut!=null&&polTop!=null&&polBot!=null) stock={rOut:polOut/2, rIn:(polIn||0)/2, zTop:polTop, zBot:polBot, src:'Pol.'};
  else if(g20&&g20.X){ const len=(g20.Z||0)-(g20.B||0); stock={rOut:g20.X/2, rIn:0, zTop:0, zBot:-(len>0?len:(g20.Z||Math.max(1,-z0))), src:'G20'}; }
  else if(seg.length&&r1>0){ stock={rOut:Math.ceil(r1*2)/2+0.5, rIn:0, zTop:Math.max(0,z1), zBot:Math.min(z0,-1)-5, src:'auto'}; }
  let az0=1e9,az1=-1e9,ar1=0; for(const s of seg) for(const [a,b] of [[s.z0,s.r0],[s.z1,s.r1]]){ if(a<az0)az0=a; if(a>az1)az1=a; if(b>ar1)ar1=b; }
  if(stock){ az0=Math.min(az0,stock.zBot); az1=Math.max(az1,stock.zTop); ar1=Math.max(ar1,stock.rOut); }
  return { seg, n:seg.length, tools, warns, name, stock, g20, cutLen, travLen, timeS, lines:L.length, ms:performance.now()-t0,
    all: seg.length? {z0:az0,z1:az1,r0:S.full?-ar1:0,r1:ar1} : null };
}

/* ---------------------------------------------------------------- UI */
let D=null, on=false, lastText='', reparseT=0, forceCnc=false, forceLathe=false;
let V={sc:1,ox:0,oy:0}, prog=null, head=null, playT=0, cv=null, ctx=null, mc=null, mctx=null, dirty=true, dpr=1, mode3d=false, T3=null;
function ui(){
  if($('#lth-wrap')) return true;
  const cw=$('#canvasWrap'); if(!cw) return false;
  const st=document.createElement('style'); st.textContent=`
#lth-wrap{position:absolute;inset:0;z-index:5;background:#1b1f26;display:flex;flex-direction:column}
#lth-wrap[hidden]{display:none}
#lth-stage{flex:1;min-height:0;position:relative}
#lth-cv,#lth-3d{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
#lth-cv{cursor:crosshair}#lth-3d{cursor:grab}#lth-3d[hidden],#lth-cv[hidden]{display:none}
#lth-legend{position:absolute;top:8px;right:8px;background:var(--overlay,rgba(255,255,255,.92));color:var(--overlay-fg,#222);border-radius:6px;padding:6px 8px;font-size:12px;max-height:calc(100% - 140px);overflow:auto}
#lth-legend label{display:flex;align-items:center;gap:6px;white-space:nowrap;cursor:pointer;line-height:1.55}#lth-legend i{width:12px;height:12px;border-radius:2px;display:inline-block}
#lth-legend b{display:block;margin-bottom:2px}#lth-legend small{opacity:.7;margin-left:auto;padding-left:8px}
#lth-info{position:absolute;top:8px;left:8px;background:var(--overlay,rgba(255,255,255,.92));color:var(--overlay-fg,#222);border-radius:6px;padding:5px 9px;font-size:12px;max-width:calc(100% - 260px);line-height:1.5}
#lth-info .w{color:#b45309;cursor:pointer;text-decoration:underline dotted}
#lth-bar{background:var(--panel,#f3f4f6);border-top:1px solid var(--line,#ccd);padding:6px 10px;display:grid;grid-template-columns:auto 1fr auto;gap:4px 10px;align-items:center;font-size:12px;color:var(--fg,#222)}
#lth-bar input[type=range]{width:100%}#lth-bar .r{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end;grid-column:1/-1}
#lth-bar .v{font-variant-numeric:tabular-nums;white-space:nowrap;min-width:210px}#lth-bar label{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
#lth-bar input[type=number]{width:64px;font-size:12px;height:22px}
#lth-bar button{font-size:12px;height:24px;border:1px solid var(--line,#ccd);border-radius:4px;background:var(--panel2,#fff);color:var(--fg,#222);padding:0 6px;cursor:pointer}
#lth-bar button.on{background:var(--toggle-on,#cde6f7);border-color:var(--toggle-on-bd,#7eb4ea)}
body.lth .cm-warnline{text-decoration:none!important}
body.lth #legend, body.lth #dro, body.lth #st-warn, body.lth #kvs-wrap, body.lth #lsr-wrap, body.lth #p3d-wrap{display:none!important}
body.lth .lth-hide{display:none!important}
#lth-tip{position:absolute;pointer-events:none;background:rgba(0,0,0,.8);color:#fff;font-size:11px;padding:2px 6px;border-radius:4px;white-space:nowrap;display:none}
.lth-panel h4{margin:10px 0 4px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;opacity:.75}.lth-panel table{border-collapse:collapse;font-size:12px}.lth-panel td{padding:1px 8px 1px 0;vertical-align:top}
.lth-panel ul{list-style:none;padding:0;margin:0}.lth-panel li{cursor:pointer;padding:5px 8px;border-radius:6px;background:rgba(245,158,11,.10);margin-bottom:4px;border-left:3px solid #f59e0b}`;
  document.head.appendChild(st);
  const w=document.createElement('div'); w.id='lth-wrap'; w.hidden=true;
  w.innerHTML=`<div id="lth-stage"><canvas id="lth-cv" tabindex="0"></canvas><div id="lth-3d" hidden></div><div id="lth-info"></div><div id="lth-legend"></div><div id="lth-tip"></div></div>
  <div id="lth-bar">
    <span>Průběh</span><input id="lth-step" type="range" min="0" max="0" value="0"><span class="v" id="lth-sv"></span>
    <span class="r">
      <button type="button" id="lth-play" title="Simulace soustružení (mezerník)">▶ Simulace</button>
      <label><input type="checkbox" id="lth-trav"> rychloposuvy G0</label>
      <label title="Polotovar a úběr materiálu (špička nože s rádiusem z komentáře nástroje)"><input type="checkbox" id="lth-stock"> materiál</label>
      <label title="Zobrazit i dolní polovinu řezu (zrcadlově podle osy)"><input type="checkbox" id="lth-full"> celý řez</label>
      <label title="Souřadnice v programu jsou teoretický hrot nože – střed rádiusu špičky je posunut o R v +X a +Z (vnější soustružení)"><input type="checkbox" id="lth-tipc"> teoretický hrot</label>
      <label title="X v programu je průměr (jinak poloměr)"><input type="checkbox" id="lth-diam"> X = průměr</label>
      <label title="Omezení otáček při G96 pro odhad času (G92 / G50 S)">n max <input type="number" id="lth-smax" min="50" max="20000" step="50"></label>
      <label title="Rychloposuv G0 pro odhad času">G0 <input type="number" id="lth-rapid" min="100" max="60000" step="500"> mm/min</label>
      <button type="button" id="lth-3dbtn" title="3D model hotového dílu (rotace profilu)">3D díl</button>
      <button type="button" id="lth-fit" title="Celý obrazec do okna (dvojklik)">Celý obrazec</button>
      <button type="button" id="lth-cnc" title="Zobrazit soubor ve frézovacím backplotu">Jako CNC</button></span>
  </div>`;
  cw.appendChild(w);
  cv=$('#lth-cv'); ctx=cv.getContext('2d'); mc=document.createElement('canvas'); mctx=mc.getContext('2d');
  $('#lth-step').addEventListener('input',e=>{ stopPlay(); prog=+e.target.value; head=null; upd(); });
  const chk=(id,key,re)=>$(id).addEventListener('change',e=>{ S[key]=e.target.checked; save(); if(re) load(lastText,true); else { upd(); if(mode3d) build3d(); } });
  chk('#lth-trav','travel'); chk('#lth-stock','stock'); chk('#lth-full','full'); $('#lth-tipc').addEventListener('change',()=>{ if(D) D.poly=null; }); chk('#lth-tipc','tip'); chk('#lth-diam','diam',true);
  $('#lth-smax').addEventListener('change',e=>{ S.smax=Math.max(50,+e.target.value||3000); save(); load(lastText,true); });
  $('#lth-rapid').addEventListener('change',e=>{ S.rapid=Math.max(100,+e.target.value||10000); save(); load(lastText,true); });
  $('#lth-fit').addEventListener('click',()=>{ if(mode3d&&T3) T3.fit(); else fit(); });
  $('#lth-play').addEventListener('click',()=>playT?stopPlay():play());
  $('#lth-3dbtn').addEventListener('click',()=>set3d(!mode3d));
  $('#lth-cnc').addEventListener('click',()=>{ forceCnc=true; forceLathe=false; setOn(false); });
  new ResizeObserver(()=>{ resize(); if(T3) T3.resize(); }).observe($('#lth-stage'));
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
  cv.addEventListener('pointerleave',()=>{ $('#lth-tip').style.display='none'; });
  cv.addEventListener('dblclick',()=>fit());
  cv.addEventListener('keydown',e=>{ if(!D) return; const st=Math.max(1,Math.round(D.n/200));
    if(e.key===' '){ playT?stopPlay():play(); e.preventDefault(); }
    else if(e.key==='ArrowRight'){ stopPlay(); prog=Math.min(D.n,(prog==null?D.n:prog)+(e.shiftKey?st:1)); head=null; upd(); e.preventDefault(); }
    else if(e.key==='ArrowLeft'){ stopPlay(); prog=Math.max(0,(prog==null?D.n:prog)-(e.shiftKey?st:1)); head=null; upd(); e.preventDefault(); }
    else if(e.key==='Home'){ stopPlay(); prog=0; upd(); } else if(e.key==='End'){ stopPlay(); prog=null; upd(); } });
  (function loop(){ requestAnimationFrame(loop); if(on&&dirty&&!mode3d){ dirty=false; draw(); } })();
  return true;
}
function resize(){ if(!cv) return; dpr=Math.min(2,window.devicePixelRatio||1); const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
  const first=!cv.width||cv.width===300; cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr); mc.width=cv.width; mc.height=cv.height; if(first&&D) fit(); dirty=true; }
function zoomAt(px,py,k){ const ns=Math.max(0.05,Math.min(20000,V.sc*k)); k=ns/V.sc; V.ox=px-(px-V.ox)*k; V.oy=py-(py-V.oy)*k; V.sc=ns; dirty=true; }
function fit(){ if(!D||!cv) return; const b=D.all; if(!b) return; const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
  const r0=S.full?-b.r1:Math.min(0,b.r0), bw=Math.max(1,b.z1-b.z0), bh=Math.max(1,b.r1-r0);
  V.sc=Math.min((w-80)/bw,(h-110)/bh); V.ox=w/2-(b.z0+b.z1)/2*V.sc; V.oy=h/2+30+(r0+b.r1)/2*V.sc; dirty=true; }
const sx=z=>V.ox+z*V.sc, sy=r=>V.oy-r*V.sc;
const toolR=t=>t>=0&&D.tools[t]? (+D.tools[t].R||0) : 0;
const vis=s=>!(s.t>=0&&S.hidden.includes(D.tools[s.t].n));

function grid(w,h){
  let st=1; const tgt=40/V.sc; for(const c of [0.1,0.2,0.5,1,2,5,10,20,50,100,200,500]){ st=c; if(c>=tgt) break; }
  const z0=Math.floor((0-V.ox)/V.sc/st)*st, z1=(w-V.ox)/V.sc, r0=Math.floor((V.oy-h)/V.sc/st)*st, r1=V.oy/V.sc;
  ctx.lineWidth=1; ctx.strokeStyle='rgba(255,255,255,.08)'; ctx.beginPath();
  for(let x=z0;x<=z1;x+=st){ const p=Math.round(sx(x))+.5; ctx.moveTo(p,0); ctx.lineTo(p,h); }
  for(let y=r0;y<=r1;y+=st){ const p=Math.round(sy(y))+.5; ctx.moveTo(0,p); ctx.lineTo(w,p); }
  ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,.65)'; ctx.font='10px system-ui,sans-serif'; const lab=st*5, dec=st<1?1:0;
  ctx.textAlign='center'; ctx.textBaseline='bottom'; for(let x=Math.ceil(z0/lab)*lab;x<=z1;x+=lab) ctx.fillText('Z'+(+x.toFixed(dec)),sx(x),h-2);
  ctx.textAlign='left'; ctx.textBaseline='middle'; for(let y=Math.ceil(r0/lab)*lab;y<=r1;y+=lab) if(Math.abs(y)>1e-9) ctx.fillText((S.diam?'Ø':'R')+(+(Math.abs(y)*(S.diam?2:1)).toFixed(dec)),3,sy(y));
  // osa rotace (čerchovaně) a nulový bod
  const oy=sy(0); ctx.strokeStyle='rgba(255,255,255,.55)'; ctx.setLineDash([14,4,2,4]); ctx.beginPath(); ctx.moveTo(0,oy); ctx.lineTo(w,oy); ctx.stroke(); ctx.setLineDash([]);
  const ox=sx(0); ctx.lineWidth=1.5;
  ctx.strokeStyle='#4e8ff0'; ctx.beginPath(); ctx.moveTo(ox,oy); ctx.lineTo(ox+40,oy); ctx.stroke(); ctx.beginPath(); ctx.moveTo(ox+40,oy); ctx.lineTo(ox+34,oy-4); ctx.lineTo(ox+34,oy+4); ctx.fillStyle='#4e8ff0'; ctx.fill();
  ctx.strokeStyle='#e5483b'; ctx.beginPath(); ctx.moveTo(ox,oy); ctx.lineTo(ox,oy-40); ctx.stroke(); ctx.beginPath(); ctx.moveTo(ox,oy-40); ctx.lineTo(ox-4,oy-34); ctx.lineTo(ox+4,oy-34); ctx.fillStyle='#e5483b'; ctx.fill();
  ctx.font='bold 10px system-ui,sans-serif'; ctx.fillStyle='#4e8ff0'; ctx.textAlign='left'; ctx.textBaseline='middle'; ctx.fillText('Z',ox+43,oy); ctx.fillStyle='#e5483b'; ctx.textAlign='center'; ctx.textBaseline='bottom'; ctx.fillText('X',ox,oy-42);
  ctx.beginPath(); ctx.arc(ox,oy,4,0,7); ctx.fillStyle='#fff'; ctx.fill(); ctx.strokeStyle='#222'; ctx.stroke();
}
/* materiál: polotovar minus stopy rádiusu špičky (destination-out), v pixelech obrazovky */
function material(end){
  const st=D.stock; mctx.setTransform(dpr,0,0,dpr,0,0); mctx.globalCompositeOperation='source-over'; mctx.clearRect(0,0,mc.width,mc.height);
  if(!st) return false;
  mctx.fillStyle='#a7b0ba'; mctx.fillRect(sx(st.zBot),sy(st.rOut),(st.zTop-st.zBot)*V.sc,(st.rOut-st.rIn)*V.sc);
  sweep(mctx,end,sx,sy,V.sc); return true;
}
/* tvar nože: zaoblená špička R (střed posunut o R od teoretického hrotu) + destička/držák směrem od materiálu
   (vnější nůž: do +Z a do +X až nad polotovar; vnitřní nůž – název VNITRNI / VYVRTAVACI / BORING – do −X).
   Stopa úseku = konvexní obal tvaru na začátku a na konci (Minkowského součet úsečky a konvexního tvaru). */
function hull(P){ P.sort((a,b)=>a[0]-b[0]||a[1]-b[1]); const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]); const lo=[], up=[];
  for(const p of P){ while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],p)<=0) lo.pop(); lo.push(p); }
  for(let i=P.length-1;i>=0;i--){ const p=P[i]; while(up.length>=2&&cr(up[up.length-2],up[up.length-1],p)<=0) up.pop(); up.push(p); }
  lo.pop(); up.pop(); return lo.concat(up); }
function shapes(){
  const st=D.stock, rTop=(st?st.rOut:D.all?D.all.r1:50)+5, rBot=(st?st.rIn:0)-5;
  D.shape=D.tools.map(t=>{ const R=+t.R||0, inner=/VNIT|VYVRT|BORING|INTERN|INNEN/i.test(t.name), sg=inner?-1:1, off=S.tip?R:0, W=Math.max(2,4*R);
    const pts=[]; for(let a=0;a<=6;a++){ const an=Math.PI+a/6*Math.PI/2*sg; pts.push([off+R*Math.cos(an), sg*off+R*Math.sin(an)]); }
    return {pts, W, inner, off, sg, lim: inner? rBot : rTop}; });
  D.poly=new Array(D.n);
  for(let i=0;i<D.n;i++){ const s=D.seg[i]; if(!s.k){ D.poly[i]=null; continue; }
    const sh=s.t>=0? D.shape[s.t] : {pts:[[0,0]],W:0.5,off:0,sg:1,lim:(st?st.rOut:0)+5};
    const P=[]; for(const [z,r] of [[s.z0,s.r0],[s.z1,s.r1]]){ for(const p of sh.pts) P.push([z+p[0],r+p[1]]);
      const cz=z+sh.off, cr=r+sh.sg*sh.off; P.push([cz+sh.W, cr-sh.sg*(+D.tools[s.t]?.R||0)], [cz+sh.W, sh.lim], [cz-(+D.tools[s.t]?.R||0), sh.lim]); }
    D.poly[i]=hull(P); }
}
function sweep(c,end,fx,fy,sc){
  if(!D.poly) shapes();
  c.globalCompositeOperation='destination-out'; c.fillStyle='#000';
  c.beginPath();
  for(let i=0;i<end;i++){ const h=D.poly[i]; if(!h) continue; c.moveTo(fx(h[0][0]),fy(h[0][1])); for(let j=1;j<h.length;j++) c.lineTo(fx(h[j][0]),fy(h[j][1])); c.closePath(); }
  c.fill('nonzero');
  c.globalCompositeOperation='source-over';
}
function draw(){
  if(!ctx||!D) return; const w=cv.clientWidth, h=cv.clientHeight; ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
  grid(w,h);
  const end= prog==null? D.n : prog;
  if(S.stock&&material(end)){
    ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(mc,0,0);
    if(S.full){ const y0=sy(0)*dpr; ctx.setTransform(1,0,0,-1,0,2*y0); ctx.globalAlpha=.78; ctx.drawImage(mc,0,0); ctx.globalAlpha=1; }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const st=D.stock; ctx.strokeStyle='rgba(255,255,255,.35)'; ctx.setLineDash([3,3]); ctx.lineWidth=1;
    ctx.strokeRect(sx(st.zBot),sy(st.rOut),(st.zTop-st.zBot)*V.sc,(st.rOut-st.rIn)*V.sc);
    if(S.full) ctx.strokeRect(sx(st.zBot),sy(-st.rIn),(st.zTop-st.zBot)*V.sc,(st.rOut-st.rIn)*V.sc); ctx.setLineDash([]);
  }
  ctx.lineCap='round'; ctx.lineJoin='round';
  // dráhy
  const path=(k,col,dash,lw)=>{ ctx.strokeStyle=col; ctx.setLineDash(dash); ctx.lineWidth=lw; ctx.beginPath(); let lz=NaN, lr=NaN;
    for(let i=0;i<end;i++){ const s=D.seg[i]; if(s.k!==k.k||(k.t!=null&&s.t!==k.t)||!vis(s)) continue;
      if(!(s.z0===lz&&s.r0===lr)) ctx.moveTo(sx(s.z0),sy(s.r0)); ctx.lineTo(sx(s.z1),sy(s.r1)); lz=s.z1; lr=s.r1; }
    ctx.stroke(); ctx.setLineDash([]); };
  if(S.travel) path({k:0},'rgba(255,214,90,.75)',[5,4],1);
  D.tools.forEach((t,ti)=>{ if(!S.hidden.includes(t.n)) path({k:1,t:ti},t.col,[],1.6); });
  path({k:1,t:-1},'#e8eef8',[],1.6);
  // nůž
  let L=null; if(head!=null&&head<D.n) L=head; else if(prog!=null&&prog>0&&prog<D.n) L=prog-1;
  if(L!=null){ const s=D.seg[L]; knife(s.z1,s.r1,toolR(s.t),s.t>=0?D.tools[s.t].col:'#fff'); }
}
function knife(z,r,R,col){
  const off=S.tip?R:0, cz=z+off, cr=r+off, Lm=Math.max(10/V.sc,6*R,4);
  // destička (kosočtverec 80°) směrem od špičky do +Z +X
  const P=[[z,r],[z+Lm*1.0,r+Lm*0.18],[z+Lm*1.2,r+Lm*1.2],[z+Lm*0.18,r+Lm*1.0]];
  ctx.beginPath(); P.forEach(([a,b],i)=>i?ctx.lineTo(sx(a),sy(b)):ctx.moveTo(sx(a),sy(b))); ctx.closePath();
  ctx.fillStyle='rgba(230,190,60,.55)'; ctx.fill(); ctx.strokeStyle='#e6be3c'; ctx.lineWidth=1.2; ctx.stroke();
  if(R>0){ ctx.beginPath(); ctx.arc(sx(cz),sy(cr),Math.max(1.5,R*V.sc),0,7); ctx.strokeStyle=col; ctx.lineWidth=1.5; ctx.stroke(); }
  ctx.strokeStyle='#ff2d20'; ctx.lineWidth=1.2; const x=sx(z), y=sy(r); ctx.beginPath(); ctx.moveTo(x-7,y); ctx.lineTo(x+7,y); ctx.moveTo(x,y-7); ctx.lineTo(x,y+7); ctx.stroke();
}
const fmt=v=>(+v).toFixed(3).replace(/\.?0+$/,'')||'0';
const xs=r=>fmt(r*(S.diam?2:1));
function upd(){
  if(!D) return; const st=$('#lth-step'); st.max=D.n; st.value= prog==null? D.n : prog;
  const k= prog==null? D.n : prog, L= head!=null? head : Math.max(0,k-1), s=D.seg[L];
  $('#lth-sv').textContent= D.n&&s? `${k.toLocaleString('cs-CZ')} / ${D.n.toLocaleString('cs-CZ')}  ·  ř. ${s.li+1}  ·  X${xs(s.r1)} Z${fmt(s.z1)}${s.t>=0?'  ·  T'+String(D.tools[s.t].n).padStart(2,'0'):''}` : '';
  dirty=true;
}
function play(){ if(!D||!D.n) return; if(mode3d) set3d(false); if(prog==null||prog>=D.n) prog=0; head=null; $('#lth-play').textContent='❚❚ Pauza';
  const per=Math.max(1,Math.round(D.n/(15*60)));
  const tick=()=>{ prog=Math.min(D.n,prog+per); upd(); if(prog>=D.n){ stopPlay(); return; } playT=requestAnimationFrame(tick); }; playT=requestAnimationFrame(tick); }
function stopPlay(){ if(playT) cancelAnimationFrame(playT); playT=0; const b=$('#lth-play'); if(b) b.textContent='▶ Simulace'; }

const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const hms=s=>{ s=Math.round(s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60; return h? `${h} h ${m} min` : m? `${m} min ${x} s` : `${x} s`; };
const mm=v=>v>=1000? (v/1000).toFixed(2)+' m' : v.toFixed(0)+' mm';
const stockTxt=st=>st? `Ø${fmt(st.rOut*2)}${st.rIn>0?' / Ø'+fmt(st.rIn*2):''} × ${fmt(st.zTop-st.zBot)} mm (Z ${fmt(st.zTop)} … ${fmt(st.zBot)})` : '–';
function legend(){
  const lg=$('#lth-legend');
  if(!D.tools.length){ lg.innerHTML='<b>Nástroje</b>Bez T'; return; }
  lg.innerHTML='<b>Nástroje</b>'+D.tools.map(t=>`<label title="${esc(t.name)}"><input type="checkbox" data-t="${t.n}"${S.hidden.includes(t.n)?'':' checked'}><i style="background:${t.col}"></i>T${String(t.n).padStart(2,'0')} ${esc(t.name.slice(0,22))} · R${fmt(t.R)}<small>${mm(t.len)}</small></label>`).join('');
  lg.querySelectorAll('input[data-t]').forEach(c=>c.addEventListener('change',()=>{ const n=+c.dataset.t; S.hidden=S.hidden.filter(x=>x!==n); if(!c.checked) S.hidden.push(n); save(); dirty=true; }));
}
function info(){
  const p=['<b>Soustruh</b>'+(D.name?' · '+esc(D.name):'')];
  p.push('polotovar '+stockTxt(D.stock)+(D.stock?` <span style="opacity:.6">(${D.stock.src})</span>`:''));
  p.push('posuv '+mm(D.cutLen), 'rychloposuv '+mm(D.travLen), 'čas ≈ '+hms(D.timeS));
  let s2=`${D.tools.length} nástroj${D.tools.length===1?'':D.tools.length<5?'e':'ů'} · X = ${S.diam?'průměr':'poloměr'} · načteno za ${Math.round(D.ms)} ms · klik na dráhu = řádek v kódu`;
  if(D.warns.length) s2+=` · <span class="w" id="lth-w">${D.warns.length} upozornění</span>`;
  $('#lth-info').innerHTML=p.join(' · ')+`<br><span style="opacity:.75">${s2}</span>`;
  const wl=$('#lth-w'); if(wl) wl.onclick=()=>{ gotoLine(D.warns[0].line); toast(D.warns.slice(0,6).map(w=>'ř. '+(w.line+1)+': '+w.msg).join(' · ')); };
}
function toast(m){ if(window.__kvCmd&&window.__kvCmd._toast){ try{ window.__kvCmd._toast(m); return; }catch(e){} } console.log(m); }
function gotoLine(li){ const v=ed(); if(!v) return; const L=v.state.doc.line(Math.min(v.state.doc.lines,li+1)); v.dispatch({selection:{anchor:L.from,head:L.to},scrollIntoView:true}); v.focus(); }

function panel(){
  if(!on||!D) return;
  document.querySelectorAll('ul.warns').forEach(ul=>{
    const sec=ul.parentElement; if(!sec) return;
    [...sec.children].forEach(ch=>{ if(!ch.classList.contains('lth-panel')) ch.classList.add('lth-hide'); });
    const body=sec.parentElement; if(body) [...body.children].forEach(x=>{ const h=x.querySelector&&x.querySelector('h3'); if(h&&/^(Rozsah dráhy|Délky a čas|Nástroje)/i.test(h.textContent.trim())) x.classList.add('lth-hide'); });
    let box=sec.querySelector('.lth-panel'); const sig=D.n+':'+D.warns.length+':'+D.cutLen.toFixed(1)+':'+S.diam; if(box&&box.dataset.sig===sig) return;
    if(!box){ box=document.createElement('div'); box.className='lth-panel'; sec.prepend(box); }
    box.dataset.sig=sig;
    box.innerHTML=`<h4>Soustruh</h4><table>
      <tr><td>Program</td><td>${esc(D.name||'–')}</td></tr>
      <tr><td>Polotovar</td><td>${stockTxt(D.stock)}</td></tr>
      <tr><td>Posuv</td><td>${mm(D.cutLen)}</td></tr><tr><td>Rychloposuv</td><td>${mm(D.travLen)}</td></tr>
      <tr><td>Odhad času</td><td>${hms(D.timeS)} <span style="opacity:.6">(n max ${S.smax})</span></td></tr>
      ${D.tools.map(t=>`<tr><td>T${String(t.n).padStart(2,'0')}</td><td>${esc(t.name||'')} · R${fmt(t.R)} · ${mm(t.len)}</td></tr>`).join('')}</table>
      <h4>Upozornění (${D.warns.length})</h4>${D.warns.length?'<ul>'+D.warns.slice(0,200).map(w=>`<li data-lth="${w.line}">ř. ${w.line+1} ${esc(w.msg)}</li>`).join('')+'</ul>':'<p>Bez upozornění.</p>'}`;
    box.querySelectorAll('li[data-lth]').forEach(li=>li.onclick=ev=>{ ev.stopPropagation(); gotoLine(+li.dataset.lth); });
  });
}
function unpanel(){ document.querySelectorAll('.lth-panel').forEach(b=>b.remove()); document.querySelectorAll('.lth-hide').forEach(e=>e.classList.remove('lth-hide')); }

/* ---------------------------------------------------------------- výběr na dráze */
function hitAt(e){
  if(!D) return null; const rc=cv.getBoundingClientRect(); const px=e.clientX-rc.left, py=e.clientY-rc.top; const end= prog==null? D.n : prog;
  const Z=(px-V.ox)/V.sc; let R=(V.oy-py)/V.sc; if(S.full&&R<0) R=-R; const tol=6/V.sc; let best=null, bd=tol*tol;
  for(let i=0;i<end;i++){ const s=D.seg[i]; if(!s.k&&!S.travel) continue; if(!vis(s)) continue;
    const x0=s.z0,y0=s.r0,x1=s.z1,y1=s.r1;
    if(Math.min(x0,x1)-tol>Z||Math.max(x0,x1)+tol<Z||Math.min(y0,y1)-tol>R||Math.max(y0,y1)+tol<R) continue;
    const dx=x1-x0, dy=y1-y0, l2=dx*dx+dy*dy; let t= l2? ((Z-x0)*dx+(R-y0)*dy)/l2 : 0; t=Math.max(0,Math.min(1,t)); const ex=x0+t*dx-Z, ey=y0+t*dy-R, d=ex*ex+ey*ey;
    if(d<bd||(d<=bd&&s.k&&best!=null&&!D.seg[best].k)){ bd=d; best=i; } }
  return best;
}
function pick(e){ const i=hitAt(e); if(i==null) return; head=i; upd(); gotoLine(D.seg[i].li); }
let hovT=0; function hover(e){ clearTimeout(hovT); hovT=setTimeout(()=>{ const i=hitAt(e), tip=$('#lth-tip'); if(i==null){ tip.style.display='none'; return; }
  const cw=$('#lth-stage').getBoundingClientRect(); tip.style.left=(e.clientX-cw.left+12)+'px'; tip.style.top=(e.clientY-cw.top+12)+'px';
  const s=D.seg[i]; tip.textContent=`ř. ${s.li+1} · G${s.g} · X${xs(s.r1)} Z${fmt(s.z1)}`+(s.k? ` · ${Math.round(s.f)} mm/min` : ' · rychloposuv')+(s.t>=0?' · T'+String(D.tools[s.t].n).padStart(2,'0'):'');
  tip.style.display='block'; },40); }
function fromCursor(){ if(!on||!D||playT) return; const v=ed(); if(!v) return; const li=v.state.doc.lineAt(v.state.selection.main.head).number-1;
  let k=-1; for(let i=0;i<D.n;i++){ if(D.seg[i].li<=li) k=i; else break; } if(k<0){ head=null; dirty=true; return; } head=k; upd(); }

/* ---------------------------------------------------------------- 3D díl (rotace výsledného profilu) */
function profile(){
  const st=D.stock; if(!st) return null;
  const Lz=st.zTop-st.zBot; if(Lz<=0||st.rOut<=0) return null;
  const k=Math.max(2,Math.min(40,2400/Lz,1200/st.rOut)), W=Math.ceil(Lz*k)+2, H=Math.ceil(st.rOut*k)+2;
  const c=document.createElement('canvas'); c.width=W; c.height=H; const g=c.getContext('2d');
  const fx=z=>(z-st.zBot)*k+1, fy=r=>H-1-r*k;
  g.fillStyle='#fff'; g.fillRect(fx(st.zBot),fy(st.rOut),Lz*k,(st.rOut-st.rIn)*k);
  sweep(g,D.n,fx,fy,k);
  const a=g.getImageData(0,0,W,H).data, out=[];
  for(let x=1;x<W-1;x++){ let top=-1; for(let y=0;y<H;y++){ if(a[(y*W+x)*4+3]>127){ top=y; break; } } out.push(top<0? null : (H-1-top)/k); }
  // body profilu (z, r) – zjednodušené
  const pts=[]; for(let i=0;i<out.length;i++){ const r=out[i]; if(r==null||r<=st.rIn+1e-6) { pts.push(null); continue; } pts.push([st.zBot+(i+0.5)/k, r]); }
  return {pts, st, k};
}
function build3d(){
  if(!window.THREE){ toast('3D knihovna není k dispozici'); return; }
  const pr=profile(); const host=$('#lth-3d');
  if(!pr){ toast('Chybí polotovar – 3D díl nelze vytvořit'); set3d(false); return; }
  if(!T3){
    const R=new THREE.WebGLRenderer({antialias:true}); R.setPixelRatio(Math.min(2,window.devicePixelRatio||1)); host.appendChild(R.domElement);
    const sc=new THREE.Scene(); sc.background=new THREE.Color(0x1b1f26);
    const cam=new THREE.PerspectiveCamera(35,1,0.1,10000);
    sc.add(new THREE.HemisphereLight(0xffffff,0x445566,0.75)); const dl=new THREE.DirectionalLight(0xffffff,0.85); dl.position.set(1,2,3); sc.add(dl); const dl2=new THREE.DirectionalLight(0xffffff,0.35); dl2.position.set(-2,-1,-1); sc.add(dl2);
    const oc=new THREE.OrbitControls(cam,R.domElement); oc.enableDamping=true;
    const grp=new THREE.Group(); sc.add(grp);
    T3={R,sc,cam,oc,grp,
      resize(){ const w=host.clientWidth, h=host.clientHeight; if(!w||!h) return; R.setSize(w,h,false); R.domElement.style.width='100%'; R.domElement.style.height='100%'; cam.aspect=w/h; cam.updateProjectionMatrix(); },
      fit(){ const b=new THREE.Box3().setFromObject(grp), c=b.getCenter(new THREE.Vector3()), s=b.getSize(new THREE.Vector3()).length()||10;
        oc.target.copy(c); cam.position.set(c.x+s*0.35,c.y+s*0.55,c.z+s*1.05); cam.near=s/200; cam.far=s*20; cam.updateProjectionMatrix(); oc.update(); } };
    (function loop(){ requestAnimationFrame(loop); if(mode3d&&on){ oc.update(); R.render(sc,cam); } })();
  }
  const {pts, st}=pr;
  while(T3.grp.children.length){ const o=T3.grp.children.pop(); o.geometry&&o.geometry.dispose(); }
  // rozdělit na souvislé úseky materiálu (díl může být i rozdělený zapichem)
  const runs=[]; let cur=null; for(const p of pts){ if(p){ (cur||(cur=[],runs.push(cur),cur)).push(p); } else cur=null; }
  const mat=new THREE.MeshStandardMaterial({color:0xb9c2cc, metalness:0.3, roughness:0.5, side:THREE.DoubleSide});
  for(const run of runs){
    // zjednodušení: vynechat body na přímce
    const simp=[run[0]]; for(let i=1;i<run.length-1;i++){ const a=simp[simp.length-1], b=run[i], c=run[i+1]; const t=(b[0]-a[0])/((c[0]-a[0])||1); if(Math.abs(a[1]+(c[1]-a[1])*t-b[1])>0.02) simp.push(b); } if(run.length>1) simp.push(run[run.length-1]);
    const z0=run[0][0], z1=run[run.length-1][0], rin=st.rIn;
    const v=[new THREE.Vector2(rin,z0), ...simp.map(([z,r])=>new THREE.Vector2(r,z)), new THREE.Vector2(rin,z1)];
    if(rin>0) v.push(new THREE.Vector2(rin,z0));
    const geo=new THREE.LatheGeometry(v,120); geo.computeVertexNormals();
    const m=new THREE.Mesh(geo,mat); m.rotation.z=-Math.PI/2; T3.grp.add(m);
    const edges=new THREE.LineSegments(new THREE.EdgesGeometry(geo,25), new THREE.LineBasicMaterial({color:0x39424d})); edges.rotation.z=-Math.PI/2; T3.grp.add(edges);
  }
  T3.resize(); T3.fit();
}
function set3d(v){
  mode3d=!!v; $('#lth-3d').hidden=!mode3d; $('#lth-cv').hidden=mode3d; $('#lth-3dbtn').classList.toggle('on',mode3d);
  if(mode3d){ stopPlay(); build3d(); } else { resize(); dirty=true; }
}

/* ---------------------------------------------------------------- přepínání */
function setOn(v){
  on=!!v; document.body.classList.toggle('lth',on); const w=$('#lth-wrap'); if(w) w.hidden=!on;
  if(!on){ stopPlay(); unpanel(); }
  window.dispatchEvent(new Event('resize')); if(on){ resize(); dirty=true; setTimeout(panel,50); }
}
function load(text,keepView){
  if(!ui()) return;
  D=parse(text); lastText=text;
  if(!D.n){ setOn(false); return; }
  const wasOn=on; setOn(true); resize();
  if(!keepView||!wasOn) { prog=null; head=null; fit(); }
  $('#lth-trav').checked=S.travel; $('#lth-stock').checked=S.stock; $('#lth-full').checked=S.full; $('#lth-tipc').checked=S.tip; $('#lth-diam').checked=S.diam;
  $('#lth-smax').value=S.smax; $('#lth-rapid').value=S.rapid;
  legend(); info(); upd(); if(mode3d) build3d(); setTimeout(panel,60);
}
function check(){
  const v=ed(); if(!v) return; const t=v.state.doc.toString();
  if(t===lastText&&on) { setTimeout(panel,30); return; }
  if(!forceCnc&&(forceLathe||isLathe(t))) load(t,on); else { if(on) setOn(false); lastText=t; }
}
function boot(){
  if(!ed()||!$('#canvasWrap')) return setTimeout(boot,150);
  window.addEventListener('kv:loaded',()=>{ forceCnc=false; forceLathe=false; prog=null; head=null; setTimeout(()=>{ lastText=''; check(); },60); });
  window.addEventListener('kv:parsed',()=>{ clearTimeout(reparseT); reparseT=setTimeout(check,250); });
  const edEl=$('#editor'); ['mouseup','keyup'].forEach(ev=>edEl.addEventListener(ev,()=>setTimeout(fromCursor,0)));
  new MutationObserver(()=>{ if(on) { clearTimeout(boot.mo); boot.mo=setTimeout(panel,30); } }).observe(document.body,{childList:true,subtree:true});
  setTimeout(check,350);
}
window.CNCLathe={ parse, isLathe, get data(){ return D; }, get on(){ return on; }, setOn, load:t=>{ forceLathe=true; forceCnc=false; load(t); }, fit, view:V, set3d };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();
