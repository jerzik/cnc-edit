/* CNC Edit (KlarView) – 3D model s úběrem materiálu (modul převzatý z Třísky).
   Data bere z parseru KlarView (událost "kv:parsed"), polohu ze simulace (#sim + DRO). */
(()=>{
"use strict";
const $=s=>document.querySelector(s);
const TAU=Math.PI*2;
const LS_TOOLS='klarview.tooldia', LS_ON='klarview.solid', LS_RES='klarview.solidres', LS_TINT='klarview.solidtint';
const ls={ get(k,d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } }, set(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} } };
const PALETTE=["#4fb3ff","#4ade80","#fbbf24","#f472b6","#a78bfa","#2dd4bf","#fb923c","#a3e635","#60a5fa","#f87171"];
const ST={ on:false, n:null, text:'', lines:[], tools:[], geom:null, stock:null, done:{k:-1,f:0}, lastKey:'', collisions:new Set(), gl:false, pending:false };

/* ---------------- text editoru ---------------- */
function editorText(){
  try{ const c=document.querySelector('.cm-content'); const t=c&&c.cmTile; const v=t&&((t.root&&t.root.view)||t.view); if(v) return v.state.doc.toString(); }catch(e){}
  return '';
}

/* ---------------- nástroje: průměr a rádius ---------------- */
function toolInfo(n, lines){
  const user=ls.get(LS_TOOLS,{});
  const textU=lines.map(l=>l.toUpperCase());
  const defs={}; // TOOL DEF n ... R+x
  textU.forEach(l=>{ const m=l.match(/TOOL\s+DEF\s+("?[\w.]+"?)(.*)$/); if(m){ const r=m[2].match(/(?:^|\s)R\s*([+-]?\d*\.?\d+)/); if(r) defs[m[1].replace(/"/g,'')]=2*Math.abs(parseFloat(r[1])); } });
  return (n.tools||[]).map((t,i)=>{
    const id=String(t.id), ln=t.line|0; let D=null, rc=0, src='';
    if(user[id] && user[id].D>0){ D=+user[id].D; rc=+user[id].rc||0; src='ručně'; }
    if(D==null){ for(let k=ln;k>=Math.max(0,ln-4);k--){ const m=textU[k]&&textU[k].match(/TOOL\/MILL\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?/); if(m){ D=+m[1]; rc=m[2]?+m[2]:0; src=';TOOL/MILL'; break; } } }
    if(D==null && defs[id]){ D=defs[id]; src='TOOL DEF'; }
    if(D==null){ for(let k=ln;k>=Math.max(0,ln-3);k--){ const l=textU[k]||''; const ci=l.indexOf(';'); const c=ci>=0? l.slice(ci) : (/^\s*(\d+\s+)?\*/.test(l)? l : ''); const m=c.match(/(?:\bD|Ø|PRUMER\s*)\s*=?\s*(\d+(?:[.,]\d+)?)/); if(m){ D=parseFloat(m[1].replace(',','.')); if(/KULOV|BALL/.test(c)) rc=D/2; src='komentář'; break; } } }
    let missing=false; if(D==null||!(D>0)){ D=10; missing=true; src='odhad'; }
    rc=Math.max(0,Math.min(rc,D/2));
    return {id, D, rc, src, missing, s:t.s, line:ln, color:PALETTE[i%PALETTE.length]};
  });
}

/* ---------------- korekce rádiusu RL/RR (na polylinii KlarView) ---------------- */
function sweepOf(sa,sb,ea,eb,ca,cb,ccw){
  const a0=Math.atan2(sb-cb,sa-ca), a1=Math.atan2(eb-cb,ea-ca);
  if(Math.hypot(ea-sa,eb-sb)<1e-6) return ccw?TAU:-TAU;
  let sw=a1-a0; if(ccw){ sw=((sw%TAU)+TAU)%TAU; if(sw<1e-12) sw=TAU; } else { sw=-((((-sw)%TAU)+TAU)%TAU); if(sw>-1e-12) sw=-TAU; } return sw;
}
function applyComp(moves, R, warn){
  const n=moves.length; if(!moves.some(m=>m.comp)) return moves;
  const xyLen=m=>Math.hypot(m.e[0]-m.s[0],m.e[1]-m.s[1]);
  const tan=m=>{ const dx=m.e[0]-m.s[0],dy=m.e[1]-m.s[1],l=Math.hypot(dx,dy)||1; return [dx/l,dy/l]; };
  const off=(m,w,d)=>{ const P=w?m.e:m.s, t=tan(m); return [P[0]-t[1]*d, P[1]+t[0]*d]; };
  const mem=moves.map((m,i)=> !!m.comp && i>0 && !!moves[i-1].comp && xyLen(m)>1e-6);
  const info=[], consumed=new Uint8Array(n), ins=new Map();
  const nextMember=i=>{ for(let k=i+1;k<n;k++){ if(!moves[k].comp) return -1; if(consumed[k]) continue; if(mem[k]) return k; if(xyLen(moves[k])>1e-6) return -1; } return -1; };
  for(let iter=0; iter<60; iter++){
    for(let i=0;i<n;i++) if(mem[i]&&!consumed[i]){ const m=moves[i], d=m.comp*R(m); const S=off(m,0,d); info[i]={S, E:off(m,1,d), prim:{p:S,d:tan(m)}, d}; }
    ins.clear();
    for(let i=0;i<n;i++){ if(!mem[i]||consumed[i]) continue; const j=nextMember(i); if(j<0) continue;
      const a=info[i], b=info[j], mi=moves[i], mj=moves[j];
      if(Math.hypot(a.E[0]-b.S[0],a.E[1]-b.S[1])<1e-4){ b.S=a.E.slice(); continue; }
      const t1=tan(mi), t2=tan(mj), cr=t1[0]*t2[1]-t1[1]*t2[0], side=Math.sign(a.d)||1, P=[mi.e[0],mi.e[1]];
      if(cr*side>1e-9){ const A=a.prim, B=b.prim, den=A.d[0]*B.d[1]-A.d[1]*B.d[0];
        if(Math.abs(den)>1e-12){ const dx=B.p[0]-A.p[0],dy=B.p[1]-A.p[1]; const t=(dx*B.d[1]-dy*B.d[0])/den; const X=[A.p[0]+A.d[0]*t,A.p[1]+A.d[1]*t];
          if(Math.hypot(X[0]-P[0],X[1]-P[1])<Math.abs(a.d)*20){ a.E=X.slice(); b.S=X.slice(); continue; } }
        ins.set(i,[{type:'L',rapid:mi.rapid&&mj.rapid,s:[a.E[0],a.E[1],mi.e[2]],e:[b.S[0],b.S[1],mi.e[2]],comp:0,seg:mj.seg,ti:mj.ti}]);
      } else {
        const sw=sweepOf(a.E[0],a.E[1],b.S[0],b.S[1],P[0],P[1],side<0);
        ins.set(i,[{type:'A',rapid:mi.rapid&&mj.rapid,s:[a.E[0],a.E[1],mi.e[2]],e:[b.S[0],b.S[1],mi.e[2]],c:P,sw,comp:0,seg:mj.seg,ti:mj.ti}]);
      } }
    // úseky, které korekce "spotřebovala" (obrácený směr), vyřadit a spočítat znovu
    let changed=false;
    for(let i=0;i<n;i++){ if(!mem[i]||consumed[i]) continue; const m=moves[i], f=info[i]; const od=[m.e[0]-m.s[0],m.e[1]-m.s[1]], nd=[f.E[0]-f.S[0],f.E[1]-f.S[1]];
      if(od[0]*nd[0]+od[1]*nd[1]<-1e-9){ consumed[i]=1; changed=true; if(xyLen(m)>R(m)) warn(m.seg,'Kontura je menší než nástroj – korekce úsek vynechala (podřezání).'); } }
    if(!changed) break;
  }
  const out=[]; let cur=null;
  for(let i=0;i<n;i++){
    const m=moves[i]; const o={type:'L',rapid:m.rapid,s:m.s.slice(),e:m.e.slice(),comp:m.comp,seg:m.seg,ti:m.ti};
    if(mem[i] && consumed[i]){ if(cur){ o.s=cur.slice(); o.e[0]=cur[0]; o.e[1]=cur[1]; } }
    else if(mem[i]){ o.e[0]=info[i].E[0]; o.e[1]=info[i].E[1]; if(cur) o.s=cur.slice(); }
    else if(m.comp && (i===0||!moves[i-1].comp)){ const j=nextMember(i); let E; if(j>=0) E=info[j].S; else { E= xyLen(m)>1e-6? off(m,1,m.comp*R(m)) : [m.e[0],m.e[1]]; } if(cur) o.s=cur.slice(); o.e[0]=E[0]; o.e[1]=E[1]; }
    else if(m.comp){ if(cur){ o.s=cur.slice(); o.e[0]=cur[0]; o.e[1]=cur[1]; } }
    else if(cur) o.s=cur.slice();
    out.push(o); cur=o.e.slice();
    const ex=ins.get(i); if(ex) for(const x of ex){ x.s=cur.slice(); out.push(x); cur=x.e.slice(); }
  }
  return out;
}

/* ---------------- geometrie ze stavu KlarView ---------------- */
function buildGeom(n, lines, tools){
  const P=n.pts, N=n.segStart.length; const warns=[];
  const warn=(seg,msg)=>{ if(warns.length<50 && !warns.some(w=>w.msg===msg)) warns.push({seg,msg}); };
  const blockCode=b=>{ if(b<0||b>=n.blockStart.length) return ''; let s=''; for(let l=n.blockStart[b]; l<=n.blockEnd[b]; l++){ const t=lines[l]||''; const ci=t.indexOf(';'); s+=' '+(ci>=0?t.slice(0,ci):t); } return s.toUpperCase(); };
  // stav korekce podle pořadí provádění
  const segComp=new Int8Array(N); let comp=0, lastB=-2, anyComp=false;
  for(let k=0;k<N;k++){ const b=n.segBlock[k];
    if(b!==lastB){ const c=blockCode(b); if(/TOOL\s+CALL/.test(c)) comp=0; const m=c.match(/(?:^|\s)(R0|RL|RR)(?=\s|$)/); if(m) comp= m[1]==='RL'?1: m[1]==='RR'?-1:0; lastB=b; }
    segComp[k]= n.segKind[k]===3 ? 0 : comp; if(segComp[k]) anyComp=true; }
  const X=[],Y=[],Z=[]; const gStart=new Int32Array(N), gLen=new Int32Array(N);
  if(!anyComp){
    for(let k=0;k<N;k++){ gStart[k]=X.length; const s=n.segStart[k], L=n.segLen[k]; for(let j=0;j<L;j++){ X.push(P[(s+j)*3]); Y.push(P[(s+j)*3+1]); Z.push(P[(s+j)*3+2]); } gLen[k]=L; }
  } else {
    const moves=[];
    for(let k=0;k<N;k++){ const s=n.segStart[k], L=n.segLen[k];
      for(let j=0;j<L-1;j++){ const a=(s+j)*3, b=(s+j+1)*3; moves.push({type:'L',rapid:n.segKind[k]===0,s:[P[a],P[a+1],P[a+2]],e:[P[b],P[b+1],P[b+2]],comp:segComp[k],seg:k,ti:n.segTool[k]}); }
      if(L<2){ const a=s*3; moves.push({type:'L',rapid:n.segKind[k]===0,s:[P[a],P[a+1],P[a+2]],e:[P[a],P[a+1],P[a+2]],comp:segComp[k],seg:k,ti:n.segTool[k]}); } }
    const R=m=>{ const t=tools[m.ti]; return t? t.D/2 : 0; };
    const out=applyComp(moves,R,warn);
    let k=-1; const push=(x,y,z)=>{ X.push(x);Y.push(y);Z.push(z); gLen[k]++; };
    for(const m of out){
      while(k<m.seg){ k++; gStart[k]=X.length; gLen[k]=0; push(m.s[0],m.s[1],m.s[2]); }
      if(m.type==='A'){ const r=Math.hypot(m.s[0]-m.c[0],m.s[1]-m.c[1]); const a0=Math.atan2(m.s[1]-m.c[1],m.s[0]-m.c[0]); const steps=Math.max(2,Math.ceil(Math.abs(m.sw)/(5*Math.PI/180)));
        for(let i=1;i<steps;i++){ const a=a0+m.sw*i/steps; push(m.c[0]+r*Math.cos(a),m.c[1]+r*Math.sin(a),m.s[2]+(m.e[2]-m.s[2])*i/steps); } }
      push(m.e[0],m.e[1],m.e[2]);
    }
    while(k<N-1){ k++; gStart[k]=X.length; gLen[k]=1; X.push(X[X.length-1]||0); Y.push(Y[Y.length-1]||0); Z.push(Z[Z.length-1]||0); }
  }
  // délky segmentů (původní i korigované) pro dílčí polohu
  const F=a=>Float64Array.from(a);
  return {x:F(X),y:F(Y),z:F(Z),gStart,gLen,N,warns,anyComp};
}

/* ---------------- polotovar: výšková mapa ---------------- */
class Stock{
  constructor(min,max,maxCells){
    this.min=min; this.max=max; const W=max[0]-min[0], H=max[1]-min[1];
    const cs=Math.max(0.03, Math.sqrt(W*H/maxCells)); this.nx=Math.max(2,Math.round(W/cs)+1); this.ny=Math.max(2,Math.round(H/cs)+1);
    this.csx=W/(this.nx-1); this.csy=H/(this.ny-1); this.zTop=max[2]; this.zBot=min[2];
    this.h=new Float32Array(this.nx*this.ny); this.tid=new Uint8Array(this.nx*this.ny); this.kern=new Map(); this.reset();
  }
  reset(){ this.h.fill(this.zTop); this.tid.fill(0); this.dirty=true; }
  kernel(t){ const key=t.D+'|'+t.rc; let k=this.kern.get(key); if(k) return k;
    const R=t.D/2, rc=Math.min(t.rc,R), ri=Math.ceil(R/this.csx), rj=Math.ceil(R/this.csy); const di=[],dj=[],dz=[];
    for(let j=-rj;j<=rj;j++) for(let i=-ri;i<=ri;i++){ const d=Math.hypot(i*this.csx,j*this.csy); if(d>R+1e-9) continue; let z=0; if(rc>0 && d>R-rc){ const q=d-(R-rc); z=rc-Math.sqrt(Math.max(0,rc*rc-q*q)); } di.push(i);dj.push(j);dz.push(z); }
    k={di:Int16Array.from(di),dj:Int16Array.from(dj),dz:Float32Array.from(dz),n:di.length,R}; this.kern.set(key,k); return k; }
  stamp(x,y,z,k,tno){
    if(z>=this.zTop) return 0;
    const ci=Math.round((x-this.min[0])/this.csx), cj=Math.round((y-this.min[1])/this.csy), nx=this.nx, ny=this.ny, h=this.h, tid=this.tid, zb=this.zBot; let rem=0;
    const ri=k.R/this.csx, rj=k.R/this.csy; if(ci+ri<-1||cj+rj<-1||ci-ri>nx||cj-rj>ny) return 0;
    for(let q=0;q<k.n;q++){ const i=ci+k.di[q]; if(i<0||i>=nx) continue; const j=cj+k.dj[q]; if(j<0||j>=ny) continue; const id=j*nx+i;
      let v=z+k.dz[q]; if(v<zb) v=zb; const hv=h[id]; if(v<hv-1e-6){ if(hv-v>rem) rem=hv-v; h[id]=v; tid[id]=tno; } }
    if(rem>0) this.dirty=true; return rem;
  }
}

/* ---------------- Three.js ---------------- */
let renderer, scene, camera, controls, solid, walls, box, pathGrp, toolGrp, axes, lines={};
const wrap=()=>$('#kvs-wrap');
function css(v,d){ const s=getComputedStyle(document.documentElement).getPropertyValue(v).trim(); return s||d; }
function color(v,d){ const s=css(v,d); try{ const c=new THREE.Color(); if(/^rgba?\(/.test(s)){ const m=s.match(/[\d.]+/g); c.setRGB(m[0]/255,m[1]/255,m[2]/255); return c; } c.set(s); return c; }catch(e){ return new THREE.Color(d); } }
function initGL(){
  if(ST.gl) return true;
  if(!window.THREE||!THREE.OrbitControls){ info('3D knihovna není k dispozici.'); return false; }
  const cv=$('#kvs-canvas');
  try{ renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,alpha:true}); }catch(e){ info('Prohlížeč nepodporuje WebGL – 3D model nelze zobrazit.'); return false; }
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
  scene=new THREE.Scene(); camera=new THREE.PerspectiveCamera(32,1,0.1,20000); camera.up.set(0,0,1);
  controls=new THREE.OrbitControls(camera,cv); controls.enableDamping=true; controls.dampingFactor=0.12; controls.screenSpacePanning=true;
  scene.add(new THREE.HemisphereLight(0xe8eef6,0x30353d,0.75));
  const d1=new THREE.DirectionalLight(0xffffff,0.75); d1.position.set(0.6,-1.2,1.6); scene.add(d1);
  const d2=new THREE.DirectionalLight(0xb8c8ff,0.3); d2.position.set(-1.5,1,0.6); scene.add(d2);
  pathGrp=new THREE.Group(); scene.add(pathGrp); toolGrp=new THREE.Group(); scene.add(toolGrp);
  axes=new THREE.AxesHelper(1); axes.material.depthTest=false; axes.renderOrder=5; scene.add(axes);
  new ResizeObserver(resize).observe(wrap()); resize();
  ST.gl=true; requestAnimationFrame(loop); return true;
}
function resize(){ if(!renderer) return; const w=wrap().clientWidth, h=wrap().clientHeight; if(!w||!h) return; renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix(); }

function buildSolid(){
  [solid,walls,box].forEach(o=>{ if(o){ scene.remove(o); o.geometry&&o.geometry.dispose(); } }); solid=walls=box=null;
  const S=ST.stock; if(!S) return; const nx=S.nx, ny=S.ny, N=nx*ny;
  const pos=new Float32Array(N*3), nor=new Float32Array(N*3), col=new Float32Array(N*3);
  for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){ const k=(j*nx+i)*3; pos[k]=S.min[0]+i*S.csx; pos[k+1]=S.min[1]+j*S.csy; pos[k+2]=S.zTop; nor[k+2]=1; }
  const idx=new Uint32Array((nx-1)*(ny-1)*6); let q=0;
  for(let j=0;j<ny-1;j++) for(let i=0;i<nx-1;i++){ const a=j*nx+i,b=a+1,c=a+nx,d=c+1; idx[q++]=a;idx[q++]=b;idx[q++]=d;idx[q++]=a;idx[q++]=d;idx[q++]=c; }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(pos,3)); g.setAttribute('normal',new THREE.BufferAttribute(nor,3)); g.setAttribute('color',new THREE.BufferAttribute(col,3)); g.setIndex(new THREE.BufferAttribute(idx,1));
  solid=new THREE.Mesh(g,new THREE.MeshPhongMaterial({vertexColors:true,shininess:38,specular:0x2a2a2a,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2,side:THREE.DoubleSide})); scene.add(solid);
  const ring=[]; for(let i=0;i<nx;i++) ring.push([i,0,0,-1]); for(let j=0;j<ny;j++) ring.push([nx-1,j,1,0]); for(let i=nx-1;i>=0;i--) ring.push([i,ny-1,0,1]); for(let j=ny-1;j>=0;j--) ring.push([0,j,-1,0]);
  const M=ring.length, wp=new Float32Array((M*2+4)*3), wn=new Float32Array((M*2+4)*3), wi=[];
  ring.forEach((r,k)=>{ const x=S.min[0]+r[0]*S.csx, y=S.min[1]+r[1]*S.csy; wp.set([x,y,S.zTop],k*6); wp.set([x,y,S.zBot],k*6+3); wn.set([r[2],r[3],0],k*6); wn.set([r[2],r[3],0],k*6+3);
    if(k<M-1 && ring[k+1][2]===r[2] && ring[k+1][3]===r[3]){ const a=k*2; wi.push(a,a+1,a+3,a,a+3,a+2); } });
  const B=M*2; wp.set([S.min[0],S.min[1],S.zBot,S.max[0],S.min[1],S.zBot,S.max[0],S.max[1],S.zBot,S.min[0],S.max[1],S.zBot],B*3); for(let k=0;k<4;k++) wn.set([0,0,-1],(B+k)*3); wi.push(B,B+2,B+1,B,B+3,B+2);
  const wg=new THREE.BufferGeometry(); wg.setAttribute('position',new THREE.BufferAttribute(wp,3)); wg.setAttribute('normal',new THREE.BufferAttribute(wn,3)); wg.setIndex(wi);
  walls=new THREE.Mesh(wg,new THREE.MeshPhongMaterial({color:0x9aa3ad,shininess:20,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2})); walls.userData.ring=ring; scene.add(walls);
  S.dirty=true; updateSolid();
}
const STOCK_RGB=[0.74,0.76,0.79];
function updateSolid(){
  const S=ST.stock; if(!S||!solid||!S.dirty) return; S.dirty=false;
  const nx=S.nx, ny=S.ny, h=S.h, tid=S.tid, pos=solid.geometry.attributes.position.array, nor=solid.geometry.attributes.normal.array, col=solid.geometry.attributes.color.array;
  const tc=ST.tools.map(t=>new THREE.Color(t.color));
  for(let j=0;j<ny;j++){ const j0=j>0?j-1:j, j1=j<ny-1?j+1:j; for(let i=0;i<nx;i++){ const id=j*nx+i, k=id*3; pos[k+2]=h[id];
    const i0=i>0?i-1:i, i1=i<nx-1?i+1:i; const dx=(h[j*nx+i1]-h[j*nx+i0])/((i1-i0)*S.csx||1), dy=(h[j1*nx+i]-h[j0*nx+i])/((j1-j0)*S.csy||1); const l=Math.sqrt(dx*dx+dy*dy+1);
    nor[k]=-dx/l; nor[k+1]=-dy/l; nor[k+2]=1/l;
    const t=tid[id]; const c=(t&&ST.tint)?tc[t-1]:null; if(c){ col[k]=STOCK_RGB[0]*.62+c.r*.38; col[k+1]=STOCK_RGB[1]*.62+c.g*.38; col[k+2]=STOCK_RGB[2]*.62+c.b*.38; } else { col[k]=STOCK_RGB[0]; col[k+1]=STOCK_RGB[1]; col[k+2]=STOCK_RGB[2]; } } }
  ['position','normal','color'].forEach(a=>solid.geometry.attributes[a].needsUpdate=true); solid.geometry.computeBoundingSphere();
  const wp=walls.geometry.attributes.position.array, ring=walls.userData.ring; for(let k=0;k<ring.length;k++) wp[k*6+2]=h[ring[k][1]*nx+ring[k][0]]; walls.geometry.attributes.position.needsUpdate=true;
}
function buildPath(){
  pathGrp.clear(); lines={}; const G=ST.geom, n=ST.n; if(!G) return;
  const cR=color('--vw-rapid','#ffe500'), cL=color('--vw-line','#ffffff'), cA=color('--vw-arc','#a7f3ff'), cC=color('--vw-cycle','#ff9cf5');
  const fp=[],fc=[],rp=[],rc=[]; const feedEnd=new Int32Array(G.N), rapEnd=new Int32Array(G.N);
  for(let k=0;k<G.N;k++){ const kind=n.segKind[k], rap=kind===0, arr=rap?rp:fp, cc=rap?rc:fc, c= rap?cR: kind===2?cA: kind===3?cC: cL;
    const s=G.gStart[k], L=G.gLen[k]; for(let j=0;j<L-1;j++){ const a=s+j,b=a+1; arr.push(G.x[a],G.y[a],G.z[a],G.x[b],G.y[b],G.z[b]); cc.push(c.r,c.g,c.b,c.r,c.g,c.b); }
    feedEnd[k]=fp.length/6; rapEnd[k]=rp.length/6; }
  const mk=(arr,cols)=>{ const pa=new THREE.BufferAttribute(new Float32Array(arr),3), ca=new THREE.BufferAttribute(new Float32Array(cols),3);
    const g1=new THREE.BufferGeometry(); g1.setAttribute('position',pa); g1.setAttribute('color',ca); const g2=new THREE.BufferGeometry(); g2.setAttribute('position',pa); g2.setAttribute('color',ca);
    return {all:new THREE.LineSegments(g1,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:0.22,depthWrite:false})), done:new THREE.LineSegments(g2,new THREE.LineBasicMaterial({vertexColors:true}))}; };
  lines.feed=mk(fp,fc); lines.rap=mk(rp,rc); lines.feedEnd=feedEnd; lines.rapEnd=rapEnd;
  pathGrp.add(lines.feed.all,lines.feed.done,lines.rap.all,lines.rap.done); applyToggles();
}
function buildTools(){
  toolGrp.clear();
  toolGrp.userData.list=ST.tools.map(t=>{ const g=new THREE.Group(), r=t.D/2, fl=Math.max(t.D*2.5,12), Lt=fl+Math.max(30,t.D*3), rc=Math.min(t.rc,r);
    const mat=new THREE.MeshPhongMaterial({color:new THREE.Color(t.color),shininess:60,transparent:true,opacity:0.9});
    const body=new THREE.Mesh(new THREE.CylinderGeometry(r,r,fl-rc,32),mat); body.rotation.x=Math.PI/2; body.position.z=rc+(fl-rc)/2; g.add(body);
    if(rc>0){ if(rc>=r-1e-6){ const sp=new THREE.Mesh(new THREE.SphereGeometry(r,32,16,0,TAU,Math.PI/2,Math.PI/2),mat); sp.rotation.x=Math.PI/2; sp.position.z=r; g.add(sp); }
      else { const tor=new THREE.Mesh(new THREE.TorusGeometry(r-rc,rc,12,32),mat); tor.position.z=rc; g.add(tor); const disk=new THREE.Mesh(new THREE.CircleGeometry(r-rc,32),mat); disk.rotation.x=Math.PI; g.add(disk); } }
    const sh=new THREE.Mesh(new THREE.CylinderGeometry(r*0.95,r*0.95,Lt-fl,24),new THREE.MeshPhongMaterial({color:0x8d96a0,shininess:80})); sh.rotation.x=Math.PI/2; sh.position.z=fl+(Lt-fl)/2; g.add(sh);
    g.visible=false; toolGrp.add(g); return g; });
  applyToolLook();
}
function applyToolLook(){ if(!toolGrp) return; toolGrp.visible=!ST.toolHidden; toolGrp.traverse(o=>{ if(o.material&&o.material.transparent!==undefined&&o.material.color&&o.material.opacity!==undefined){ if(o.material.userData.op0===undefined) o.material.userData.op0=o.material.opacity; o.material.transparent=true; o.material.opacity=ST.toolGlass? 0.3 : (o.material.userData.op0===1?1:o.material.userData.op0); o.material.needsUpdate=true; } }); }

