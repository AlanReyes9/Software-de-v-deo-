// Interfaz window.obsstudio mínima que esperan muchos overlays hechos para OBS (solo lectura).
const { contextBridge, ipcRenderer } = require('electron');
const ask = (pick) => (cb) => { ipcRenderer.invoke('web:obs').then((s) => cb(pick(s))).catch(() => {}); };
contextBridge.exposeInMainWorld('obsstudio', {
  pluginVersion: '2.24.0',
  getControlLevel: (cb) => cb(1),
  getStatus: ask((s) => ({ recording: s.recording, streaming: s.streaming, recordingPaused: false, replaybuffer: s.buffer, virtualcam: false })),
  getCurrentScene: ask((s) => ({ name: s.scene, width: s.width, height: s.height })),
  getScenes: ask((s) => s.scenes)
});
