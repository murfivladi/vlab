// VLab runtime — shared by the editor preview and every exported HTML lab.
// createLab(container, scene, { wasmBytes, THREE, editable, onSelect, onMove })

export async function loadEngine(wasmBytes) {
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  return instance.exports;
}

const COLORS = ['#ff6b6b', '#4dabf7', '#51cf66', '#fcc419', '#cc5de8', '#ff922b', '#20c997'];

export function paramValue(scene, key) {
  const p = (scene.params || []).find(p => p.key === key);
  return p ? +p.value : undefined;
}

// Resolve "$key" references to parameter values.
function v(scene, x) {
  if (typeof x === 'string' && x.startsWith('$')) return paramValue(scene, x.slice(1)) ?? 0;
  return +x;
}

export function buildWorld(E, scene) {
  const s = scene.settings;
  E.reset();
  E.set_mode_2d(scene.mode === '2d' ? 1 : 0);
  E.set_gravity(0, -v(scene, s.gravity), 0);
  E.set_world(v(scene, s.drag), v(scene, s.restitution), v(scene, s.friction), s.ground ? 1 : 0, s.collide ? 1 : 0, v(scene, s.coulomb || 0));
  const idx = {};
  for (const o of scene.objects) {
    if (o.type !== 'ball' && o.type !== 'anchor') continue;
    const [x, y, z] = o.pos.map(c => v(scene, c));
    const [vx, vy, vz] = (o.vel || [0, 0, 0]).map(c => v(scene, c));
    idx[o.id] = E.add_body(x, y, z, vx, vy, vz, v(scene, o.radius ?? 0.05), v(scene, o.mass ?? 1), o.type === 'anchor' ? 1 : 0, v(scene, o.charge ?? 0));
  }
  for (const o of scene.objects) {
    if (o.type === 'spring' && o.a in idx && o.b in idx) E.add_spring(idx[o.a], idx[o.b], v(scene, o.k), o.rest === 'auto' ? -1 : v(scene, o.rest), v(scene, o.damp ?? 0));
    if (o.type === 'rod' && o.a in idx && o.b in idx) E.add_rod(idx[o.a], idx[o.b], o.length === 'auto' ? -1 : v(scene, o.length));
  }
  return idx;
}

function readState(E) {
  const n = E.body_count();
  const ptr = E.state_ptr();
  return new Float64Array(E.memory.buffer, ptr, n * 6).slice();
}

