(() => {
  const api = window.api;
  const $ = (s) => document.querySelector(s);
  const rail = $('#rail');
  const titleEl = $('#title');
  const subEl = $('#sub');
  const root = document.documentElement;

  let S = { games: [], settings: {} };
  let sel = 0;
  let busy = false;
  let curTitle = null;
  let modalOpen = false;

  const THEMES = {
    aurora: { name: 'Aurora', base: [5, 9, 20], cols: [[0, 255, 200], [80, 120, 255], [160, 60, 255], [0, 180, 255]] },
    sunset: { name: 'Zachód', base: [18, 6, 15], cols: [[255, 110, 60], [255, 50, 120], [140, 60, 255], [255, 190, 80]] },
    ocean:  { name: 'Ocean',  base: [2, 11, 26], cols: [[0, 150, 255], [0, 220, 230], [30, 60, 200], [120, 200, 255]] },
    nebula: { name: 'Nebula', base: [7, 4, 15], cols: [[190, 70, 255], [60, 80, 255], [255, 80, 170], [90, 200, 255]] },
    mono:   { name: 'Mono',   base: [8, 10, 16], cols: [[200, 210, 230], [120, 130, 160], [80, 90, 120], [170, 180, 200]] },
  };

  const items = () => [{ plus: true }, ...S.games];

  /* ---------- dźwięk ---------- */
  let actx = null;
  function tick(freq = 880, dur = 0.05, vol = 0.025) {
    if (!S.settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
      o.connect(g).connect(actx.destination);
      o.start();
      o.stop(actx.currentTime + dur);
    } catch {}
  }

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg) {
    const t = $('#toast');
    t.classList.remove('hidden');
    t.style.animation = 'none';
    void t.offsetWidth;
    t.style.animation = '';
    t.textContent = msg;
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  /* ---------- tytuł z animacją liter ---------- */
  function setTitle(text) {
    if (text === curTitle) return;
    curTitle = text;
    [...titleEl.children].forEach((o) => {
      o.classList.add('out');
      setTimeout(() => o.remove(), 380);
    });
    const w = document.createElement('div');
    w.className = 'word';
    [...text].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch;
      s.style.animationDelay = i * 22 + 'ms';
      w.appendChild(s);
    });
    titleEl.appendChild(w);
  }
  function setSub(text) {
    subEl.style.animation = 'none';
    void subEl.offsetWidth;
    subEl.style.animation = '';
    subEl.textContent = text;
  }
  function fmtLast(ts) {
    const d = new Date(ts);
    const days = Math.floor((Date.now() - ts) / 86400000);
    const hm = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    if (days <= 0) return 'dzisiaj, ' + hm;
    if (days === 1) return 'wczoraj, ' + hm;
    return d.toLocaleDateString('pl-PL');
  }
  function fmtTime(ms) {
    const min = Math.floor((ms || 0) / 60000);
    const h = Math.floor(min / 60);
    return h ? `${h} h ${min % 60} min` : `${min} min`;
  }
  function fmtPlay(it) {
    if (!it.lastPlayed && !it.playTime) return 'Jeszcze nie grano';
    return `Czas gry: ${fmtTime(it.playTime)}` + (it.lastPlayed ? `  ·  Ostatnio: ${fmtLast(it.lastPlayed)}` : '');
  }
  function updateBanner(it) {
    const bn = $('#banner');
    const btn = $('#bnPlay');
    const del = $('#bnDel');
    if (it.plus) {
      setTitle(S.games.length ? 'Dodaj aplikację' : 'Dodaj pierwszą grę');
      setSub('');
      del.classList.add('hidden');
      btn.innerHTML = '<span>+</span><b>Dodaj</b>';
      bn.style.setProperty('--bn', '20,30,60');
    } else {
      setTitle(it.name);
      setSub('Grane: ' + fmtTime(it.playTime));
      del.classList.remove('hidden');
      btn.innerHTML = '<span>&#9654;</span><b>Graj</b>';
      const c = (it.colors && it.colors[0]) || [60, 90, 180];
      bn.style.setProperty('--bn', `${Math.round(c[0] * 0.45)},${Math.round(c[1] * 0.45)},${Math.round(c[2] * 0.45)}`);
    }
  }

  /* ---------- pasek ---------- */
  function render() {
    rail.innerHTML = '';
    items().forEach((it, i) => {
      const d = document.createElement('div');
      d.className = 'tile glass' + (it.plus ? ' plus' : '');
      if (it.plus) {
        d.innerHTML = '<div class="plusg">+</div><div class="plabel">Dodaj .exe</div>';
      } else {
        const img = document.createElement('img');
        img.className = 'ic';
        img.draggable = false;
        if (it.icon) img.src = it.icon;
        d.appendChild(img);
        const del = document.createElement('button');
        del.className = 'tdel';
        del.title = 'Usuń z biblioteki';
        del.textContent = '✕';
        del.addEventListener('click', (e) => {
          e.stopPropagation();
          select(i);
          doRemove();
        });
        d.appendChild(del);
      }
      d.addEventListener('click', () => (i === sel ? activate() : select(i)));
      d.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        select(i);
        if (!it.plus) showCtx(e.clientX, e.clientY);
      });
      rail.appendChild(d);
    });
    select(Math.min(sel, items().length - 1), true);
  }

  function layout() {
    const W = 140, WS = 240, G = 26;
    const vw = innerWidth;
    let left = 0, x = 0;
    const tiles = [...rail.children];
    tiles.forEach((t, k) => {
      const w = k === sel ? WS : W;
      if (k === sel) x = vw / 2 - (left + w / 2);
      left += w + G;
      t.classList.toggle('sel', k === sel);
      t.dataset.d = Math.min(Math.abs(k - sel), 2);
    });
    rail.style.transform = `translateX(${x}px)`;
  }

  function select(i, instant) {
    const n = items().length;
    i = Math.max(0, Math.min(n - 1, i));
    const changed = i !== sel;
    sel = i;
    layout();
    const it = items()[sel];
    updateBanner(it);
    applyTarget(it);
    setGameBg(it);
    if (changed && !instant) tick(660 + sel * 18);
  }
  const move = (d) => select(sel + d);

  /* ---------- tło: tło gry z ikony ---------- */
  let flip = false;
  let lastBgKey = null;
  function setGameBg(it) {
    const key = it.plus || !S.settings.dynamicBg ? 'none' : it.id + (it.icon || '');
    if (key === lastBgKey) return;
    lastBgKey = key;
    const a = flip ? $('#g1') : $('#g2');
    const b = flip ? $('#g2') : $('#g1');
    flip = !flip;
    if (key !== 'none' && it.icon) {
      a.style.backgroundImage = `url("${it.icon}")`;
      a.classList.add('on');
    } else a.classList.remove('on');
    b.classList.remove('on');
  }

  /* ---------- tło: animowane płótno ---------- */
  const cv = $('#canvas');
  const ctx = cv.getContext('2d');
  let cw = 0, ch = 0;
  const cur = { base: [...THEMES.aurora.base], cols: THEMES.aurora.cols.map((c) => [...c]) };
  let target = { base: cur.base, cols: cur.cols };
  const parts = Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.6 + 0.4, s: Math.random() * 0.00004 + 0.00001, p: Math.random() * 6 }));

  function resize() {
    cw = Math.floor(innerWidth / 2);
    ch = Math.floor(innerHeight / 2);
    cv.width = cw;
    cv.height = ch;
    layout();
  }
  function applyTarget(it) {
    if (!it.plus && S.settings.dynamicBg && it.colors) {
      const c0 = it.colors[0];
      target = { cols: it.colors, base: [Math.round(c0[0] * 0.1), Math.round(c0[1] * 0.1), Math.round(c0[2] * 0.1)] };
    } else {
      const t = THEMES[S.settings.theme] || THEMES.aurora;
      target = { cols: t.cols, base: t.base };
    }
  }
  const lerp = (a, b, k) => a + (b - a) * k;

  function frame(t) {
    for (let i = 0; i < 3; i++) cur.base[i] = lerp(cur.base[i], target.base[i], 0.04);
    for (let c = 0; c < 4; c++) for (let i = 0; i < 3; i++) cur.cols[c][i] = lerp(cur.cols[c][i], target.cols[c][i], 0.04);

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgb(${cur.base.map(Math.round).join(',')})`;
    ctx.fillRect(0, 0, cw, ch);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const x = cw * (0.5 + 0.38 * Math.sin(t * 0.00013 * (i + 1) + i * 2));
      const y = ch * (0.5 + 0.35 * Math.cos(t * 0.00011 * (i + 2) + i));
      const r = Math.max(cw, ch) * (0.38 + 0.08 * Math.sin(t * 0.0002 + i));
      const c = cur.cols[i].map(Math.round).join(',');
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${c},0.5)`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }
    for (let r = 0; r < 3; r++) {                       // fale jak w menu PS5
      ctx.beginPath();
      ctx.moveTo(0, ch);
      for (let x = 0; x <= cw; x += 10) {
        const y = ch * (0.62 + 0.07 * r) + Math.sin(x * 0.006 + t * 0.0004 * (r + 1) + r * 2) * ch * 0.05 + Math.sin(x * 0.013 - t * 0.0003) * ch * 0.02;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(cw, ch);
      ctx.closePath();
      ctx.fillStyle = `rgba(255,255,255,${0.025 + r * 0.012})`;
      ctx.fill();
    }
    for (const p of parts) {                            // unoszące się cząsteczki
      p.y -= p.s * 16;
      if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
      const a = 0.25 + 0.25 * Math.sin(t * 0.002 + p.p);
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.beginPath();
      ctx.arc(p.x * cw, p.y * ch, p.r, 0, 6.283);
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }

  /* ---------- akcje ---------- */
  function handleAdd(r) {
    if (!r) return;
    S = r.state;
    render();
    if (r.added) {
      const idx = S.games.findIndex((g) => g.id === r.sel);
      if (idx >= 0) select(idx + 1);
      toast(r.added === 1 ? 'Dodano do biblioteki' : `Dodano ${r.added} pozycji`);
      tick(990, 0.12, 0.035);
    } else if (r.dup) toast('Ta gra jest już w bibliotece');
  }
  async function doAdd() {
    handleAdd(await api.addDialog());
  }
  async function paste() {
    toast('Szukam pliku .exe w schowku…');
    const r = await api.pasteExe();
    if (!r.added && !r.dup) toast('Schowek nie zawiera pliku .exe (skopiuj plik w Eksploratorze lub wklej ścieżkę)');
    handleAdd(r);
  }
  function showLaunching(g) {
    $('#lText').textContent = 'Uruchamianie: ' + g.name;
    $('#launching').classList.remove('hidden');
  }
  function hideLaunching() {
    $('#launching').classList.add('hidden');
  }
  async function launch() {
    const g = items()[sel];
    if (!g || g.plus || busy) return;
    busy = true;
    showLaunching(g);
    tick(520, 0.25, 0.04);
    const r = await api.launch(g.id);
    if (!r.ok) {
      hideLaunching();
      toast(r.error || 'Nie udało się uruchomić gry');
      busy = false;
      return;
    }
    S = r.state;
    setTimeout(() => { hideLaunching(); busy = false; }, 3200);
  }
  function activate() {
    if (items()[sel].plus) doAdd();
    else launch();
  }

  /* ---------- modal ---------- */
  function modal({ title, text = '', input = null, ok = 'OK' }) {
    return new Promise((resolve) => {
      modalOpen = true;
      $('#mTitle').textContent = title;
      $('#mText').textContent = text;
      const inp = $('#mInput');
      inp.classList.toggle('hidden', input === null);
      if (input !== null) inp.value = input;
      $('#mOk').textContent = ok;
      $('#modal').classList.remove('hidden');
      if (input !== null) setTimeout(() => { inp.focus(); inp.select(); }, 50);
      const done = (v) => {
        modalOpen = false;
        $('#modal').classList.add('hidden');
        $('#mOk').onclick = $('#mCancel').onclick = inp.onkeydown = null;
        resolve(v);
      };
      $('#mOk').onclick = () => done(input !== null ? inp.value : true);
      $('#mCancel').onclick = () => done(null);
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') done(inp.value);
        if (e.key === 'Escape') done(null);
      };
    });
  }
  async function doRename() {
    const g = items()[sel];
    if (!g || g.plus) return;
    const v = await modal({ title: 'Zmień nazwę', text: 'Nazwa wyświetlana w launcherze i w menu Start.', input: g.name, ok: 'Zapisz' });
    if (v && v.trim()) {
      curTitle = null;
      S = await api.rename(g.id, v);
      render();
    }
  }
  async function doRemove() {
    const g = items()[sel];
    if (!g || g.plus) return;
    const v = await modal({ title: 'Odinstalować z launchera?', text: `„${g.name}” zniknie z launchera (plik gry zostaje na dysku).`, ok: 'Odinstaluj' });
    if (v) {
      S = await api.remove(g.id);
      curTitle = null;
      lastBgKey = null;
      render();
    }
  }

  /* ---------- menu kontekstowe ---------- */
  function showCtx(x, y) {
    const g = items()[sel];
    if (!g || g.plus) return;
    const c = $('#ctx');
    c.innerHTML = '';
    const add = (label, fn, cls) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (cls) b.className = cls;
      b.onclick = () => { hideCtx(); fn(); };
      c.appendChild(b);
    };
    add('▶  Uruchom', launch);
    add('✎  Zmień nazwę', doRename);
    add('📂  Pokaż w folderze', () => api.openFolder(g.id));
    add('🗑  Odinstaluj', doRemove, 'danger');
    c.classList.remove('hidden');
    c.style.left = Math.min(x, innerWidth - 250) + 'px';
    c.style.top = Math.min(y, innerHeight - 220) + 'px';
  }
  function hideCtx() { $('#ctx').classList.add('hidden'); }
  function ctxAtTile() {
    const t = rail.children[sel];
    if (!t) return;
    const r = t.getBoundingClientRect();
    showCtx(r.left + r.width / 2, r.bottom - 30);
  }

  /* ---------- ustawienia ---------- */
  const settingsEl = $('#settings');
  const TOGGLES = [
    ['dynamicBg', 'Tło z kolorów ikony gry', 'Tło dopasowuje się do wybranej gry'],
    ['autostart', 'Autostart z Windows', 'Launcher uruchamia się po zalogowaniu'],
    ['startMenu', 'Skróty w menu Start i wyszukiwarce', 'Każda gra jest do znalezienia w wyszukiwarce Windows'],
    ['fullscreen', 'Pełny ekran', ''],
    ['minimizeOnLaunch', 'Minimalizuj podczas gry', 'Po zamknięciu gry launcher wraca'],
    ['sound', 'Dźwięki nawigacji', ''],
  ];
  function buildSettings() {
    const s = S.settings;
    let h = '<h2>Ustawienia</h2><h4>Motyw tła</h4><div class="chips">';
    for (const [k, t] of Object.entries(THEMES)) h += `<button class="chip ${s.theme === k ? 'on' : ''}" data-theme="${k}">${t.name}</button>`;
    h += '</div><h4>Liquid glass</h4>';
    h += `<div class="srow"><span>Przezroczystość szkła<small id="glassVal">${s.glass}%</small></span></div>`;
    h += `<input type="range" id="glassRange" min="0" max="100" value="${s.glass}">`;
    h += '<h4>System</h4>';
    for (const [k, label, sm] of TOGGLES) {
      h += `<div class="srow"><span>${label}${sm ? `<small>${sm}</small>` : ''}</span><div class="switch ${s[k] ? 'on' : ''}" data-key="${k}"></div></div>`;
    }
    h += '<h4>Biblioteka</h4><button class="sbtn" id="btnIcons">Odśwież ikony i skróty</button>';
    settingsEl.innerHTML = h;
  }
  settingsEl.addEventListener('click', async (e) => {
    const chip = e.target.closest('.chip');
    const sw = e.target.closest('.switch');
    if (chip) {
      S = await api.setSetting('theme', chip.dataset.theme);
      applyTarget(items()[sel]);
      buildSettings();
    } else if (sw) {
      const k = sw.dataset.key;
      S = await api.setSetting(k, !S.settings[k]);
      if (k === 'dynamicBg') { lastBgKey = null; select(sel, true); }
      buildSettings();
    } else if (e.target.id === 'btnIcons') {
      toast('Odświeżam ikony…');
      S = await api.refreshIcons();
      render();
      toast('Gotowe');
    }
  });
  settingsEl.addEventListener('input', async (e) => {
    if (e.target.id === 'glassRange') {
      const v = +e.target.value;
      $('#glassVal').textContent = v + '%';
      root.style.setProperty('--glass', v / 100);
      S.settings.glass = v;
    }
  });
  settingsEl.addEventListener('change', (e) => {
    if (e.target.id === 'glassRange') api.setSetting('glass', +e.target.value);
  });
  function toggleSettings(force) {
    const open = force !== undefined ? force : settingsEl.classList.contains('hidden');
    if (open) buildSettings();
    settingsEl.classList.toggle('hidden', !open);
  }
  function applySettings() {
    root.style.setProperty('--glass', (S.settings.glass ?? 100) / 100);
  }

  /* ---------- wejście: klawiatura, mysz, pad, drag&drop ---------- */
  addEventListener('keydown', (e) => {
    if (modalOpen) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'v') { e.preventDefault(); paste(); return; }
    const settingsOpen = !settingsEl.classList.contains('hidden');
    switch (e.key) {
      case 'Escape': hideCtx(); toggleSettings(false); break;
      case 's': case 'S': toggleSettings(); break;
      case 'F11': e.preventDefault(); api.win('fs').then((r) => r && (S = r)); break;
    }
    if (settingsOpen) return;
    switch (e.key) {
      case 'ArrowRight': case 'd': case 'D': move(1); break;
      case 'ArrowLeft': case 'a': case 'A': move(-1); break;
      case 'Home': select(0); break;
      case 'End': select(items().length - 1); break;
      case 'Enter': case ' ': e.preventDefault(); activate(); break;
      case 'Delete': doRemove(); break;
      case 'F2': doRename(); break;
      case 'm': case 'M': case 'ContextMenu': ctxAtTile(); break;
    }
  });
  let wheelAcc = 0, wheelLast = 0;
  addEventListener('wheel', (e) => {
    if (!settingsEl.classList.contains('hidden') || modalOpen) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const now = performance.now();
    if (now - wheelLast > 300) wheelAcc = 0;
    wheelAcc += d;
    if (Math.abs(wheelAcc) >= 50 && now - wheelLast > 110) {
      move(wheelAcc > 0 ? 1 : -1);
      wheelAcc = 0;
      wheelLast = now;
    }
  }, { passive: true });
  addEventListener('click', (e) => { if (!e.target.closest('#ctx')) hideCtx(); });
  addEventListener('resize', resize);
  document.addEventListener('mousemove', (e) => {
    const g = e.target.closest && e.target.closest('.glass');
    if (!g) return;
    const r = g.getBoundingClientRect();
    g.style.setProperty('--mx', ((e.clientX - r.left) / r.width) * 100 + '%');
    g.style.setProperty('--my', ((e.clientY - r.top) / r.height) * 100 + '%');
  });

  let dragDepth = 0;
  addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('#drop').classList.remove('hidden'); });
  addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.add('hidden'); } });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('#drop').classList.add('hidden');
    const paths = [...e.dataTransfer.files].map((f) => api.pathFor(f)).filter(Boolean);
    if (!paths.length) return;
    const r = await api.addPaths(paths);
    if (!r.added && !r.dup) toast('To nie jest plik .exe');
    handleAdd(r);
  });

  const edge = {};
  const press = (k, v, fn) => { if (v && !edge[k]) fn(); edge[k] = v; };
  function pollPad() {
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    for (const p of pads) {
      if (!p || modalOpen) continue;
      const x = p.axes[0] || 0;
      press('l', x < -0.6 || (p.buttons[14] && p.buttons[14].pressed), () => move(-1));
      press('r', x > 0.6 || (p.buttons[15] && p.buttons[15].pressed), () => move(1));
      press('a', p.buttons[0] && p.buttons[0].pressed, () => settingsEl.classList.contains('hidden') && activate());
      press('b', p.buttons[1] && p.buttons[1].pressed, () => { hideCtx(); toggleSettings(false); });
      press('y', p.buttons[3] && p.buttons[3].pressed, ctxAtTile);
      press('st', p.buttons[9] && p.buttons[9].pressed, () => toggleSettings());
    }
    requestAnimationFrame(pollPad);
  }

  /* ---------- zegar i zdarzenia z głównego procesu ---------- */
  function tickClock() {
    $('#clock').textContent = new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  }
  setInterval(tickClock, 10000);
  tickClock();

  api.onEvent((d) => {
    if (d.type === 'game-exit') {
      if (d.state) { S = d.state; select(sel, true); }
      hideLaunching();
      busy = false;
    }
  });

  $('#bnPlay').onclick = () => activate();
  $('#bnDel').onclick = () => doRemove();

  /* ---------- start ---------- */
  (async () => {
    S = await api.getState();
    applySettings();
    resize();
    render();
    if (S.games.length) select(1, true);
    requestAnimationFrame(frame);
    requestAnimationFrame(pollPad);
  })();
})();
