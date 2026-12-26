const v = document.querySelector('video');
v.srcObject = window.opener?.cabinaStream || null;
v.play().catch(() => {});
document.addEventListener('dblclick', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });
