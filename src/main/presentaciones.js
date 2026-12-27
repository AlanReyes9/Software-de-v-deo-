// Convierte presentaciones a PDF con el programa que haya en el equipo: PowerPoint, Keynote o LibreOffice.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const SLIDE_EXT = ['pptx', 'ppt', 'ppsx', 'pps', 'pptm', 'odp', 'key', 'pdf'];
const LIMIT = 180000;
const extOf = (f) => path.extname(f).slice(1).toLowerCase();

const POWERSHELL = `$ErrorActionPreference = 'Stop'
$a = New-Object -ComObject PowerPoint.Application
$otras = $a.Presentations.Count
try { $p = $a.Presentations.Open($env:CABINA_ENTRADA, -1, 0, 0); try { $p.SaveAs($env:CABINA_SALIDA, 32) } finally { $p.Close() } }
finally { if ($otras -eq 0) { $a.Quit() }; [void][Runtime.InteropServices.Marshal]::ReleaseComObject($a) }`;
const mac = (app, body) => `on run argv
set entrada to POSIX file (item 1 of argv)
set salida to POSIX file (item 2 of argv)
set abierto to application "${app}" is running
with timeout of 170 seconds
tell application "${app}"
${body}
if not abierto then quit
end tell
end timeout
end run`;
const MAC_POWERPOINT = mac('Microsoft PowerPoint', `open entrada
set p to active presentation
save p in salida as save as PDF
close p saving no`);
const MAC_KEYNOTE = mac('Keynote', `set p to open entrada
export p to salida as PDF
close p saving no`);

const there = (list) => list.find((f) => f && fs.existsSync(f));
export function converters(env = process.env, platform = process.platform) {
  const out = [];
  if (platform === 'win32') {
    const ps = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    out.push({ name: 'PowerPoint', cmd: ps, args: () => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', POWERSHELL], key: false });
  }
  if (platform === 'darwin') {
    if (there(['/Applications/Microsoft PowerPoint.app'])) out.push({ name: 'PowerPoint', cmd: '/usr/bin/osascript', args: (i, o) => ['-e', MAC_POWERPOINT, i, o], key: false });
    if (there(['/Applications/Keynote.app'])) out.push({ name: 'Keynote', cmd: '/usr/bin/osascript', args: (i, o) => ['-e', MAC_KEYNOTE, i, o], key: true });
  }
  const office = there({ win32: [env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean).map((d) => path.join(d, 'LibreOffice', 'program', 'soffice.exe')), darwin: ['/Applications/LibreOffice.app/Contents/MacOS/soffice'] }[platform] || ['/usr/bin/soffice', '/usr/bin/libreoffice', '/usr/local/bin/soffice']);
  // Un perfil propio evita que LibreOffice se niegue a trabajar si el usuario ya lo tiene abierto.
  if (office) out.push({ name: 'LibreOffice', cmd: office, args: (i, o, dir) => ['--headless', '--norestore', `-env:UserInstallation=${pathToFileURL(path.join(dir, 'perfil')).href}`, '--convert-to', 'pdf', '--outdir', dir, i], key: true });
  return out;
}

const run = (c, input, output, dir) => new Promise((resolve) => {
  execFile(c.cmd, c.args(input, output, dir), { timeout: LIMIT, windowsHide: true, env: { ...process.env, CABINA_ENTRADA: input, CABINA_SALIDA: output } }, (e, out, err) => resolve(e ? `${err || e.message}` : ''));
});
export const EXPORT = 'Abre la presentación en tu programa, elige Exportar a PDF y añade aquí ese PDF.';
export function explain(name, log) {
  if (/-1743|not authori[sz]ed|no autorizad/i.test(log)) return `macOS no deja que Cabina use ${name}. Permítelo en Ajustes del Sistema → Privacidad y seguridad → Automatización.`;
  return '';
}

export class Slides {
  constructor(dir, list = converters) { this.dir = dir; this.list = list; this.jobs = new Map(); }
  // Devuelve el PDF listo para mostrar. El convertido se reutiliza mientras el original no cambie.
  open(file, again = false) {
    if (extOf(file) === 'pdf') { if (!fs.existsSync(file)) return Promise.reject(new Error('No se encuentra el archivo')); return Promise.resolve(file); }
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st) return Promise.reject(new Error('No se encuentra el archivo'));
    const id = crypto.createHash('sha256').update(`${file}|${st.mtimeMs}|${st.size}`).digest('hex').slice(0, 24); const pdf = path.join(this.dir, `${id}.pdf`);
    if (!again && !this.jobs.has(id) && fs.existsSync(pdf)) { fs.utimesSync(pdf, new Date(), new Date()); return Promise.resolve(pdf); }
    // De una en una: PowerPoint y LibreOffice no admiten dos conversiones a la vez.
    if (!this.jobs.has(id)) { const j = Promise.resolve(this.last).catch(() => {}).then(() => this.convert(file, id, pdf)).finally(() => this.jobs.delete(id)); this.jobs.set(id, j); this.last = j; }
    return this.jobs.get(id);
  }
  async convert(file, id, pdf) {
    const list = this.list().filter((c) => (extOf(file) === 'key' ? c.key : true));
    const work = path.join(this.dir, `trabajo-${id}`); let hint = ''; const logs = [];
    fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
    try {
      for (const c of list) {
        const out = path.join(work, `${path.basename(file, path.extname(file))}.pdf`);
        const log = await run(c, file, out, work);
        if (fs.existsSync(out) && fs.statSync(out).size) { fs.rmSync(pdf, { force: true }); fs.copyFileSync(out, pdf); this.trim(); return pdf; }
        logs.push(`${c.name}: ${log}`); hint ||= explain(c.name, log);
      }
    } finally { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    if (logs.length) console.error('presentación', logs.join('\n').slice(0, 2000));
    throw new Error(hint || (list.length ? `No se pudo convertir la presentación. ${EXPORT}` : `Para abrir este archivo hace falta PowerPoint, Keynote o LibreOffice en este equipo. ${EXPORT}`));
  }
  trim(keep = 20) {
    const all = fs.readdirSync(this.dir).filter((f) => f.endsWith('.pdf')).map((f) => path.join(this.dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const f of all.slice(keep)) fs.rmSync(f, { force: true });
  }
}
