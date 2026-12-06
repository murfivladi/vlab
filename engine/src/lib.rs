//! VLab physics engine — compiled to WebAssembly.
//! One engine for 2D and 3D: in 2D mode the Z axis is locked.
//! Plain C ABI (no wasm-bindgen) so the .wasm loads anywhere with ~20 lines of JS.

#![allow(static_mut_refs)]

#[derive(Clone, Copy, Default)]
struct V3 { x: f64, y: f64, z: f64 }

impl V3 {
    fn new(x: f64, y: f64, z: f64) -> Self { V3 { x, y, z } }
    fn add(self, o: V3) -> V3 { V3::new(self.x + o.x, self.y + o.y, self.z + o.z) }
    fn sub(self, o: V3) -> V3 { V3::new(self.x - o.x, self.y - o.y, self.z - o.z) }
    fn mul(self, s: f64) -> V3 { V3::new(self.x * s, self.y * s, self.z * s) }
    fn dot(self, o: V3) -> f64 { self.x * o.x + self.y * o.y + self.z * o.z }
    fn len(self) -> f64 { self.dot(self).sqrt() }
}

#[derive(Clone, Copy)]
struct Body { p: V3, v: V3, f: V3, r: f64, m: f64, fixed: bool, charge: f64 }

#[derive(Clone, Copy)]
struct Spring { a: usize, b: usize, k: f64, rest: f64, damp: f64 }

#[derive(Clone, Copy)]
struct Rod { a: usize, b: usize, len: f64 }

struct World {
    bodies: Vec<Body>,
    springs: Vec<Spring>,
    rods: Vec<Rod>,
    g: V3,
    drag: f64,
    restitution: f64,
    friction: f64,
    ground: bool,
    collide: bool,
    two_d: bool,
    coulomb: f64,
    time: f64,
    state: Vec<f64>,
}

static mut W: World = World {
    bodies: Vec::new(), springs: Vec::new(), rods: Vec::new(),
    g: V3 { x: 0.0, y: -9.81, z: 0.0 },
    drag: 0.0, restitution: 0.8, friction: 0.2,
    ground: true, collide: true, two_d: true, coulomb: 0.0,
    time: 0.0, state: Vec::new(),
};

fn w() -> &'static mut World { unsafe { &mut W } }

// ---------- scene building ----------

#[no_mangle] pub extern "C" fn reset() {
    let w = w();
    w.bodies.clear(); w.springs.clear(); w.rods.clear(); w.time = 0.0;
}

#[no_mangle] pub extern "C" fn set_gravity(x: f64, y: f64, z: f64) { w().g = V3::new(x, y, z); }
#[no_mangle] pub extern "C" fn set_mode_2d(on: i32) { w().two_d = on != 0; }
#[no_mangle] pub extern "C" fn set_world(drag: f64, restitution: f64, friction: f64, ground: i32, collide: i32, coulomb: f64) {
    let w = w();
    w.drag = drag; w.restitution = restitution; w.friction = friction;
    w.ground = ground != 0; w.collide = collide != 0; w.coulomb = coulomb;
}

#[no_mangle] pub extern "C" fn add_body(x: f64, y: f64, z: f64, vx: f64, vy: f64, vz: f64, r: f64, m: f64, fixed: i32, charge: f64) -> i32 {
    let w = w();
    w.bodies.push(Body { p: V3::new(x, y, z), v: V3::new(vx, vy, vz), f: V3::default(), r: r.max(0.001), m: m.max(1e-6), fixed: fixed != 0, charge });
    (w.bodies.len() - 1) as i32
}

#[no_mangle] pub extern "C" fn add_spring(a: i32, b: i32, k: f64, rest: f64, damp: f64) -> i32 {
    let w = w();
    let (a, b) = (a as usize, b as usize);
    if a >= w.bodies.len() || b >= w.bodies.len() { return -1; }
    let rest = if rest < 0.0 { w.bodies[a].p.sub(w.bodies[b].p).len() } else { rest };
    w.springs.push(Spring { a, b, k, rest, damp });
    (w.springs.len() - 1) as i32
}

