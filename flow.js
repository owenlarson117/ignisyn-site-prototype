// Ignisyn header background: particles riding a slowly shifting flow field.
// Lives inside .hero and pauses when it's off-screen. Settings come from
// data attributes on the canvas: data-density (px² per particle),
// data-speed, and data-interactive (pointer swirls the flow).
(function () {
  var canvas = document.querySelector('.hero canvas');
  if (!canvas) return;
  var host = canvas.parentElement;
  var ctx = canvas.getContext('2d');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var density = +canvas.dataset.density || 2600;
  var baseSpeed = +canvas.dataset.speed || 0.6;
  var interactive = canvas.hasAttribute('data-interactive') && !reduce;
  var pointer = { x: 0, y: 0, on: false };
  var W, H, particles = [], t = 0, visible = true, running = false;
  var palette = ['#ff4d1a', '#ff6a2b', '#ff8a3d', '#ffb25c', '#ffc36b', '#79d3ff'];

  function resize() {
    W = host.clientWidth; H = host.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0a0a0d';
    ctx.fillRect(0, 0, W, H);
    var count = Math.round(Math.min(1200, (W * H) / density));
    particles = [];
    for (var i = 0; i < count; i++) particles.push(spawn({}));
    if (reduce) for (var k = 0; k < 200; k++) step();
  }

  function spawn(p) {
    p.x = Math.random() * W;
    p.y = Math.random() * H;
    p.life = 120 + Math.random() * 260;
    p.c = Math.random() < 0.08 ? palette[5] : palette[(Math.random() * 5) | 0];
    return p;
  }

  // smooth pseudo-noise built from layered sines
  function angle(x, y) {
    var s = 0.0016;
    return (
      Math.sin(x * s + t * 0.35) * 1.7 +
      Math.cos(y * s * 1.3 - t * 0.27) * 1.5 +
      Math.sin((x + y) * s * 0.6 + t * 0.18) * 1.2 +
      Math.cos((x - y) * s * 0.9 - t * 0.12) * 0.8
    );
  }

  function step() {
    ctx.fillStyle = 'rgba(10, 10, 13, 0.06)';
    ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var a = angle(p.x, p.y);
      var vx = Math.cos(a) * baseSpeed, vy = Math.sin(a) * baseSpeed;
      if (pointer.on) {
        var dx = p.x - pointer.x, dy = p.y - pointer.y, d2 = dx * dx + dy * dy;
        if (d2 < 40000) {
          var d = Math.sqrt(d2) || 1, f = (1 - d2 / 40000) * 2.2;
          vx += (-dy / d) * f + (dx / d) * f * 0.2; // swirl around the pointer
          vy += (dx / d) * f + (dy / d) * f * 0.2;
        }
      }
      var nx = p.x + vx, ny = p.y + vy;
      ctx.strokeStyle = p.c;
      ctx.globalAlpha = Math.min(1, p.life / 80) * 0.45;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      p.x = nx; p.y = ny;
      if (--p.life <= 0 || p.x < -5 || p.x > W + 5 || p.y < -5 || p.y > H + 5) spawn(p);
    }
    ctx.globalAlpha = 1;
    t += 0.002;
  }

  function loop() {
    if (!visible) { running = false; return; }
    step();
    requestAnimationFrame(loop);
  }
  function start() { if (!running && !reduce) { running = true; requestAnimationFrame(loop); } }

  if (interactive) {
    host.addEventListener('pointermove', function (e) {
      var r = host.getBoundingClientRect();
      pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; pointer.on = true;
    });
    host.addEventListener('pointerleave', function () { pointer.on = false; });
  }

  var rt;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(resize, 150); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (visible) start(); }).observe(host);
  }
  resize();
  start();
})();
