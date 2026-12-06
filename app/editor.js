import * as THREE from './vendor/three.module.min.js';
import { createLab } from './runtime.js';
import { templates, templateNames } from './templates.js';

const TAURI = window.__TAURI__;
const $ = s => document.querySelector(s);
const wasmBytes = await (await fetch('engine.wasm')).arrayBuffer();

let scene = templates.pendulum();
let selected = null;
let tool = null, pending = [];
let lab;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200); }
const uid = p => p + Math.random().toString(36).slice(2, 6);

// ---------- templates ----------
for (const [k, n] of Object.entries(templateNames)) $('#tpl').append(new Option(n, k));
$('#tpl').onchange = e => { if (e.target.value) { scene = templates[e.target.value](); load(); } e.target.value = ''; };
$('#new').onclick = () => {
  scene = { title: 'Новая лаборатория', mode: '2d', description: '', settings: templates.pendulum().settings, params: [], objects: [], graph: { quantity: 'energy' } };
  scene.settings.gravity = 9.81; load();
};

// ---------- mode ----------
document.querySelectorAll('#mode button').forEach(b => b.onclick = () => { scene.mode = b.dataset.m; refresh(); });

// ---------- palette ----------
document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
  tool = tool === b.dataset.add ? null : b.dataset.add; pending = [];
  document.querySelectorAll('[data-add]').forEach(x => x.classList.toggle('on', x.dataset.add === tool));
  if (tool === 'ball' || tool === 'anchor') {
    const o = { id: uid(tool[0]), type: tool, pos: [Math.random() * 2 - 1, 2, scene.mode === '3d' ? Math.random() - 0.5 : 0] };
    if (tool === 'ball') Object.assign(o, { radius: 0.12, mass: 1, vel: [0, 0, 0] });
    scene.objects.push(o); tool = null;
    document.querySelectorAll('[data-add]').forEach(x => x.classList.remove('on'));
    select(o); refresh();
  } else $('#hint').textContent = 'Кликните по первому телу…';
});

function onSelect(o) {
  if (tool === 'spring' || tool === 'rod') {
    if (o && (o.type === 'ball' || o.type === 'anchor')) {
      pending.push(o.id);
      $('#hint').textContent = pending.length === 1 ? 'Теперь второе тело…' : '';
      if (pending.length === 2) {
        const c = tool === 'spring'
          ? { id: uid('s'), type: 'spring', a: pending[0], b: pending[1], k: 40, rest: 'auto', damp: 0 }
          : { id: uid('r'), type: 'rod', a: pending[0], b: pending[1], length: 'auto' };
        scene.objects.push(c); tool = null; pending = [];
        document.querySelectorAll('[data-add]').forEach(x => x.classList.remove('on'));
        select(c); refresh();
      }
    }
    return;
  }
  select(o, false);
}

// ---------- properties panel ----------
const field = (label, val, set, type = 'text') => {
  const l = document.createElement('label'); l.textContent = label;
  const i = document.createElement('input'); i.type = type; i.value = val ?? '';
  i.onchange = () => { set(i.value); refresh(); };
  l.append(i); return l;
};
const num = x => (typeof x === 'string' && (x.startsWith('$') || x === 'auto')) ? x : +x;

function select(o, redraw = true) {
  selected = o;
  const host = $('#props'); host.innerHTML = '';
  if (!o) { host.innerHTML = '<p class="hint">Ничего не выбрано</p>'; if (redraw) lab?.setSelected(null); return; }
  host.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: `${o.type} · ${o.id}  (значение $ключ = ползунок)` }));
  if (o.pos) ['x', 'y', 'z'].forEach((a, k) => host.append(field(`Позиция ${a}, м`, o.pos[k], v => o.pos[k] = num(v))));
  if (o.type === 'ball') {
    ['x', 'y', 'z'].forEach((a, k) => host.append(field(`Скорость v${a}, м/с`, (o.vel || [0, 0, 0])[k], v => { o.vel = o.vel || [0, 0, 0]; o.vel[k] = num(v); })));
    host.append(field('Масса, кг', o.mass, v => o.mass = num(v)));
    host.append(field('Радиус, м', o.radius, v => o.radius = num(v)));
    host.append(field('Заряд', o.charge ?? 0, v => o.charge = num(v)));
    host.append(field('Цвет', o.color || '#4dabf7', v => o.color = v, 'color'));
    host.append(field('Подпись', o.label || '', v => o.label = v));
  }
  if (o.type === 'spring') {
    host.append(field('Жёсткость k, Н/м', o.k, v => o.k = num(v)));
    host.append(field('Длина покоя (auto)', o.rest, v => o.rest = num(v)));
    host.append(field('Затухание', o.damp, v => o.damp = num(v)));
  }
  if (o.type === 'rod') host.append(field('Длина (auto)', o.length, v => o.length = num(v)));
  const del = Object.assign(document.createElement('button'), { textContent: 'Удалить', className: 'danger' });
  del.onclick = () => {
    scene.objects = scene.objects.filter(x => x !== o && x.a !== o.id && x.b !== o.id);
    select(null); refresh();
  };
  host.append(del);
  if (redraw) lab?.setSelected(o);
}

