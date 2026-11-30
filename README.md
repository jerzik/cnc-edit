# CNC Edit

NC editor a backplot pro Heidenhain Klartext (dříve KlarView), vzhledem a ovládáním podobný CIMCO Edit.
Běží na https://jerzik.cz/cnc/nc-editor/ (server haos, Apache, `Alias /cnc/ -> /var/www/cnc/`).

## Obsah
- `cnc/nc-editor/index.html` – hotová aplikace v jednom souboru (three.js r128 je vložený).
- `cnc/index.html` – rozcestník /cnc/ s kartou CNC Edit.
- `src/` – zdroje: `klarview-1.0.0.html` (původní sestavení), `kvsolid.js` (Solid – úběr materiálu),
  `cncedit.js` (titulkový pruh, okno backplotu, hodiny), `build.py`, `deploy.sh`.

## Nasazení na serveru
```
git clone https://github.com/jerzik/cnc-edit /root/cnc-edit   # poprvé
cd /root/cnc-edit && git pull && src/deploy.sh                # další verze
```
`deploy.sh` sestaví aplikaci (three.js stáhne z npm), zazálohuje původní `index.html` a nainstaluje novou verzi.
