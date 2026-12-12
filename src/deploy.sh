#!/bin/bash
# CNC Edit (dříve KlarView) – sestavení a nasazení na /var/www/cnc/nc-editor
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f three/package/build/three.min.js ]; then
  mkdir -p three && curl -fsSL https://registry.npmjs.org/three/-/three-0.128.0.tgz | tar -xz -C three
fi
python3 build.py klarview-1.0.0.html three/package/build/three.min.js three/package/examples/js/controls/OrbitControls.js kvsolid.js cncedit.js ncfunc.js print3d.js laser.js lathe.js index.html
D=/var/www/cnc/nc-editor
mkdir -p $D
[ -f $D/index.html ] && cp $D/index.html $D/index.html.bak-$(date +%Y%m%d%H%M)
cp index.html $D/index.html && chmod 644 $D/index.html
# karta na /cnc/ (přidá nebo přepíše kartu NC editoru)
C=/var/www/cnc/index.html
python3 - "$C" <<'PY'
import sys, re
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
card='<a class="card" href="/cnc/nc-editor/download/"><div class="content"><div class="icon">▤</div><h2>CNC Edit</h2><p>NC editor a backplot pro Heidenhain Klartext s ovládáním jako Cimco Edit: barevný kód, 3D dráha nástroje, simulace a solid model, převod ISO ↔ Heidenhain, přenos RS-232 do stroje náhled G-code pro 3D tiskárny, GRBL laser a soustruh. Webová verze nebo aplikace pro Windows 7–11.</p><span class="action">Vybrat verzi →</span></div></a>'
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
python3 - "$W" "$C" <<'PY'
import sys, json, os, html, re
W,C=sys.argv[1],sys.argv[2]; j=json.load(open(os.path.join(W,'latest.json'))); v=html.escape(j['version'])
site=open(C,encoding='utf-8').read() if os.path.exists(C) else ''
def grab(tag,dflt):
    m=re.search(r'<%s\b.*?</%s>'%(tag,tag),site,re.S); return m.group(0) if m else dflt
header=grab('header','<header><a class="brand" href="/">JERZIKOVA <span>DÍLNA</span></a><nav aria-label="Hlavní menu"><a href="/">Domů</a><a class="active" href="/cnc/">CNC</a></nav></header>')
footer=grab('footer','<footer><span>jerzik.cz · CNC</span><span>MCFW1060 · Heidenhain</span></footer>')
def sz(f):
    p=os.path.join(W,f); return '%.0f MB'%(os.path.getsize(p)/1048576) if os.path.exists(p) else None
def card(href,icon,title,desc,action,dl=False):
    return '<a class="card" href="%s"%s><div class="content"><div class="icon">%s</div><h2>%s</h2><p>%s</p><span class="action">%s →</span></div></a>'%(href,' download' if dl else '',icon,title,desc,action)
cards=card('/cnc/nc-editor/','◫','Webová verze','Otevře editor rovnou v prohlížeči (Chrome, Edge, Firefox), nic se neinstaluje. Přenos RS-232 do stroje funguje v Chrome a Edge na počítači.','Spustit v prohlížeči')
for key,icon,title,desc in [('setup','⬇','Instalátor pro Windows','Nainstaluje CNC Edit do profilu uživatele (bez práv správce), vytvoří zástupce na ploše a v nabídce Start a přidá „Otevřít v programu“ pro .H, .I, .NC, .MPF a .GCODE.'),
                            ('portable','▣','Přenosná verze (ZIP)','Bez instalace. Rozbal kamkoli (i na flash disk) a spusť „CNC Edit.exe“.')]:
    f=j[key]; s=sz(f)
    if s: cards+=card(html.escape(f),icon,title,desc+'<br><span class="ver">'+html.escape(f)+' · '+s+'</span>','Stáhnout',True)
css='.ver{opacity:.75;font-size:.9rem}.req{max-width:760px;margin-top:36px}.req h2{margin:0 0 8px}.req ul{line-height:1.6;padding-left:20px}'
page=('<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#101923">'
 '<title>CNC Edit — Jerzikova dílna</title><link rel="stylesheet" href="/hry/portal.css"><link rel="icon" href="/hry/incredible_machine/icon.svg"><style>'+css+'</style></head><body>'+header+
 '<main><span class="eyebrow">CNC · EDITOR · HEIDENHAIN / ISO / 3D TISK</span><h1>CNC Edit<span>.</span></h1>'
 '<p class="lead">Verze '+v+'. Web i aplikace pro Windows mají stejnou verzi. Vyber, jak chceš editor používat.</p><div class="cards">'+cards+'</div>'
 '<section class="req"><h2>Požadavky pro Windows</h2><ul><li>Windows 7 SP1, 8.1, 10 nebo 11 (32 i 64 bit).</li><li>Windows 7 musí mít Service Pack 1 a nainstalované aktualizace systému.</li>'
 '<li>Přenos RS-232 do stroje (Přenos): USB–RS232 převodník s nainstalovaným ovladačem.</li>'
 '<li>Při prvním spuštění může Windows SmartScreen zobrazit upozornění. Klikni na „Další informace“ a pak „Přesto spustit“.</li></ul></section></main>'+footer+'</body></html>')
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
