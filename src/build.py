#!/usr/bin/env python3
"""Sestaví CNC Edit: vezme sestavený KlarView index.html, přejmenuje ho na CNC Edit,
přidá vzhled ve stylu CIMCO (titulkový pruh, ribbon, okno backplotu) a modul Solid (úběr materiálu).
Použití: build.py <vstup index.html> <three.min.js> <OrbitControls.js> <kvsolid.js> <cncedit.js> <výstup>"""
import sys
src, three, orbit, mod, ce, out = sys.argv[1:7]
s = open(src, encoding='utf-8').read()
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, ('nenalezeno', a[:80], s.count(a))
    s = s.replace(a, b)
CSS = """
/* ================================================================ model 3D (simulace materiálu) */
#kvs-wrap { position: absolute; inset: 0; background: linear-gradient(var(--vw-bg1), var(--vw-bg2)); }
#kvs-wrap[hidden] { display: none; }
.rbtns button.kvs-on { background: var(--toggle-on); border-color: var(--toggle-on-bd); }
#kvs-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
#kvs-info { position: absolute; left: 8px; bottom: 8px; max-width: calc(100% - 16px); padding: 4px 6px 4px 10px; border-radius: 6px; background: var(--overlay); color: var(--overlay-fg); font-size: 12px; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
#kvs-info .bad { color: #b42318; font-weight: 600; }
:root[data-theme="dark"] #kvs-info .bad { color: #ff8a80; }
#kvs-info button { margin-left: 4px; height: 24px; padding: 0 8px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel2); color: var(--fg); cursor: pointer; font-size: 12px; }
.kvs-trow { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 8px; align-items: end; padding: 6px 0; border-bottom: 1px solid var(--line); }
.kvs-tid { display: flex; flex-direction: column; font-weight: 700; color: var(--fg); }
.kvs-tid i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; vertical-align: baseline; }
.kvs-tid small { font-weight: 400; color: var(--muted); font-size: 11.5px; }
#kvs-tool-rows { max-height: 50dvh; overflow: auto; }
@media (max-width: 760px) { .kvs-trow { grid-template-columns: 1fr 1fr; } .kvs-tid { grid-column: 1 / -1; } }
"""
rep('</style>\n</head>', CSS + '</style>\n</head>')
ICON_CUBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3 3.5 7.5v9L12 21l8.5-4.5v-9z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/><path d="M8 9.8v3.4l4 2.1 4-2.1V9.8" stroke-dasharray="2 1.6"/></svg>'
ICON_TOOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="9" y="2.5" width="6" height="7" rx="1"/><path d="M9.5 9.5h5v8l-2.5 4-2.5-4z"/><path d="M9.5 12.5l5 2M9.5 15.5l5 2"/></svg>'
ICON_PAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.6-1.8-.3-1.3.5-2.2 1.8-2.2H18a3 3 0 0 0 3-3c0-5-4-11-9-11z"/><circle cx="7.5" cy="11" r="1.3" fill="currentColor"/><circle cx="10" cy="7" r="1.3" fill="currentColor"/><circle cx="15" cy="7.5" r="1.3" fill="currentColor"/></svg>'
GROUP = ('<div class="rgroup"><div class="rbtns">'
  f'<button type="button" id="kvs-toggle" title="3D model s úběrem materiálu (polotovar BLK FORM, průměry nástrojů)">{ICON_CUBE}Solid model</button>'
  f'<button type="button" id="kvs-tint" title="Obarvit obrobené plochy podle nástroje (jinak šedý materiál)">{ICON_PAL}Barvy nástrojů</button>'
  f'<button type="button" id="kvs-tools" title="Průměry a rádiusy nástrojů pro simulaci">{ICON_TOOL}Nástroje Ø</button>'
  '<label class="rsel" title="Rozlišení modelu"><select id="kvs-res" aria-label="Rozlišení modelu"><option value="40000">hrubé</option><option value="110000">normální</option><option value="260000">jemné</option></select><span>Rozlišení</span></label>'
  '</div><div class="rcap">Solid</div></div>\n      ')
anchor = '<div class="rgroup"><div class="rbtns">\n        <button data-cmd="toolPrev" data-icon="toolPrev" title="Předchozí nástroj">'
rep(anchor, GROUP + anchor)
rep('<canvas id="view"></canvas>', '<canvas id="view"></canvas>\n      <div id="kvs-wrap" hidden><canvas id="kvs-canvas"></canvas><div id="kvs-info"></div></div>')
DLG = """<dialog id="dlg-kvs-tools" class="dlg">
  <form method="dialog">
    <h2>Nástroje pro simulaci materiálu</h2>
    <p class="muted">Průměr a rádius břitu se načtou z <code>;TOOL/MILL,D,R,L,0</code>, z <code>TOOL DEF</code> nebo z komentáře u TOOL CALL (např. „FREZA D10“). Tady je můžeš přepsat, uloží se v prohlížeči.</p>
    <div id="kvs-tool-rows"></div>
    <div class="dlg-foot"><span id="kvs-tool-sum" class="muted"></span><button type="button" id="kvs-tool-apply" class="primary">Použít</button><button value="cancel">Zavřít</button></div>
  </form>
</dialog>

<footer id="status">"""
rep('<footer id="status">', DLG)
# zpřístupnit výsledek parseru
rep('function zd(n){', 'function zd(n){window.__kvLast=n;try{window.dispatchEvent(new CustomEvent("kv:parsed",{detail:n}))}catch(e){}')
rep('Nd="1.0.0"', 'Nd="1.1.0"')
# ---------------------------------------------------------------- CNC Edit
rep('<title>KlarView</title>', '<title>CNC Edit</title>')
rep('<a class="brand" id="brand" title="KlarView"><span class="logo"></span>KlarView <small id="ver"></small></a>',
    '<a class="brand" id="brand" title="CNC Edit"><span class="logo"></span>CNC Edit <small id="ver"></small></a>')