/* ---------------- výpočet ---------------- */
function rebuild(){
  const n=ST.n; if(!n||!ST.on||!ST.gl) return;
  const t0=performance.now();
  ST.text=editorText(); ST.lines=ST.text.split(/\r\n|\n|\r/);
  ST.tools=toolInfo(n,ST.lines);
  ST.geom=buildGeom(n,ST.lines,ST.tools);
  let st=ST.stockOverride? {min:ST.stockOverride.min.slice(), max:ST.stockOverride.max.slice()} : n.stock && n.stock.type==='box' && n.stock.min ? {min:n.stock.min.slice(), max:n.stock.max.slice()} : null; ST.guessStock=false;
  if(!st){ const b=n.pathBounds||n.bounds; if(b){ const R=Math.max(1,...ST.tools.map(t=>t.D/2)); st={min:[b.min[0]-R-2,b.min[1]-R-2,Math.min(b.min[2]-5,-5)], max:[b.max[0]+R+2,b.max[1]+R+2,0]}; ST.guessStock=true; } }
  ST.stock= st? new Stock(st.min,st.max,+$('#kvs-res').value||110000) : null;
  ST.collisions=new Set(); ST.done={k:0,f:0}; ST.lastKey='';
  buildSolid(); buildPath(); buildTools();
  stampTo(ST.geom.N,0); // celý program kvůli kolizím
  ST.allCollisions=new Set(ST.collisions);
  ST.lastKey=''; sync(true);
  if(!ST.fitted){ view('iso'); ST.fitted=true; }
  info(); ST.ms=Math.round(performance.now()-t0);
}
function stampSeg(k,f0,f1){
  const G=ST.geom, S=ST.stock, n=ST.n; if(!S||f1<=f0) return;
  const t=ST.tools[n.segTool[k]]; if(!t) return; const ker=S.kernel(t), tno=(n.segTool[k]+1)&255;
  const s=G.gStart[k], L=G.gLen[k]; if(L<2) return;
  const lens=[0]; for(let j=1;j<L;j++) lens.push(lens[j-1]+Math.hypot(G.x[s+j]-G.x[s+j-1],G.y[s+j]-G.y[s+j-1],G.z[s+j]-G.z[s+j-1]));
  const tot=lens[L-1]; const a=f0*tot, b=f1*tot; const step=Math.min(S.csx,S.csy)*0.5; let rem=0;
  for(let j=1;j<L;j++){ const l0=lens[j-1], l1=lens[j]; if(l1<a-1e-9||l0>b+1e-9) continue; const sl=l1-l0;
    const u0= sl>0? Math.max(0,(a-l0)/sl):0, u1= sl>0? Math.min(1,(b-l0)/sl):1; const i=s+j-1;
    const x0=G.x[i]+(G.x[i+1]-G.x[i])*u0, y0=G.y[i]+(G.y[i+1]-G.y[i])*u0, z0=G.z[i]+(G.z[i+1]-G.z[i])*u0, x1=G.x[i]+(G.x[i+1]-G.x[i])*u1, y1=G.y[i]+(G.y[i+1]-G.y[i])*u1, z1=G.z[i]+(G.z[i+1]-G.z[i])*u1;
    if(Math.min(z0,z1)>=S.zTop) continue; const len=Math.hypot(x1-x0,y1-y0,z1-z0), m=Math.max(1,Math.ceil(len/step));
    for(let q=0;q<=m;q++){ const f=q/m; rem=Math.max(rem,S.stamp(x0+(x1-x0)*f,y0+(y1-y0)*f,z0+(z1-z0)*f,ker,tno)); } }
  if(n.segKind[k]===0 && rem>0.02) ST.collisions.add(k);
}
function stampTo(k,f){
  const d=ST.done; if(!ST.stock) { ST.done={k,f}; return; }
  if(k<d.k || (k===d.k && f<d.f-1e-9)){ ST.stock.reset(); d.k=0; d.f=0; }
  while(d.k<k){ stampSeg(d.k,d.f,1); d.k++; d.f=0; }
  if(k<ST.geom.N && f>d.f){ stampSeg(k,d.f,f); d.f=f; }
}
function posInSeg(k,f){ const G=ST.geom; if(!G||!G.N) return [0,0,0]; if(k>=G.N){ const i=G.gStart[G.N-1]+G.gLen[G.N-1]-1; return [G.x[i],G.y[i],G.z[i]]; }
  const s=G.gStart[k], L=G.gLen[k]; if(L<2) return [G.x[s],G.y[s],G.z[s]]; let tot=0; for(let j=1;j<L;j++) tot+=Math.hypot(G.x[s+j]-G.x[s+j-1],G.y[s+j]-G.y[s+j-1],G.z[s+j]-G.z[s+j-1]);
  let want=f*tot, acc=0; for(let j=1;j<L;j++){ const l=Math.hypot(G.x[s+j]-G.x[s+j-1],G.y[s+j]-G.y[s+j-1],G.z[s+j]-G.z[s+j-1]); if(acc+l>=want-1e-9){ const u=l>0?(want-acc)/l:1, i=s+j-1; return [G.x[i]+(G.x[i+1]-G.x[i])*u,G.y[i]+(G.y[i+1]-G.y[i])*u,G.z[i]+(G.z[i+1]-G.z[i])*u]; } acc+=l; }
  const i=s+L-1; return [G.x[i],G.y[i],G.z[i]]; }
