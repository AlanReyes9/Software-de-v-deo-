// Instalación de plugins nativos de OBS (.dll en Windows, .plugin o .pkg en Mac, .so en Linux).
// Los plugins se publican con distintas estructuras de carpetas: aquí se llevan todas a una sola.
import fs from 'node:fs';
import path from 'node:path';

const LIB = { win32: '.dll', linux: '.so' };
const SKIP = /\.(pdb|lib|exp|h|cmake)$/i;

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, base, out);
    else if (e.isFile()) out.push(path.relative(base, f).split(path.sep).join('/')); // los enlaces simbólicos se ignoran
  }
  return out;
}

export function checkLibrary(buf, platform = process.platform) {
  if (platform === 'win32') {
    const pe = buf.length > 64 && buf.toString('latin1', 0, 2) === 'MZ' ? buf.readUInt32LE(60) : 0;
    if (!pe || pe + 6 > buf.length || buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('El archivo no es un .dll válido');
    if (buf.readUInt16LE(pe + 4) !== 0x8664) throw new Error('Este plugin no es de 64 bits (x64) y no puede usarse');
  } else if (platform === 'linux' && buf.toString('latin1', 1, 4) !== 'ELF') throw new Error('El archivo no es una biblioteca válida');
  return buf.includes('obs_module_load');
}

// Decide a dónde va cada archivo. Devuelve los módulos y las copias [origen, destino relativo].
export function planFiles(files, isModule, platform = process.platform) {
  const ext = LIB[platform];
  const libs = files.filter((f) => !/(^|\/)(32bit|bin\/32bit)\//.test(f) && (platform === 'linux' ? /\.so(\.[\d.]+)?$/.test(f) : f.toLowerCase().endsWith(ext)));
  const mods = libs.filter((f) => (platform !== 'linux' || f.endsWith('.so')) && isModule(f));
  const copies = new Map(); const names = [];
  const name = (f) => path.posix.basename(f).slice(0, -ext.length);
  for (const m of mods) {
    const dir = path.posix.dirname(m); const pre = dir === '.' ? '' : `${dir}/`;
    names.push(name(m));
    // Todo lo que acompaña al módulo en su carpeta (otras bibliotecas) viaja con él.
    const loose = !/(^|\/)(obs-plugins|bin)\/64bit$/.test(dir);
    for (const f of files) if (f.startsWith(pre) && !SKIP.test(f) && (!loose || libs.includes(f))) copies.set(f, `bin/${f.slice(pre.length)}`);
    const root = loose ? pre : pre.replace(/(obs-plugins|bin)\/64bit\/$/, '');
    for (const f of files) {
      const shared = `${root}data/obs-plugins/`;
      if (f.startsWith(shared)) copies.set(f, `data/${f.slice(shared.length)}`);
      else if (f.startsWith(`${root}data/`)) copies.set(f, `data/${name(m)}/${f.slice(root.length + 5)}`);
    }
  }
  return { names, copies: [...copies] };
}

export class PluginStore {
  constructor(dir, extract) { this.dir = dir; this.extract = extract; }
  get manifest() { return path.join(this.dir, 'plugins.json'); }
  list() { try { return JSON.parse(fs.readFileSync(this.manifest, 'utf8')); } catch { return []; } }
  save(l) { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.manifest, JSON.stringify(l, null, 2)); }
  get env() {
    const mac = process.platform === 'darwin';
    if (process.platform === 'win32') return {}; // ver deploy()
    return { OBS_PLUGINS_PATH: mac ? this.dir : path.join(this.dir, 'bin'), OBS_PLUGINS_DATA_PATH: mac ? this.dir : path.join(this.dir, 'data') };
  }

  // Muchos plugins de Windows buscan sus archivos en la ruta fija de OBS (../../obs-plugins/64bit):
  // se enlazan dentro del motor, en su sitio habitual, sin pisar nunca un archivo propio de OBS.
  deploy(app) {
    const mark = path.join(app, 'cabina-plugins.json');
    let old = []; try { old = JSON.parse(fs.readFileSync(mark, 'utf8')); } catch { /* primera vez */ }
    for (const f of old) fs.rmSync(path.join(app, f), { force: true });
    const files = [];
    for (const [from, to] of [['bin', 'obs-plugins/64bit'], ['data', 'data/obs-plugins']]) {
      const src = path.join(this.dir, from);
      for (const f of fs.existsSync(src) ? walk(src) : []) {
        const dest = path.join(app, to, f);
        if (fs.existsSync(dest)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        try { fs.linkSync(path.join(src, f), dest); } catch { fs.copyFileSync(path.join(src, f), dest); }
        files.push(`${to}/${f}`);
      }
    }
    fs.writeFileSync(mark, JSON.stringify(files));
  }

  async install(file) {
    const ext = path.extname(file).toLowerCase();
    const mac = process.platform === 'darwin';
    if (mac && ext === '.dll') throw new Error('Los .dll son de Windows y no funcionan en Mac. Descarga la versión para macOS del plugin (.pkg, .zip o .plugin).');
    if (ext === '.exe' || ext === '.msi') throw new Error('Es un instalador, no un plugin suelto. Descarga la versión .zip, o instálalo en tu OBS y usa «Importar de mi OBS».');
    if (ext === '.plugin') return this.add([file]);
    if (ext === LIB[process.platform]) return this.single(file);
    if (ext !== '.zip' && !(mac && ext === '.pkg')) throw new Error(mac ? 'Elige un archivo .plugin, .pkg o .zip' : 'Elige un archivo .dll o .zip');
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(this.dir, 'tmp-'));
    try {
      const out = path.join(tmp, 'x');
      await this.extract(file, out);
      return mac ? this.add(this.bundles(out)) : this.folder(out);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }

  // Un .dll suelto: se buscan sus datos en las carpetas donde suelen estar respecto a él.
  single(file) {
    const root = path.resolve(path.dirname(file), '..', '..'); const base = path.basename(file); const mod = base.slice(0, -path.extname(base).length);
    if (!checkLibrary(fs.readFileSync(file))) throw new Error('Este .dll no es un plugin de OBS. Si es una biblioteca que lo acompaña, elige el .zip completo.');
    const data = [path.join(root, 'data', 'obs-plugins', mod), ...(/[\\/]bin[\\/]64bit$/.test(path.dirname(file)) ? [path.join(root, 'data')] : []), path.join(path.dirname(file), 'data')].find((d) => fs.existsSync(d));
    const extra = path.join(path.dirname(file), mod); // algunos traen sus bibliotecas en una subcarpeta con su nombre
    const copies = [[file, `bin/${base}`], ...(fs.existsSync(extra) ? walk(extra).filter((f) => !SKIP.test(f)).map((f) => [path.join(extra, f), `bin/${mod}/${f}`]) : []), ...(data ? walk(data).map((f) => [path.join(data, f), `data/${mod}/${f}`]) : [])];
    this.commit([mod], copies);
    return { names: [mod], warning: data ? '' : 'Se instaló solo el .dll. Si le faltan textos o efectos, instala el .zip completo del plugin.' };
  }

  folder(dir, only) {
    const isModule = (f) => { try { return checkLibrary(fs.readFileSync(path.join(dir, f))); } catch (e) { this.reason = e.message; return false; } };
    this.reason = '';
    const files = walk(dir).filter((f) => !only || only(f));
    const { names, copies } = planFiles(files, isModule);
    if (!names.length) throw new Error(this.reason || 'El archivo no contiene ningún plugin de OBS para este sistema');
    this.commit(names, copies.map(([f, to]) => [path.join(dir, f), to]));
    return { names };
  }

  commit(names, copies) {
    names.forEach((n) => this.remove(n));
    const files = [];
    for (const [from, to] of copies) {
      const dest = path.join(this.dir, to);
      if (!dest.startsWith(this.dir + path.sep)) throw new Error('Ruta no válida en el plugin');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(from, dest);
      files.push(to);
    }
    this.save([...this.list(), ...names.map((name) => ({ name, files }))]);
  }

  bundles(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) { if (e.name.endsWith('.plugin')) out.push(path.join(dir, e.name)); else this.bundles(path.join(dir, e.name), out); }
    return out;
  }
  add(bundles) {
    const names = [];
    for (const b of bundles) {
      const name = path.basename(b, '.plugin');
      if (!fs.existsSync(path.join(b, 'Contents', 'MacOS'))) continue;
      this.remove(name);
      fs.cpSync(b, path.join(this.dir, `${name}.plugin`), { recursive: true, verbatimSymlinks: true });
      this.save([...this.list(), { name, files: [`${name}.plugin`] }]);
      names.push(name);
    }
    if (!names.length) throw new Error('El archivo no contiene ningún plugin de OBS para macOS');
    return { names };
  }

  remove(name) {
    const all = this.list(); const p = all.find((x) => x.name === name);
    if (!p) return;
    const rest = all.filter((x) => x !== p); const used = new Set(rest.flatMap((x) => x.files));
    for (const f of p.files) if (!used.has(f)) fs.rmSync(path.join(this.dir, f), { recursive: true, force: true });
    this.save(rest);
  }

  // Copia los plugins añadidos por el usuario en su OBS; los que ya trae OBS se omiten.
  importFrom(dirs, bundled) {
    const names = [];
    for (const d of dirs) {
      if (!fs.existsSync(d)) continue;
      if (process.platform === 'darwin') { const l = this.bundles(d); if (l.length) names.push(...this.add(l).names); continue; }
      const files = walk(d).filter((f) => /(^|\/)(obs-plugins\/64bit|bin\/64bit|data)\//.test(f));
      for (const m of files.filter((f) => /(^|\/)(obs-plugins|bin)\/64bit\/[^/]+$/.test(f) && f.toLowerCase().endsWith(LIB[process.platform]))) {
        const mod = path.posix.basename(m).slice(0, -LIB[process.platform].length);
        if (bundled.has(mod.toLowerCase()) || names.includes(mod)) continue;
        try { this.single(path.join(d, m)); names.push(mod); } catch {
          // Bibliotecas que acompañan a algún plugin: se copian sin registrarlas como plugin.
          const to = path.join(this.dir, 'bin', path.posix.basename(m));
          fs.mkdirSync(path.dirname(to), { recursive: true }); if (!fs.existsSync(to)) fs.copyFileSync(path.join(d, m), to);
        }
      }
    }
    return { names };
  }
}
