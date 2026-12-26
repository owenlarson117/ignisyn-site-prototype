// Shared page behaviour: mobile menu, footer year, and the quote form.
// Add ?draft to any URL to show the "Prototype draft" label
if (/[?&]draft(=|&|$)/.test(location.search)) document.documentElement.classList.add('show-draft');

(function () {
  var toggle = document.querySelector('.menu-toggle');
  var menu = document.getElementById('menu');
  if (toggle && menu) {
    toggle.addEventListener('click', function () {
      var open = menu.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open);
    });
  }

  var year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();

  var form = document.getElementById('quote-form');
  if (!form) return;

  // Pre-select the service from ?service=tune|logs
  var svc = new URLSearchParams(location.search).get('service');
  if (svc) {
    var radio = form.querySelector('input[name="service"][value="' + svc + '"]');
    if (radio) radio.checked = true;
  }

  // Show only the fields that matter for the chosen service
  function applyService() {
    var cur = (form.querySelector('input[name="service"]:checked') || {}).value || 'tune';
    form.querySelectorAll('[data-for]').forEach(function (el) {
      el.hidden = el.dataset.for.split(' ').indexOf(cur) === -1;
    });
    var details = form.querySelector('label[for="details"]');
    details.textContent = details.getAttribute('data-label-' + cur) || 'Details';
    var hint = form.querySelector('[data-hint-tune]');
    if (hint) hint.textContent = hint.getAttribute('data-hint-' + cur) || ((document.documentElement.lang === 'ja') ? '任意' : 'optional');
  }
  form.querySelectorAll('input[name="service"]').forEach(function (r) { r.addEventListener('change', applyService); });
  applyService();

  // File drop area: list chosen files and highlight on drag
  var drop = form.querySelector('.drop');
  var input = drop.querySelector('input[type="file"]');
  var list = form.querySelector('.files');
  function showFiles() {
    list.innerHTML = '';
    Array.prototype.forEach.call(input.files, function (f) {
      var li = document.createElement('li');
      li.textContent = f.name + ' (' + (f.size / 1024 / 1024).toFixed(1) + ' MB)';
      list.appendChild(li);
    });
  }
  input.addEventListener('change', showFiles);
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.remove('over'); }); });

  // Prototype only: in WordPress the forms plugin handles sending and storing uploads.
  // Until a form service is connected, "Send request" opens an email with the answers filled in.
  // Tune and log requests go to sales; general questions go to contact.
  var SALES = 'sales@ignisyn-systems.com', CONTACT = 'contact@ignisyn-systems.com';
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var status = form.querySelector('.form-status');
    var email = form.querySelector('#email');
    if (email && !email.value.trim()) { status.textContent = (document.documentElement.lang === 'ja') ? '返信のため、メールアドレスを入力してください。' : 'Please add your email so we can reply.'; email.focus(); return; }
    var lines = [], seen = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.type === 'file' || el.type === 'submit' || el.closest('[hidden]')) return;
      if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) return;
      if (!el.value) return;
      var label = el.name.charAt(0).toUpperCase() + el.name.slice(1);
      if (seen[label]) { seen[label].push(el.value); return; }
      seen[label] = [el.value]; lines.push(label);
    });
    var body = lines.map(function (k) { return k + ': ' + seen[k].join(', '); }).join('\n');
    var files = input.files.length ? ((document.documentElement.lang === 'ja') ? '\n\nこのメールに次のファイルを添付してください: ' : '\n\nPlease attach these files to this email: ') + Array.prototype.map.call(input.files, function (f) { return f.name; }).join(', ') : '';
    var svc = (form.querySelector('input[name="service"]:checked') || {}).value || 'request';
    var subject = { tune: 'Tune request', logs: 'Log analysis request', other: 'Question' }[svc] || 'Request';
    if (document.documentElement.lang === 'ja') subject += ' (日本語)';
    var TO = (svc === 'tune' || svc === 'logs') ? SALES : CONTACT;
    location.href = 'mailto:' + TO + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body + files);
    status.textContent = (document.documentElement.lang === 'ja') ? 'メールアプリが開き、入力内容が記入されます。ログファイルを添付して送信してください。' : 'Your email app should open with your answers filled in. Attach any log files there and press send.';
  });
})();

// Header turns solid once you scroll past the top (home page only)
(function () {
  var top = document.querySelector('.top.over');
  if (!top) return;
  function check() { top.classList.toggle('scrolled', window.scrollY > 40); }
  window.addEventListener('scroll', check, { passive: true });
  check();
})();

// Reveal elements as they scroll into view
(function () {
  var items = document.querySelectorAll('.reveal');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!('IntersectionObserver' in window) || reduce) {
    items.forEach(function (el) { el.classList.add('in'); });
    return;
  }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    });
  }, { threshold: 0.12 });
  items.forEach(function (el) {
    var sibs = Array.prototype.filter.call(el.parentElement.children, function (c) { return c.classList.contains('reveal'); });
    el.style.transitionDelay = (sibs.indexOf(el) * 80) + 'ms';
    io.observe(el);
  });
})();

// Feed arrows scroll the strip by about one card
(function () {
  var feed = document.querySelector('.feed');
  if (!feed) return;
  document.querySelectorAll('.feed-controls .round').forEach(function (b) {
    b.addEventListener('click', function () {
      var card = feed.querySelector('.post-card');
      var step = card ? card.getBoundingClientRect().width + 16 : 300;
      feed.scrollBy({ left: step * +b.dataset.dir, behavior: 'smooth' });
    });
  });
})();

// Pages with an animated map: say so when the device has animation effects turned off,
// because the animations are cut down there and can look stuck.
(function () {
  if (!document.getElementById('gl') || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try { if (sessionStorage.getItem('motion-note-closed')) return; } catch (e) {}
  var ja = document.documentElement.lang === 'ja', win = /Windows/.test(navigator.userAgent);
  var note = document.createElement('div');
  note.className = 'motion-note';
  note.setAttribute('role', 'status');
  var text = document.createElement('p');
  if (ja) {
    text.textContent = 'お使いの端末でアニメーション効果がオフになっているため、このページのアニメーションは一部しか再生されません。' +
      (win ? 'すべて見るには、Windows の「設定 > アクセシビリティ > 視覚効果」で「アニメーション効果」をオンにして、ページを再読み込みしてください。' : 'すべて見るには、端末の設定でオンにして、ページを再読み込みしてください。');
  } else {
    text.textContent = 'Animation effects are turned off on your device, so the animations on this page do not play in full. ' +
      (win ? 'To see them, open Windows Settings > Accessibility > Visual effects, turn on Animation effects, then reload this page.' : 'To see them, turn animations on in your device settings, then reload this page.');
  }
  var close = document.createElement('button');
  close.type = 'button';
  close.textContent = ja ? '閉じる' : 'Close';
  close.addEventListener('click', function () {
    note.remove();
    try { sessionStorage.setItem('motion-note-closed', '1'); } catch (e) {}
  });
  note.appendChild(text); note.appendChild(close);
  document.body.appendChild(note);
})();
