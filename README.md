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

## Funkce 1.3
- Přenos: předvolby strojů s ověřenými hodnotami z TNC Link
  - iTNC 530 / TNC 4xx – text EXT/ME, 9600 7E2: čeká na DC1, XON/XOFF, ETX na konci, CR LF; příjem s DC1 výzvou, konec ETX nebo 10 s nečinnosti.
  - TNC 426/430 / iTNC 530 – LSV-2, 115200 8N1, BCC XOR data + ETX (jako TNCremo): správce souborů TNC (výpis, otevřít, odeslat, smazat).
  - Vlastní nastavení, protokol komunikace v okně přenosu.
- Převod ISO (Fanuc) / Sinumerik → Heidenhain Klartext: G0–G3 (I/J, R, CR=, šroubovice → CP), G41/G42/G40, G90/G91, AC/IC,
  ,R ,C / RND= CHR=, T/M6 → TOOL CALL, G81/G82/G83 → CYCL DEF 200, G4 → cyklus 9, BLK FORM z rozsahu drah; nepřevedené bloky jako komentář + seznam ke kontrole.

## Funkce 1.3.1
- Varování (vpravo dole / panel Informace) mají návrhy oprav: oprava jedním klikem, „Opravit vše doporučené“, Ctrl+. na řádku.
  Např. CR s malým poloměrem → zvětšit R nebo nahradit přímkou, nestejný poloměr C → převést na CR nebo posunout koncový bod,
  neznámý blok → zakomentovat/smazat, chybějící LBL → doplnit podprogram. Omezení náhledu se označí jako „není co opravovat“.

## Windows (7 SP1 až 11)
`src/build-win.sh <index.html> <výstup>` sestaví z webové verze aplikaci (Electron 22.3.27 ia32 – poslední s podporou Win 7):
přenosný ZIP a instalátor NSIS (bez práv správce). RS-232 přes Web Serial s výběrem portu. `deploy.sh` ji staví při každém
nasazení do `/cnc/nc-editor/download/`, takže web i Windows mají vždy stejnou verzi.

## Funkce 1.4
- Náhled G-code pro 3D tiskárny (PrusaSlicer, Cura, Orca/Bambu, Simplify3D, Marlin/Klipper) – `print3d.js`:
  soubor s extruzí E se pozná sám, zobrazí se celý model po vrstvách (objem nebo čáry), barvy podle typu čáry / vrstvy /
  rychlosti / šířky, skrývání typů, posuvník vrstvy a průběhu vrstvy, přejezdy, podložka, filament, čas, rozměr,
  klik na dráhu = řádek v kódu, kurzor v kódu = poloha trysky. Tlačítko „Jako CNC“ vrátí frézovací backplot.

## Funkce 1.5
- Náhled G-code pro GRBL laser (LaserGRBL, LightBurn, Inkscape, ručně psané programy) – `laser.js`:
  soubor s M3/M4 + S a bez osy Z se pozná sám a zobrazí se ve 2D pohledu shora (osy X a Y).
  - G0 = přejezd (čárkovaně), G1/G2/G3 = pálení, pokud je laser zapnutý (M3/M4) a S > 0; M5 / M2 / M30 laser vypne.
  - Výkon S / S max (výchozí 1000 = GRBL `$30`), tedy S100–S1000 = 10–100 %; barvy podle výkonu, „pálení na dřevo“ (sytost podle výkonu) nebo jednobarevně, skrývání jednotlivých výkonů v legendě.
  - G92 nastaví aktuální polohu (výchozí bod), G90/G91, G20/G21 (palce), G17, G91.1/G90.1, oblouky I/J i R, znaménka `X+15.698`, modální G/S/F, komentáře `( )` i `;`.
  - Šířka paprsku v měřítku, průběh / simulace (mezerník, šipky), zoom kolečkem / dvěma prsty, posun tažením, klik na dráhu = řádek v kódu, kurzor v kódu = poloha hlavy.
  - Rozměr, délka pálení a přejezdů, odhad času (G0 rychlostí `$110`), upozornění (neznámé G/M, oblouk mimo kružnici, pálení bez F).
  - V panelu Informace se místo varování Heidenhainu ukáže souhrn laseru; „Opravit vše“ se na G-code nepoužije. Tlačítko „Jako CNC“ vrátí frézovací backplot.

## Funkce 1.6
- Náhled programu pro soustruh (2 osy X/Z) – `lathe.js`:
  soubor bez osy Y s G96/G95 (nebo s hlavičkou postprocesoru `<!$~…~$>`, G20 X Z B, G18, DIAMON) se pozná sám a zobrazí se jako řez dílem
  (Z vodorovně, X nahoru, osa rotace čerchovaně, volitelně i dolní polovina).
  - Dialekt MT/H4110 (`.GPP`): hlavička `<!$~…~$>` a `%11.nc` se přeskočí, komentáře v `[ ]`, `G20 X80 Z118 B10 J1` = polotovar,
    komentář `[ Pol.: povrch X: 80 horni Z: 2 ]` / `[ otvor X: 0 dolni Z: -108 ]` = přesný rozměr polotovaru, `G14 Q0` = výměnné místo, `M06 M15`.
  - X = průměr (přepínatelné), G0/G1/G2/G3 v rovině XZ (R i I/K), U/W přírůstkově, G90/G91, G96/G97, G95/G94, T01/T0101.
  - Rádius špičky z komentáře nástroje (`[T1 HRUBOVACI R0.8, R0.8 ]`); úběr materiálu tvarem nože (špička R + destička), souřadnice jako teoretický hrot.
  - Simulace (mezerník, šipky), klik na dráhu = řádek, kurzor v kódu = poloha nože, skrývání nástrojů, délky, odhad času (G96 s omezením n max),
    tlačítko „3D díl“ = rotační model hotového dílu. „Jako CNC“ vrátí frézovací backplot.
