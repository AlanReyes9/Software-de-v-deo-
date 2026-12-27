// Mira la cámara como lo haría una web en Chrome.
const { app, BrowserWindow, session } = require('electron');
setTimeout(() => app.exit(1), 24000);
app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(true)); session.defaultSession.setPermissionCheckHandler(() => true);
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } }); await w.loadFile(__filename.replace('vcam-ver.cjs', 'vcam.html'));
  const { systemPreferences } = require('electron'); console.log('permiso', systemPreferences.getMediaAccessStatus?.('camera'));
  for (const ask of [{}, { width: 1280, height: 720 }, { width: 720, height: 1280 }]) console.log(JSON.stringify(ask), await w.webContents.executeJavaScript(`(async()=>{ await navigator.mediaDevices.getUserMedia({video:true}).then(s=>s.getTracks().forEach(t=>t.stop())).catch(()=>{});
    const l=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'); const d=l.find(x=>/OBS/.test(x.label)); if(!d) return 'sin cámara: '+l.map(x=>x.label);
    const s=await navigator.mediaDevices.getUserMedia({video:{deviceId:{exact:d.deviceId},...${JSON.stringify(ask)}}}); const v=document.createElement('video'); v.muted=true; v.srcObject=s; await v.play(); await new Promise(r=>setTimeout(r,2500));
    const c=document.createElement('canvas'); c.width=v.videoWidth;c.height=v.videoHeight; const k=c.getContext('2d'); k.drawImage(v,0,0); const p=(x,y)=>[...k.getImageData(x*c.width,y*c.height,1,1).data].slice(0,3).join(',');
    const r=c.width+'x'+c.height+' '+[[.25,.25],[.75,.25],[.25,.75],[.75,.75],[.02,.5],[.5,.02]].map(q=>p(...q)).join(' | '); s.getTracks().forEach(t=>t.stop()); return r; })()`, true).catch((e) => e.message));
  app.exit(0);
});
