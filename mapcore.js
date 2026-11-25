// Shared pieces for the Ignisyn 3D map prototypes: an RPM x load surface,
// colour ramp, cursor picking, a crosshair that follows the surface, and drive traces.
import * as THREE from 'three';

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function makeRenderer(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (e) {
    document.documentElement.classList.add('no-gl');
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

// Colour ramp helper: stops = [[pos, '#hex'], ...]
export function makeRamp(stops) {
  const s = stops.map(([p, c]) => [p, new THREE.Color(c)]);
  const out = new THREE.Color();
  return function (x) {
    x = clamp(x, 0, 1);
    for (let i = 1; i < s.length; i++) {
      if (x <= s[i][0]) return out.copy(s[i - 1][1]).lerp(s[i][1], (x - s[i - 1][0]) / (s[i][0] - s[i - 1][0]));
    }
    return out.copy(s[s.length - 1][1]);
  };
}
export const heatRamp = makeRamp([[0, '#0e2a55'], [0.3, '#2b7fd4'], [0.55, '#ff5a1f'], [0.8, '#ffb35c'], [1, '#fff0d4']]);

// The map surface. u = RPM (0..1, left to right), v = load (0..1, front to back).
export function createSurface({ NX = 40, NZ = 28, W = 9, D = 6.4, H = 2.3 } = {}) {
  const count = (NX + 1) * (NZ + 1);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const U = new Float32Array(count), V = new Float32Array(count);
  const toX = (u) => (u - 0.5) * W, toZ = (v) => (0.5 - v) * D;
  for (let j = 0, k = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++, k++) {
    U[k] = i / NX; V[k] = j / NZ; pos[k * 3] = toX(U[k]); pos[k * 3 + 2] = toZ(V[k]);
  }
  const id = (i, j) => j * (NX + 1) + i;
  const lineIdx = [], triIdx = [];
  for (let j = 0; j <= NZ; j++) for (let i = 0; i < NX; i++) lineIdx.push(id(i, j), id(i + 1, j));
  for (let i = 0; i <= NX; i++) for (let j = 0; j < NZ; j++) lineIdx.push(id(i, j), id(i, j + 1));
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1);
    triIdx.push(a, b, c, b, d, c);
  }
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  const mk = (idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', posAttr); g.setAttribute('color', colAttr); if (idx) g.setIndex(idx); return g; };
  const fillGeo = mk(triIdx);
  fillGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, H / 2, 0), 9);

  const group = new THREE.Group();
  const fill = new THREE.Mesh(fillGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }));
  group.add(fill);
  group.add(new THREE.LineSegments(mk(lineIdx), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })));
  group.add(new THREE.Points(mk(null), new THREE.PointsMaterial({ size: 0.05, vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })));
  const floor = new THREE.GridHelper(Math.max(W, D) + 2, 26, 0x2a2a33, 0x18181e);
  floor.position.y = -0.02; floor.material.transparent = true; floor.material.opacity = 0.6;
  group.add(floor);

  return {
    NX, NZ, W, D, H, count, pos, col, U, V, toX, toZ, group, fill,
    commit() { posAttr.needsUpdate = true; colAttr.needsUpdate = true; }
  };
}

// Cursor picking against the live surface. Returns {u, v, x, z} in map space, or null.
export function createPicker(surface, camera) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const p = new THREE.Vector3();
  let on = false;
  window.addEventListener('pointermove', (e) => { ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); on = true; });
  document.addEventListener('pointerleave', () => { on = false; });
  return {
    pick() {
      if (!on) return null;
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObject(surface.fill, false)[0];
      if (!hit) return null;
      p.copy(hit.point); surface.group.worldToLocal(p);
      return { x: p.x, z: p.z, u: clamp(p.x / surface.W + 0.5, 0, 1), v: clamp(0.5 - p.z / surface.D, 0, 1) };
    }
  };
}

