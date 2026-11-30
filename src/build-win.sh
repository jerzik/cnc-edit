#!/bin/bash
# CNC Edit pro Windows 7–11: přenosná verze (ZIP) + instalátor (NSIS)
# použití: build-win.sh <sestavený index.html> <výstupní adresář>
# Electron 22.3.27 ia32 = poslední verze s podporou Windows 7, 32bit běží i na 64bit Windows.
set -euo pipefail
cd "$(dirname "$0")"
HTML=$(readlink -f "$1"); OUT=$(readlink -f "$2"); mkdir -p "$OUT"
V=$(grep -o 'Nd="[0-9.]*"' build.py | tail -1 | grep -o '[0-9.]*[0-9]')
EV=22.3.27; CACHE=${CACHE:-$HOME/.cache/cnc-edit}; mkdir -p "$CACHE"
EZ="$CACHE/electron-v$EV-win32-ia32.zip"
[ -s "$EZ" ] || curl -fsSL -o "$EZ" "https://github.com/electron/electron/releases/download/v$EV/electron-v$EV-win32-ia32.zip"
[ -d "$CACHE/node_modules/resedit" ] || (cd "$CACHE" && npm install --silent --no-audit --no-fund resedit@1.7.2 >/dev/null)
command -v makensis >/dev/null || { apt-get install -y nsis >/dev/null 2>&1 || true; }
B=$(mktemp -d); A="$B/CNC Edit"; trap 'rm -rf "$B"' EXIT
mkdir -p "$A" && unzip -q "$EZ" -d "$A"
rm -f "$A/resources/default_app.asar"
mv "$A/electron.exe" "$A/CNC Edit.exe"
find "$A/locales" -name '*.pak' ! -name 'cs.pak' ! -name 'en-US.pak' -delete
mkdir -p "$A/resources/app"
cp win/main.js win/icon.png "$A/resources/app/"
cp "$HTML" "$A/resources/app/index.html"
sed "s/\"version\": \"0.0.0\"/\"version\": \"$V\"/" win/package.json > "$A/resources/app/package.json"
NODE_PATH="$CACHE/node_modules" node win/setexe.js "$A/CNC Edit.exe" win/icon.ico "$V"
cat > "$B/cti.txt" <<TXT
CNC Edit $V – NC editor a backplot (Heidenhain Klartext, ISO/Sinumerik)
https://jerzik.cz/cnc/nc-editor/

Spuštění bez instalace: CNC Edit.exe
Windows 7 SP1 až Windows 11 (32 i 64 bit).
Přenos RS-232 (záložka Přenos) funguje přes USB–RS232 převodník s nainstalovaným ovladačem.
Nastavení se ukládá do profilu uživatele (%APPDATA%\cnc-edit).
TXT
# UTF-8 s BOM a CR LF, aby se čeština zobrazila i v Poznámkovém bloku na Windows 7
printf '\xef\xbb\xbf' > "$A/Cti me.txt"; sed 's/$/\r/' "$B/cti.txt" >> "$A/Cti me.txt"; rm "$B/cti.txt"
rm -f "$OUT"/CNC-Edit-*-win-*.zip "$OUT"/CNC-Edit-*-win-setup.exe
(cd "$B" && zip -qr9 "$OUT/CNC-Edit-$V-win-portable.zip" "CNC Edit")
if command -v makensis >/dev/null; then
  makensis -V2 -DVERSION="$V" -DSRCDIR="$A" -DOUTFILE="$OUT/CNC-Edit-$V-win-setup.exe" win/installer.nsi
else echo "VAROVANI: makensis neni k dispozici, instalator nevytvoren"; fi
printf '{"version":"%s","portable":"CNC-Edit-%s-win-portable.zip","setup":"CNC-Edit-%s-win-setup.exe"}\n' "$V" "$V" "$V" > "$OUT/latest.json"
ls -l "$OUT"
