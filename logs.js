// Ignisyn prototype: log analysis section.
// A simulated K20 datalog (a WOT pull in 3rd) draws itself on its own once it's on screen. Findings pin onto
// the traces as the playhead reaches them and collect into a report list. Click a finding to jump to it; hover to scrub.
// All numbers are illustrative.

const sec = document.getElementById('logs');
const svg = document.getElementById('log-svg');
if (sec && svg) {
  const NS = 'http://www.w3.org/2000/svg';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- simulated log: 25 Hz, 6.4 s ----------
  const N = 160, T = 6.4, LIFT = 6.0;
  let seed = 5;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483646 - 0.5);
  const rpmAt = (t) => t < LIFT ? 3000 + 5100 * Math.pow(t / LIFT, 1.15) : 8100 - (t - LIFT) * 2600;
  const timeAtRpm = (r) => { let lo = 0, hi = LIFT; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (rpmAt(m) < r) lo = m; else hi = m; } return lo; };
  const tKnock = timeAtRpm(4300), tVtec = timeAtRpm(5800), tLean = timeAtRpm(6350);
  const rows = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1) * T, rpm = rpmAt(t), lift = smooth(LIFT, LIFT + 0.25, t);
    const lean = 0.8 * Math.exp(-((rpm - 6350) ** 2) / (2 * 260 ** 2)) * (1 - lift);
    const afr = lerp(12.75 + lean + 0.15 * smooth(7400, 8100, rpm) + noise() * 0.08, 15.6 + noise() * 0.2, lift);
    const dip = 2.5 * smooth(tKnock - 0.04, tKnock, t) * (1 - smooth(tKnock + 0.3, tKnock + 0.7, t));
    const ign = lerp(18 + 18 * smooth(3000, 6500, rpm) - dip + noise() * 0.3, 14, lift);
    const iat = 34 + 7 * Math.min(t, LIFT) / LIFT + noise() * 0.3;
    rows.push({ t, rpm, afr, tgt: t < LIFT ? 12.8 : null, ign, iat });
  }

  // ---------- chart layout ----------
  const W = 600, X0 = 76, X1 = 588, CH = 104, GAP = 18, TOP = 10;
  const charts = [
    { key: 'rpm', label: 'RPM', min: 2000, max: 9000, color: '#ffb35c', fmt: (v) => Math.round(v).toLocaleString() },
    { key: 'afr', label: 'AFR', min: 11.5, max: 16.5, color: '#79d3ff', fmt: (v) => v.toFixed(1), target: true },
    { key: 'ign', label: (document.documentElement.lang === 'ja') ? '点火時期 °' : 'Ignition °', min: 8, max: 40, color: '#ff7a45', fmt: (v) => v.toFixed(1) },
    { key: 'iat', label: 'IAT °C', min: 30, max: 44, color: '#c3a6ff', fmt: (v) => v.toFixed(0) }
  ];
  const H = TOP + charts.length * (CH + GAP);
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  const xOf = (t) => X0 + (t / T) * (X1 - X0);
  const el = (name, attrs, parent = svg) => { const n = document.createElementNS(NS, name); for (const k in attrs) n.setAttribute(k, attrs[k]); parent.appendChild(n); return n; };

  // reveal clip: everything left of the playhead
  const defs = el('defs', {});
  const clip = el('clipPath', { id: 'log-clip' }, defs);
  const clipRect = el('rect', { x: 0, y: 0, width: X0, height: H }, clip);

  charts.forEach((c, i) => {
    const y0 = TOP + i * (CH + GAP), yOf = (v) => y0 + CH - ((v - c.min) / (c.max - c.min)) * CH;
    c.y0 = y0; c.yOf = yOf;
    el('rect', { x: X0, y: y0, width: X1 - X0, height: CH, class: 'plot-bg' });
    for (let g = 1; g < 4; g++) el('line', { x1: X0, x2: X1, y1: y0 + (CH * g) / 4, y2: y0 + (CH * g) / 4, class: 'grid' });
    el('text', { x: 8, y: y0 + CH / 2 + 4, class: 'ch-label' }).textContent = c.label;
    el('text', { x: X0 - 6, y: y0 + 10, class: 'axis', 'text-anchor': 'end' }).textContent = c.fmt(c.max);
    el('text', { x: X0 - 6, y: y0 + CH, class: 'axis', 'text-anchor': 'end' }).textContent = c.fmt(c.min);
    const g = el('g', { 'clip-path': 'url(#log-clip)' });
    if (c.target) {
      let d = ''; rows.forEach((r) => { if (r.tgt != null) d += (d ? 'L' : 'M') + xOf(r.t).toFixed(1) + ' ' + yOf(r.tgt).toFixed(1); });
      el('path', { d, class: 'target' }, g);
    }
    let d = ''; rows.forEach((r, k) => { d += (k ? 'L' : 'M') + xOf(r.t).toFixed(1) + ' ' + yOf(r[c.key]).toFixed(1); });
    el('path', { d, class: 'trace', stroke: c.color }, g);
  });
  // VTEC line across every chart
  el('line', { x1: xOf(tVtec), x2: xOf(tVtec), y1: TOP, y2: H - GAP, class: 'vtec', 'clip-path': 'url(#log-clip)' });
  // time axis
  for (let s = 0; s <= 6; s++) el('text', { x: xOf(s), y: H - 2, class: 'axis', 'text-anchor': 'middle' }).textContent = s + 's';

  // ---------- findings: pins on the traces ----------
  const rowAt = (t) => rows[clamp(Math.round((t / T) * (N - 1)), 0, N - 1)];
  const findings = [
    { id: 'vtec', t: tVtec, chart: 0, text: 'VTEC 5,800' },
    { id: 'knock', t: tKnock + 0.15, chart: 2, text: (document.documentElement.lang === 'ja') ? 'ノック: 2.5° 遅角' : 'Timing: 2.5° pulled' },
    { id: 'lean', t: tLean, chart: 1, text: (document.documentElement.lang === 'ja') ? 'リーン: 13.6 / 目標 12.8' : 'Lean: 13.6 vs 12.8' },
    { id: 'iat', t: 5.6, chart: 3, text: (document.documentElement.lang === 'ja') ? '加速中 +7°C' : '+7°C over the pull' }
  ];
  findings.forEach((f) => {
    const c = charts[f.chart], r = rowAt(f.t), x = xOf(f.t), y = c.yOf(r[c.key]);
    const g = el('g', { class: 'pin', 'data-id': f.id });
    el('circle', { cx: x, cy: y, r: 9, class: 'pin-ring' }, g);
    el('circle', { cx: x, cy: y, r: 3.5, class: 'pin-dot' }, g);
    const left = x > X1 - 150;
    const tx = left ? x - 14 : x + 14, ty = clamp(y - 14, c.y0 + 12, c.y0 + CH - 4);
    const label = el('text', { x: tx, y: ty, class: 'pin-label', 'text-anchor': left ? 'end' : 'start' }, g);
    label.textContent = f.text;
    f.g = g; f.frac = f.t / T;
  });

  // ---------- playhead + scrubbing ----------
  const head = el('line', { x1: X0, x2: X0, y1: TOP, y2: H - GAP, class: 'playhead' });
  const readout = document.getElementById('log-readout');
  const reportItems = [...document.querySelectorAll('.report li')];
  let scrubT = null;
  svg.addEventListener('pointermove', (e) => {
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    scrubT = clamp((p.x - X0) / (X1 - X0), 0, 1) * T;
  });
  svg.addEventListener('pointerleave', () => { scrubT = null; });

  // Plays on a clock. Clicking a finding stops playback and moves the playhead to it.
  const DUR = 8;                                     // seconds for the whole pull
  let pt = reduce ? 1 : 0, playing = !reduce, finished = reduce, sel = null;
  let prog = reduce ? 1 : 0, last = performance.now();
  const playBtn = document.getElementById('log-play');
  reportItems.forEach((li) => {
    const f = findings.find((x) => x.id === li.dataset.id);
    if (!f) return;
    li.tabIndex = 0; li.setAttribute('role', 'button');
    const go = () => { playing = false; sel = f.id; pt = Math.min(1, f.frac + 0.04); };
    li.addEventListener('click', go);
    li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } });
  });
  if (playBtn) playBtn.addEventListener('click', () => {
    if (playing) { playing = false; return; }
    if (pt >= 1 || finished) { pt = 0; prog = 0; finished = false; }
    sel = null; playing = true;
  });
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const r = sec.getBoundingClientRect();
    const inView = r.top < innerHeight * 0.4 && r.bottom > innerHeight * 0.6;
    if (playing && inView) { pt = Math.min(1, pt + dt / DUR); if (pt >= 1) { playing = false; finished = true; } }
    prog += (pt - prog) * (reduce ? 1 : 1 - Math.pow(0.002, dt));
    if (playBtn) { const t = ((document.documentElement.lang === 'ja') ? (playing ? '一時停止' : finished || pt >= 1 ? 'もう一度' : '再生') : (playing ? 'Pause' : finished || pt >= 1 ? 'Replay' : 'Play')); if (playBtn.textContent !== t) playBtn.textContent = t; }
    const drawn = finished ? 1 : prog;                       // once it has played through, the traces stay drawn
    const xHead = lerp(X0, X1, drawn);
    clipRect.setAttribute('width', xHead.toFixed(1));
    // scrubbing is limited to the part of the log that's been drawn
    const tShow = scrubT != null ? Math.min(scrubT, drawn * T) : prog * T;
    const xs = xOf(tShow);
    head.setAttribute('x1', xs); head.setAttribute('x2', xs);
    head.classList.toggle('scrubbing', scrubT != null);
    const row = rowAt(tShow);
    if (readout) {
      const txt = tShow.toFixed(2) + ' s · ' + Math.round(row.rpm).toLocaleString() + ' rpm · AFR ' + row.afr.toFixed(1) +
        (row.tgt ? ' / ' + row.tgt.toFixed(1) : '') + ((document.documentElement.lang === 'ja') ? ' · 点火時期 ' : ' · ign ') + row.ign.toFixed(1) + '° · IAT ' + row.iat.toFixed(0) + '°C';
      if (readout.textContent !== txt) readout.textContent = txt;
    }
    findings.forEach((f) => f.g.classList.toggle('on', finished || prog >= f.frac - 0.005));
    // report list: each item appears with its pin; at the end the whole report settles in
    reportItems.forEach((li) => {
      const f = findings.find((x) => x.id === li.dataset.id);
      li.classList.toggle('on', !!f && (finished || prog >= f.frac - 0.005));
      li.classList.toggle('sel', !!f && sel === f.id);
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