// Two lines along the hovered RPM column and load row, riding on the surface, plus a dot.
export function createCrosshair(surface, color = 0xffffff) {
  const { NX, NZ } = surface;
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const rowPos = new Float32Array((NX + 1) * 3), colPos = new Float32Array((NZ + 1) * 3);
  const rowGeo = new THREE.BufferGeometry(); rowGeo.setAttribute('position', new THREE.BufferAttribute(rowPos, 3));
  const colGeo = new THREE.BufferGeometry(); colGeo.setAttribute('position', new THREE.BufferAttribute(colPos, 3));
  const dotGeo = new THREE.BufferGeometry(); dotGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const dotMat = new THREE.PointsMaterial({ color, size: 0.24, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const g = new THREE.Group();
  g.add(new THREE.Line(rowGeo, mat), new THREE.Line(colGeo, mat), new THREE.Points(dotGeo, dotMat));
  surface.group.add(g);
  return {
    // i, j = cell indices; vis = 0..1
    update(i, j, vis) {
      mat.opacity = 0.8 * vis; dotMat.opacity = vis;
      if (vis <= 0.01) return;
      const { pos } = surface;
      for (let a = 0; a <= NX; a++) { const k = (j * (NX + 1) + a) * 3; rowPos[a * 3] = pos[k]; rowPos[a * 3 + 1] = pos[k + 1] + 0.03; rowPos[a * 3 + 2] = pos[k + 2]; }
      for (let b = 0; b <= NZ; b++) { const k = (b * (NX + 1) + i) * 3; colPos[b * 3] = pos[k]; colPos[b * 3 + 1] = pos[k + 1] + 0.03; colPos[b * 3 + 2] = pos[k + 2]; }
      const k = (j * (NX + 1) + i) * 3, d = dotGeo.attributes.position.array;
      d[0] = pos[k]; d[1] = pos[k + 1] + 0.05; d[2] = pos[k + 2];
      rowGeo.attributes.position.needsUpdate = true; colGeo.attributes.position.needsUpdate = true; dotGeo.attributes.position.needsUpdate = true;
    }
  };
}

// A drive across the map: route = [[u, v], ...]. Precomputes when each vertex is first passed.
export function createDrive(surface, route, { samples = 320, radius = 0.05, color = 0xdff4ff } = {}) {
  const curve = new THREE.CatmullRomCurve3(route.map(([u, v]) => new THREE.Vector3(u, 0, v)));
  const pts = curve.getSpacedPoints(samples - 1);
  const coverAt = new Float32Array(surface.count).fill(Infinity);
  const R2 = radius * radius;
  for (let n = 0; n < samples; n++) {
    const su = pts[n].x, sv = pts[n].z, t = n / (samples - 1);
    for (let k = 0; k < surface.count; k++) {
      if (coverAt[k] !== Infinity) continue;
      const du = surface.U[k] - su, dv = (surface.V[k] - sv) * 0.8;
      if (du * du + dv * dv < R2) coverAt[k] = t;
    }
  }
  const linePos = new Float32Array(samples * 3);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
  const headGeo = new THREE.BufferGeometry(); headGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const headMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  surface.group.add(new THREE.Line(geo, mat), new THREE.Points(headGeo, headMat));
  return {
    coverAt, pts,
    // progress 0..1, heightFn(u, v) -> world y, lineOpacity, headOpacity
    update(progress, heightFn, lineOpacity, headOpacity) {
      mat.opacity = lineOpacity; headMat.opacity = headOpacity;
      if (lineOpacity <= 0.001 && headOpacity <= 0.001) return;
      const drawn = Math.max(2, Math.round(progress * samples));
      for (let n = 0; n < drawn; n++) {
        linePos[n * 3] = surface.toX(pts[n].x);
        linePos[n * 3 + 1] = heightFn(pts[n].x, pts[n].z) + 0.06;
        linePos[n * 3 + 2] = surface.toZ(pts[n].z);
      }
      geo.attributes.position.needsUpdate = true; geo.setDrawRange(0, drawn);
      const h = headGeo.attributes.position.array, li = (drawn - 1) * 3;
      h[0] = linePos[li]; h[1] = linePos[li + 1] + 0.02; h[2] = linePos[li + 2];
      headGeo.attributes.position.needsUpdate = true;
    },
    // where along the route at fraction t (for animating an operating point)
    at(t) { const p = curve.getPointAt(((t % 1) + 1) % 1); return { u: p.x, v: p.z }; }
  };
}

// A datalog: samples = [[u, v], ...] in time order (one per logged frame).
// Each sample is binned to its nearest cell, like a real hit-count table.
// Drawn as dots that accumulate, with a short bright tail on the newest samples.
export function createLog(surface, samples, { color = 0xe8f6ff, tail = 40 } = {}) {
  const n = samples.length, { NX, NZ, count } = surface;
  const hitAt = new Float32Array(count).fill(Infinity);   // fraction of the log when a cell is first hit
  const hits = new Uint16Array(count);
  samples.forEach(([u, v], s) => {
    const k = Math.round(v * NZ) * (NX + 1) + Math.round(u * NX);
    hits[k]++;
    if (hitAt[k] === Infinity) hitAt[k] = s / (n - 1);
  });
  const dotPos = new Float32Array(n * 3);
  const dotGeo = new THREE.BufferGeometry(); dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPos, 3));
  const dotMat = new THREE.PointsMaterial({ color, size: 0.06, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const tailPos = new Float32Array(tail * 3);
  const tailGeo = new THREE.BufferGeometry(); tailGeo.setAttribute('position', new THREE.BufferAttribute(tailPos, 3));
  const tailMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
  surface.group.add(new THREE.Points(dotGeo, dotMat), new THREE.Line(tailGeo, tailMat));
  return {
    hitAt, hits, n,
    update(progress, heightFn, dotOpacity, tailOpacity) {
      dotMat.opacity = dotOpacity; tailMat.opacity = tailOpacity;
      if (dotOpacity <= 0.001 && tailOpacity <= 0.001) return;
      const drawn = Math.max(1, Math.round(progress * n));
      for (let s = 0; s < drawn; s++) {
        const [u, v] = samples[s];
        dotPos[s * 3] = surface.toX(u); dotPos[s * 3 + 1] = heightFn(u, v) + 0.05; dotPos[s * 3 + 2] = surface.toZ(v);
      }
      dotGeo.attributes.position.needsUpdate = true; dotGeo.setDrawRange(0, drawn);
      const from = Math.max(0, drawn - tail);
      for (let s = from, i = 0; s < drawn; s++, i++) { tailPos[i * 3] = dotPos[s * 3]; tailPos[i * 3 + 1] = dotPos[s * 3 + 1] + 0.01; tailPos[i * 3 + 2] = dotPos[s * 3 + 2]; }
      tailGeo.attributes.position.needsUpdate = true; tailGeo.setDrawRange(0, drawn - from);
    }
  };
}

// Simulated drive: segments of [seconds, rpmStart, rpmEnd, load(t, rpm)] sampled every 0.1 s,
// with a little sensor noise. Returns [[u, v], ...] for createLog.
export function simulateDrive(segments, seed = 1) {
  let r = seed;
  const rnd = () => ((r = (r * 16807) % 2147483647) - 1) / 2147483646 - 0.5;
  const out = [];
  for (const [dur, a, b, loadFn] of segments) {
    const steps = Math.max(1, Math.round(dur / 0.1));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const rpm = a + (b - a) * t + rnd() * 30;
      const load = loadFn(t, rpm) + rnd() * 2.5;
      out.push([clamp((rpm - RPM_MIN) / (RPM_MAX - RPM_MIN), 0, 1), clamp((load - 10) / 90, 0, 1)]);
    }
  }
  return out;
}

// Gaussian blur over the grid (separable). Used to spread corrections into neighbouring cells.
export function blurGrid(src, NX, NZ, radius) {
  const W = NX + 1, Hh = NZ + 1, tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const k = [], sig = radius / 2;
  let sum = 0;
  for (let i = -radius; i <= radius; i++) { const w = Math.exp(-(i * i) / (2 * sig * sig)); k.push(w); sum += w; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    let a = 0; for (let d = -radius; d <= radius; d++) a += src[j * W + clamp(i + d, 0, W - 1)] * k[d + radius];
    tmp[j * W + i] = a;
  }
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    let a = 0; for (let d = -radius; d <= radius; d++) a += tmp[clamp(j + d, 0, Hh - 1) * W + i] * k[d + radius];
    out[j * W + i] = a;
  }
  return out;
}

