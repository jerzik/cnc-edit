#!/bin/bash
# CNC Edit (dříve KlarView) – sestavení a nasazení na /var/www/cnc/nc-editor
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f three/package/build/three.min.js ]; then
  mkdir -p three && curl -fsSL https://registry.npmjs.org/three/-/three-0.128.0.tgz | tar -xz -C three
fi
python3 build.py klarview-1.0.0.html three/package/build/three.min.js three/package/examples/js/controls/OrbitControls.js kvsolid.js cncedit.js ncfunc.js print3d.js index.html
D=/var/www/cnc/nc-editor
mkdir -p $D
[ -f $D/index.html ] && cp $D/index.html $D/index.html.bak-$(date +%Y%m%d%H%M)
cp index.html $D/index.html && chmod 644 $D/index.html
# karta na /cnc/ (přidá nebo přepíše kartu NC editoru)
C=/var/www/cnc/index.html
python3 - "$C" <<'PY'
import sys, re
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
card='<a class="card" href="/cnc/nc-editor/download/"><div class="content"><div class="icon">▤</div><h2>CNC Edit</h2><p>NC editor a backplot pro Heidenhain Klartext s ovládáním jako Cimco Edit: barevný kód, 3D dráha nástroje, simulace a solid model, převod ISO ↔ Heidenhain, přenos RS-232 do stroje a náhled G-code pro 3D tiskárny. Webová verze nebo aplikace pro Windows 7–11.</p><span class="action">Vybrat verzi →</span></div></a>'
open(p+'.bak-nc','w',encoding='utf-8').write(s)
m=re.search(r'<a class="card" href="/cnc/nc-editor/(?:download/)?">(?:(?!</a>).)*?<h2>CNC Edit</h2>.*?</a>', s, re.S)
if m: s=s[:m.start()]+card+s[m.end():]; print('karta prepsana')
else:
    i=s.rfind('</div></main>'); assert i>0, 'nenalezen konec karet'
    s=s[:i]+card+s[i:]; print('karta pridana')
open(p,'w',encoding='utf-8').write(s)
PY
# ---------------------------------------------------------------- Windows verze (stejná verze jako web)
W=$D/download
./build-win.sh index.html $W
python3 - "$W" <<'PY'
import sys, json, os, html
W=sys.argv[1]; j=json.load(open(os.path.join(W,'latest.json'))); v=j['version']
def sz(f):
    p=os.path.join(W,f); return '%.0f MB'%(os.path.getsize(p)/1048576) if os.path.exists(p) else None
rows='<a class="dl web" href="/cnc/nc-editor/"><b>Webová verze</b><span>v prohlížeči · nic se neinstaluje</span><p>Otevře editor rovnou v prohlížeči (Chrome, Edge, Firefox). Přenos RS-232 funguje v Chrome a Edge na počítači.</p></a><h3>Aplikace pro Windows 7–11</h3>'
for key,title,desc in [('setup','Instalátor','Nainstaluje CNC Edit do profilu uživatele (bez práv správce), vytvoří zástupce na ploše a v nabídce Start a přidá „Otevřít v programu“ pro .H, .I, .NC, .MPF a .GCODE.'),
                       ('portable','Přenosná verze (ZIP)','Bez instalace – rozbal kamkoli (i na flash disk) a spusť „CNC Edit.exe“.')]:
    f=j[key]; s=sz(f)
    if s: rows+='<a class="dl" href="%s" download><b>%s</b><span>%s · %s</span><p>%s</p></a>'%(html.escape(f),title,html.escape(f),s,desc)
css='body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;background:#f4f6f9;color:#1d2330}main{max-width:760px;margin:0 auto;padding:32px 16px}h1{margin:0 0 4px;font-size:26px}.v{color:#5b6576;margin:0 0 24px}.dl{display:block;background:#fff;border:1px solid #d9dee7;border-radius:10px;padding:16px 18px;margin:0 0 12px;text-decoration:none;color:inherit}.dl:hover{border-color:#2b6cc4;box-shadow:0 2px 10px rgba(43,108,196,.15)}.dl b{font-size:17px;color:#2b6cc4}.dl span{display:block;color:#5b6576;font-size:13px}.dl p{margin:6px 0 0}.dl.web{border-color:#2b6cc4}h3{margin:22px 0 10px}ul{padding-left:20px}a{color:#2b6cc4}.logo{display:inline-block;width:22px;height:22px;border-radius:5px;background:linear-gradient(135deg,#d62828 0 50%,#2b6cc4 50%);vertical-align:-3px;margin-right:8px}'
page=('<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CNC Edit – vyber verzi</title><style>'+css+'</style></head>'
 '<body><main><h1><span class="logo"></span>CNC Edit</h1><p class="v">Verze '+html.escape(v)+' – web i Windows mají stejnou verzi. Vyber, jak chceš editor používat:</p>'+rows+
 '<h3>Požadavky pro Windows</h3><ul><li>Windows 7 SP1, 8.1, 10 nebo 11 (32 i 64 bit).</li><li>Přenos RS-232 do stroje (záložka Přenos): USB–RS232 převodník s nainstalovaným ovladačem.</li><li>Windows 7 musí mít Service Pack 1 a nainstalované aktualizace systému.</li></ul>'
 '<p>Při prvním spuštění staženého souboru může Windows SmartScreen zobrazit upozornění – klikni na „Další informace“ → „Přesto spustit“.</p></main></body></html>')
open(os.path.join(W,'index.html'),'w',encoding='utf-8').write(page); print('stranka ke stazeni', v)
PY
# samostatnou kartu „CNC Edit pro Windows“ zrušit (výběr verze je na stránce download/)
python3 - "$C" <<'PY'
import sys, re
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
n=re.subn(r'<a class="card" href="/cnc/nc-editor/download/">(?:(?!</a>).)*?<h2>CNC Edit pro Windows</h2>.*?</a>', '', s, flags=re.S)
open(p,'w',encoding='utf-8').write(n[0]); print('karta Windows odstranena' if n[1] else 'karta Windows neni')
PY
ls -l $D $W; echo HOTOVO