ICON_WIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 8h18M12 8v12"/><path d="M14.5 17l2-4 1.5 2 1-1.5" /></svg>'
ICON_ANIM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3 3.5 7.5v9L12 21l8.5-4.5v-9z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/><path d="M10 13.5v4l3.5-2z" fill="currentColor"/></svg>'
PLOTWIN = ('<div class="rgroup"><div class="rbtns">'
  f'<button type="button" id="ce-plotwin" title="Zobrazit / skrýt okno backplotu">{ICON_WIN}Okno backplotu</button>'
  f'<button type="button" id="ce-solidanim" title="Solid animace – úběr materiálu">{ICON_ANIM}Solid animace</button>'
  '</div><div class="rcap">Okno</div></div>\n      ')
anc = '<div class="rgroup"><div class="rbtns">\n        <button data-cmd="view-iso"'
rep(anc, PLOTWIN + anc)
QA = lambda c, t, d: f'<button type="button" class="ce-qa" data-qa="{c}" title="{t}"><svg viewBox="0 0 24 24">{d}</svg></button>'
TITLE = ('<div id="ce-title"><span class="ce-logo" aria-hidden="true"></span>'
  + QA('new', 'Nový program', '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>')
  + QA('open', 'Otevřít (Ctrl+O)', '<path d="M3 7h6l2 2h10v10H3z"/>')
  + QA('save', 'Uložit (Ctrl+S)', '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>')
  + QA('undo', 'Zpět (Ctrl+Z)', '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>')
  + QA('redo', 'Znovu (Ctrl+Y)', '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>')
  + '<span id="ce-title-text">CNC Edit</span></div>\n')
rep('<header id="ribbon">', TITLE + '<header id="ribbon">')
CE_CSS = """
/* ================================================================ CNC Edit – vzhled ve stylu CIMCO */
:root, :root[data-theme="light"] { --ribbon: #ffffff; --tabbar: #ffffff; --tab-on: #ffffff; --file-tab: #2b6cc4; --hover: #e1effa; --press: #c4e0f7; --toggle-on: #cde6f7; --toggle-on-bd: #7eb4ea; --status-bg: #2b6cc4; --ce-title: #ffffff; --ce-title-fg: #333; }
:root[data-theme="dark"] { --ce-title: #10151e; --ce-title-fg: #c5ceda; }
#ce-title { flex: none; display: flex; align-items: center; gap: 1px; height: 28px; padding: 0 6px; background: var(--ce-title); color: var(--ce-title-fg); position: relative; font-size: 12px; }
#ce-title .ce-logo { width: 18px; height: 18px; margin-right: 6px; border-radius: 3px; background: linear-gradient(135deg, #d62828 0 50%, #2b6cc4 50%); box-shadow: inset 0 0 0 1px rgba(0,0,0,.15); }
#ce-title .ce-qa { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 22px; border: 1px solid transparent; background: none; border-radius: 2px; cursor: pointer; color: inherit; padding: 0; }
#ce-title .ce-qa svg { width: 16px; height: 16px; }
#ce-title .ce-qa:hover { background: var(--hover); border-color: var(--toggle-on-bd); }
#ce-title-text { position: absolute; left: 50%; transform: translateX(-50%); max-width: calc(100% - 300px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
#tabs { border-bottom: 1px solid var(--line); padding: 0 4px; gap: 0; }
.tab { margin-top: 0; padding: 5px 13px 4px; border-radius: 0; font-size: 12.5px; }
.tab:hover { background: none; color: var(--accent); }
.tab.on { font-weight: 400; color: var(--accent); background: var(--tab-on); }
.tab.file { margin: 0 4px 0 0; border-radius: 0; padding: 5px 16px 4px; font-weight: 400; }
.tab.file:hover { color: #fff; filter: brightness(1.1); }
.rpanel { min-height: 82px; padding: 3px 2px 1px; }
.rgroup { padding: 0 5px; }
.rcap { font-size: 11px; padding: 1px 0 2px; }
.rbtns button, .rsel { border-radius: 0; min-width: 48px; padding: 3px 5px; font-size: 11.5px; }
.rbtns button:hover { border-color: var(--toggle-on-bd); }
.rbtns button svg { width: 30px; height: 30px; }
#doctab { background: var(--panel); padding: 2px 4px 0; }
.doc { border-radius: 0; background: var(--file-tab); color: #fff; border-color: var(--file-tab); padding: 2px 10px; }
.doc-ico { background: #fff; color: var(--file-tab); }
#ce-clock { margin-left: 8px; font-variant-numeric: tabular-nums; }
body.ce-noplot #viewPane, body.ce-noplot #divider { display: none; }
body.ce-noplot #editorPane { flex: 1 1 auto; }
@media (max-width: 760px) { #ce-title .ce-qa:nth-of-type(n+4), #ce-clock { display: none; } #ce-title-text { max-width: calc(100% - 170px); } }
"""
rep('</style>\n</head>', CE_CSS + '</style>\n</head>')
t = open(three, encoding='utf-8').read(); o = open(orbit, encoding='utf-8').read(); m = open(mod, encoding='utf-8').read(); c = open(ce, encoding='utf-8').read()
for x in (t, o, m, c): assert '</script' not in x
rep('</body>', f'<script>/* three.js r128, MIT licence (c) 2010-2021 three.js authors */\n{t}</script>\n<script>{o}</script>\n<script>{m}</script>\n<script>{c}</script>\n</body>')
open(out, 'w', encoding='utf-8').write(s)
print('OK', len(s))