// podíl dráhy v segmentu k podle polohy z DRO (na původní, nekorigované dráze)
function fracFromDRO(k){
  const n=ST.n; if(k>=n.segStart.length) return 0; const p=['x','y','z'].map(a=>parseFloat(($('#d-'+a)||{}).value)); if(p.some(v=>!isFinite(v))) return 0;
  const P=n.pts, s=n.segStart[k], L=n.segLen[k]; if(L<2) return 0; let tot=0, best=1e18, bestAt=0;
  for(let j=1;j<L;j++){ const a=(s+j-1)*3, b=(s+j)*3; const dx=P[b]-P[a], dy=P[b+1]-P[a+1], dz=P[b+2]-P[a+2], l=Math.hypot(dx,dy,dz);
    let u= l>0? ((p[0]-P[a])*dx+(p[1]-P[a+1])*dy+(p[2]-P[a+2])*dz)/(l*l) : 0; u=Math.max(0,Math.min(1,u));
    const d=Math.hypot(P[a]+dx*u-p[0],P[a+1]+dy*u-p[1],P[a+2]+dz*u-p[2]); if(d<best-1e-9){ best=d; bestAt=tot+l*u; } tot+=l; }
  return tot>0? Math.min(1,bestAt/tot) : 0; }
function sync(force){
  if(!ST.geom) return; const sim=$('#sim'); const k=Math.min(ST.geom.N, Math.max(0, +sim.value|0));
  const dro=['x','y','z'].map(a=>($('#d-'+a)||{}).value).join('|'); const key=k+'|'+dro;
  if(!force && key===ST.lastKey) return; ST.lastKey=key;
  const f= k<ST.geom.N? fracFromDRO(k) : 0;
  stampTo(k,f);
  const G=ST.geom;
  if(lines.feed){ const kk=k-1; lines.feed.done.geometry.setDrawRange(0, kk>=0? 2*lines.feedEnd[kk] : 0); lines.rap.done.geometry.setDrawRange(0, kk>=0? 2*lines.rapEnd[kk] : 0); }
  const p=posInSeg(k,f); const ti= ST.n.segTool[Math.min(k,G.N-1)];
  (toolGrp.userData.list||[]).forEach((g,i)=>{ g.visible= i===ti && toolOn(); if(g.visible) g.position.set(p[0],p[1],p[2]); });
}

