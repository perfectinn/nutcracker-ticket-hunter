// ==UserScript==
// @name         Ловец билетов на Щелкунчика
// @namespace    local.bolshoi.ticket-hunter
// @version      2.5.0
// @description  Выбирает сеанс, цену и количество, ждёт продажи и бронирует от 1 до 4 непосредственно соседних мест без оплаты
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

  if (window.__bolshoiHunter?.version === '2.5.0') {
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
      : count + ' соседних места';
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

  panel.style.cssText = [
    'position:fixed',
    'right:16px',
    'bottom:16px',
    'z-index:2147483647',
    'width:360px',
    'max-width:calc(100vw - 32px)',
    'max-height:calc(100vh - 32px)',
    'overflow-y:auto',
    'box-sizing:border-box',
    'padding:14px',
    'background:rgba(21,21,21,.97)',
    'color:#fff',
    'border:2px solid #c7a15a',
    'border-radius:10px',
    'font:13px/1.4 Arial,sans-serif',
    'box-shadow:0 5px 25px rgba(0,0,0,.5)',
  ].join(';');

  panel.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <b class="bh-title" style="flex:1;cursor:move;user-select:none;touch-action:none">
        🎟 Ловец «Щелкунчика» 2.5.0
      </b>
      <button
        type="button"
        class="bh-toggle"
        aria-controls="bolshoi-hunter-controls"
        style="min-width:32px;min-height:32px;padding:0;background:#282828;color:#fff;border:1px solid #777;border-radius:5px;font:18px Arial,sans-serif;cursor:pointer"
      ></button>
    </div>

    <div id="bolshoi-hunter-controls">

      <label style="display:block;margin:8px 0 3px;color:#ddd">
        Дата и время:
      </label>

      <select
        class="bh-show"
        style="width:100%;padding:6px;background:#282828;color:#fff;border:1px solid #777;border-radius:5px"
      ></select>

      <label style="display:block;margin:8px 0 3px;color:#ddd">
        Максимальная цена ЗА ОДИН БИЛЕТ:
      </label>

      <select
        class="bh-price"
        style="width:100%;padding:6px;background:#282828;color:#fff;border:1px solid #777;border-radius:5px"
      ></select>

      <label style="display:block;margin:8px 0 3px;color:#ddd">
        Количество билетов:
      </label>
      <select
        class="bh-count"
        style="width:100%;padding:6px;background:#282828;color:#fff;border:1px solid #777;border-radius:5px"
      >
        <option value="1">1 билет</option>
        <option value="2">2 соседних места</option>
        <option value="3">3 соседних места</option>
        <option value="4">4 соседних места</option>
      </select>
      <div
        class="bh-target"
        style="margin:8px 0;color:#ddd"
      ></div>

      <div
        class="bh-status"
        style="white-space:pre-wrap;font-weight:bold;margin:8px 0"
      ></div>

      <button
        class="bh-start"
        style="padding:6px 10px;background:#338a57;color:#fff;border:0;border-radius:5px;margin-right:7px;cursor:pointer"
      >Запустить</button>

      <button
        class="bh-stop"
        style="padding:6px 10px;background:#a44343;color:#fff;border:0;border-radius:5px;cursor:pointer"
      >Остановить</button>

      <button
        type="button"
        class="bh-sound"
        style="margin-top:8px;padding:6px 10px;background:#282828;color:#fff;border:1px solid #777;border-radius:5px;cursor:pointer"
      >Проверить звук</button>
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
  const targetNode = panel.querySelector('.bh-target');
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
      ' ₽ за билет';

    priceSelect.appendChild(option);
  }

  showSelect.value = getSelectedShow().key;

  if (!PRICES.includes(getMaxPrice())) {
    const option = document.createElement('option');

    option.value = String(getMaxPrice());
    option.textContent =
      getMaxPrice().toLocaleString('ru-RU') +
      ' ₽ за билет';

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
    panel.style.padding = value ? '4px' : '14px';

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

  function playBookingSound() {
    try {
      const context = getAudioContext();
      if (context?.state !== 'running') return false;

      const start = context.currentTime + 0.02;
      [659, 831, 1047].forEach((frequency, index) => {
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
    version: '2.5.0',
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
      kind === 'error' ? '#ff8989' :
      kind === 'success' ? '#7ee2a2' :
      kind === 'idle' ? '#fff' :
      '#e7c77e';

    targetNode.textContent =
      getSelectedShow().label +
      ' · ' + ticketCountText() +
      ' · до ' +
      getMaxPrice().toLocaleString('ru-RU') +
      ' ₽/билет';

    console.log('[BTH 2.5.0]', text);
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
    selectedShow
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

    const description =
      '✅ Забронировано билетов: ' + chosen.length + '!\n' +
      (chosen.length > 1 ? 'Все места непосредственно соседние.\n' : '') +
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

      async function tryBook(payload) {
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
          return;
        }

        const seats = readOpenedSeats();

        if (!Array.isArray(seats)) {
          log(
            waitingText +
            '\nСхема мест в хранилище сайта не найдена.'
          );
          return;
        }

        booking = true;

        try {
          const limit = getMaxPrice();

          const free = seats.filter((seat) => {
            return isFreeSeat(seat, limit);
          });

          const count = getTicketCount();
          const groups = buildSeatGroups(free, count);

          debug.lastCheckAt =
            new Date().toISOString();

          debug.freeCount = free.length;
          debug.pairCount = groups.length;
          debug.groupCount = groups.length;
          const groupStatus = count === 1
            ? 'Подходящих одиночных мест: '
            : 'Групп по ' + count + ' соседних мест: ';

          log(
            'Сеанс: ' + targetShowId +
            '\nЛимит: ' + limit + ' ₽/билет' +
            '\nОбновлений схемы от сайта: ' + updates +
            '\nСвободных мест в бюджете: ' + free.length +
            '\nКоличество: ' + ticketCountText(count) +
            '\n' + groupStatus + groups.length +
            '\nОбновлено: ' +
            new Date().toLocaleTimeString('ru-RU')
          );

          for (const group of groups.slice(0, 20)) {
            const capturedNow = [];
            let complete = true;

            for (const seat of group.seats) {
              if (!alive()) {
                if (capturedNow.length) {
                  await releaseSeats(capturedNow);
                }

                return;
              }

              const locked = await lockSeat(
                seat,
                targetShowId,
                tariff.tariffId
              );

              if (!locked) {
                complete = false;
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

            if (complete) {
              settled = true;
              unsubscribeAll();

              await finish(
                group.seats,
                targetShowId,
                selectedShow
              );

              resolve();
              return;
            }

            // Второе место не удалось захватить —
            // освобождаем первое из этой попытки.
            if (capturedNow.length) {
              await releaseSeats(capturedNow);
            }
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

    setTimeout(start, 300);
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
