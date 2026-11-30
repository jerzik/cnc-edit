// CNC Edit pro Windows (Electron 22 – poslední verze s podporou Windows 7)
'use strict';
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('path'), fs = require('fs');

if (!app.requestSingleInstanceLock()) { app.quit(); }
let win = null;
const fileArg = argv => argv.slice(app.isPackaged ? 1 : 2).find(a => a && !a.startsWith('-') && fs.existsSync(a) && fs.statSync(a).isFile());

function openFile(p) {
  if (!win || !p) return;
  let b64; try { b64 = fs.readFileSync(p).toString('base64'); } catch (e) { return; }
  const name = JSON.stringify(path.basename(p));
  win.webContents.executeJavaScript(`(function go(n){ if(window.__kvCmd&&window.__kvCmd._load){ const s=atob(${JSON.stringify(b64)}); const u=new Uint8Array(s.length); for(let i=0;i<s.length;i++) u[i]=s.charCodeAt(i); window.__kvCmd._load(u, ${name}); } else if(n<100) setTimeout(()=>go(n+1),100); })(0)`).catch(() => {});
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 800, minHeight: 500, show: false,
    title: 'CNC Edit', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#ffffff',
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  const ses = win.webContents.session;
  // Web Serial (RS-232 přenos): výběr portu místo okna prohlížeče
  ses.on('select-serial-port', (event, portList, webContents, callback) => {
    event.preventDefault();
    if (!portList.length) {
      dialog.showMessageBox(win, { type: 'warning', title: 'Sériový port', message: 'Nenalezen žádný sériový port.', detail: 'Připoj USB–RS232 převodník a zkontroluj, že je nainstalovaný jeho ovladač (Správce zařízení → Porty COM a LPT).' });
      return callback('');
    }
    if (portList.length === 1) return callback(portList[0].portId);
    const labels = portList.map(p => [p.portName, p.displayName].filter(Boolean).join(' – ') || p.portId);
    const r = dialog.showMessageBoxSync(win, { type: 'question', title: 'Sériový port', message: 'Vyber sériový port pro přenos:', buttons: labels.concat(['Zrušit']), cancelId: labels.length, noLink: true });
    callback(r < portList.length ? portList[r].portId : '');
  });
  ses.setPermissionCheckHandler((wc, permission) => permission === 'serial' || permission === 'clipboard-read' || permission === 'clipboard-sanitized-write');
  ses.setDevicePermissionHandler(details => details.deviceType === 'serial');
  // odkazy ven do výchozího prohlížeče
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && input.control && input.shift) win.webContents.toggleDevTools();
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  win.webContents.on('page-title-updated', (e, t) => {});
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('did-finish-load', () => openFile(fileArg(process.argv)));
  win.loadFile(path.join(__dirname, 'index.html'));
}
app.on('second-instance', (e, argv) => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); openFile(fileArg(argv)); } });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