#[no_mangle] pub extern "C" fn add_rod(a: i32, b: i32, len: f64) -> i32 {
    let w = w();
    let (a, b) = (a as usize, b as usize);
    if a >= w.bodies.len() || b >= w.bodies.len() { return -1; }
    let len = if len < 0.0 { w.bodies[a].p.sub(w.bodies[b].p).len() } else { len };
    w.rods.push(Rod { a, b, len });
    (w.rods.len() - 1) as i32
}

#[no_mangle] pub extern "C" fn set_body_pos(i: i32, x: f64, y: f64, z: f64) {
    if let Some(b) = w().bodies.get_mut(i as usize) { b.p = V3::new(x, y, z); b.v = V3::default(); }
}
#[no_mangle] pub extern "C" fn set_body_vel(i: i32, x: f64, y: f64, z: f64) {
    if let Some(b) = w().bodies.get_mut(i as usize) { b.v = V3::new(x, y, z); }
}

// ---------- simulation ----------

fn forces(w: &mut World) {
    for b in w.bodies.iter_mut() {
        b.f = if b.fixed { V3::default() } else { w.g.mul(b.m).sub(b.v.mul(w.drag)) };
    }
    for s in w.springs.clone() {
        let (pa, pb) = (w.bodies[s.a].p, w.bodies[s.b].p);
        let d = pb.sub(pa);
        let l = d.len();
        if l < 1e-9 { continue; }
        let n = d.mul(1.0 / l);
        let rv = w.bodies[s.b].v.sub(w.bodies[s.a].v).dot(n);
        let f = n.mul(s.k * (l - s.rest) + s.damp * rv);
        w.bodies[s.a].f = w.bodies[s.a].f.add(f);
        w.bodies[s.b].f = w.bodies[s.b].f.sub(f);
    }
    if w.coulomb != 0.0 {
        let n = w.bodies.len();
        for i in 0..n { for j in i + 1..n {
            let (qi, qj) = (w.bodies[i].charge, w.bodies[j].charge);
            if qi == 0.0 || qj == 0.0 { continue; }
            let d = w.bodies[j].p.sub(w.bodies[i].p);
            let r2 = d.dot(d).max((w.bodies[i].r + w.bodies[j].r).powi(2));
            let f = d.mul(w.coulomb * qi * qj / (r2 * r2.sqrt()));
            w.bodies[i].f = w.bodies[i].f.sub(f);
            w.bodies[j].f = w.bodies[j].f.add(f);
        }}
    }
}

fn solve_rods(w: &mut World, dt: f64) {
    for _ in 0..8 {
        for r in w.rods.clone() {
            let (a, b) = (w.bodies[r.a], w.bodies[r.b]);
            let (ia, ib) = (if a.fixed { 0.0 } else { 1.0 / a.m }, if b.fixed { 0.0 } else { 1.0 / b.m });
            if ia + ib == 0.0 { continue; }
            let d = b.p.sub(a.p);
            let l = d.len();
            if l < 1e-9 { continue; }
            let n = d.mul(1.0 / l);
            let c = l - r.len;
            let corr = n.mul(c / (ia + ib));
            w.bodies[r.a].p = a.p.add(corr.mul(ia));
            w.bodies[r.b].p = b.p.sub(corr.mul(ib));
            // remove velocity along the rod
            let rv = w.bodies[r.b].v.sub(w.bodies[r.a].v).dot(n);
            let imp = n.mul(rv / (ia + ib));
            w.bodies[r.a].v = w.bodies[r.a].v.add(imp.mul(ia));
            w.bodies[r.b].v = w.bodies[r.b].v.sub(imp.mul(ib));
        }
    }
    let _ = dt;
}

