# CNC Edit

NC editor a backplot pro Heidenhain Klartext (dříve KlarView), vzhledem a ovládáním podobný CIMCO Edit.
Běží na https://jerzik.cz/cnc/nc-editor/.

## Obsah
- `cnc/nc-editor/index.html` – hotová aplikace v jednom souboru (three.js r128 je vložený).
- `cnc/index.html` – rozcestník /cnc/ s kartou CNC Edit.
- `src/` – zdroje: `klarview-1.0.0.html` (původní sestavení), `kvsolid.js` (Solid – úběr materiálu),
  `cncedit.js` (titulkový pruh, okno backplotu, hodiny), `ncfunc.js` (NC funkce, makra, transformace,
  převod na ISO, porovnání souborů, přenos RS-232, rozšíření backplotu), `build.py`, `deploy.sh`.

## Nasazení na jerzik.cz
```
git clone https://github.com/jerzik/cnc-edit /root/cnc-edit   # poprvé
cd /root/cnc-edit && git pull && src/deploy.sh                # další verze
```
`deploy.sh` sestaví aplikaci (three.js stáhne z npm), zazálohuje původní `index.html` a nainstaluje novou verzi.

## Funkce 1.2 (podle příručky CIMCO Edit 6)
- Editor: schránka, tisk (Ctrl+P), vložit/připojit soubor, označit/smazat rozsah (Ctrl+M), Ctrl+J přejít.
- NC funkce: přeskočení bloků, prázdné řádky, komentáře, vložit/vymazat text, VELKÁ/malá (Ctrl+U),
  matematika, posuv %, otáčky %, natočení, zrcadlení, posunutí, převod Heidenhain → Sinumerik/ISO,
  kalkulačka, seznam nástrojů, makra s parametry (F2).
- Backplot: pohledy zleva/zezadu/zespodu, přiblížit/oddálit, celá obrazovka, měření vzdálenosti,
  rozsah drah, export DXF, další pohyb/řez/úroveň Z/nástroj, nastavení obrobku, nástroj skrýt/průhledný.
- Porovnání souborů (se souborem / s verzí při otevření), přenos RS-232 přes Web Serial (Chrome/Edge).
- Přehled zkratek: F1.
