// Ignisyn cam-angle prototype: a K20 intake cam (VTC) advance map (RPM x load) in 3D, with a
// live valve timing diagram for whichever cell is selected. Hover the map to pick a cell;
// otherwise the operating point follows a drive. A gear switch compares the stock VTC gear
// with a 50 degree gear. Performance K20s (K20Z1, Type R) come with the 50; engines like the
// K24A2 come with a 25, which caps the map until a 50 degree gear is fitted.
import * as THREE from 'three';
import { lerp, clamp, smooth, makeRenderer, heatRamp, createSurface, createPicker, createCrosshair, createDrive, camAdvance, CAM_MAX_ADV as MAX_ADV, VTEC_RPM, RPM_MIN, RPM_MAX, rpmAt, loadAt } from './mapcore.js';

const canvas = document.getElementById('gl');
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const renderer = makeRenderer(canvas);

// ---------- VTC gear ----------
const STOCK_LIMIT = 25;   // 25 degree VTC gear (e.g. K24A2), per Hondata
let gear = 50;            // selected gear range in degrees
let limit = gear;         // animated limit the map is shown with
// smooth minimum, so capped cells round off into a plateau instead of a hard edge
const smin = (a, b, k = 2.5) => -k * Math.log(Math.exp(-a / k) + Math.exp(-b / k));
const advWith = (u, v, lim) => Math.max(0, smin(camAdvance(u, v), lim));

// DRAFT copy: which part of the map the operating point is in
const VTEC_U = (VTEC_RPM - RPM_MIN) / (RPM_MAX - RPM_MIN);
function regionAt(u, v) {
  if (u > VTEC_U) return 'vtec';
  if (v < 0.12) return 'decel';
  if (u < 0.08 && v < 0.35) return 'idle';
  if (v > 0.6) return 'wot';
  return 'cruise';
}

// ---------- valve timing diagram (SVG) ----------
const DUR = 236, ECL0 = -108, ICL0 = 118;             // illustrative durations / centerlines, crank degrees
let exhAdj = 0;                                        // adjustable exhaust cam gear, + = advanced
const ecl = () => ECL0 - exhAdj;
const X0 = 30, X1 = 490, BASE = 188, LIFT = 140;
const px = (deg) => X0 + (deg + 270) / 540 * (X1 - X0);
const lift = (deg, c) => { const d = deg - c; return Math.abs(d) > DUR / 2 ? 0 : 0.5 + 0.5 * Math.cos(2 * Math.PI * d / DUR); };
function curvePath(c) {
  let d = '';
  for (let deg = -270; deg <= 270; deg += 3) d += (d ? 'L' : 'M') + px(deg).toFixed(1) + ' ' + (BASE - lift(deg, c) * LIFT).toFixed(1);
  return d;
}
// area where both valves are open: bounded by the lower of the two curves
function overlapPath(icl) {
  const ECL = ecl(), io = icl - DUR / 2, ec = ECL + DUR / 2;
  if (ec <= io) return '';
  let d = 'M' + px(io).toFixed(1) + ' ' + BASE;
  for (let deg = io; deg <= ec; deg += 0.5) d += 'L' + px(deg).toFixed(1) + ' ' + (BASE - Math.min(lift(deg, ECL), lift(deg, icl)) * LIFT).toFixed(1);
  return d + 'L' + px(ec).toFixed(1) + ' ' + BASE + 'Z';
}
const el = (id) => document.getElementById(id);
el('exh').setAttribute('d', curvePath(ecl()));
el('int-ref').setAttribute('d', curvePath(ICL0));
let lastKey = '';
function drawValves(adv, lim) {
  const a = Math.round(adv * 2) / 2, l = Math.round(lim);
  const key = a + '|' + l + '|' + exhAdj;
  if (key === lastKey) return;
  lastKey = key;
  const icl = ICL0 - a;
  el('int').setAttribute('d', curvePath(icl));
  el('int-max').setAttribute('d', curvePath(ICL0 - l));   // furthest the gear can advance the intake
  el('ovl').setAttribute('d', overlapPath(icl));
  // the band of intake opening points the gear can reach
  el('range').setAttribute('x', px(ICL0 - l - DUR / 2).toFixed(1));
  el('range').setAttribute('width', (px(ICL0 - DUR / 2) - px(ICL0 - l - DUR / 2)).toFixed(1));
  el('r-adv').textContent = a.toFixed(1) + '°';
  el('r-lim').textContent = ((document.documentElement.lang === 'ja') ? '/ ' : 'of ') + l + '°';
  el('r-icl').textContent = Math.round(icl) + '° ATDC';
  el('exh').setAttribute('d', curvePath(ecl()));
  el('r-ovl').textContent = Math.max(0, Math.round((ecl() + DUR / 2) - (icl - DUR / 2))) + '°';
}