fn collisions(w: &mut World) {
    let e = w.restitution;
    if w.ground {
        for b in w.bodies.iter_mut() {
            if b.fixed { continue; }
            if b.p.y - b.r < 0.0 {
                b.p.y = b.r;
                if b.v.y < 0.0 {
                    b.v.y = -b.v.y * e;
                    let k = 1.0 - w.friction;
                    b.v.x *= k; b.v.z *= k;
                }
            }
        }
    }
    if !w.collide { return; }
    let n = w.bodies.len();
    for i in 0..n { for j in i + 1..n {
        let (a, b) = (w.bodies[i], w.bodies[j]);
        let d = b.p.sub(a.p);
        let dist = d.len();
        let min = a.r + b.r;
        if dist >= min || dist < 1e-9 { continue; }
        let nrm = d.mul(1.0 / dist);
        let (ia, ib) = (if a.fixed { 0.0 } else { 1.0 / a.m }, if b.fixed { 0.0 } else { 1.0 / b.m });
        if ia + ib == 0.0 { continue; }
        let pen = min - dist;
        w.bodies[i].p = a.p.sub(nrm.mul(pen * ia / (ia + ib)));
        w.bodies[j].p = b.p.add(nrm.mul(pen * ib / (ia + ib)));
        let rv = b.v.sub(a.v).dot(nrm);
        if rv > 0.0 { continue; }
        let jimp = -(1.0 + e) * rv / (ia + ib);
        w.bodies[i].v = a.v.sub(nrm.mul(jimp * ia));
        w.bodies[j].v = b.v.add(nrm.mul(jimp * ib));
    }}
}

#[no_mangle] pub extern "C" fn step(dt: f64, substeps: i32) {
    let w = w();
    let n = substeps.max(1);
    let h = dt / n as f64;
    for _ in 0..n {
        forces(w);
        for b in w.bodies.iter_mut() {
            if b.fixed { continue; }
            b.v = b.v.add(b.f.mul(h / b.m));
            if w.two_d { b.v.z = 0.0; }
            b.p = b.p.add(b.v.mul(h));
        }
        solve_rods(w, h);
        collisions(w);
        if w.two_d { for b in w.bodies.iter_mut() { b.p.z = 0.0; } }
        w.time += h;
    }
}

// ---------- readout ----------

#[no_mangle] pub extern "C" fn body_count() -> i32 { w().bodies.len() as i32 }
#[no_mangle] pub extern "C" fn time() -> f64 { w().time }

/// Fills the state buffer: [x,y,z,vx,vy,vz] per body, returns pointer.
#[no_mangle] pub extern "C" fn state_ptr() -> *const f64 {
    let w = w();
    w.state.clear();
    for b in &w.bodies { w.state.extend_from_slice(&[b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z]); }
    w.state.as_ptr()
}

#[no_mangle] pub extern "C" fn kinetic_energy() -> f64 {
    w().bodies.iter().filter(|b| !b.fixed).map(|b| 0.5 * b.m * b.v.dot(b.v)).sum()
}
#[no_mangle] pub extern "C" fn potential_energy() -> f64 {
    let w = w();
    let mut e: f64 = w.bodies.iter().filter(|b| !b.fixed).map(|b| -b.m * w.g.dot(b.p)).sum();
    for s in &w.springs {
        let l = w.bodies[s.b].p.sub(w.bodies[s.a].p).len();
        e += 0.5 * s.k * (l - s.rest).powi(2);
    }
    e
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pendulum_period() {
        reset(); set_mode_2d(1); set_world(0.0, 0.8, 0.0, 0, 0, 0.0); set_gravity(0.0, -9.81, 0.0);
        let p = add_body(0.0, 2.0, 0.0, 0.0, 0.0, 0.0, 0.05, 1.0, 1, 0.0);
        let b = add_body(0.1, 2.0 - (1.0f64 - 0.01).sqrt(), 0.0, 0.0, 0.0, 0.0, 0.05, 1.0, 0, 0.0);
        add_rod(p, b, 1.0);
        let _ = b;
        // measure first zero-crossing from +x to -x: quarter period
        let mut t: f64 = 0.0; let mut prev: f64 = 0.1;
        loop { step(0.001, 4); t += 0.001; let x = unsafe { *state_ptr().add(6) }; if prev > 0.0 && x <= 0.0 { break; } prev = x; if t > 5.0 { break; } }
        let period = 4.0 * t;
        assert!((period - 2.006).abs() < 0.05, "period {period}");
    }
}
