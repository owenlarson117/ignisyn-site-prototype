// Ignisyn prototype: the home page built around a 3D fuel (VE) map, RPM x load.
// Opening screen: the finished map, with a cursor interaction (three modes to compare).
// Tuning section (one screen, plays on its own; click a step or use the controls): stock -> base map -> log 1 -> revision 1 -> log 2 -> revision 2 -> final.
// During the logs the map switches to an error view: cells a drive passed through are coloured
// by how far fueling was off (red lean, blue rich, green on target), like a correction table.
import * as THREE from 'three';
import { smooth, lerp, clamp, makeRenderer, heatRamp, createSurface, createPicker, createCrosshair, createLog, simulateDrive, blurGrid, camAdvance, CAM_MAX_ADV, rpmAt, loadAt } from './mapcore.js';

const canvas = document.getElementById('gl');
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const renderer = makeRenderer(canvas);

if (renderer) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0a0a0d, 11, 28);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const S = createSurface();
  scene.add(S.group);
  const { count, U, V, pos, col, H } = S;

  // ---------- fuel maps (h units 0..1; VE% = 35 + h * 75) ----------
  const veAt = (h) => 35 + h * 75;
  const hump = (u) => Math.exp(-((u - 0.7) ** 2) / 0.08);
  const trueMap = (u, v) => 0.2 + 0.62 * Math.pow(v, 0.85) * (0.7 + 0.3 * hump(u)) + 0.08 * hump(u) - 0.05 * (1 - v) * (1 - u);
  const stockMap = (u, v) => {
    const h2 = Math.exp(-((u - 0.64) ** 2) / 0.07);
    return 0.18 + 0.5 * Math.pow(v, 0.9) * (0.72 + 0.28 * h2) + 0.06 * h2 - 0.05 * (1 - v) * (1 - u);
  };
  // How far the base map is from what this car actually needs (map minus true).
  // Negative = map too low = lean. Broad, smooth areas, a few percent each.
  const G = (u, v, cu, cv, s) => Math.exp(-((u - cu) ** 2 + (v - cv) ** 2) / s);
  // Bolt-ons (intake, header, cam gear) move more air than the base assumes, so most of the
  // map reads lean. Top-end WOT is kept rich in the base on purpose, so it reads rich.
  const topWot = (u, v) => smooth(0.62, 0.8, u) * smooth(0.82, 0.95, v);
  // fraction off: about 5-10% lean across the map, about 6% rich at top-end WOT
  const errFrac = (u, v) => {
    const lean = -(0.075 + 0.025 * Math.sin(u * 4.2 + 0.6) * Math.cos(v * 3.1));
    return lerp(lean, 0.06, topWot(u, v));
  };
  const err0 = new Float32Array(count);
  for (let k = 0; k < count; k++) err0[k] = errFrac(U[k], V[k]) * trueMap(U[k], V[k]);

  // ---------- two simulated datalogs (K20, naturally aspirated) ----------
  // [seconds, rpm start, rpm end, load% (t, rpm)]. Sampled at 10 Hz with sensor noise.
  const wot = () => 96;                              // NA: wide open throttle sits near full load
  const wave = (base, amp, f) => (t) => base + amp * Math.sin(t * f);
  // Log 1: idle, pull away through 1st and 2nd, town cruise, lift, then a WOT pull in 3rd and overrun.
  const log1 = createLog(S, simulateDrive([
    [3, 800, 820, () => 18], [3, 850, 3400, () => 46], [0.4, 3400, 2100, (t) => lerp(46, 22, t)],
    [3.5, 2100, 3600, () => 40], [0.4, 3600, 2500, (t) => lerp(40, 22, t)], [12, 2500, 2700, wave(30, 4, 20)],
    [3, 2700, 1700, () => 12], [6, 1700, 2300, wave(28, 3, 13)], [0.5, 2300, 3000, (t) => lerp(28, 24, t)],
    [0.4, 3000, 3050, (t) => lerp(24, 96, t)], [6, 3050, 8100, wot], [0.4, 8100, 7800, (t) => lerp(96, 12, t)],
    [4, 8000, 3000, () => 11], [6, 3000, 2600, wave(29, 3, 9)]
  ], 7));
  // Log 2: highway, a passing tip-in, an on-ramp at part throttle, then a WOT pull in 4th to redline.
  const log2Samples = simulateDrive([
    [14, 3000, 3200, wave(34, 4, 17)], [3, 3200, 4300, (t) => lerp(36, 70, smooth(0, 0.3, t))], [4, 4300, 3300, () => 30],
    [5, 3300, 5400, wave(58, 5, 8)], [0.4, 5400, 4000, (t) => lerp(58, 22, t)], [6, 4000, 2900, () => 27],
    [0.4, 2700, 2750, (t) => lerp(27, 96, t)], [8, 2750, 8250, wot], [0.4, 8250, 7950, (t) => lerp(96, 11, t)],
    [4, 8100, 3500, () => 10], [8, 3500, 3200, wave(33, 3, 11)]
  ], 19);
  const log2 = createLog(S, log2Samples, { color: 0xcfe9ff });

  // How strongly each cell gets corrected: hit cells, blended out into their neighbours
  // so corrections never leave steps in the map.
  const mask = (log) => { const m = new Float32Array(count); for (let k = 0; k < count; k++) m[k] = log.hits[k] > 0 ? 1 : 0; return m; };
  const spread = (m, r, gain) => blurGrid(m, S.NX, S.NZ, r).map((x) => clamp(x * gain, 0, 1));
  const m1 = mask(log1), m2 = mask(log2), mAll = m1.map((x, k) => Math.max(x, m2[k]));
  const w1 = spread(m1, 3, 2.2), w2 = spread(m2, 3, 2.2), wAll = spread(mAll, 5, 1.8);

  // ---------- story timeline (stage units) ----------
  // 0 request | 1 base | 2 log 1 | 3 revision 1 | 4 log 2 | 5 revision 2 | 6 final | 7 timing | 8 cam
  const STAGES = 9;
  // Revisions: a radar-style beam sweeps the table once; each cell updates as the beam passes it.
  const sweep1 = (s) => clamp((s - 3.08) / 0.8, 0, 1), sweep2 = (s) => clamp((s - 5.08) / 0.8, 0, 1);
  const theta = new Float32Array(count);   // each cell's angle around the table centre, 0..1
  for (let k = 0; k < count; k++) theta[k] = (Math.atan2(-(V[k] - 0.5) * S.D, (U[k] - 0.5) * S.W) / (2 * Math.PI) + 1.25) % 1;
  const passed = (pr, k) => smooth(theta[k] - 0.02, theta[k] + 0.02, pr * 1.04);
  const beamN = 48, beamPos = new Float32Array(beamN * 3);
  const beamGeo = new THREE.BufferGeometry(); beamGeo.setAttribute('position', new THREE.BufferAttribute(beamPos, 3));
  const beamMat = new THREE.LineBasicMaterial({ color: 0x8dffc4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const beamDots = new THREE.PointsMaterial({ color: 0x8dffc4, size: 0.1, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  S.group.add(new THREE.Line(beamGeo, beamMat), new THREE.Points(beamGeo, beamDots));
  function updateBeam(pr, vis) {
    beamMat.opacity = vis; beamDots.opacity = vis;
    if (vis <= 0.001) return;
    const a = (pr * 1.04 - 0.25) * 2 * Math.PI;           // matches theta's zero
    const dx = Math.cos(a), dz = -Math.sin(a);
    const tEdge = Math.min(S.W / 2 / Math.max(1e-6, Math.abs(dx)), S.D / 2 / Math.max(1e-6, Math.abs(dz)));
    for (let i = 0; i < beamN; i++) {
      const t = (i / (beamN - 1)) * tEdge, x = dx * t, z = dz * t;
      beamPos[i * 3] = x; beamPos[i * 3 + 1] = mapHeightUV(clamp(x / S.W + 0.5, 0, 1), clamp(0.5 - z / S.D, 0, 1)) + 0.07; beamPos[i * 3 + 2] = z;
    }
    beamGeo.attributes.position.needsUpdate = true;
  }
  const polish = (s) => smooth(6.05, 6.6, s) * 0.9; // final smoothing pass over everything driven

  // ---------- the other tables: ignition timing (with knock) and intake cam ----------
  // Timing in degrees: more advance at light load and higher RPM, less under boost.
  const timingDeg = (u, v) => 10 + 28 * smooth(0, 0.55, u) * (1 - 0.62 * v) + 4 * (1 - v);
  const timingH = (deg) => (deg - 4) / 42;
  // Knock seen in log 2's 4th-gear pull: high load, low-mid RPM, just as boost comes in.
  const knock = log2Samples.filter(([u, v]) => v > 0.85 && u > 0.38 && u < 0.6);
  const kU = knock.reduce((a, [u]) => a + u, 0) / knock.length, kV = knock.reduce((a, [, v]) => a + v, 0) / knock.length;
  const PULL_DEG = 2;
  const knockPos = new Float32Array(knock.length * 3);
  const knockGeo = new THREE.BufferGeometry(); knockGeo.setAttribute('position', new THREE.BufferAttribute(knockPos, 3));
  const knockMat = new THREE.PointsMaterial({ color: 0xff3b3b, size: 0.42, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  S.group.add(new THREE.Points(knockGeo, knockMat));
  const camH = (u, v) => 0.12 + 0.8 * camAdvance(u, v) / CAM_MAX_ADV;

  // ---------- cursor modes ----------
  const params = new URLSearchParams(location.search);
  let mode = params.get('hover') || 'cell';
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.mode === mode);
    b.addEventListener('click', () => {
      mode = b.dataset.mode;
      document.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    });
  });
  const picker = createPicker(S, camera);
  const cross = createCrosshair(S);
  // The whole map (and everything drawn on it) at three-quarter size.
  const MAP_SCALE = 0.75;
  S.group.scale.setScalar(MAP_SCALE);
  S.group.traverse((o) => { if (o.isPoints) o.material.size *= MAP_SCALE; });
  const readout = document.getElementById('readout');
  let clientX = 0, clientY = 0;
  window.addEventListener('pointermove', (e) => { clientX = e.clientX; clientY = e.clientY; });
  const heat = new Float32Array(count);
  let hover = 0, hx = 0, hz = 0, hu = 0, hv = 0, crossVis = 0;

  // ---------- scroll ----------
  const tuning = document.getElementById('tuning');
  const stageEls = [...document.querySelectorAll('.stage')];
  const badge = document.getElementById('map-status');
  const bar = document.getElementById('stage-bar');
  const legendHeat = document.getElementById('legend-heat'), legendErr = document.getElementById('legend-err'), legendKnock = document.getElementById('legend-knock'), legendName = document.getElementById('legend-name');
  let sSmooth = 0, entrySmooth = 0;
  // The story runs on a clock, not on scroll. sPlay is the position in stage units.
  // Clicking a step (or prev/next) plays that step and holds at its end; Play carries on from there.
  const DUR = [4.5, 5, 7, 5.5, 7, 5.5, 5, 7, 6];   // seconds per step
  const END = STAGES - 0.001, HOLD = 0.84;         // a held step stops before the next one starts to blend in
  // With reduced motion (e.g. Windows "Animation effects" off) the story still plays, as a slideshow:
  // each step cuts straight to its settled state and holds, with no morphs or sweeps in between.
  let sPlay = reduce ? 0.6 : 0, playing = true, holdStage = -1, slideT = 0;
  const playBtn = document.getElementById('st-play'), prevBtn = document.getElementById('st-prev'), nextBtn = document.getElementById('st-next');
  function scrollState() {
    const r = tuning.getBoundingClientRect();
    return {
      entry: clamp(1 - r.top / innerHeight, 0, 1),
      s: sPlay,
      exit: clamp(r.bottom / innerHeight, 0, 1)
    };
  }

  let wide = true, ar = 1;   // ar: window shape against the 16:10 the layout was drawn at
  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    wide = innerWidth > 820;
    ar = clamp(innerWidth / innerHeight / 1.6, 0.6, 1.4);
    // a narrower window has less room beside the text, so the map shrinks with it
    S.group.scale.setScalar(MAP_SCALE * (wide ? Math.min(1, ar) : 1));
  }
  window.addEventListener('resize', resize); resize();

  const camA = new THREE.Vector3(), camB = new THREE.Vector3(), look = new THREE.Vector3();
  const tmp = new THREE.Color();
  const LEAN = new THREE.Color('#ff4d5e'), RICH = new THREE.Color('#4da6ff'), OK = new THREE.Color('#3ddc97'), DIM = new THREE.Color('#3a3e4a');
  let time = 0, last = performance.now();
  const curH = new Float32Array(count);   // current map height per vertex (h units)

  // ---------- click a step to go straight to it ----------
  // The page jumps to that step and the map morphs directly from what you were looking at,
  // skipping the steps in between (so Final -> Base map is one clean morph).
  const fromY = new Float32Array(count), fromC = new Float32Array(count * 3);
  let jump = 1, snap = false, maxSeen = -1;
  const stageTarget = [0.6, 1.95, 2.95, 3.95, 4.95, 5.95, 6.9, 7.95, 8.95];  // a settled point in each step
  function goToStage(i) {
    for (let k = 0; k < count; k++) fromY[k] = pos[k * 3 + 1];
    fromC.set(col);
    jump = reduce ? 1 : 0; snap = true;
    holdStage = i; slideT = 0;
    if (reduce) { sPlay = stageTarget[i]; playing = false; } else { sPlay = i + 0.02; playing = true; }
  }
  stageEls.forEach((el, i) => {
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', ((document.documentElement.lang === 'ja') ? 'ステップを表示: ' : 'Show step: ') + el.querySelector('h3').textContent);
    el.addEventListener('click', (ev) => { if (ev.target.closest('a')) return; goToStage(i); });
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); goToStage(i); } });
  });

  const curStage = () => Math.floor(clamp(sPlay, 0, END));
  if (prevBtn) prevBtn.addEventListener('click', () => goToStage(Math.max(0, curStage() - 1)));
  if (nextBtn) nextBtn.addEventListener('click', () => goToStage(Math.min(STAGES - 1, curStage() + 1)));
  if (playBtn) playBtn.addEventListener('click', () => {
    if (playing) { playing = false; return; }
    if (sPlay >= END - 0.01) goToStage(0);          // finished: start over
    holdStage = -1; playing = true;
  });

  // height of the map at (u, v): nearest vertex this frame (log dots sit on the surface)
  const mapHeightUV = (u, v) => curH[Math.round(v * S.NZ) * (S.NX + 1) + Math.round(u * S.NX)] * H;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!reduce) time += dt;
    const st = scrollState();
    if (playing && reduce && st.entry > 0.6 && st.exit > 0.6) {   // slideshow: hold each step, then cut to the next
      slideT += dt;
      if (slideT >= DUR[curStage()]) {
        slideT = 0;
        const next = curStage() + 1;
        if (next >= STAGES) { sPlay = END; playing = false; } else { sPlay = stageTarget[next]; snap = true; }
      }
      st.s = sPlay;
    } else if (playing && st.entry > 0.6 && st.exit > 0.6) {   // only runs while the section is on screen
      sPlay += dt / DUR[curStage()];
      const end = holdStage >= 0 ? Math.max(holdStage + HOLD, stageTarget[holdStage]) : END;
      if (sPlay >= end) { sPlay = end; playing = false; }
      st.s = sPlay;
    }
    if (playBtn) { const t = ((document.documentElement.lang === 'ja') ? (playing ? '一時停止' : sPlay >= END - 0.01 ? 'もう一度' : '再生') : (playing ? 'Pause' : sPlay >= END - 0.01 ? 'Replay' : 'Play')); if (playBtn.textContent !== t) playBtn.textContent = t; }
    const follow = reduce ? 1 : 1 - Math.pow(0.001, dt);
    if (snap) { entrySmooth = st.entry; sSmooth = st.s; snap = false; }   // after a click, no tween through other steps
    entrySmooth += (st.entry - entrySmooth) * follow;
    sSmooth += (st.s - sSmooth) * follow;
    if (jump < 1) jump = Math.min(1, jump + dt / 0.8);
    const e = smooth(0, 1, entrySmooth), s = sSmooth;

    const tuned = smooth(1, 1.8, s);
    const p1 = clamp((s - 2) / 0.9, 0, 1), p2 = clamp((s - 4) / 0.9, 0, 1);
    const pr1 = sweep1(s), pr2 = sweep2(s), cp = polish(s);
    const sweeping = pr1 > 0 && pr1 < 1 ? pr1 : pr2 > 0 && pr2 < 1 ? pr2 : -1;
    const errView = e * smooth(1.85, 2.05, s) * (1 - smooth(6.0, 6.5, s));
    const toTiming = e * smooth(6.85, 7.25, s), toCam = e * smooth(7.9, 8.3, s);
    const knockVis = e * smooth(7.25, 7.45, s) * (1 - smooth(7.75, 7.95, s));
    const pulled = smooth(7.5, 7.85, s);

    // cursor
    const hit = reduce ? null : picker.pick();
    if (hit) { hx += (hit.x - hx) * 0.3; hz += (hit.z - hz) * 0.3; hu = hit.u; hv = hit.v; }
    hover += ((hit ? 1 : 0) - hover) * 0.1;
    const decay = Math.exp(-dt * 1.1);

    let errSum = 0, errN = 0;
    for (let k = 0; k < count; k++) {
      const u = U[k], v = V[k];
      const tru = trueMap(u, v);
      // error left in this cell after the corrections it has had
      const seen1 = p1 >= log1.hitAt[k], seen2 = p2 >= log2.hitAt[k];
      const err = err0[k] * (1 - 0.8 * passed(pr1, k) * w1[k]) * (1 - 0.85 * passed(pr2, k) * w2[k]) * (1 - cp * wAll[k]);
      const tunedH = lerp(stockMap(u, v), tru + err, tuned);
      let h = lerp(tru, tunedH, e);
      // morph into the timing table (pulling timing where it knocked), then the cam table
      if (toTiming > 0) {
        const deg = timingDeg(u, v) - PULL_DEG * pulled * G(u, v, kU, kV, 0.012);
        h = lerp(h, timingH(deg), toTiming);
      }
      if (toCam > 0) h = lerp(h, camH(u, v), toCam);
      // opening screen breathing
      h += (1 - e) * 0.01 * Math.sin(u * 7 + time * 1.2) * Math.cos(v * 5 - time * 0.8);
      // cursor: ripple mode
      if (mode === 'ripple' && hover > 0.01) {
        const dx = pos[k * 3] - hx, dz = pos[k * 3 + 2] - hz, d = Math.sqrt(dx * dx + dz * dz);
        h += hover * 0.045 * Math.exp(-d * d / 2.2) * Math.cos(d * 5.5 - time * 5);
      }
      curH[k] = h;
      pos[k * 3 + 1] = h * H;

      // colour
      const c = heatRamp(h * 1.02);
      let r = c.r, g = c.g, b = c.b;
      if (errView > 0) {
        // dim the map, then paint logged cells by their error
        r = lerp(r, DIM.r, errView); g = lerp(g, DIM.g, errView); b = lerp(b, DIM.b, errView);
        if (seen1 || seen2) {
          const pct = err / tru;                                   // fraction off
          const mag = clamp(Math.abs(pct) / 0.09, 0, 1);
          tmp.copy(OK).lerp(pct < 0 ? LEAN : RICH, smooth(0.15, 0.6, mag));
          r = lerp(r, tmp.r, errView); g = lerp(g, tmp.g, errView); b = lerp(b, tmp.b, errView);
          errSum += Math.abs(pct); errN++;
        }
      }
      // radar trail: cells the beam just passed glow briefly
      if (sweeping >= 0 && errView > 0) {
        const behind = (sweeping * 1.04 - theta[k] + 1) % 1;
        if (behind < 0.07) { const f = (1 - behind / 0.07) * 0.55 * errView; r = lerp(r, 0.6, f); g = lerp(g, 1, f); b = lerp(b, 0.78, f); }
      }
      // where timing was pulled: tint cool so the change reads
      if (toTiming > 0 && pulled > 0) {
        const f = pulled * toTiming * (1 - toCam) * G(u, v, kU, kV, 0.012);
        r = lerp(r, 0.47, f); g = lerp(g, 0.83, f); b = lerp(b, 1, f);
      }
      // cursor: trail mode leaves a fading wake of lit cells
      if (mode === 'trail') {
        if (hover > 0.5) {
          const dx = pos[k * 3] - hx, dz = pos[k * 3 + 2] - hz;
          if (dx * dx + dz * dz < 0.12) heat[k] = 1;
        }
        heat[k] *= decay;
        if (heat[k] > 0.01) { r = lerp(r, 0.85, heat[k] * 0.8); g = lerp(g, 0.95, heat[k] * 0.8); b = lerp(b, 1, heat[k] * 0.8); }
      } else heat[k] = 0;
      col[k * 3] = r; col[k * 3 + 1] = g; col[k * 3 + 2] = b;
    }
    if (jump < 1) {   // blend from the step you clicked away from
      const j = smooth(0, 1, jump);
      for (let k = 0; k < count; k++) {
        pos[k * 3 + 1] = lerp(fromY[k], pos[k * 3 + 1], j);
        const c = k * 3;
        col[c] = lerp(fromC[c], col[c], j); col[c + 1] = lerp(fromC[c + 1], col[c + 1], j); col[c + 2] = lerp(fromC[c + 2], col[c + 2], j);
      }
    }
    S.commit();

    // drive traces
    log1.update(p1, mapHeightUV, 0.85 * e * (s > 1.95 ? 1 : 0) * (1 - 0.7 * smooth(3.6, 4.0, s)) * (1 - smooth(6.0, 6.4, s)), e * (s > 2 && p1 < 1 ? 0.9 : 0));
    updateBeam(Math.max(0, sweeping), sweeping >= 0 ? 0.95 * e : 0);
    knockMat.opacity = knockVis * (0.65 + 0.35 * Math.sin(time * 9));
    if (knockVis > 0.001) {
      knock.forEach(([u, v], i) => { knockPos[i * 3] = S.toX(u); knockPos[i * 3 + 1] = mapHeightUV(u, v) + 0.08; knockPos[i * 3 + 2] = S.toZ(v); });
      knockGeo.attributes.position.needsUpdate = true;
    }
    log2.update(p2, mapHeightUV, 0.85 * e * (s > 3.95 ? 1 : 0) * (1 - smooth(6.0, 6.4, s)), e * (s > 4 && p2 < 1 ? 0.9 : 0));

    // cursor: cell mode crosshair + readout
    const cellMode = mode === 'cell' && hover > 0.05;
    crossVis += ((cellMode ? hover : 0) - crossVis) * 0.2;
    const ci = Math.round(hu * S.NX), cj = Math.round(hv * S.NZ);
    cross.update(ci, cj, crossVis);
    if (readout) {
      if (cellMode) {
        const k = cj * (S.NX + 1) + ci;
        const ja = (document.documentElement.lang === 'ja');
        const val = toCam > 0.5 ? (ja ? 'カム ' : 'cam ') + camAdvance(hu, hv).toFixed(1) + '°'
          : toTiming > 0.5 ? (ja ? '点火時期 ' : 'timing ') + (curH[k] * 42 + 4).toFixed(1) + '°'
          : 'VE ' + Math.round(veAt(curH[k])) + '%';
        readout.textContent = rpmAt(hu).toLocaleString() + (ja ? ' rpm · 負荷 ' + loadAt(hv) + '% · ' : ' rpm · ' + loadAt(hv) + '% load · ') + val;
        readout.style.transform = 'translate(' + (clientX + 16) + 'px,' + (clientY + 16) + 'px)';
        readout.style.opacity = hover.toFixed(2);
      } else readout.style.opacity = 0;
    }

    // placement
    const heroX = wide ? 3.8 * ar : 0, tunX = wide ? -4.8 * ar : 0;   // further right on the opening screen, further left beside the steps
    S.group.position.x = lerp(heroX, tunX, e);
    S.group.position.y = wide ? 0 : lerp(2.6, 1.9, e);   // on a phone the text is below, so lift the map clear of it
    S.group.rotation.y = lerp(-0.5 + 0.08 * Math.sin(time * 0.15), -0.35 + (s / STAGES) * 0.4, e);
    // turn the map around for the timing step so the high-load edge (where it knocked) faces you
    S.group.rotation.y += Math.PI * 0.85 * toTiming * (1 - toCam);
    camA.set(wide ? 2.5 : 3, wide ? 6.2 : 7.5, wide ? 14.5 : 15);
    camB.set(wide ? -1.5 : 0, wide ? 11 : 12, wide ? 13 : 12);
    camera.position.copy(camA).lerp(camB, e);
    look.set(lerp(wide ? 0.2 : 0, wide ? -1.2 : 0, e), 0.2, 0);
    camera.lookAt(look);
    // Leaving the tuning screen, the map scrolls away with it (and scrolls back) instead of fading out in place.
    canvas.style.transform = 'translateY(' + ((st.exit - 1) * innerHeight).toFixed(1) + 'px)';
    renderer.render(scene, camera);

    // panel
    const idx = Math.floor(clamp(st.s, 0, STAGES - 0.001));
    if (st.entry > 0.6) maxSeen = Math.max(maxSeen, idx);
    stageEls.forEach((el, i) => { el.classList.toggle('active', i === idx && st.entry > 0.6); el.classList.toggle('seen', i <= maxSeen); });
    if (bar) bar.style.transform = 'scaleX(' + (st.s / STAGES).toFixed(3) + ')';
    const showErr = errView > 0.5;
    if (legendHeat) legendHeat.hidden = showErr;
    if (legendErr) legendErr.hidden = !showErr;
    if (legendKnock) legendKnock.hidden = !(knockVis > 0.3);
    if (legendName) { const nm = toCam > 0.5 ? (((document.documentElement.lang === 'ja') ? 'カム' : 'Cam')) : toTiming > 0.5 ? (((document.documentElement.lang === 'ja') ? '点火時期' : 'Timing')) : 'VE'; if (legendName.textContent !== nm) legendName.textContent = nm; }
    if (legendHeat && knockVis > 0.3) legendHeat.hidden = true;
    if (badge) {
      const avg = errN ? (errSum / errN * 100).toFixed(1) : '0.0';
      let label = (document.documentElement.lang === 'ja') ? '燃料マップ' : 'Fuel map';
      if (st.entry > 0.6) {
        label = ['Your current map', 'Our base map', 'Log 1 · avg error ' + avg + '%', pr1 < 1 ? 'Revision 1 · updating table ' + Math.round(pr1 * 100) + '%' : 'Revision 1 · avg error ' + avg + '%',
          'Log 2 · avg error ' + avg + '%', pr2 < 1 ? 'Revision 2 · updating table ' + Math.round(pr2 * 100) + '%' : 'Revision 2 · avg error ' + avg + '%', 'Final · on target',
          pulled > 0.5 ? 'Timing · pulled ' + PULL_DEG + '° there' : knockVis > 0.3 ? 'Knock · ' + rpmAt(kU).toLocaleString() + ' rpm, ' + loadAt(kV) + '% load' : 'Ignition timing map',
          'Intake cam map'][idx];
        if (document.documentElement.lang === 'ja') label = ['今のマップ', 'ベースマップ', 'ログ 1 · 平均誤差 ' + avg + '%', pr1 < 1 ? '修正 1 · テーブル更新中 ' + Math.round(pr1 * 100) + '%' : '修正 1 · 平均誤差 ' + avg + '%',
          'ログ 2 · 平均誤差 ' + avg + '%', pr2 < 1 ? '修正 2 · テーブル更新中 ' + Math.round(pr2 * 100) + '%' : '修正 2 · 平均誤差 ' + avg + '%', '完成 · 目標どおり',
          pulled > 0.5 ? '点火時期 · ' + PULL_DEG + '° 遅角' : knockVis > 0.3 ? 'ノック · ' + rpmAt(kU).toLocaleString() + ' rpm、負荷 ' + loadAt(kV) + '%' : '点火時期マップ',
          '吸気カムマップ'][idx];
      }
      if (badge.textContent !== label) badge.textContent = label;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