// ---------- scene settings ----------
function renderSettings() {
  $('#title').value = scene.title; $('#desc').value = scene.description || '';
  const s = scene.settings, host = $('#settings'); host.innerHTML = '';
  const defs = [['gravity', 'g, м/с²'], ['drag', 'Сопротивление воздуха'], ['restitution', 'Упругость ударов'], ['friction', 'Трение о пол'], ['coulomb', 'Кулон k'], ['speed', 'Скорость времени'], ['zoom', 'Масштаб (2D)']];
  for (const [k, n] of defs) host.append(field(n, s[k], v => s[k] = num(v)));
  for (const [k, n] of [['ground', 'Пол'], ['collide', 'Столкновения тел']]) {
    const l = document.createElement('label'); l.className = 'row';
    const i = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!s[k] });
    i.onchange = () => { s[k] = i.checked; refresh(); };
    l.append(i, n); host.append(l);
  }
}
$('#title').onchange = e => scene.title = e.target.value;
$('#desc').onchange = e => scene.description = e.target.value;

function renderParams() {
  const host = $('#params'); host.innerHTML = '';
  for (const p of scene.params) {
    const d = document.createElement('div'); d.className = 'prm';
    for (const [k, n] of [['key', 'Ключ ($)'], ['label', 'Подпись'], ['min', 'Мин'], ['max', 'Макс'], ['step', 'Шаг'], ['value', 'Значение'], ['unit', 'Ед.']]) {
      d.append(field(n, p[k], v => p[k] = ['min', 'max', 'step', 'value'].includes(k) ? +v : v));
    }
    const del = Object.assign(document.createElement('button'), { className: 'del', textContent: 'Удалить ползунок' });
    del.onclick = () => { scene.params = scene.params.filter(x => x !== p); refresh(); };
    d.append(del); host.append(d);
  }
}
$('#addParam').onclick = () => { scene.params.push({ key: 'p' + (scene.params.length + 1), label: 'Параметр', min: 0, max: 10, step: 0.1, value: 1, unit: '' }); refresh(); };

function renderGraphCfg() {
  const g = scene.graph = scene.graph || { quantity: 'energy' }, host = $('#graphcfg'); host.innerHTML = '';
  const q = document.createElement('select');
  for (const [k, n] of [['energy', 'Энергия системы'], ['x', 'x(t)'], ['y', 'y(t)'], ['z', 'z(t)'], ['vx', 'vx(t)'], ['vy', 'vy(t)'], ['speed', '|v|(t)']]) q.append(new Option(n, k, false, g.quantity === k));
  q.onchange = () => { g.quantity = q.value; refresh(); };
  const b = document.createElement('select');
  for (const o of scene.objects.filter(o => o.type === 'ball')) b.append(new Option(o.label || o.id, o.id, false, g.body === o.id));
  b.onchange = () => { g.body = b.value; refresh(); };
  if (!g.body && b.options.length) g.body = b.options[0].value;
  host.append(Object.assign(document.createElement('label'), { textContent: 'Величина' }), q, Object.assign(document.createElement('label'), { textContent: 'Тело' }), b);
}

// ---------- refresh ----------
function refresh() {
  document.querySelectorAll('#mode button').forEach(b => b.classList.toggle('on', b.dataset.m === scene.mode));
  renderSettings(); renderParams(); renderGraphCfg();
  lab.reload(scene);
  lab.setSelected(selected);
}
async function load() {
  selected = null; select(null);
  if (!lab) lab = await createLab($('#lab'), scene, { wasmBytes, THREE, editable: true, onSelect, onMove: o => select(o, false) });
  refresh();
}