// exhaust cam gear (static, set once by hand)
const exhInput = document.getElementById('exh-adj');
if (exhInput) exhInput.addEventListener('input', () => {
  exhAdj = +exhInput.value;
  document.getElementById('exh-val').textContent = (exhAdj > 0 ? '+' : '') + exhAdj + '°';
});

// gear switch
document.querySelectorAll('[data-gear]').forEach((b) => {
  b.addEventListener('click', () => {
    gear = +b.dataset.gear;
    document.querySelectorAll('[data-gear]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    if (reduce) limit = gear;
  });
});

if (renderer) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0a0a0d, 11, 28);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const S = createSurface({ H: 2.0 });
  scene.add(S.group);
  const { count, U, V, pos, col, H } = S;
  const want = new Float32Array(count);              // what the engine would like, uncapped
  for (let k = 0; k < count; k++) want[k] = camAdvance(U[k], V[k]);

  const picker = createPicker(S, camera);
  const cross = createCrosshair(S, 0xffe2b0);
  // a loop around the map for when nobody is hovering
  const drive = createDrive(S, [[0.06, 0.1], [0.2, 0.25], [0.35, 0.36], [0.45, 0.3], [0.3, 0.55], [0.32, 0.88], [0.5, 0.92],
    [0.7, 0.9], [0.92, 0.85], [0.8, 0.35], [0.55, 0.2], [0.3, 0.15], [0.1, 0.12]], { samples: 200 });
  const trail = new Float32Array(count);
  // the VTEC switch: a line across the map where the low-cam table hands over to the high-cam table
  const vi = Math.round(VTEC_U * S.NX), vtecPos = new Float32Array((S.NZ + 1) * 3);
  const vtecGeo = new THREE.BufferGeometry(); vtecGeo.setAttribute('position', new THREE.BufferAttribute(vtecPos, 3));
  S.group.add(new THREE.Line(vtecGeo, new THREE.LineBasicMaterial({ color: 0x79d3ff, transparent: true, opacity: 0.9, depthWrite: false })));
  const BEYOND = new THREE.Color('#fff1c2'), CAPPED = new THREE.Color('#c0466f');

  let wide = true;
  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    wide = innerWidth > 900;
  }
  window.addEventListener('resize', resize); resize();

  const regions = [...document.querySelectorAll('[data-region]')];
  const rRpm = el('r-rpm'), rLoad = el('r-load'), src = el('r-src');
  const stage = document.querySelector('.cam-stage');
  let t = 0, last = performance.now(), ou = 0.1, ov = 0.1, hoverMix = 0, time = 0;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!reduce) { t += dt * 0.035; time += dt; }
    limit += (gear - limit) * (reduce ? 1 : 1 - Math.pow(0.02, dt));
    const big = smooth(STOCK_LIMIT, 50, limit);        // 0 on stock gear, 1 on the 50

    // operating point: cursor if on the map, else the drive
    const hit = reduce ? null : picker.pick();
    hoverMix += ((hit ? 1 : 0) - hoverMix) * 0.12;
    const auto = drive.at(t);
    const tu = hit ? hit.u : auto.u, tv = hit ? hit.v : auto.v;
    const k2 = reduce ? 1 : 0.2;
    ou += (tu - ou) * k2; ov += (tv - ov) * k2;

    const decay = Math.exp(-dt * 0.8);
    const oxw = S.toX(ou), ozw = S.toZ(ov);
    for (let k = 0; k < count; k++) {
      const adv = Math.max(0, smin(want[k], limit));
      const h = adv / MAX_ADV;
      pos[k * 3 + 1] = h * H + 0.006 * Math.sin(U[k] * 8 + time) * Math.cos(V[k] * 6 - time * 0.7);
      const dx = pos[k * 3] - oxw, dz = pos[k * 3 + 2] - ozw;
      if (dx * dx + dz * dz < 0.1) trail[k] = 1;
      trail[k] *= decay;
      const c = heatRamp(0.15 + h * 0.85);
      let r = c.r, g = c.g, b = c.b;
      // cells that want more than the stock gear allows: flagged when capped, lit when the 50 reaches them
      const over = smooth(STOCK_LIMIT - 1, STOCK_LIMIT + 4, want[k]);
      if (over > 0) {
        const tint = (1 - big) * 0.7 * over, lit = big * 0.35 * over;
        r = lerp(r, CAPPED.r, tint); g = lerp(g, CAPPED.g, tint); b = lerp(b, CAPPED.b, tint);
        r = lerp(r, BEYOND.r, lit); g = lerp(g, BEYOND.g, lit); b = lerp(b, BEYOND.b, lit);
      }
      const f = trail[k] * 0.7;
      col[k * 3] = lerp(r, 1, f); col[k * 3 + 1] = lerp(g, 0.9, f); col[k * 3 + 2] = lerp(b, 0.7, f);
    }
    S.commit();
    for (let j = 0; j <= S.NZ; j++) {
      const k = (j * (S.NX + 1) + vi) * 3;
      vtecPos[j * 3] = pos[k]; vtecPos[j * 3 + 1] = pos[k + 1] + 0.04; vtecPos[j * 3 + 2] = pos[k + 2];
    }
    vtecGeo.attributes.position.needsUpdate = true;
    cross.update(Math.round(ou * S.NX), Math.round(ov * S.NZ), 1);

    // readouts + diagram
    drawValves(advWith(ou, ov, limit), limit);
    const rpm = rpmAt(ou).toLocaleString(), load = loadAt(ov) + '%';
    if (rRpm.textContent !== rpm) rRpm.textContent = rpm;
    if (rLoad.textContent !== load) rLoad.textContent = load;
    const srcTxt = (document.documentElement.lang === 'ja') ? (hoverMix > 0.5 ? 'カーソル位置' : '走行データを再生中') : (hoverMix > 0.5 ? 'Your cursor' : 'Following a drive');
    if (src.textContent !== srcTxt) src.textContent = srcTxt;
    const reg = regionAt(ou, ov);
    regions.forEach((r) => r.classList.toggle('on', r.dataset.region === reg));

    // placement: map on the left on wide screens, on top on narrow ones
    S.group.position.set(wide ? -3.4 : 0, wide ? 0 : 1.2, 0);
    S.group.rotation.y = -0.45 + 0.05 * Math.sin(time * 0.2);
    camera.position.set(wide ? -0.5 : 0, wide ? 8.5 : 10.5, wide ? 13.5 : 15);
    camera.lookAt(wide ? -2.2 : 0, wide ? 0.4 : -0.6, 0);
    const rect = stage.getBoundingClientRect();
    canvas.style.opacity = clamp(rect.bottom / innerHeight, 0, 1).toFixed(3);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
} else {
  drawValves(20, gear);
}
