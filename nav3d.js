/* ====== 3D Bottom Nav + Tabs for Fantzawya Control Center ====== */
(function () {
  const nav = document.getElementById('controlNav');
  if (!nav) return;
  const links = [...nav.querySelectorAll('a[href^="#"]')];
  const panes = links.map(a => document.getElementById(a.getAttribute('href').slice(1)));

  // أول 3 تابات = الإعدادات (فورم الحفظ)، الباقي = الإدارة
  const SETTINGS_COUNT = 3;
  const $ = id => document.getElementById(id);
  const settingsOnly = [$('settingsSection'), document.querySelector('#settingsForm .actions')];
  const adminOnly = [$('adminOverview'), document.querySelector('.admin-toolbar'), $('adminSummary')];

  links.forEach(a => {
    const label = a.textContent.trim();
    a.innerHTML = '<span class="ico">' + (a.dataset.icon || '•') + '</span><span class="lbl">' + label + '</span>';
  });

  const pill = document.createElement('span');
  pill.className = 'nav-pill';
  nav.prepend(pill);

  let current = -1;

  function movePill() {
    const a = links[current];
    if (!a || !a.offsetWidth) return;
    pill.style.left = a.offsetLeft + 'px';
    pill.style.width = a.offsetWidth + 'px';
    const target = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
  }

  function activate(i) {
    if (i < 0 || i >= links.length) i = 0;
    const isSettings = i < SETTINGS_COUNT;
    current = i;

    panes.forEach((p, j) => {
      if (!p) return;
      p.classList.toggle('tab-hidden', j !== i);
      if (j === i) {
        p.classList.remove('tab-in');
        void p.offsetWidth;
        p.classList.add('tab-in');
      }
    });
    settingsOnly.forEach(el => el && el.classList.toggle('tab-hidden', !isSettings));
    adminOnly.forEach(el => el && el.classList.toggle('tab-hidden', isSettings));
    links.forEach((a, j) => {
      a.classList.toggle('active', j === i);
      a.setAttribute('aria-current', j === i ? 'page' : 'false');
    });
    movePill();
  }

  links.forEach((a, i) => {
    a.addEventListener('click', e => {
      e.preventDefault();
      activate(i);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      history.replaceState(null, '', a.getAttribute('href'));
    });
    // ميلان 3D مع حركة الماوس
    a.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const r = a.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      a.style.setProperty('--ry', (x * 22).toFixed(1) + 'deg');
      a.style.setProperty('--rx', (-y * 22).toFixed(1) + 'deg');
    });
    a.addEventListener('pointerleave', () => {
      a.style.setProperty('--rx', '0deg');
      a.style.setProperty('--ry', '0deg');
    });
  });

  // الناف مخفي لحد تسجيل الدخول، فالبيل بتتظبط أول ما يظهر
  new ResizeObserver(movePill).observe(nav);
  window.addEventListener('resize', movePill);

  const fromHash = links.findIndex(a => a.getAttribute('href') === location.hash);
  activate(fromHash >= 0 ? fromHash : 0);
})();