/* ---------------- ovládání ---------------- */
const isOn=sel=>{ const b=document.querySelector(sel); return !b || b.classList.contains('on'); };
const toolOn=()=>true;
function applyToggles(){ if(lines.rap){ const r=isOn('[data-panel="plot"] [data-cmd="toggleRapid"]'); lines.rap.all.visible=r; lines.rap.done.visible=r; } }
function bounds(){ const b=new THREE.Box3(); if(ST.stock){ b.expandByPoint(new THREE.Vector3(...ST.stock.min)); b.expandByPoint(new THREE.Vector3(...ST.stock.max)); }
  const G=ST.geom; if(G) for(let i=0;i<G.x.length;i+=Math.max(1,G.x.length>>12)) b.expandByPoint(new THREE.Vector3(G.x[i],G.y[i],Math.min(G.z[i],ST.stock?ST.stock.max[2]+20:G.z[i])));
  if(b.isEmpty()) b.set(new THREE.Vector3(-50,-50,-20),new THREE.Vector3(50,50,20)); return b; }
function view(v){
  if(!ST.gl) return; const b=bounds(), c=b.getCenter(new THREE.Vector3()), r=b.getSize(new THREE.Vector3()).length()/2;
  const dist=r/Math.sin(camera.fov*Math.PI/360)*(camera.aspect<1?1.5:1.05); const cur=camera.position.clone().sub(controls.target);
  let dir= v==='iso'? new THREE.Vector3(0.75,-1.15,0.95) : v==='top'? new THREE.Vector3(0,-0.0001,1) : v==='front'? new THREE.Vector3(0,-1,0.0001) : v==='right'? new THREE.Vector3(1,0,0.0001) : v==='left'? new THREE.Vector3(-1,0,0.0001) : v==='back'? new THREE.Vector3(0,1,0.0001) : v==='bottom'? new THREE.Vector3(0,0.0001,-1) : (cur.lengthSq()>0? cur : new THREE.Vector3(0.75,-1.15,0.95));
  dir.normalize(); controls.target.copy(c); camera.position.copy(c).add(dir.multiplyScalar(dist)); camera.near=Math.max(0.05,dist/1000); camera.far=dist*20; camera.updateProjectionMatrix(); controls.update();
  axes.scale.setScalar(Math.max(5,r*0.15));
}
let lastMesh=0;
function loop(now){
  if(ST.on){ if(ST.pending){ ST.pending=false; rebuild(); } sync(false); if(ST.stock&&ST.stock.dirty&&now-lastMesh>40){ updateSolid(); lastMesh=now; } controls.update(); renderer.render(scene,camera); }
  requestAnimationFrame(loop);
}
function info(msg){
  const el=$('#kvs-info'); if(!el) return;
  if(msg){ el.innerHTML=''; el.textContent=msg; return; }
  const parts=[]; const miss=ST.tools.filter(t=>t.missing);
  parts.push(`<b>Solid</b>`);
  if(ST.stock) parts.push(`${ST.stock.nx}×${ST.stock.ny} buněk`);
  if(ST.guessStock) parts.push(`<span class="bad">polotovar odhadnut – chybí BLK FORM</span>`);
  if(miss.length) parts.push(`<span class="bad">Ø neznámý: ${miss.map(t=>'T'+t.id).join(', ')}</span>`);
  const nc=(ST.allCollisions||new Set()).size; parts.push(nc? `<span class="bad">kolize FMAX: ${nc}</span>` : 'bez kolizí FMAX');
  if(ST.geom && ST.geom.warns.length) parts.push(`<span class="bad">${ST.geom.warns[0].msg}</span>`);
  el.innerHTML=parts.join(' · ')+' <button type="button" id="kvs-info-tools">Nástroje Ø…</button>';
  $('#kvs-info-tools').onclick=openTools;
}
function setOn(on){
  ST.on=on; ls.set(LS_ON,on); $('#kvs-toggle').classList.toggle('kvs-on',on); wrap().hidden=!on;
  if(on){ if(!initGL()){ return; } resize(); ST.pending=true; }
}
function openTools(){
  const d=$('#dlg-kvs-tools'), rows=$('#kvs-tool-rows'); rows.innerHTML='';
  if(!ST.tools.length){ rows.textContent='Program neobsahuje TOOL CALL.'; }
  ST.tools.forEach(t=>{ const r=document.createElement('div'); r.className='kvs-trow';
    r.innerHTML=`<span class="kvs-tid"><span><i style="background:${t.color}"></i>T${t.id}</span><small>ř. ${t.line+1}${t.s?' · S'+t.s:''} · ${t.src}</small></span>
      <label>Průměr D<input type="number" step="any" min="0.1" inputmode="decimal" data-id="${t.id}" data-k="D" value="${+t.D.toFixed(3)}"></label>
      <label>Rádius břitu R<input type="number" step="any" min="0" inputmode="decimal" data-id="${t.id}" data-k="rc" value="${+t.rc.toFixed(3)}"></label>`;
    rows.appendChild(r); });
  $('#kvs-tool-sum').textContent='Kulová fréza: R = D/2. Zdroj: ;TOOL/MILL, TOOL DEF nebo komentář „D10“.';
  if(d.showModal) d.showModal(); else d.setAttribute('open','');
}
function saveTools(){
  const user=ls.get(LS_TOOLS,{});
  document.querySelectorAll('#kvs-tool-rows input').forEach(i=>{ const id=i.dataset.id; user[id]=user[id]||{}; user[id][i.dataset.k]=parseFloat(i.value)||0; });
  for(const id in user){ const t=ST.tools.find(x=>x.id===id); if(t && Math.abs((user[id].D||0)-t.D)<1e-9 && Math.abs((user[id].rc||0)-t.rc)<1e-9 && t.src!=='ručně' && !t.missing) delete user[id]; }
  ls.set(LS_TOOLS,user); ST.pending=true;
}

