/* CNC Edit – titulkový pruh, okno backplotu, hodiny ve stavovém řádku (vrstva nad KlarView). */
(function(){
'use strict';
const $=s=>document.querySelector(s);
const APP='CNC Edit';
function cmd(c){ const b=document.querySelector('#panels [data-cmd="'+c+'"]'); if(b) b.click(); }

function title(){
  const n=($('#doc-name')||{}).textContent||'', v=($('#ver')||{}).textContent||'';
  const t=APP+(v?' '+v.replace(/\.0$/,''):'')+(n?' - ['+n+']':'');
  const el=$('#ce-title-text'); if(el) el.textContent=t;
  document.title=n? n+' - '+APP : APP;
}

function backplot(on){
  document.body.classList.toggle('ce-noplot',!on);
  const b=$('#ce-plotwin'); if(b) b.classList.toggle('kvs-on',on);
  try{ localStorage.setItem('klarview.plotwin',on?'1':'0'); }catch(e){}
  window.dispatchEvent(new Event('resize'));
}

function clock(){
  const el=$('#ce-clock'); if(!el) return;
  const d=new Date(); el.textContent=d.toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
}

function boot(){
  document.querySelectorAll('#ce-title [data-qa]').forEach(b=>b.addEventListener('click',()=>cmd(b.dataset.qa)));
  const dn=$('#doc-name'); if(dn) new MutationObserver(title).observe(dn,{childList:true,characterData:true,subtree:true});
  title();
  const pw=$('#ce-plotwin');
  if(pw){ let on=true; try{ on=localStorage.getItem('klarview.plotwin')!=='0'; }catch(e){}
    backplot(on); pw.addEventListener('click',()=>backplot(document.body.classList.contains('ce-noplot'))); }
  const sa=$('#ce-solidanim'); if(sa) sa.addEventListener('click',()=>{ if(document.body.classList.contains('ce-noplot')) backplot(true); const t=$('#kvs-toggle'); if(t) t.click(); });
  const st=$('#status');
  if(st && !$('#ce-clock')){ const c=document.createElement('span'); c.id='ce-clock'; st.appendChild(c); clock(); setInterval(clock,1000); }
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();
