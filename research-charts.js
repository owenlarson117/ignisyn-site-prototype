// Dyno-sheet charts for the Research page.
// Each <figure class="dyno" data-chart='{...}'> gets an inline SVG drawn from its JSON spec.
// Spec: { type: "range" | "bars", log: bool, min, max, ticks: [..], fmt: "x" | "n" | "ns",
//         rows: [{ label, v | lo/hi/mid, kind: "gsn" | "other" | "alt" }], groups: optional [{ label, rows }] }
(function () {
  var NS = 'http://www.w3.org/2000/svg';
  var COLORS = { gsn: '#ffb35c', other: '#79d3ff', alt: '#8a8580' };
  function el(name, attrs, text) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function fmt(v, f, whole) {
    if (f === 'x') return (v >= 10 || (whole && v === Math.round(v)) ? String(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(1)) + '\u00d7';
    if (f === 'ns') return Math.round(v) + ' ns';
    return Math.round(v).toLocaleString('en-US');
  }
  // Row label, right-aligned against the plot; long labels wrap onto two lines.
  function label(svg, text, xr, cy, cls, maxChars) {
    var t = el('text', { x: xr, y: cy, class: cls, 'text-anchor': 'end' });
    var lines = [text];
    if (text.length > (maxChars || 15)) {
      var cut = text.indexOf(', ') > 0 ? text.indexOf(', ') + 1 : text.lastIndexOf(' ', Math.ceil(text.length / 2) + 3);
      if (cut > 0) lines = [text.slice(0, cut).trim(), text.slice(cut).trim()];
    }
    lines.forEach(function (ln, i) {
      t.appendChild(el('tspan', { x: xr, dy: i === 0 ? (lines.length > 1 ? -6 : 0) : 14 }, ln));
    });
    svg.appendChild(t);
  }
  function draw(fig) {
    var s = JSON.parse(fig.getAttribute('data-chart'));
    // Draw at the figure's real width so the text stays readable on phones.
    var W = Math.round(Math.max(300, Math.min(640, fig.clientWidth || 560)));
    var narrow = W < 440;
    var L = narrow ? 92 : 128, R = 18, top = 22, rowH = s.type === 'range' ? 42 : 28, gap = 12;
    var CH = 7.3; // approx. width of one 12px mono character
    var wrapAt = narrow ? 11 : 15;
    var groups = s.groups || [{ label: null, rows: s.rows }];
    if (s.compact) rowH = 20;
    var nRows = 0; groups.forEach(function (g) { nRows += g.rows.length + (g.label && !s.compact ? 0.8 : 0); });
    var plotH = nRows * rowH + (groups.length - 1) * gap;
    var H = top + plotH + 26;
    var x0 = L, x1 = W - R;
    function X(v) {
      if (s.log) return x0 + (Math.log10(v) - Math.log10(s.min)) / (Math.log10(s.max) - Math.log10(s.min)) * (x1 - x0);
      return x0 + (v - s.min) / (s.max - s.min) * (x1 - x0);
    }
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': fig.getAttribute('aria-label') || '' });
    // graph-paper grid
    var g = el('g', { class: 'grid' });
    if (s.log) {
      for (var d = Math.log10(s.min); d < Math.log10(s.max); d++) {
        for (var m = 1; m < 10; m++) {
          var v = Math.pow(10, d) * m; if (v < s.min || v > s.max) continue;
          g.appendChild(el('line', { x1: X(v), x2: X(v), y1: top, y2: top + plotH, class: m === 1 ? 'major' : 'minor' }));
        }
      }
    } else {
      var step = (s.max - s.min) / 20;
      for (var i = 0; i <= 20; i++) {
        var vv = s.min + i * step;
        g.appendChild(el('line', { x1: X(vv), x2: X(vv), y1: top, y2: top + plotH, class: i % 4 === 0 ? 'major' : 'minor' }));
      }
    }
    g.appendChild(el('line', { x1: x1, x2: x1, y1: top, y2: top + plotH, class: 'major' }));
    svg.appendChild(g);
    // ticks
    s.ticks.forEach(function (t) {
      svg.appendChild(el('text', { x: X(t), y: top + plotH + 18, class: 'tick', 'text-anchor': 'middle', translate: 'no' }, s.tickFmt === 'x' ? t + '\u00d7' : t.toLocaleString('en-US')));
    });
    // baseline marker
    if (s.base) {
      svg.appendChild(el('line', { x1: X(s.base.v), x2: X(s.base.v), y1: top - 8, y2: top + plotH, class: 'base' }));
      svg.appendChild(el('text', { x: X(s.base.v) + (X(s.base.v) - x0 < 4 ? 0 : 5), y: top - 11, class: 'baselabel', 'text-anchor': X(s.base.v) - x0 < 4 ? 'middle' : 'start' }, s.base.label));
    }
    var y = top;
    groups.forEach(function (grp, gi) {
      if (grp.label && s.compact) {
        label(svg, grp.label, L - 12, y + grp.rows.length * rowH / 2 + 4, 'rlabel', wrapAt);
      } else if (grp.label) {
        svg.appendChild(el('text', { x: 0, y: y + rowH * 0.55, class: 'glabel' }, grp.label));
        y += rowH * 0.8;
      }
      grp.rows.forEach(function (r) {
        var cy = y + rowH / 2, c = COLORS[r.kind] || COLORS.alt;
        if (!s.compact) label(svg, r.label, L - 12, cy + (s.type === 'range' ? 10 : 4), 'rlabel' + (r.kind === 'gsn' ? ' gsn' : ''), wrapAt);
        if (s.type === 'range') {
          var by = cy + 6;
          svg.appendChild(el('rect', { x: X(r.lo), y: by - 6, width: Math.max(2, X(r.hi) - X(r.lo)), height: 12, rx: 2, fill: c, 'fill-opacity': r.kind === 'gsn' ? 0.9 : 0.55 }));
          if (r.mid) svg.appendChild(el('line', { x1: X(r.mid), x2: X(r.mid), y1: by - 9, y2: by + 9, stroke: '#fff', 'stroke-width': 2 }));
          var lab = fmt(r.lo, s.fmt, true) + '\u2013' + fmt(r.hi, s.fmt, true) + (r.mid ? '  \u00b7  ' + (s.midWord || 'median') + ' ' + fmt(r.mid, s.fmt, true) : '');
          var lx = X(r.lo), fits = lx + lab.length * CH <= W - 2;
          svg.appendChild(el('text', { x: fits ? lx : W - 2, y: by - 11, class: 'val', 'text-anchor': fits ? 'start' : 'end', translate: 'no' }, lab));
        } else {
          var xs = X(s.log ? s.min : s.min), xe = X(r.v);
          svg.appendChild(el('rect', { x: xs, y: cy - (s.compact ? 6 : 7), width: Math.max(2, xe - xs), height: s.compact ? 12 : 14, rx: 2, fill: c, 'fill-opacity': r.kind === 'gsn' ? 0.9 : 0.55 }));
          var vt = fmt(r.v, s.fmt), out = xe + 8 + vt.length * CH <= W - 2;
          svg.appendChild(el('text', { x: out ? xe + 8 : xe - 6, y: cy + 4, class: 'val' + (out ? '' : ' in'), 'text-anchor': out ? 'start' : 'end', translate: 'no' }, vt));
        }
        y += rowH;
      });
      y += gap;
    });
    var old = fig.querySelector('svg, .axis-note');
    while (old) { fig.removeChild(old); old = fig.querySelector('svg, .axis-note'); }
    fig.insertBefore(svg, fig.firstChild);
    if (s.axis) {
      var note = document.createElement('p');
      note.className = 'axis-note';
      note.textContent = s.axis;
      fig.insertBefore(note, svg.nextSibling);
    }
    fig.setAttribute('data-w', W);
  }
  function figs() { return Array.prototype.slice.call(document.querySelectorAll('figure.dyno[data-chart]')); }
  function init() {
    figs().forEach(draw);
    var t;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        figs().forEach(function (f) { if (Math.abs((f.clientWidth || 0) - (+f.getAttribute('data-w') || 0)) > 30) draw(f); });
      }, 200);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
