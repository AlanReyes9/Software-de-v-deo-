const { contextBridge, ipcRenderer } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

// El puerto de NDI se entrega tal cual a la página: por él viajan imagen y sonido.
ipcRenderer.on('ndi:port', (e) => window.postMessage('ndi-port', window.location.origin, e.ports));

contextBridge.exposeInMainWorld('cabina', {
  getSettings: call('settings:get'),
  saveSettings: call('settings:save'),
  chooseFolder: call('settings:folder'),
  encoders: call('encoders'),
  pickMedia: call('media:pick'),
  screens: call('screens:list'),
  chooseScreen: call('screens:choose'),
  startOutput: call('output:start'),
  stopOutput: call('output:stop'),
  sendChunk: (kind, buf) => ipcRenderer.send('output:chunk', kind, buf),
  onStatus: (fn) => ipcRenderer.on('output:status', (_e, s) => fn(s)),
  saveClip: call('clip:save'),
  listClips: call('clip:list'),
  exportClip: call('clip:export'),
  trashClip: call('clip:trash'),
  webOpen: call('web:open'),
  webClose: call('web:close'),
  webReload: call('web:reload'),
  webAudio: call('web:audio'),
  webPick: call('web:pick'),
  onWebFrame: (fn) => ipcRenderer.on('web:frame', (_e, ...a) => fn(...a)),
  onWebState: (fn) => ipcRenderer.on('web:state', (_e, ...a) => fn(...a)),
  ndiStart: call('ndi:start'),
  ptz: call('ptz'),
  sendState: (s) => ipcRenderer.send('control:state', s),
  onCommand: (fn) => ipcRenderer.on('control:command', (_e, c) => fn(c)),
  onNotice: (fn) => ipcRenderer.on('notice', (_e, m) => fn(m)),
  savePhoto: call('photo:save'),
  showFile: call('file:show'),
  saveSession: call('session:save'),
  openSession: call('session:open'),
  autosave: call('session:autosave'),
  lastSession: call('session:last'),
  stats: call('stats')
});
