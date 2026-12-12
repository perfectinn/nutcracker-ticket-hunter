// ==UserScript==
// @name         Ловец билетов на Щелкунчика
// @namespace    local.bolshoi.ticket-hunter
// @version      2.7.0
// @description  Выбирает сеанс, цену и количество, ждёт продажи и бронирует от 1 до 4 мест рядом или по выбору пользователя врозь без оплаты
// @author       perfectinn
// @homepageURL  https://github.com/perfectinn/nutcracker-ticket-hunter
// @supportURL   https://github.com/perfectinn/nutcracker-ticket-hunter/issues
// @match        https://ticket.bolshoi.ru/*
// @run-at       document-idle
// @grant        none
// @inject-into  page
// @noframes
// @downloadURL  https://raw.githubusercontent.com/perfectinn/nutcracker-ticket-hunter/main/nutcracker-ticket-hunter.user.js
// @updateURL    https://raw.githubusercontent.com/perfectinn/nutcracker-ticket-hunter/main/nutcracker-ticket-hunter.user.js
// @license      MIT
// ==/UserScript==

(async function () {
  'use strict';

  if (window.__bolshoiHunter?.version === '2.7.0') {
    return;
  }

  /* ==================== ОСТАНОВКА ПРЕЖНЕЙ ВЕРСИИ ==================== */

  if (window.__bolshoiHunter?.stop) {
    try {
      await window.__bolshoiHunter.stop(false);
    } catch (error) {
      console.warn(
        '[BTH] Не удалось корректно остановить прежнюю версию',
        error
      );
    }
  }

  window.__bolshoiHunter?.disposeUI?.();

  const oldStore = document.querySelector('#app')?.__vue__?.$store;

  if (
    oldStore &&
    window.__strictAdjacentGate?.originalDispatch
  ) {
    oldStore.dispatch =
      window.__strictAdjacentGate.originalDispatch;

    window.__strictAdjacentGate.active = false;
  }

  /* ==================== НАСТРОЙКИ ==================== */

  const SALE_AT = Date.parse('2026-12-09T10:00:00+03:00');
  const STORAGE_KEY = 'bolshoiHunter:v4';
  // Действие сайта, которое штатно обновляет схему мест.
  const SEATS_ACTION = 'getTariffSeats';
  const SEATS_STATE = 'openedShowSeats';

  const SHOWS = [
    ['2026-12-19', '12:00:00', '19 декабря 2026, 12:00'],
    ['2026-12-23', '19:00:00', '23 декабря 2026, 19:00'],
    ['2026-12-24', '19:00:00', '24 декабря 2026, 19:00'],
    ['2026-12-25', '12:00:00', '25 декабря 2026, 12:00'],
    ['2026-12-27', '12:00:00', '27 декабря 2026, 12:00'],
    ['2026-12-29', '12:00:00', '29 декабря 2026, 12:00'],
    ['2026-12-29', '19:00:00', '29 декабря 2026, 19:00'],
    ['2026-12-30', '12:00:00', '30 декабря 2026, 12:00'],
    ['2026-12-30', '19:00:00', '30 декабря 2026, 19:00'],
    ['2026-12-31', '12:00:00', '31 декабря 2026, 12:00'],
    ['2026-12-31', '18:00:00', '31 декабря 2026, 18:00'],
    ['2027-01-04', '19:00:00', '4 января 2027, 19:00'],
    ['2027-01-06', '12:00:00', '6 января 2027, 12:00'],
    ['2027-01-06', '19:00:00', '6 января 2027, 19:00'],
    ['2027-01-07', '12:00:00', '7 января 2027, 12:00'],
    ['2027-01-07', '19:00:00', '7 января 2027, 19:00'],
    ['2027-01-08', '19:00:00', '8 января 2027, 19:00'],
    ['2027-01-09', '12:00:00', '9 января 2027, 12:00'],
    ['2027-01-09', '19:00:00', '9 января 2027, 19:00'],
    ['2027-01-10', '12:00:00', '10 января 2027, 12:00'],
    ['2027-01-10', '19:00:00', '10 января 2027, 19:00'],
    ['2027-01-12', '12:00:00', '12 января 2027, 12:00'],
    ['2027-01-12', '19:00:00', '12 января 2027, 19:00'],
    ['2027-01-13', '12:00:00', '13 января 2027, 12:00'],
    ['2027-01-13', '19:00:00', '13 января 2027, 19:00'],
    ['2027-01-14', '12:00:00', '14 января 2027, 12:00'],
    ['2027-01-14', '19:00:00', '14 января 2027, 19:00'],
  ].map(([date, time, label]) => ({
    key: date + '|' + time,
    date,
    time,
    label,
  }));

  const PRICES = [
    3000,
    5000,
    6000,
    7000,
    8000,
    10000,
    12000,
    15000,
    20000,
    25000,
    30000,
    40000,
    50000,
    60000,
  ];

  /* ==================== СОХРАНЕНИЕ НАСТРОЕК ==================== */

  function readSettings() {
    try {
      return JSON.parse(
        localStorage.getItem(STORAGE_KEY) || '{}'
      ) || {};
    } catch (error) {
      return {};
    }
  }

  function saveSettings(patch) {
    const next = {
      ...readSettings(),
      ...patch,
    };

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(next)
      );
    } catch (error) {
      console.warn(
        '[BTH] Не удалось сохранить настройки',
        error
      );
    }

    return next;
  }

  function getSelectedShow() {
    const key =
      readSettings().selected ||
      '2026-12-24|19:00:00';

    return (
      SHOWS.find((show) => show.key === key) ||
      SHOWS.find((show) => {
        return show.key === '2026-12-24|19:00:00';
      })
    );
  }

  function getMaxPrice() {
    return Number(readSettings().maxPrice || 5000);
  }

  function getTicketCount() {
    const value = Number(readSettings().ticketCount || 2);
    if (!Number.isFinite(value)) return 2;
    return Math.min(4, Math.max(1, Math.trunc(value)));
  }

  function ticketCountText(count = getTicketCount()) {
    return count === 1
      ? '1 билет'
      : count + (readSettings().allowSplit === true ? ' билета' : ' места рядом');
  }

  function sleep(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  /* ==================== ОТКЛЮЧЕНИЕ ВРЕМЕННОГО ЛОВЦА ==================== */

  const oldCatcher = window.__nutcrackerCatcher;

  if (oldCatcher && !oldCatcher.aborted) {
    oldCatcher.aborted = true;
    clearTimeout(oldCatcher.timer);

    if (oldCatcher.worker) {
      try {
        oldCatcher.worker.terminate();
      } catch (error) {
        // Не критично.
      }
    }
  }

  document.querySelector('#nutcracker-catcher')?.remove();
  document.querySelector('#bolshoi-hunter-v3')?.remove();
  document.querySelector('#bolshoi-hunter-v4')?.remove();

  /* ==================== ПАНЕЛЬ ==================== */

  const panel = document.createElement('div');
  panel.id = 'bolshoi-hunter-v4';

  panel.innerHTML = `
    <style>
      #bolshoi-hunter-v4 {
        position:fixed; right:16px; bottom:16px; z-index:2147483647;
        max-width:calc(100vw - 32px); max-height:calc(100dvh - 32px); overflow:auto;
        border-radius:20px; background:#fffaf3; color:#33252a; color-scheme:light;
        box-shadow:0 12px 48px #29102038,0 1px 5px #29102020;
        font:14px/1.4 system-ui,sans-serif; text-align:left;
      }
      #bolshoi-hunter-v4, #bolshoi-hunter-v4 * { box-sizing:border-box }
      #bolshoi-hunter-v4 [hidden] { display:none!important }
      #bolshoi-hunter-v4 :is(button,select) {
        font:inherit; border:0; border-radius:10px; cursor:pointer; margin:0;
        padding:9px 10px; background:#f4e9e4; color:#73233c; font-weight:600;
      }
      #bolshoi-hunter-v4 button:hover { filter:brightness(.93) }
      #bolshoi-hunter-v4 :focus-visible { outline:2px solid #ca8731; outline-offset:2px }
      #bolshoi-hunter-v4 .bh-head {
        display:flex; align-items:center; background:linear-gradient(115deg,#47162c,#872c48);
        color:#fff9ef; padding:14px 16px; gap:8px;
      }
      #bolshoi-hunter-v4 .bh-title {
        flex:1; cursor:move; user-select:none; touch-action:none;
        font: bold 24px/1.15 Georgia,serif;
      }
      #bolshoi-hunter-v4 .bh-title small {
        display:block; font:600 10px/1.5 system-ui,sans-serif; text-transform:uppercase;
        letter-spacing:1.6px; color:#f2cfa0; margin-bottom:2px;
      }
      #bolshoi-hunter-v4 .bh-toggle {
        width:34px; height:34px; padding:0; background:#ffffff20; color:white; font-size:20px;
      }
      #bolshoi-hunter-v4.bh-mini .bh-head { padding:5px }
      #bolshoi-hunter-v4 #bolshoi-hunter-controls { padding:16px; display:grid; gap:13px }
      #bolshoi-hunter-v4 label { display:block; margin:0; font:600 12px/1.4 system-ui; color:#614c53 }
      #bolshoi-hunter-v4 select {
        display:block; width:100%; min-width:0; margin-top:5px; background:white;
        border:1px solid #e4d7cf; font:500 14px system-ui; color:#302329;
      }
      #bolshoi-hunter-v4 .bh-row { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px }
      #bolshoi-hunter-v4 .bh-option { display:flex; gap:10px; align-items:center; cursor:pointer }
      #bolshoi-hunter-v4 .bh-option span { flex:1; font-size:13px }
      #bolshoi-hunter-v4 .bh-option small { display:block; font:400 12px/1.45 system-ui; color:#726067 }
      #bolshoi-hunter-v4 .bh-split {
        appearance:none; width:40px; height:24px; border-radius:20px; border:none;
        padding:3px; margin:0; background:#c5b9b6; cursor:pointer;
      }
      #bolshoi-hunter-v4 .bh-split::before {
        content:""; display:block; width:18px; height:18px; border-radius:50%; background:white;
        box-shadow:0 1px 3px #0003;
      }
      #bolshoi-hunter-v4 .bh-split:checked { background:#812643 }
      #bolshoi-hunter-v4 .bh-split:checked::before { transform:translateX(16px) }
      #bolshoi-hunter-v4 .bh-status {
        white-space:pre-line; background:#f5eee6; padding:10px 12px; border-radius:10px;
        font:500 13px/1.5 system-ui; overflow-wrap:anywhere;
      }
      #bolshoi-hunter-v4 .bh-start { background:#79213e; color:white }
      #bolshoi-hunter-v4 .bh-sound-status { font-size:12px; text-align:center }
      #bolshoi-hunter-v4 .bh-sound-status:empty { display:none }
      #bolshoi-hunter-v4 .bh-split { flex-shrink:0 }
      #bolshoi-hunter-v4 summary { font-weight:600; cursor:pointer; color:#79213e }
      #bolshoi-hunter-v4 details label { margin-top:9px }
      #bolshoi-hunter-v4 .bh-person input {
        width:100%; background:white; color:#302329; padding:7px; font:14px system-ui;
        border:1px solid #e4d7cf; border-radius:8px; margin-top:4px;
      }
      #bolshoi-hunter-v4 .bh-offer { white-space:pre-line; font:500 14px/1.45 system-ui; margin-bottom:10px }
      #bolshoi-hunter-v4 .bh-yes { background:#79213e; color:white }
      #bolshoi-hunter-v4 .bh-offer-box { grid-row:1; padding-bottom:12px; border-bottom:1px solid #e4d7cf }
    </style>
    <div class="bh-head">
      <div class="bh-title"><small>Ловец билетов</small>Щелкунчик</div>
      <button type="button" class="bh-toggle" aria-controls="bolshoi-hunter-controls"></button>
    </div>
    <div id="bolshoi-hunter-controls">
      <label>Дата и время<select class="bh-show"></select></label>
      <div class="bh-row">
        <label>Лимит за билет<select class="bh-price"></select></label>
        <label>Места
          <select class="bh-count">
            <option value="1">1 билет</option>
            <option value="2">2 рядом</option>
            <option value="3">3 рядом</option>
            <option value="4">4 рядом</option>
          </select>
        </label>
      </div>
      <label class="bh-option">
        <span>Разрешить места врозь<small>Сначала ищем рядом, затем в любых рядах и секциях.</small></span>
        <input type="checkbox" role="switch" class="bh-split" aria-label="Разрешить места врозь">
      </label>
      <label class="bh-option">
        <span>Спросить перед бронью<small>Сигнал и выбор, когда появятся места</small></span>
        <input type="checkbox" class="bh-split bh-ask" role="switch" checked>
      </label>
      <details>
        <summary>Быстрое оформление</summary>
        <label><input type="checkbox" class="bh-fill"> Заполнить данные зрителей</label>
        <div class="bh-profiles" hidden>
          <small>Данные хранятся до перезагрузки вкладки. Введите их в порядке билетов.</small>
          <div class="bh-people"></div>
          <label><input type="checkbox" class="bh-pay"> Перейти к оплате после подтверждения мест</label>
        </div>
      </details>
      <div class="bh-offer-box" hidden>
        <div class="bh-offer" role="alert"></div>
        <div class="bh-row">
          <button type="button" class="bh-yes">Забронировать</button>
          <button type="button" class="bh-no">Пропустить</button>
        </div>
      </div>
      <div class="bh-status" role="status"></div>
      <div class="bh-row">
        <button type="button" class="bh-start">Запустить</button>
        <button type="button" class="bh-stop">Остановить</button>
        <button type="button" class="bh-sound">Проверить звук</button>
      </div>
      <div class="bh-sound-status" role="status"></div>
    </div>
  `;

  const panelTitle = panel.querySelector('.bh-title');
  const panelControls = panel.querySelector('#bolshoi-hunter-controls');
  const toggleButton = panel.querySelector('.bh-toggle');
  const soundButton = panel.querySelector('.bh-sound');
  const soundStatus = panel.querySelector('.bh-sound-status');
  const showSelect = panel.querySelector('.bh-show');
  const priceSelect = panel.querySelector('.bh-price');
  const countSelect = panel.querySelector('.bh-count');
  const statusNode = panel.querySelector('.bh-status');
  const splitToggle = panel.querySelector('.bh-option .bh-split');
  const ask = panel.querySelector('.bh-ask');
  const offerBox = panel.querySelector('.bh-offer-box');
  const offerText = panel.querySelector('.bh-offer');
  const accept = panel.querySelector('.bh-yes');
  const decline = panel.querySelector('.bh-no');
  const fill = panel.querySelector('.bh-fill');
  const pay = panel.querySelector('.bh-pay');
  const profiles = panel.querySelector('.bh-profiles');
  ask.checked = readSettings().askBeforeBooking !== false;
  ask.addEventListener('change', () => {
    saveSettings({ askBeforeBooking: ask.checked });
    if (!ask.checked) pay.checked = false;
    pay.disabled = !ask.checked;
  });
  pay.disabled = !ask.checked;
  fill.addEventListener('change', () => {
    profiles.hidden = !fill.checked;
    if (!fill.checked) pay.checked = false;
  });

  const people = Array.from({ length: 4 }, (_, index) => {
    const row = document.createElement('div');
    row.className = 'bh-person';
    row.innerHTML = `
      <label>Зритель ${index + 1}
        <input autocomplete="off" placeholder="Фамилия Имя Отчество">
      </label>
      <input autocomplete="off" aria-label="Документ зрителя ${index + 1}" placeholder="Серия и номер документа">
    `;
    panel.querySelector('.bh-people').appendChild(row);
    return row;
  });

  function showPeople() {
    people.forEach((row, i) => { row.hidden = i >= getTicketCount(); });
  }

  showPeople();
  const splitOption = panel.querySelector('.bh-option');
  splitToggle.checked = readSettings().allowSplit === true;
  splitOption.hidden = getTicketCount() === 1;
  function updateSeatLabels() {
    for (const option of countSelect.options) {
      if (option.value === '1') continue;
      option.textContent = option.value + (splitToggle.checked ? ' билета' : ' рядом');
    }
  }

  updateSeatLabels();
  splitToggle.addEventListener('change', () => {
    updateSeatLabels();
    saveSettings({ allowSplit: splitToggle.checked });
    if (bookingConfirmed) return;
    log(splitToggle.checked ? 'Сначала ищем рядом. Можно врозь.' : 'Только соседние места.', 'idle');
  });
  const startButton = panel.querySelector('.bh-start');
  const stopButton = panel.querySelector('.bh-stop');

  for (const show of SHOWS) {
    const option = document.createElement('option');
    option.value = show.key;
    option.textContent = show.label;
    showSelect.appendChild(option);
  }

  for (const price of PRICES) {
    const option = document.createElement('option');
    option.value = String(price);
    option.textContent =
      price.toLocaleString('ru-RU') +
      ' ₽';

    priceSelect.appendChild(option);
  }

  showSelect.value = getSelectedShow().key;

  if (!PRICES.includes(getMaxPrice())) {
    const option = document.createElement('option');

    option.value = String(getMaxPrice());
    option.textContent =
      getMaxPrice().toLocaleString('ru-RU') +
      ' ₽';

    priceSelect.appendChild(option);
  }

  priceSelect.value = String(getMaxPrice());
  countSelect.value = String(getTicketCount());

  function mountPanel() {
    if (!panel.isConnected) {
      (
        document.body ||
        document.documentElement
      ).appendChild(panel);
    }
  }

  mountPanel();

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      mountPanel,
      { once: true }
    );
  }

  /* ==================== СВОРАЧИВАНИЕ И ПЕРЕТАСКИВАНИЕ ==================== */

  const uiListeners = new AbortController();
  const uiOptions = { signal: uiListeners.signal };
  let collapsed = false;
  let bookingConfirmed = false;
  let unwatchRoute;

  function isCheckout(path) {
    return /^\/checkout(?:\/|$)/.test(path);
  }

  function positionPanel(left, top) {
    panel.style.left = Math.max(
      0, Math.min(window.innerWidth - panel.offsetWidth, left)
    ) + 'px';
    panel.style.top = Math.max(
      0, Math.min(window.innerHeight - panel.offsetHeight, top)
    ) + 'px';
  }

  function keepPanelOnScreen() {
    if (!panel.style.left) return;
    const rect = panel.getBoundingClientRect();
    positionPanel(rect.left, rect.top);
  }

  function setPanelCollapsed(value) {
    const restoreFocus = value && panelControls.contains(document.activeElement);
    collapsed = value;
    panelControls.hidden = value;
    panelTitle.hidden = value;
    panel.style.width = value ? 'auto' : '360px';
    panel.classList.toggle('bh-mini', value);

    const label = value ? 'Развернуть панель' : 'Свернуть панель';
    toggleButton.textContent = value ? (bookingConfirmed ? '✓' : '🎟') : '−';
    toggleButton.title = value && bookingConfirmed
      ? 'Билеты забронированы. ' + label
      : label;
    toggleButton.setAttribute('aria-label', toggleButton.title);
    toggleButton.setAttribute('aria-expanded', String(!value));

    keepPanelOnScreen();
    if (restoreFocus) toggleButton.focus({ preventScroll: true });
  }

  function watchCheckoutRoute(app) {
    const router = app?.$router;
    if (unwatchRoute || !router?.afterEach) return;

    unwatchRoute = router.afterEach((to, from) => {
      if (isCheckout(to.path) && !isCheckout(from.path)) {
        setPanelCollapsed(true);
      }
    });
  }

  const initialApp = document.querySelector('#app')?.__vue__;
  const openedOnCheckout = isCheckout(
    initialApp?.$route?.path || window.location.pathname
  );
  bookingConfirmed = openedOnCheckout && Boolean(readSettings().completed);
  setPanelCollapsed(openedOnCheckout);
  watchCheckoutRoute(initialApp);

  toggleButton.addEventListener('click', () => setPanelCollapsed(!collapsed));
  window.addEventListener('resize', keepPanelOnScreen, uiOptions);

  function makePanelDraggable() {
    const handle = panelTitle;
    let drag = null;

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const rect = panel.getBoundingClientRect();
      drag = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      panel.style.left = rect.left + 'px';
      panel.style.top = rect.top + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    handle.addEventListener('pointermove', (event) => {
      if (!drag) return;
      positionPanel(event.clientX - drag.x, event.clientY - drag.y);
    });

    const finishDrag = () => {
      drag = null;
    };
    handle.addEventListener('pointerup', finishDrag);
    handle.addEventListener('pointercancel', finishDrag);
  }

  makePanelDraggable();

  /* ==================== ЗВУКОВОЕ ОПОВЕЩЕНИЕ ==================== */

  let audioContext;
  let bookingSoundEndsAt = 0;

  function getAudioContext() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    audioContext ??= new AudioContext();
    return audioContext;
  }

  // Браузер может разрешить звук только после действия пользователя во вкладке.
  function unlockAudio(event) {
    if (!event.isTrusted || audioContext?.state === 'running') return;
    try {
      getAudioContext()?.resume().catch(() => {});
    } catch (error) {
      // Настройки браузера могут запрещать воспроизведение.
    }
  }

  document.addEventListener('click', unlockAudio, { ...uiOptions, capture: true });
  document.addEventListener('keydown', unlockAudio, { ...uiOptions, capture: true });

  function playBookingSound(notes = [659, 831, 1047]) {
    try {
      const context = getAudioContext();
      if (context?.state !== 'running') return false;

      const start = context.currentTime + 0.02;
      notes.forEach((frequency, index) => {
        const noteStart = start + index * 0.16;
        const noteEnd = noteStart + 0.24;
        const tone = context.createOscillator();
        const volume = context.createGain();
        tone.frequency.value = frequency;
        volume.gain.setValueAtTime(0, noteStart);
        volume.gain.linearRampToValueAtTime(0.25, noteStart + 0.025);
        volume.gain.exponentialRampToValueAtTime(0.001, noteEnd);
        tone.connect(volume).connect(context.destination);
        tone.start(noteStart);
        tone.stop(noteEnd);
      });

      return true;
    } catch (error) {
      return false;
    }
  }

  soundButton.addEventListener('click', async () => {
    soundStatus.textContent = 'Проверяю звук…';
    let played = false;
    try {
      const context = getAudioContext();
      if (context?.state === 'suspended') {
        await Promise.race([context.resume(), sleep(500)]);
      }
      played = playBookingSound();
    } catch (error) {
      // Показываем результат проверки в панели.
    }
    soundStatus.textContent = played
      ? 'Звуковое оповещение готово.'
      : 'Звук недоступен. Проверьте настройки браузера и попробуйте снова.';
  });

  /* ==================== ДИАГНОСТИКА ==================== */

  const debug = window.__bolshoiHunter = {
    version: '2.7.0',
    state: 'boot',
    running: false,
    error: null,
    lastCheckAt: null,
    lastShowId: null,
    freeCount: 0,
    pairCount: 0,
    disposeUI() {
      uiListeners.abort();
      unwatchRoute?.();
      audioContext?.close().catch(() => {});
    },
  };

  window.__bolshoiHunterPanel = panel;

  function log(text, kind = 'waiting', error = null) {
    debug.state = kind;
    debug.error = error ? String(error) : null;

    statusNode.textContent = text;

    statusNode.style.color =
      kind === 'error' ? '#a31c37' :
      kind === 'success' ? '#116344' : '#544047';
    startButton.hidden = debug.running;
    stopButton.hidden = !debug.running;
    keepPanelOnScreen();

    console.log('[BTH 2.7.0]', text);
  }

  /* ==================== СОСТОЯНИЕ ==================== */

  let runId = 0;
  let worker = null;
  let timer = null;
  let scheduleCancel = null;

  let held = [];
  let vm = null;
  let store = null;

  // Отписки от store.subscribeAction / store.watch и таймер дедлайна.
  let unsubscribers = [];
  let deadlineTimer = null;

  function unsubscribeAll() {
    for (const unsubscribe of unsubscribers) {
      try {
        unsubscribe();
      } catch (error) {
        // Не критично.
      }
    }

    unsubscribers = [];

    clearTimeout(deadlineTimer);
    deadlineTimer = null;
  }

  function cancel() {
    runId++;
    debug.running = false;

    unsubscribeAll();

    clearTimeout(timer);
    timer = null;

    if (scheduleCancel) {
      const cancelScheduledWait = scheduleCancel;
      scheduleCancel = null;
      cancelScheduledWait();
    }

    if (worker) {
      try {
        worker.terminate();
      } catch (error) {
        // Не критично.
      }

      worker = null;
    }
  }

  /* ==================== API ==================== */

  async function api(path) {
    let response;

    try {
      response = await fetch(path, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
      });
    } catch (error) {
      throw new Error(
        'Нет связи: ' + error.message
      );
    }

    if (
      response.status === 401 ||
      response.status === 403
    ) {
      throw new Error(
        'Войдите в личный кабинет'
      );
    }

    const text = await response.text();
    let data;

    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new Error(
        'Войдите в личный кабинет или повторите позже: ' +
        'сайт вернул неожиданный ответ'
      );
    }

    if (!response.ok) {
      const message =
        data.message ||
        data.error ||
        data.description ||
        '';

      throw new Error(
        'HTTP ' + response.status +
        (message ? ': ' + message : '')
      );
    }

    return data;
  }

  function ticketId(ticket) {
    return (
      ticket.ticketId ??
      ticket.ticket_id
    );
  }

  function showId(ticket) {
    return (
      ticket.showId ??
      ticket.show_id ??
      ticket.showInfo?.showId ??
      ticket.show?.showId
    );
  }

  function normalizeTitle(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* ==================== СТРОГАЯ ПРОВЕРКА СОСЕДСТВА ==================== */

  function seatDistance(a, b) {
    if (!a.coordinates || !b.coordinates) {
      return Infinity;
    }

    return Math.hypot(
      Number(a.coordinates.x) -
        Number(b.coordinates.x),
      Number(a.coordinates.y) -
        Number(b.coordinates.y)
    );
  }

  function adjacent(a, b) {
    if (!a || !b) {
      return false;
    }

    // Одно и то же место не может быть парой.
    if (String(a.seatId) === String(b.seatId)) {
      return false;
    }

    // Места должны быть в одной зоне, секции и ряду.
    if (
      a.hallRegionId !== b.hallRegionId ||
      a.hallSectionId !== b.hallSectionId ||
      String(a.seatRow ?? '') !==
        String(b.seatRow ?? '')
    ) {
      return false;
    }

    // Если указана сторона зала, она также должна совпадать.
    if (
      a.hallSideId != null &&
      b.hallSideId != null &&
      a.hallSideId !== b.hallSideId
    ) {
      return false;
    }

    const numberA = Number.parseInt(
      String(a.seatNumber),
      10
    );

    const numberB = Number.parseInt(
      String(b.seatNumber),
      10
    );

    // Без числовых номеров соседство гарантировать нельзя.
    if (
      !Number.isFinite(numberA) ||
      !Number.isFinite(numberB)
    ) {
      return false;
    }

    // Только непосредственно соседние номера:
    // 5 и 6 — можно, 5 и 7 — нельзя.
    return Math.abs(numberA - numberB) === 1;
  }

  function buildSeatGroups(free, count) {
    const groups = [];

    if (count === 1) {
      for (const seat of free) {
        groups.push({
          seats: [seat],
          sum: Number(seat.ticketPrice || 0),
          distance: 0,
        });
      }
    } else {
      for (const first of free) {
        const chosen = [first];
        let distance = 0;

        while (chosen.length < count) {
          const last = chosen[chosen.length - 1];
          const lastNumber = Number.parseInt(String(last.seatNumber), 10);

          const next = free.find((candidate) => {
            if (chosen.includes(candidate)) return false;
            const candidateNumber = Number.parseInt(String(candidate.seatNumber), 10);
            return (
              candidateNumber === lastNumber + 1 &&
              adjacent(last, candidate)
            );
          });

          if (!next) break;
          distance += seatDistance(last, next);
          chosen.push(next);
        }

        if (chosen.length === count) {
          groups.push({
            seats: chosen,
            sum: chosen.reduce(
              (total, seat) => total + Number(seat.ticketPrice || 0),
              0
            ),
            distance,
          });
        }
      }
    }

    return groups.sort((a, b) => {
      return b.sum - a.sum || a.distance - b.distance;
    });
  }

  function isFreeSeat(seat, limit) {
    const price = Number(seat.ticketPrice);

    return (
      seat.ticketState === 'free' &&
      Number.isFinite(price) &&
      price > 0 &&
      price <= limit &&
      seat.uncomfortable !== true &&
      !/СТОЯЧ|НЕУДОБНО/i.test(
        String(seat.seatNumber || '')
      )
    );
  }

  /* ==================== БРОНИРОВАНИЕ ==================== */

  function lockTill() {
    const formatted = new Date(
      Date.now() + 5 * 60 * 1000
    ).toLocaleString('sv-SE', {
      timeZone: 'Europe/Moscow',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    return Number(
      formatted
        .replace(/\D/g, '')
        .slice(0, 14)
    );
  }

  async function lockSeat(
    seat,
    targetShowId,
    tariffId
  ) {
    const requestData = {
      payload: {
        data: [{
          seat_id: seat.seatId,
          ticket_id: ticketId(seat),
          show_id: targetShowId,
          tariff_id: tariffId,
          lock_till: lockTill(),
        }],
      },
    };

    try {
      const response = await store.dispatch(
        'lockSeats',
        {
          requestData,
          seat,
        }
      );

      const status = Number(
        response?.status || 0
      );

      const result =
        response?.data?.result ??
        response?.result;

      if (result === false) {
        return false;
      }

      if (
        status &&
        (status < 200 || status >= 300)
      ) {
        return false;
      }

      // Корзину во время поиска не запрашиваем.
      // Штатное действие сайта завершилось без ошибки
      // и без явного отказа — считаем место захваченным.
      return true;
    } catch (error) {
      // Запрос мог выполниться, несмотря на ошибку.
      // Корзину не проверяем, поэтому на всякий случай
      // освобождаем место, чтобы не оставить «висящую» бронь.
      try {
        await store.dispatch(
          'unlockSeats',
          {
            ticketIds: [ticketId(seat)],
          }
        );
      } catch (unlockError) {
        // Не критично.
      }

      return false;
    }
  }

  async function releaseSeats(seats) {
    for (const seat of seats) {
      try {
        const response = await store.dispatch(
          'unlockSeats',
          {
            ticketIds: [ticketId(seat)],
          }
        );

        const status = Number(
          response?.status || 0
        );

        const result =
          response?.data?.result ??
          response?.result;

        if (
          result === false ||
          (
            status &&
            (status < 200 || status >= 300)
          )
        ) {
          throw new Error(
            'Сервер не подтвердил освобождение'
          );
        }

        held = held.filter((item) => {
          return (
            String(ticketId(item)) !==
            String(ticketId(seat))
          );
        });

        await store.dispatch(
          'setSeatState',
          {
            seatId: seat.seatId,
            state: 'free',
          }
        ).catch(() => {});
      } catch (error) {
        log(
          'Проверьте корзину: ' +
          'не удалось освободить место ' +
          seat.seatNumber,
          'error',
          error
        );
      }
    }
  }

  async function finish(
    tickets,
    targetShowId,
    selectedShow,
    approved
  ) {
    const chosen = tickets.slice();

    const sum = chosen.reduce(
      (total, seat) => {
        return (
          total +
          Number(seat.ticketPrice || 0)
        );
      },
      0
    );

    cancel();
    held = [];

    saveSettings({
      enabled: false,
      completed: true,
      userStopped: false,
      selected: selectedShow.key,
      maxPrice: getMaxPrice(),
      ticketCount: chosen.length,
    });

    const ordered = chosen.slice().sort((a, b) => parseInt(a.seatNumber, 10) - parseInt(b.seatNumber, 10));
    const together = ordered.every((seat, i) => i === 0 || adjacent(ordered[i - 1], seat));
    const description =
      '✅ Забронировано билетов: ' + chosen.length + '!\n' +
      (!together
        ? 'Обратите внимание, места врозь.\n' : '') +
      selectedShow.label + '\n' +
      chosen.map((seat) => {
        return [
          seat.hallRegionName,
          seat.hallSectionName,
          seat.seatRow != null
            ? 'ряд ' + seat.seatRow
            : '',
          'место ' + seat.seatNumber,
          seat.ticketPrice + ' ₽',
        ].filter(Boolean).join(' · ');
      }).join('\n') +
      '\nИтого: ' + sum + ' ₽.' +
      '\nОплатите заказ сразу: бронь временная.';

    log(description, 'success');
    bookingConfirmed = true;
    setPanelCollapsed(true);

    if (playBookingSound()) {
      bookingSoundEndsAt = performance.now() + 600;
    }

    document.title =
      '✅ Щелкунчик — билеты забронированы';

    try {
      await store.dispatch(
        'checkoutTickets',
        {
          showId: targetShowId,
        }
      );
    } catch (error) {
      // Переход к оформлению всё равно выполняем.
    }

    // Переход выполняется только ПОСЛЕ успешной брони.
    goToCheckout();
    if (fill.checked) prepareCheckout(chosen, sum, approved && pay.checked);
  }

  // Работаем только с видимой формой оформления после собственной брони.
  function checkoutFields(form, count) {
    const fields = new Map();
    for (const input of form.querySelectorAll('input')) {
      if (!input.getClientRects().length || input.disabled || input.readOnly ||
          !['text', 'tel', 'number'].includes(input.type)) continue;
      const label = [
        input.getAttribute('aria-label'), input.labels?.[0]?.textContent,
        input.placeholder, input.name, input.autocomplete,
      ].filter(Boolean).map(value => value.toLowerCase().replace(/[*:]/g, '').trim());
      const key = Object.keys(fieldNames).find(name =>
        label.some(value => fieldNames[name].includes(value))
      );
      if (!key) continue;
      if (!fields.has(key)) fields.set(key, []);
      fields.get(key).push(input);
    }
    if (![...fields.values()].every(list => list.length === count)) return null;
    if (!fields.has('full') && !(fields.has('first') && fields.has('last'))) return null;
    return fields;
  }

  const fieldNames = {
    full: ['фио', 'ф.и.о.', 'фамилия имя отчество', 'фио зрителя', 'fullname'],
    first: ['имя', 'given-name', 'firstname'],
    last: ['фамилия', 'family-name', 'lastname', 'surname'],
    middle: ['отчество', 'additional-name', 'middlename', 'patronymic'],
    document: ['серия и номер документа', 'серия и номер паспорта', 'серия и номер'],
    series: ['серия документа', 'серия паспорта', 'серия'],
    number: ['номер документа', 'номер паспорта'],
  };

  function checkoutValues(fields) {
    const values = new Map();
    for (const [key, inputs] of fields) {
      for (const [index, input] of inputs.entries()) {
        const [nameInput, documentInput] = people[index].querySelectorAll('input');
        const full = nameInput.value.trim();
        const [last, first, ...middle] = full.split(/\s+/);
        if (!first) return null;
        const document = documentInput.value.trim();
        const parts = document.split(/\s+/);
        const series = fields.has('series') ? parts.shift() : '';
        const data = { full, first, last, middle: middle.join(' '), document, series, number: parts.join('') };
        const value = data[key];
        if (!value && (input.required || key !== 'middle')) return null;
        if (input.value && input.value !== value) return null;
        if (input.maxLength > 0 && value.length > input.maxLength) return null;
        values.set(input, value);
      }
    }
    return values;
  }

  async function prepareCheckout(tickets, sum, redirect) {
    const run = runId;
    let entered = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      await sleep(200);
      if (run !== runId || !panel.isConnected || !fill.checked) return;
      if (!isCheckout(window.location.pathname)) {
        if (entered) return;
        continue;
      }
      entered = true;
      const forms = [...document.querySelectorAll('#app form')].filter(form => form.getClientRects().length);
      const matches = forms.map(form => ({ form, fields: checkoutFields(form, tickets.length) }))
        .filter(item => item.fields);
      if (matches.length !== 1) continue;
      const [{ form, fields }] = matches;
      const values = checkoutValues(fields);
      if (!values) break;

      for (const [input, value] of values) {
        if (input.value === value) continue;
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (!redirect) {
        statusNode.textContent += '\nПроверьте заполненные данные зрителей перед оплатой.';
        return;
      }
      await sleep(400);
      if (run !== runId || !panel.isConnected || !pay.checked || !fill.checked ||
          !form.isConnected || !isCheckout(window.location.pathname)) return;
      const correct = [...values].every(([input, value]) => input.isConnected && input.value === value);
      const text = form.innerText.replace(/[\u00a0\u202f]/g, ' ');
      const totals = [...text.matchAll(/(?:итого|к оплате)\s*:?\s*([\d ]+)(?:[,.]00)?\s*(?:₽|руб)/gi)];
      const totalMatches = totals.length === 1 && Number(totals[0][1].replace(/ /g, '')) === sum;
      const seats = [...text.matchAll(/ряд\s*(\d+)[,\s·]+место\s*(\d+)\b/gi)];
      const seatsMatch = seats.length === tickets.length && tickets.every((ticket, i) =>
        seats[i][1] === String(ticket.seatRow) && seats[i][2] === String(ticket.seatNumber)
      );
      const buttons = [...form.querySelectorAll('button')].filter(button =>
        button.getClientRects().length && !button.matches(':disabled,[aria-disabled="true"]') &&
        /^перейти к оплате$/i.test(button.innerText.trim())
      );
      if (correct && totalMatches && seatsMatch && buttons.length === 1 && form.checkValidity()) {
        buttons[0].click();
        return;
      }
      break;
    }
    toggleButton.textContent = '!';
    toggleButton.title = 'Проверьте форму и продолжите оформление вручную';
    toggleButton.setAttribute('aria-label', toggleButton.title);
    statusNode.textContent += '\nПроверьте данные зрителей и продолжите оформление вручную.';
  }

  // Открывает корзину через Vue Router, без полной перезагрузки страницы.
  function goToCheckout() {
    const vm = document.querySelector('#app')?.__vue__;

    if (isCheckout(vm?.$route?.path || window.location.pathname)) return;

    const reloadCheckout = async () => {
      const remainingSound = bookingSoundEndsAt - performance.now();
      if (remainingSound > 0) await sleep(remainingSound);
      window.location.replace('/checkout');
    };

    if (vm?.$router) {
      vm.$router.push('/checkout').catch(reloadCheckout);
    } else {
      reloadCheckout();
    }
  }

  /* ==================== ОЖИДАНИЕ ПРОДАЖ ==================== */

  function schedule(at, currentRunId) {
    return new Promise((resolve) => {
      let finished = false;

      const cleanup = () => {
        clearTimeout(timer);
        timer = null;

        if (worker) {
          try {
            worker.terminate();
          } catch (error) {
            // Не критично.
          }

          worker = null;
        }
      };

      const fire = (value) => {
        if (finished) return;

        finished = true;
        scheduleCancel = null;
        cleanup();
        resolve(value);
      };

      scheduleCancel = () => {
        fire(false);
      };

      const fallback = () => {
        if (finished) return;

        const left = at - Date.now();

        if (left <= 0) {
          fire(
            currentRunId === runId &&
            debug.running
          );

          return;
        }

        timer = setTimeout(
          fallback,
          Math.min(left, 2147000000)
        );
      };

      try {
        const source = `
          let timer = null;

          function arm(at) {
            clearTimeout(timer);

            const left = at - Date.now();

            if (left <= 0) {
              postMessage({ sale: true });
              return;
            }

            timer = setTimeout(
              () => arm(at),
              Math.min(left, 2147000000)
            );
          }

          onmessage = (event) => {
            arm(Number(event.data.at));
          };
        `;

        const url = URL.createObjectURL(
          new Blob([source], {
            type: 'text/javascript',
          })
        );

        worker = new Worker(url);
        URL.revokeObjectURL(url);

        worker.onmessage = () => {
          fire(
            currentRunId === runId &&
            debug.running
          );
        };

        worker.onerror = fallback;

        worker.postMessage({ at });
      } catch (error) {
        fallback();
      }
    });
  }

  /* ==================== ДАННЫЕ СХЕМЫ ИЗ VUEX ==================== */

  function asSeatList(value) {
    if (Array.isArray(value)) {
      return value;
    }

    if (value && typeof value === 'object') {
      if (Array.isArray(value.seats)) {
        return value.seats;
      }

      if (Array.isArray(value.data)) {
        return value.data;
      }

      return Object.values(value).filter((item) => {
        return (
          item &&
          typeof item === 'object' &&
          'seatId' in item
        );
      });
    }

    return null;
  }

  // Ищет openedShowSeats в геттерах, корневом состоянии и модулях Vuex.
  function readOpenedSeats() {
    if (!store) {
      return null;
    }

    try {
      const getters = store.getters || {};

      for (const key of Object.keys(getters)) {
        if (
          key === SEATS_STATE ||
          key.endsWith('/' + SEATS_STATE)
        ) {
          const list = asSeatList(getters[key]);

          if (list) {
            return list;
          }
        }
      }
    } catch (error) {
      // Переходим к состоянию.
    }

    const state = store.state || {};

    if (SEATS_STATE in state) {
      return asSeatList(state[SEATS_STATE]);
    }

    for (const module of Object.values(state)) {
      if (
        module &&
        typeof module === 'object' &&
        SEATS_STATE in module
      ) {
        return asSeatList(module[SEATS_STATE]);
      }
    }

    return null;
  }

  function isSeatsAction(type) {
    return (
      type === SEATS_ACTION ||
      String(type).endsWith('/' + SEATS_ACTION)
    );
  }

  function payloadValue(payload, keys) {
    if (!payload || typeof payload !== 'object') {
      return null;
    }

    const sources = [
      payload,
      payload.params,
      payload.requestData,
      payload.data,
    ];

    for (const source of sources) {
      if (!source || typeof source !== 'object') {
        continue;
      }

      for (const key of keys) {
        if (source[key] != null) {
          return source[key];
        }
      }
    }

    return null;
  }

  // true — обновление относится к целевому сеансу и тарифу,
  // false — точно к другому, null — определить нельзя.
  function updateMatchesTarget(
    payload,
    targetShowId,
    tariffId
  ) {
    const payloadShow = payloadValue(
      payload,
      ['showId', 'show_id', 'id']
    );

    const payloadTariff = payloadValue(
      payload,
      ['tariffId', 'tariff_id']
    );

    if (
      payloadTariff != null &&
      String(payloadTariff) !== String(tariffId)
    ) {
      return false;
    }

    if (payloadShow != null) {
      return (
        String(payloadShow) ===
        String(targetShowId)
      );
    }

    const params = Object.values(
      vm?.$route?.params || {}
    ).map(String);

    if (params.length) {
      return params.includes(
        String(targetShowId)
      );
    }

    return null;
  }

  function supportsActionHooks() {
    try {
      return /\bbefore\b/.test(
        String(store.subscribeAction)
      );
    } catch (error) {
      return false;
    }
  }

  /* ==================== ОСНОВНОЙ ЦИКЛ ==================== */

  async function hunt(currentRunId, selectedShow) {
    let target = null;
    let lastProblem = '';

    // Список сеансов запрашиваем, пока не найдём нужный.
    // Схему мест сами НЕ запрашиваем.
    while (
      !target &&
      debug.running &&
      currentRunId === runId
    ) {
      try {
        const shows = await api(
          '/api/v1/client/shows'
        );

        target = shows.find((show) => {
          return (
            normalizeTitle(show.showName) ===
              normalizeTitle('Щелкунчик') &&
            show.specDate === selectedShow.date &&
            String(show.startTime).slice(0, 5) ===
              selectedShow.time.slice(0, 5)
          );
        }) || null;

        debug.lastCheckAt =
          new Date().toISOString();

        if (!target) {
          log(
            'Ищу продажу: ' +
            selectedShow.label +
            '\nПроверено: ' +
            new Date().toLocaleTimeString('ru-RU')
          );
        }
      } catch (error) {
        lastProblem = error.message;

        log(
          'Повторяю проверку: ' +
          error.message,
          'waiting',
          error
        );
      }

      if (!target) {
        await sleep(1000);
      }
    }

    if (
      !debug.running ||
      currentRunId !== runId
    ) {
      return;
    }

    if (!target) {
      throw new Error(
        'Сеанс не появился в продаже. ' +
        lastProblem
      );
    }

    const targetShowId = target.showId;
    debug.lastShowId = targetShowId;

    const details = await api(
      '/api/v1/client/shows/' +
      targetShowId
    );

    const tariffs = Array.isArray(
      details.tariffs
    )
      ? details.tariffs
      : [];

    const tariff =
      tariffs.find((item) => {
        return item.isBase === true;
      }) ||
      tariffs.find((item) => {
        return item.name === 'Полный';
      });

    if (!tariff) {
      throw new Error(
        'Тариф «Полный» не найден'
      );
    }

    if (
      !debug.running ||
      currentRunId !== runId
    ) {
      return;
    }

    const waitingText =
      'Сеанс найден: ' + targetShowId +
      '\nОткройте схему зала этого сеанса.' +
      '\nЖду штатного обновления мест от сайта…';

    log(waitingText);

    // Ждём завершения: успех, остановка, ошибка или дедлайн.
    await new Promise((resolve, reject) => {
      let booking = false;
      let pending = null;
      let lastPayload = null;
      let updates = 0;
      let offered = '';
      const skipped = new Set();
      let previousTitle = '';
      const alertTitle = '🎟 Появились билеты на «Щелкунчика»';

      function clearOffer() {
        if (document.title === alertTitle) document.title = previousTitle;
        offered = '';
        offerBox.hidden = true;
        accept.onclick = null;
        decline.onclick = null;
      }

      function resetOffer() {
        skipped.clear();
        clearOffer();
      }

      const preferences = [priceSelect, countSelect, splitToggle, ask, fill, pay];
      preferences.forEach(node => node.addEventListener('change', resetOffer));
      unsubscribers.push(() => {
        resetOffer();
        preferences.forEach(node => node.removeEventListener('change', resetOffer));
      });

      function showOffer(key, seats, payload) {
        if (key === offered || skipped.has(key)) return;
        clearOffer();
        offered = key;
        previousTitle = document.title;
        document.title = alertTitle;
        const total = seats.reduce((sum, seat) => sum + Number(seat.ticketPrice), 0);
        const lines = seats.map(seat => [
          seat.hallRegionName, seat.hallSectionName,
          seat.seatRow != null ? 'ряд ' + seat.seatRow : '',
          'место ' + seat.seatNumber, seat.ticketPrice + ' ₽',
        ].filter(Boolean).join(' · '));
        offerText.textContent = [
          'Появились билеты! Забронировать?', selectedShow.label, ...lines,
          'Итого ' + total.toLocaleString('ru-RU') + ' ₽',
          pay.checked ? 'После заполнения откроется страница оплаты.' : '',
        ].filter(Boolean).join('\n');
        offerBox.hidden = false;
        setPanelCollapsed(false);
        panel.scrollTop = 0;
        playBookingSound([880, 1175]);
        accept.onclick = () => {
          if (offered !== key || !alive()) return;
          clearOffer();
          log('Проверяю выбранные места…');
          tryBook(payload, key);
        };
        decline.onclick = () => {
          skipped.add(key);
          clearOffer();
          log('Пропустили эти места. Продолжаю поиск.');
        };
      }
      let settled = false;

      const alive = () => {
        return (
          !settled &&
          debug.running &&
          currentRunId === runId
        );
      };

      const done = (error) => {
        if (settled) return;

        settled = true;
        unsubscribeAll();

        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };

      // Остановка через cancel() снимает подписки;
      // проверяем это и завершаем ожидание.
      const aliveCheck = setInterval(() => {
        if (
          !debug.running ||
          currentRunId !== runId
        ) {
          clearInterval(aliveCheck);
          done();
        }
      }, 500);

      unsubscribers.push(() => {
        clearInterval(aliveCheck);
      });

      async function tryBook(payload, approvedKey = null) {
        // Пока идёт попытка брони, новую не начинаем,
        // а запоминаем последнее обновление.
        if (booking) {
          pending = { payload };
          return;
        }

        if (!alive()) return;

        const matches = updateMatchesTarget(
          payload,
          targetShowId,
          tariff.tariffId
        );

        if (matches === false) {
          resetOffer();
          return;
        }

        const seats = readOpenedSeats();

        if (!Array.isArray(seats)) {
          resetOffer();
          log(
            waitingText +
            '\nСхема мест в хранилище сайта не найдена.'
          );
          return;
        }

        if (held.length) return;
        booking = true;

        try {
          const limit = getMaxPrice();

          const free = seats.filter((seat) => {
            const id = showId(seat);
            return (id == null || String(id) === String(targetShowId)) && isFreeSeat(seat, limit);
          });

          const count = getTicketCount();
          const groups = buildSeatGroups(free, count);

          debug.lastCheckAt =
            new Date().toISOString();

          debug.updates = updates;
          debug.freeCount = free.length;
          debug.pairCount = groups.length;
          debug.groupCount = groups.length;
          log(
            'Ищу билеты · ' + new Date().toLocaleTimeString('ru-RU') +
            '\nВ бюджете мест: ' + free.length +
            (count > 1 ? ' · Групп рядом: ' + groups.length : '')
          );

          const rejected = new Set();
          const allowSplit = () => count > 1 && splitToggle.checked &&
            readSettings().allowSplit === true;

          // Сначала пробуем обычные группы. В конце — один проход по разным местам.
          const attempts = groups.slice(0, 20);
          if (allowSplit()) {
            const unique = new Map();
            for (const seat of free) {
              if (seat.seatId != null && ticketId(seat) != null) {
                unique.set(String(seat.seatId), seat);
              }
            }
            if (unique.size >= count) {
              attempts.push({
                split: true,
                seats: [...unique.values()].sort((a, b) => b.ticketPrice - a.ticketPrice),
              });
            }
          }

          if (ask.checked) {
            if (!attempts.length) {
              if (approvedKey || offered) log('Эти места уже недоступны. Продолжаю поиск.');
              resetOffer();
              return;
            }
            const choices = attempts.map(group => {
              const selected = group.seats.slice(0, count);
              const key = JSON.stringify(selected.map(seat => [
                seat.seatId, ticketId(seat), seat.ticketPrice, seat.seatNumber,
                seat.seatRow, seat.hallSectionId, seat.hallRegionId,
              ]));
              return { group, selected, key };
            });
            for (const key of skipped) {
              if (!choices.some(choice => choice.key === key)) skipped.delete(key);
            }
            const choice = choices.find(item => item.key === (approvedKey || offered)) ||
              choices.find(item => !skipped.has(item.key));
            if (!choice) {
              clearOffer();
              return;
            }
            const { group: first, selected, key } = choice;
            if (approvedKey !== key) {
              showOffer(key, selected, payload);
              return;
            }
            attempts.splice(0, attempts.length, { ...first, seats: selected });
          }

          const redirect = Boolean(approvedKey && pay.checked);
          for (const group of attempts) {
            const capturedNow = [];
            const candidates = group.seats.filter(seat => !rejected.has(String(seat.seatId)));
            if (candidates.length < count) continue;

            const permitted = () => alive() && (!ask.checked || approvedKey) &&
              getTicketCount() === count &&
              (!group.split || allowSplit());
            for (const seat of candidates.slice(0, 20)) {
              if (!permitted() || capturedNow.length === count) break;
              if (Number(seat.ticketPrice) > getMaxPrice()) continue;

              const locked = await lockSeat(
                seat,
                targetShowId,
                tariff.tariffId
              );

              if (!locked) {
                rejected.add(String(seat.seatId));
                if (group.split) continue;
                break;
              }

              held.push(seat);
              capturedNow.push(seat);

              await store.dispatch(
                'setSeatState',
                {
                  seatId: seat.seatId,
                  state: 'selected',
                }
              ).catch(() => {});
            }

            if (capturedNow.length === count && permitted()) {
              settled = true;
              unsubscribeAll();

              await finish(
                capturedNow,
                targetShowId,
                selectedShow,
                redirect
              );

              resolve();
              return;
            }

            // Освобождаем неполный набор перед следующей попыткой.
            if (capturedNow.length) {
              await releaseSeats(capturedNow.filter(seat => held.includes(seat)));
              if (held.length) return;
            }
          }
          if (approvedKey && alive()) {
            skipped.add(approvedKey);
            log('Не удалось забронировать всю группу. Продолжаю поиск.');
          }
        } catch (error) {
          lastProblem = error.message;

          log(
            'Продолжаю: ' + error.message,
            'waiting',
            error
          );
        } finally {
          booking = false;
        }

        // Если за время попытки пришло новое обновление,
        // обрабатываем его один раз.
        if (pending && alive()) {
          const next = pending;
          pending = null;
          await tryBook(next.payload);
        }
      }

      const onSeatsUpdated = (payload) => {
        if (!alive()) return;

        updates++;
        tryBook(payload).catch((error) => {
          lastProblem = error.message;
        });
      };

      // Подписка на штатное действие сайта getTariffSeats.
      if (supportsActionHooks()) {
        unsubscribers.push(
          store.subscribeAction({
            after: (action) => {
              if (isSeatsAction(action.type)) {
                onSeatsUpdated(action.payload);
              }
            },
          })
        );
      } else {
        // Старый Vuex без хука after: запоминаем параметры
        // запроса и реагируем на изменение openedShowSeats.
        unsubscribers.push(
          store.subscribeAction((action) => {
            if (isSeatsAction(action.type)) {
              lastPayload = action.payload;
            }
          })
        );

        unsubscribers.push(
          store.watch(
            () => readOpenedSeats(),
            () => onSeatsUpdated(lastPayload)
          )
        );
      }

      // Схема уже может быть загружена — проверяем её сразу.
      if (Array.isArray(readOpenedSeats())) {
        tryBook(null).catch((error) => {
          lastProblem = error.message;
        });
      }
    });
  }

  /* ==================== ЗАПУСК И ОСТАНОВКА ==================== */

  async function start() {
    if (debug.running) {
      return;
    }

    cancel();

    debug.running = true;
    bookingConfirmed = false;
    if (collapsed) setPanelCollapsed(true);
    debug.error = null;

    const currentRunId = runId;
    const selectedShow = getSelectedShow();

    saveSettings({
      enabled: true,
      completed: false,
      userStopped: false,
      selected: selectedShow.key,
      maxPrice: getMaxPrice(),
      ticketCount: getTicketCount(),
    });

    log('Запускаю ловец…');

    try {
      for (let i = 0; i < 120; i++) {
        vm =
          document.querySelector('#app')
            ?.__vue__;

        store = vm?.$store;

        if (store) {
          break;
        }

        await sleep(250);
      }

      if (!store) {
        throw new Error(
          'Билетный интерфейс не найден. ' +
          'Откройте ' +
          'https://ticket.bolshoi.ru/shows'
        );
      }

      watchCheckoutRoute(vm);

      if (Date.now() < SALE_AT) {
        log(
          '⏳ Ожидаю начала продаж\n' +
          selectedShow.label +
          '\nСтарт: 09.12.2026 в 10:00 МСК.'
        );

        const started = await schedule(
          SALE_AT,
          currentRunId
        );

        if (!started) {
          return;
        }
      }

      if (
        !debug.running ||
        currentRunId !== runId
      ) {
        return;
      }

      await hunt(currentRunId, selectedShow);
    } catch (error) {
      if (
        !debug.running ||
        currentRunId !== runId
      ) {
        return;
      }

      cancel();

      saveSettings({
        enabled: false,
      });

      log(
        'Ошибка: ' + error.message,
        'error',
        error
      );
    }
  }

  async function stop(manual = true) {
    cancel();

    if (manual) {
      saveSettings({
        enabled: false,
        userStopped: true,
      });
    }

    await releaseSeats(held.slice());

    log(
      'Остановлено. Новых броней не будет.',
      'idle'
    );
  }

  debug.start = start;
  debug.stop = stop;
  debug.getSelected = getSelectedShow;
  debug.getMaxPrice = getMaxPrice;

  startButton.addEventListener(
    'click',
    start
  );

  stopButton.addEventListener(
    'click',
    () => stop(true)
  );

  showSelect.addEventListener(
    'change',
    async () => {
      saveSettings({
        selected: showSelect.value,
        completed: false,
        userStopped: false,
      });

      await stop(false);
      await start();
    }
  );

  priceSelect.addEventListener(
    'change',
    () => {
      const price = Number(
        priceSelect.value
      );

      saveSettings({
        maxPrice: price,
        completed: false,
      });

      if (debug.running) {
        log(
          'Новый лимит применён: ' +
          price.toLocaleString('ru-RU') +
          ' ₽ за билет.\n' +
          'Перезапуск не требуется.'
        );
      } else {
        log(
          'Цена сохранена: ' +
          price.toLocaleString('ru-RU') +
          ' ₽ за билет.\n' +
          'Нажмите «Запустить».',
          'idle'
        );
      }
    }
  );

  countSelect.addEventListener('change', () => {
    const count = Number(countSelect.value);
    showPeople();
    splitOption.hidden = count === 1;
    saveSettings({
      ticketCount: count,
      completed: false,
    });

    if (debug.running) {
      log(
        'Новое количество применено: ' +
        ticketCountText(count) +
        '.\nПерезапуск не требуется.'
      );
    } else {
      log(
        'Количество сохранено: ' +
        ticketCountText(count) +
        '.\nНажмите «Запустить».',
        'idle'
      );
    }
  });

  /* ==================== АВТОЗАПУСК ==================== */

  const initialSettings = readSettings();

  if (
    !initialSettings.userStopped &&
    !initialSettings.completed
  ) {
    saveSettings({
      enabled: true,
      selected: getSelectedShow().key,
      maxPrice: getMaxPrice(),
      ticketCount: getTicketCount(),
    });

    timer = setTimeout(start, 300);
  } else if (bookingConfirmed) {
    log(
      '✅ Билеты забронированы. Проверьте места и завершите покупку.',
      'success'
    );
  } else {
    log(
      'Автозапуск отключён. ' +
      'Выберите сеанс, цену и количество, ' +
      'затем нажмите «Запустить».',
      'idle'
    );
  }
})();