export async function createLab(root, scene, opts) {
  const E = await loadEngine(opts.wasmBytes);
  root.innerHTML = `
    <div class="vl-stage"><canvas class="vl-c2d"></canvas><div class="vl-3d"></div>
      <div class="vl-hud"><span class="vl-time">t = 0.00 s</span></div></div>
    <div class="vl-side">
      <div class="vl-controls">
        <button class="vl-play">▶ Пуск</button><button class="vl-reset">↺ Сброс</button>
      </div>
      <div class="vl-params"></div>
      <canvas class="vl-graph" width="300" height="160"></canvas>
      <div class="vl-readout"></div>
    </div>`;
  const $ = s => root.querySelector(s);
  const stage = $('.vl-stage'), c2d = $('.vl-c2d'), box3d = $('.vl-3d');
  const graph = $('.vl-graph');
  let idx = {}, running = false, history = [], selected = null;
  let state = new Float64Array();

  // ---------- params UI ----------
  function renderParams() {
    const host = $('.vl-params');
    host.innerHTML = '';
    for (const p of scene.params || []) {
      const row = document.createElement('label');
      row.className = 'vl-param';
      row.innerHTML = `<span>${p.label} <b>${(+p.value).toFixed(2)}</b> ${p.unit || ''}</span>
        <input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}">`;
      row.querySelector('input').oninput = e => {
        p.value = +e.target.value;
        row.querySelector('b').textContent = p.value.toFixed(2);
        reset();
      };
      host.appendChild(row);
    }
  }

  function reset() {
    idx = buildWorld(E, scene);
    history = [];
    state = readState(E);
    draw();
  }

  // ---------- measurements ----------
  function measure() {
    const g = scene.graph || { body: null, quantity: 'energy' };
    const t = E.time();
    if (g.quantity === 'energy') return { t, vals: [E.kinetic_energy(), E.potential_energy(), E.kinetic_energy() + E.potential_energy()], names: ['Eк', 'Eп', 'E'] };
    const i = idx[g.body];
    if (i === undefined) return { t, vals: [], names: [] };
    const b = state.subarray(i * 6, i * 6 + 6);
    const map = { x: b[0], y: b[1], z: b[2], vx: b[3], vy: b[4], speed: Math.hypot(b[3], b[4], b[5]) };
    return { t, vals: [map[g.quantity]], names: [g.quantity] };
  }

  function drawGraph() {
    const ctx = graph.getContext('2d'), W = graph.width, H = graph.height;
    ctx.fillStyle = '#10141c'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#2a3242'; ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
    if (history.length < 2) return;
    const series = history[0].vals.length;
    let mn = Infinity, mx = -Infinity;
    for (const h of history) for (const x of h.vals) { mn = Math.min(mn, x); mx = Math.max(mx, x); }
    if (mx - mn < 1e-9) { mx += 1; mn -= 1; }
    const t0 = history[0].t, t1 = history[history.length - 1].t || 1;
    for (let s = 0; s < series; s++) {
      ctx.strokeStyle = COLORS[s + 1]; ctx.lineWidth = 1.5; ctx.beginPath();
      history.forEach((h, k) => {
        const x = (h.t - t0) / Math.max(t1 - t0, 1e-6) * W, y = H - 8 - (h.vals[s] - mn) / (mx - mn) * (H - 16);
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    const last = history[history.length - 1];
    $('.vl-readout').innerHTML = last.names.map((n, s) => `<span style="color:${COLORS[s + 1]}">${n} = ${last.vals[s].toFixed(3)}</span>`).join(' ');
  }

  // ---------- 2D renderer ----------
  const view = { scale: 160, ox: 0, oy: 0 };
  function fit2d() {
    const r = stage.getBoundingClientRect();
    c2d.width = r.width * devicePixelRatio; c2d.height = r.height * devicePixelRatio;
    c2d.style.width = r.width + 'px'; c2d.style.height = r.height + 'px';
    view.scale = (scene.settings.zoom || 1) * Math.min(r.width, r.height) / 4;
    view.ox = r.width / 2; view.oy = r.height - 30;
  }
  const toScreen = (x, y) => [view.ox + x * view.scale, view.oy - y * view.scale];
  const toWorld = (sx, sy) => [(sx - view.ox) / view.scale, (view.oy - sy) / view.scale];

  function posOf(o) {
    const i = idx[o.id];
    return i === undefined ? o.pos.map(c => v(scene, c)) : [state[i * 6], state[i * 6 + 1], state[i * 6 + 2]];
  }
  const byId = id => scene.objects.find(o => o.id === id);

  function draw2d() {
    const ctx = c2d.getContext('2d');
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    const W = c2d.width / devicePixelRatio, H = c2d.height / devicePixelRatio;
    ctx.fillStyle = '#0b0f17'; ctx.fillRect(0, 0, W, H);
    // grid
    ctx.strokeStyle = '#161d2b'; ctx.lineWidth = 1;
    for (let gx = -20; gx <= 20; gx += 0.5) { const [sx] = toScreen(gx, 0); ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke(); }
    for (let gy = 0; gy <= 20; gy += 0.5) { const [, sy] = toScreen(0, gy); ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke(); }
    if (scene.settings.ground) { const [, gy] = toScreen(0, 0); ctx.fillStyle = '#1c2433'; ctx.fillRect(0, gy, W, H - gy); ctx.strokeStyle = '#3b4a66'; ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
    for (const o of scene.objects) {
      if (o.type !== 'spring' && o.type !== 'rod') continue;
      const A = byId(o.a), B = byId(o.b); if (!A || !B) continue;
      const [ax, ay] = toScreen(...posOf(A)), [bx, by] = toScreen(...posOf(B));
      ctx.strokeStyle = o === selected ? '#fff' : (o.type === 'rod' ? '#adb5bd' : '#fcc419'); ctx.lineWidth = o.type === 'rod' ? 3 : 2;
      ctx.beginPath();
      if (o.type === 'spring') {
        const n = 14, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, px = -dy / L * 7, py = dx / L * 7;
        ctx.moveTo(ax, ay);
        for (let k = 1; k < n; k++) { const t = k / n, s = k % 2 ? 1 : -1; ctx.lineTo(ax + dx * t + px * s, ay + dy * t + py * s); }
        ctx.lineTo(bx, by);
      } else { ctx.moveTo(ax, ay); ctx.lineTo(bx, by); }
      ctx.stroke();
    }
    scene.objects.forEach((o, k) => {
      if (o.type !== 'ball' && o.type !== 'anchor') return;
      const [x, y] = posOf(o), [sx, sy] = toScreen(x, y);
      if (o.type === 'anchor') {
        ctx.fillStyle = '#868e96'; ctx.fillRect(sx - 8, sy - 8, 16, 16);
      } else {
        const r = Math.max(3, v(scene, o.radius ?? 0.05) * view.scale);
        const grad = ctx.createRadialGradient(sx - r / 3, sy - r / 3, r / 6, sx, sy, r);
        grad.addColorStop(0, '#fff'); grad.addColorStop(0.25, o.color || COLORS[k % COLORS.length]); grad.addColorStop(1, '#000');
        ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      }
      if (o === selected) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, 14, 0, 7); ctx.stroke(); }
      if (o.label) { ctx.fillStyle = '#ced4da'; ctx.font = '12px system-ui'; ctx.fillText(o.label, sx + 12, sy - 12); }
    });
  }

  // ---------- 3D renderer (three.js) ----------
  let three = null;
  function init3d() {
    const T = opts.THREE;
    const renderer = new T.WebGLRenderer({ antialias: true });
    renderer.shadowMap.enabled = true;
    box3d.appendChild(renderer.domElement);
    const sc = new T.Scene(); sc.background = new T.Color('#0b0f17');
    const cam = new T.PerspectiveCamera(50, 1, 0.01, 200);
    sc.add(new T.HemisphereLight('#bcd', '#223', 0.8));
    const sun = new T.DirectionalLight('#fff', 1.6); sun.position.set(3, 6, 4); sun.castShadow = true;
    sun.shadow.camera.left = sun.shadow.camera.bottom = -6; sun.shadow.camera.right = sun.shadow.camera.top = 6; sc.add(sun);
    const ground = new T.Mesh(new T.PlaneGeometry(40, 40), new T.MeshStandardMaterial({ color: '#1c2433' }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);
    const grid = new T.GridHelper(40, 80, '#2c3a55', '#1a2232'); grid.position.y = 0.001; sc.add(grid);
    three = { T, renderer, sc, cam, ground, meshes: new Map(), orbit: { th: 0.6, ph: 0.35, r: 6, target: new T.Vector3(0, 1, 0) } };
    // simple orbit controls
    let drag = null;
    renderer.domElement.addEventListener('pointerdown', e => { if (!opts.editable || e.button === 2 || e.altKey) drag = { x: e.clientX, y: e.clientY }; });
    addEventListener('pointerup', () => drag = null);
    addEventListener('pointermove', e => { if (!drag) return; const o = three.orbit; o.th -= (e.clientX - drag.x) * 0.01; o.ph = Math.min(1.5, Math.max(-0.2, o.ph + (e.clientY - drag.y) * 0.01)); drag = { x: e.clientX, y: e.clientY }; });
    renderer.domElement.addEventListener('wheel', e => { three.orbit.r = Math.min(50, Math.max(1, three.orbit.r * (1 + e.deltaY * 0.001))); e.preventDefault(); }, { passive: false });
    renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
  }
  function fit3d() {
    const r = stage.getBoundingClientRect();
    three.renderer.setPixelRatio(devicePixelRatio); three.renderer.setSize(r.width, r.height);
    three.cam.aspect = r.width / r.height; three.cam.updateProjectionMatrix();
  }
  function draw3d() {
    const { T, sc, cam, meshes, orbit } = three;
    three.ground.visible = !!scene.settings.ground;
    const seen = new Set();
    scene.objects.forEach((o, k) => {
      seen.add(o.id);
      let m = meshes.get(o.id);
      if (!m || m.userData.kind !== o.type) {
        if (m) sc.remove(m);
        if (o.type === 'ball') m = new T.Mesh(new T.SphereGeometry(1, 32, 16), new T.MeshStandardMaterial({ color: o.color || COLORS[k % COLORS.length], roughness: 0.3, metalness: 0.2 }));
        else if (o.type === 'anchor') m = new T.Mesh(new T.BoxGeometry(0.12, 0.12, 0.12), new T.MeshStandardMaterial({ color: '#868e96' }));
        else m = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 8), new T.MeshStandardMaterial({ color: o.type === 'rod' ? '#adb5bd' : '#fcc419' }));
        m.castShadow = true; m.userData.kind = o.type; m.userData.obj = o;
        sc.add(m); meshes.set(o.id, m);
      }
      m.userData.obj = o;
      if (o.type === 'ball') { const r = v(scene, o.radius ?? 0.05); m.scale.setScalar(r); m.position.set(...posOf(o)); }
      else if (o.type === 'anchor') m.position.set(...posOf(o));
      else {
        const A = byId(o.a), B = byId(o.b); if (!A || !B) { m.visible = false; return; }
        m.visible = true;
        const a = new T.Vector3(...posOf(A)), b = new T.Vector3(...posOf(B)), d = b.clone().sub(a), L = d.length();
        m.position.copy(a).addScaledVector(d, 0.5);
        m.scale.set(o.type === 'rod' ? 0.015 : 0.03, L, o.type === 'rod' ? 0.015 : 0.03);
        m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
      }
      m.material.emissive?.set(o === selected ? '#333' : '#000');
    });
    for (const [id, m] of meshes) if (!seen.has(id)) { sc.remove(m); meshes.delete(id); }
    cam.position.set(orbit.target.x + orbit.r * Math.cos(orbit.ph) * Math.sin(orbit.th), orbit.target.y + orbit.r * Math.sin(orbit.ph), orbit.target.z + orbit.r * Math.cos(orbit.ph) * Math.cos(orbit.th));
    cam.lookAt(orbit.target);
    three.renderer.render(sc, cam);
  }

  function draw() {
    const is3d = scene.mode === '3d';
    c2d.style.display = is3d ? 'none' : 'block';
    box3d.style.display = is3d ? 'block' : 'none';
    if (is3d) { if (!three) { init3d(); fit3d(); } draw3d(); } else draw2d();
    $('.vl-time').textContent = `t = ${E.time().toFixed(2)} s`;
    drawGraph();
  }

  function fit() { fit2d(); if (three) fit3d(); draw(); }
  new ResizeObserver(fit).observe(stage);

  // ---------- interaction: drag bodies (2D) / pick (3D) ----------
  let dragging = null;
  function pick(e) {
    const r = stage.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    if (scene.mode === '3d') {
      const { T, cam, meshes } = three;
      const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(sx / r.width * 2 - 1, -(sy / r.height) * 2 + 1), cam);
      const hit = ray.intersectObjects([...meshes.values()])[0];
      return hit ? hit.object.userData.obj : null;
    }
    let best = null, bd = 16;
    for (const o of scene.objects) {
      if (o.type !== 'ball' && o.type !== 'anchor') continue;
      const [x, y] = toScreen(...posOf(o).slice(0, 2)), d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = o; }
    }
    if (best) return best;
    for (const o of scene.objects) {
      if (o.type !== 'spring' && o.type !== 'rod') continue;
      const A = byId(o.a), B = byId(o.b); if (!A || !B) continue;
      const [ax, ay] = toScreen(...posOf(A).slice(0, 2)), [bx, by] = toScreen(...posOf(B).slice(0, 2));
      const t = Math.max(0, Math.min(1, ((sx - ax) * (bx - ax) + (sy - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      if (Math.hypot(ax + t * (bx - ax) - sx, ay + t * (by - ay) - sy) < 8) return o;
    }
    return null;
  }
  stage.addEventListener('pointerdown', e => {
    if (scene.mode === '3d' && (e.button === 2 || e.altKey)) return;
    const o = pick(e);
    if (opts.editable) { selected = o; opts.onSelect?.(o); draw(); }
    if (o && (o.type === 'ball' || o.type === 'anchor') && scene.mode === '2d') dragging = o;
  });
  stage.addEventListener('pointermove', e => {
    if (!dragging) return;
    const r = stage.getBoundingClientRect();
    const [x, y] = toWorld(e.clientX - r.left, e.clientY - r.top);
    if (opts.editable && !running) { dragging.pos = [+x.toFixed(2), +y.toFixed(2), dragging.pos[2]]; opts.onMove?.(dragging); reset(); }
    else if (idx[dragging.id] !== undefined) { E.set_body_pos(idx[dragging.id], x, y, 0); state = readState(E); draw(); }
  });
  addEventListener('pointerup', () => dragging = null);

  // ---------- loop ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (running) {
      E.step(dt * (scene.settings.speed || 1), scene.settings.substeps || 16);
      state = readState(E);
      history.push(measure());
      if (history.length > 600) history.shift();
    }
    draw();
    requestAnimationFrame(frame);
  }

  const playBtn = $('.vl-play');
  playBtn.onclick = () => { running = !running; playBtn.textContent = running ? '⏸ Пауза' : '▶ Пуск'; };
  $('.vl-reset').onclick = () => { running = false; playBtn.textContent = '▶ Пуск'; reset(); };

  renderParams(); reset(); fit(); requestAnimationFrame(frame);

  return {
    reload(newScene) { if (newScene) scene = newScene; if (three) { for (const m of three.meshes.values()) three.sc.remove(m); three.meshes.clear(); } renderParams(); reset(); },
    setSelected(o) { selected = o; draw(); },
    stop() { running = false; playBtn.textContent = '▶ Пуск'; },
    get running() { return running; },
  };
}