function boot(){
  if(!$('#kvs-wrap')) return;
  $('#kvs-toggle').addEventListener('click',()=>setOn(!ST.on));
  ST.tint=!!ls.get(LS_TINT,false); const tb=$('#kvs-tint');
  if(tb){ tb.classList.toggle('kvs-on',ST.tint); tb.addEventListener('click',()=>{ ST.tint=!ST.tint; ls.set(LS_TINT,ST.tint); tb.classList.toggle('kvs-on',ST.tint); if(ST.stock){ ST.stock.dirty=true; updateSolid(); } }); }
  $('#kvs-tools').addEventListener('click',openTools);
  $('#kvs-tool-apply').addEventListener('click',()=>{ saveTools(); $('#dlg-kvs-tools').close(); });
  const res=$('#kvs-res'); res.value=String(ls.get(LS_RES,'110000')); if(!res.value) res.value='110000';
  res.addEventListener('change',()=>{ ls.set(LS_RES,res.value); ST.pending=true; });
  window.addEventListener('kv:parsed',e=>{ ST.n=e.detail; ST.pending=true; });
  // tlačítka pohledů a FMAX z karty Backplot ovládají i 3D model
  document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-cmd]'); if(!b||!ST.on) return; const c=b.dataset.cmd;
    if(/^view-/.test(c)) setTimeout(()=>view(c.slice(5)),0); else if(c==='fit') setTimeout(()=>view('fit'),0); else if(c==='toggleRapid') setTimeout(applyToggles,0); });
  document.addEventListener('keydown',e=>{ if(!ST.on) return; if(e.target.closest&&e.target.closest('.cm-editor, input, select, textarea, dialog')) return; if(e.key.toLowerCase()==='f'&&!e.ctrlKey&&!e.metaKey) setTimeout(()=>view('fit'),0); });
  $('#kvs-canvas').addEventListener('dblclick',()=>view('fit'));
  if(window.__kvLast) ST.n=window.__kvLast;
  if(ls.get(LS_ON,false)) setOn(true);
}
window.KlarViewSolid={ get state(){ return ST; }, setOn, view, rebuild:()=>{ ST.pending=true; },
  stockNow(){ const S=ST.stock; if(S) return {min:S.min.slice(),max:S.max.slice(),guess:!!ST.guessStock}; return null; },
  setStock(o){ ST.stockOverride=o||null; ST.pending=true; },
  setToolLook(hidden,glass){ ST.toolHidden=!!hidden; ST.toolGlass=!!glass; applyToolLook(); } };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();