// ---------- files ----------
async function saveText(name, text, ext, desc) {
  if (TAURI) {
    const path = await TAURI.dialog.save({ defaultPath: name, filters: [{ name: desc, extensions: [ext] }] });
    if (!path) return false;
    await TAURI.core.invoke('write_text', { path, text }); return true;
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text])), download: name });
  a.click(); return true;
}
const safeName = s => (s || 'lab').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'lab';

$('#save').onclick = async () => { if (await saveText(safeName(scene.title) + '.vlab', JSON.stringify(scene, null, 2), 'vlab', 'Лаборатория VLab')) toast('Сохранено'); };
$('#open').onclick = async () => {
  let text;
  if (TAURI) {
    const path = await TAURI.dialog.open({ filters: [{ name: 'VLab', extensions: ['vlab', 'json'] }] });
    if (!path) return; text = await TAURI.core.invoke('read_text', { path });
  } else {
    const i = Object.assign(document.createElement('input'), { type: 'file', accept: '.vlab,.json' });
    text = await new Promise(r => { i.onchange = () => i.files[0].text().then(r); i.click(); });
  }
  scene = JSON.parse(text); load();
};

// ---------- export to a single self-contained HTML ----------
function b64(bytes) {
  bytes = new Uint8Array(bytes); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const getBytes = async u => new Uint8Array(await (await fetch(u)).arrayBuffer());
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function buildExport(sc) {
  const css = await (await fetch('runtime.css')).text();
  const runtime = b64(await getBytes('runtime.js'));
  const wasm = b64(wasmBytes);
  const threeSrc = sc.mode === '3d' ? b64(await getBytes('vendor/three.module.min.js')) : '';
  const data = JSON.stringify(sc).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(sc.title)}</title>
<style>html,body{margin:0;height:100%;background:#0b0f17;color:#dee2e6;font-family:system-ui,Segoe UI,sans-serif}
.vl-head{padding:14px 18px;border-bottom:1px solid #1d2433}.vl-head h1{margin:0;font-size:20px}.vl-head p{margin:6px 0 0;color:#8ea0bd}
#lab{height:calc(100% - 80px)}
${css}</style></head><body>
<div class="vl-head"><h1>${esc(sc.title)}</h1><p>${esc(sc.description || '')}</p></div>
<div id="lab" class="vl-lab"></div>
<script type="application/json" id="vl-scene">${data}</script>
<script type="text/plain" id="vl-wasm">${wasm}</script>
<script type="text/plain" id="vl-runtime">${runtime}</script>
<script type="text/plain" id="vl-three">${threeSrc}</script>
<script type="module">
const raw = id => Uint8Array.from(atob(document.getElementById(id).textContent), c => c.charCodeAt(0));
const mod = id => import(URL.createObjectURL(new Blob([raw(id)], { type: 'text/javascript' })));
const { createLab } = await mod('vl-runtime');
const THREE = document.getElementById('vl-three').textContent.length ? await mod('vl-three') : null;
createLab(document.getElementById('lab'), JSON.parse(document.getElementById('vl-scene').textContent), { wasmBytes: raw('vl-wasm'), THREE });
</script>
<!-- Сделано в VLab -->
</body></html>`;
}

$('#export').onclick = async () => {
  const html = await buildExport(scene);
  if (await saveText(safeName(scene.title) + '.html', html, 'html', 'HTML-страница')) toast(`Экспортировано · ${(html.length / 1024).toFixed(0)} КБ`);
};
window.__vlab = { buildExport, get scene() { return scene; } };

// ---------- in-app updater (GitHub Releases) ----------
async function checkUpdate() {
  if (!TAURI) return;
  try {
    const u = await TAURI.core.invoke('check_update');
    if (!u.available) return;
    const b = $('#update');
    b.textContent = `⟳ Обновить до ${u.version}`; b.classList.remove('hidden');
    b.onclick = async () => {
      if (!confirm(`Доступна версия ${u.version}.\n\n${u.notes || ''}\n\nСкачать и установить сейчас? Приложение перезапустится.`)) return;
      b.textContent = 'Загрузка…'; b.disabled = true;
      try { await TAURI.core.invoke('install_update', { url: u.url }); }
      catch (e) { toast('Ошибка обновления: ' + e); b.disabled = false; b.textContent = `⟳ Обновить до ${u.version}`; }
    };
  } catch (e) { console.warn('update check failed', e); }
}

await load();
checkUpdate();