// K20 intake cam (VTC) target in crank degrees (0 = fully retarded), u = RPM, v = load.
// Two tables like the real thing: low cam below the VTEC switch, high cam above it.
// Shape follows published K-series practice (Hondata / K-Pro guides): about 0 on decel,
// plenty of advance at cruise, low-cam WOT building toward the switch, and high angles
// everywhere on the high cam so it doesn't retard between shifts. Values are illustrative.
export const CAM_MAX_ADV = 50;
export const VTEC_RPM = 5800;                       // K20Z1-style switch point (illustrative)
export function camAdvance(u, v) {
  const vtecU = (VTEC_RPM - RPM_MIN) / (RPM_MAX - RPM_MIN);
  const decel = smooth(0.02, 0.3, v);                        // off throttle -> 0, easing in
  const cruise = 30 * smooth(0.06, 0.22, u);                 // little at idle speed, ~30 at cruise
  const wot = 6 + 26 * smooth(0.08, vtecU, u);               // builds with RPM toward the switch
  const low = lerp(cruise, wot, smooth(0.5, 0.85, v)) * decel;
  const high = 44 - 8 * smooth(0.85, 1, u);                  // high cam: advanced at every load
  // low-cam angles are walked up to meet the high cam over the ~800 rpm before the switch,
  // and the hand-over finishes a little after it, so there is no step at the VTEC line
  return clamp(lerp(low, high, smooth(vtecU - 0.1, vtecU + 0.03, u)), 0, CAM_MAX_ADV);
}

// Engine units for readouts
export const RPM_MIN = 800, RPM_MAX = 8300;   // K20Z1: idle to rev limit
export const rpmAt = (u) => Math.round((RPM_MIN + u * (RPM_MAX - RPM_MIN)) / 50) * 50;
export const loadAt = (v) => Math.round(10 + v * 90);
