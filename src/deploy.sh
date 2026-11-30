#!/bin/bash
# CNC Edit (dříve KlarView) – sestavení a nasazení na /var/www/cnc/nc-editor
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f three/package/build/three.min.js ]; then
  mkdir -p three && curl -fsSL https://registry.npmjs.org/three/-/three-0.128.0.tgz | tar -xz -C three
fi
python3 build.py klarview-1.0.0.html three/package/build/three.min.js three/package/examples/js/controls/OrbitControls.js kvsolid.js cncedit.js ncfunc.js index.html
D=/var/www/cnc/nc-editor
mkdir -p $D
[ -f $D/index.html ] && cp $D/index.html $D/index.html.bak-$(date +%Y%m%d%H%M)
cp index.html $D/index.html && chmod 644 $D/index.html
# karta na /cnc/ (přidá nebo přepíše kartu NC editoru)
C=/var/www/cnc/index.html
python3 - "$C" <<'PY'
import sys, re
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
card='<a class="card" href="/cnc/nc-editor/"><div class="content"><div class="icon">▤</div><h2>CNC Edit</h2><p>NC editor a backplot pro Heidenhain Klartext s ovládáním jako Cimco Edit: barevný kód, 3D dráha nástroje, klik na dráhu ukáže blok v kódu, simulace, solid model s úběrem materiálu, hledání a hromadné úpravy F/S/X/Y/Z.</p><span class="action">Otevřít editor →</span></div></a>'
open(p+'.bak-nc','w',encoding='utf-8').write(s)
m=re.search(r'<a class="card" href="/cnc/nc-editor/">.*?</a>', s, re.S)
if m: s=s[:m.start()]+card+s[m.end():]; print('karta prepsana')
else:
    i=s.rfind('</div></main>'); assert i>0, 'nenalezen konec karet'
    s=s[:i]+card+s[i:]; print('karta pridana')
open(p,'w',encoding='utf-8').write(s)
PY
ls -l $D; echo HOTOVO
