// ==UserScript==
// @name         Ловец билетов на Щелкунчика
// @namespace    local.bolshoi.ticket-hunter
// @version      2.0.1
// @description  Ждёт продажи выбранного сеанса «Щелкунчика» в Большом театре и бронирует два соседних места без оплаты
// @author       perfectinn
// @homepageURL  https://github.com/perfectinn/nutcracker-ticket-hunter
// @supportURL   https://github.com/perfectinn/nutcracker-ticket-hunter/issues
// @downloadURL  https://raw.githubusercontent.com/perfectinn/nutcracker-ticket-hunter/main/nutcracker-ticket-hunter.user.js
// @updateURL    https://raw.githubusercontent.com/perfectinn/nutcracker-ticket-hunter/main/nutcracker-ticket-hunter.user.js
// @match        https://ticket.bolshoi.ru/*
// @run-at       document-idle
// @grant        none
// @inject-into  page
// @noframes
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  const CFG = Object.freeze({
    TITLE: 'Щелкунчик',
    SALE_AT: '2026-12-09T10:00:00+03:00',
    MAX_PRICE_PER_TICKET: 5000,
    POLL_MS: 1000,
    STOP_AFTER_MS: 15 * 60 * 1000,
  });

  const AVAILABLE_SHOWS = [
    ['2026-12-19', '12:00:00', '19 декабря 2026, 12:00 — суббота'],
    ['2026-12-23', '19:00:00', '23 декабря 2026, 19:00 — среда'],
    ['2026-12-24', '19:00:00', '24 декабря 2026, 19:00 — четверг'],
    ['2026-12-25', '12:00:00', '25 декабря 2026, 12:00 — пятница'],
    ['2026-12-27', '12:00:00', '27 декабря 2026, 12:00 — воскресенье'],
    ['2026-12-29', '12:00:00', '29 декабря 2026, 12:00 — вторник'],
    ['2026-12-29', '19:00:00', '29 декабря 2026, 19:00 — вторник'],
    ['2026-12-30', '12:00:00', '30 декабря 2026, 12:00 — среда'],
    ['2026-12-30', '19:00:00', '30 декабря 2026, 19:00 — среда'],
    ['2026-12-31', '12:00:00', '31 декабря 2026, 12:00 — четверг'],
    ['2026-12-31', '18:00:00', '31 декабря 2026, 18:00 — четверг'],
    ['2027-01-04', '19:00:00', '4 января 2027, 19:00 — понедельник'],
    ['2027-01-06', '12:00:00', '6 января 2027, 12:00 — среда'],
    ['2027-01-06', '19:00:00', '6 января 2027, 19:00 — среда'],
    ['2027-01-07', '12:00:00', '7 января 2027, 12:00 — четверг'],
    ['2027-01-07', '19:00:00', '7 января 2027, 19:00 — четверг'],
    ['2027-01-08', '19:00:00', '8 января 2027, 19:00 — пятница'],
    ['2027-01-09', '12:00:00', '9 января 2027, 12:00 — суббота'],
    ['2027-01-09', '19:00:00', '9 января 2027, 19:00 — суббота'],
    ['2027-01-10', '12:00:00', '10 января 2027, 12:00 — воскресенье'],
    ['2027-01-10', '19:00:00', '10 января 2027, 19:00 — воскресенье'],
    ['2027-01-12', '12:00:00', '12 января 2027, 12:00 — вторник'],
    ['2027-01-12', '19:00:00', '12 января 2027, 19:00 — вторник'],
    ['2027-01-13', '12:00:00', '13 января 2027, 12:00 — среда'],
    ['2027-01-13', '19:00:00', '13 января 2027, 19:00 — среда'],
    ['2027-01-14', '12:00:00', '14 января 2027, 12:00 — четверг'],
    ['2027-01-14', '19:00:00', '14 января 2027, 19:00 — четверг'],
  ].map(([date, time, label]) => ({
    key: date + '|' + time,
    date,
    time,
    label,
  }));

  const DEFAULT_SHOW_KEY = '2026-12-24|19:00:00';
  const SALE_AT = Date.parse(CFG.SALE_AT);
  const STORAGE_KEY = 'bolshoiNutcrackerHunter:settings:v2';
  const LEADER_KEY = 'bolshoiNutcrackerHunter:leader:v2';
  const MAX_TIMER_DELAY = 2147000000;

  const TAB_ID = window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : String(Date.now()) + ':' + Math.random();

  let vm = null;
  let store = null;
  let active = false;
  let stopping = false;
  let runSerial = 0;
  let held = [];
  let worker = null;
  let scheduleTimer = null;
  let scheduleReject = null;
  let resumeTimer = null;
  let heartbeatTimer = null;
  let wakeLock = null;

  class Cancelled extends Error {
    constructor() {
      super('Остановлено');
      this.name = 'Cancelled';
    }
  }

  class AuthError extends Error {
    constructor() {
      super('Войдите в личный кабинет на ticket.bolshoi.ru');
      this.name = 'AuthError';
    }
  }

  function readSettings() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch (error) {
      return {};
    }
  }

  function saveSettings(patch) {
    const next = { ...readSettings(), ...patch };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      // Поиск может продолжаться, даже если хранилище недоступно.
    }
    return next;
  }

  function getSelectedShow() {
    const settings = readSettings();
    const key = settings.selectedShowKey || DEFAULT_SHOW_KEY;
    return AVAILABLE_SHOWS.find((show) => show.key === key) ||
      AVAILABLE_SHOWS.find((show) => show.key === DEFAULT_SHOW_KEY);
  }

  function readLeader() {
    try {
      return JSON.parse(localStorage.getItem(LEADER_KEY) || 'null');
    } catch (error) {
      return null;
    }
  }

  function acquireLeadership() {
    const current = readLeader();
    if (
      current &&
      current.id !== TAB_ID &&
      Date.now() - Number(current.at || 0) < 15000
    ) return false;

    try {
      localStorage.setItem(LEADER_KEY, JSON.stringify({ id: TAB_ID, at: Date.now() }));
    } catch (error) {
      return true;
    }

    const confirmed = readLeader();
    return !confirmed || confirmed.id === TAB_ID;
  }

  function heartbeat() {
    if (!active) return;
    const current = readLeader();

    if (
      current &&
      current.id !== TAB_ID &&
      Date.now() - Number(current.at || 0) < 15000
    ) {
      stop(false).then(() => {
        setStatus(
          'Поиск продолжается в другой вкладке',
          'Не запускайте два ловца одновременно.'
        );
      });
      return;
    }

    try {
      localStorage.setItem(LEADER_KEY, JSON.stringify({ id: TAB_ID, at: Date.now() }));
    } catch (error) {
      // Не критично.
    }
  }

  function startHeartbeat() {
    clearInterval(heartbeatTimer);
    heartbeat();
    heartbeatTimer = setInterval(heartbeat, 5000);
  }

  const panel = document.createElement('div');
  panel.style.cssText = [
    'position:fixed',
    'right:18px',
    'bottom:18px',
    'z-index:2147483647',
    'width:370px',
    'max-width:calc(100vw - 36px)',
    'box-sizing:border-box',
    'padding:14px',
    'border:1px solid #b9975b',
    'border-radius:10px',
    'background:rgba(20,20,20,.97)',
    'color:#fff',
    'font:13px/1.4 Arial,sans-serif',
    'box-shadow:0 5px 25px rgba(0,0,0,.35)',
  ].join(';');

  const titleNode = document.createElement('div');
  titleNode.textContent = '🎟 Щелкунчик — ловец билетов';
  titleNode.style.cssText = 'font-weight:bold;font-size:15px;margin-bottom:9px';

  const selectLabel = document.createElement('label');
  selectLabel.textContent = 'Дата и время сеанса:';
  selectLabel.style.cssText = 'display:block;color:#ddd;margin-bottom:4px';

  const showSelect = document.createElement('select');
  showSelect.style.cssText = [
    'width:100%',
    'box-sizing:border-box',
    'margin-bottom:9px',
    'padding:7px',
    'border:1px solid #777',
    'border-radius:5px',
    'background:#282828',
    'color:#fff',
    'font:13px Arial,sans-serif',
  ].join(';');

  for (const show of AVAILABLE_SHOWS) {
    const option = document.createElement('option');
    option.value = show.key;
    option.textContent = show.label;
    showSelect.appendChild(option);
  }
  showSelect.value = getSelectedShow().key;

  const targetNode = document.createElement('div');
  targetNode.style.cssText = 'color:#ddd;margin-bottom:9px';

  const statusNode = document.createElement('div');
  statusNode.style.cssText = 'font-weight:bold;margin-bottom:5px';

  const detailsNode = document.createElement('div');
  detailsNode.style.cssText = [
    'white-space:pre-wrap',
    'overflow-wrap:anywhere',
    'color:#ccc',
    'margin-bottom:10px',
  ].join(';');

  const startButton = document.createElement('button');
  startButton.textContent = 'Запустить';
  startButton.style.cssText = [
    'padding:7px 12px',
    'margin-right:7px',
    'border:0',
    'border-radius:5px',
    'background:#338a57',
    'color:white',
    'cursor:pointer',
  ].join(';');

  const stopButton = document.createElement('button');
  stopButton.textContent = 'Остановить';
  stopButton.style.cssText = [
    'padding:7px 12px',
    'border:0',
    'border-radius:5px',
    'background:#a44343',
    'color:white',
    'cursor:pointer',
  ].join(';');

  const buttonsNode = document.createElement('div');
  buttonsNode.append(startButton, stopButton);
  panel.append(
    titleNode,
    selectLabel,
    showSelect,
    targetNode,
    statusNode,
    detailsNode,
    buttonsNode
  );

  function updateTargetLine() {
    targetNode.textContent =
      '2 соседних места · до ' + CFG.MAX_PRICE_PER_TICKET +
      ' ₽ за билет · тариф «Полный»';
  }

  function mountPanel() {
    if (!panel.isConnected) {
      (document.body || document.documentElement).appendChild(panel);
    }
  }

  updateTargetLine();
  mountPanel();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountPanel, { once: true });
  }

  function renderButtons() {
    startButton.disabled = active || stopping;
    stopButton.disabled = stopping ||
      (!active && !held.length && !readSettings().enabled);
    showSelect.disabled = stopping;
    startButton.style.opacity = startButton.disabled ? '.45' : '1';
    stopButton.style.opacity = stopButton.disabled ? '.45' : '1';
  }

  function setStatus(text, details = '', kind = 'normal') {
    statusNode.textContent = text;
    detailsNode.textContent = details;
    statusNode.style.color =
      kind === 'error' ? '#ff8989' :
      kind === 'success' ? '#7ee2a2' :
      kind === 'waiting' ? '#e7c77e' : '#fff';
    renderButtons();
  }

  async function requestNotifications() {
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'default') return;
    try {
      await Notification.requestPermission();
    } catch (error) {
      // Уведомления необязательны.
    }
  }

  function notify(title, body) {
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body });
      }
    } catch (error) {
      // Результат всегда остаётся виден в панели.
    }
  }

  async function requestWakeLock() {
    if (!active || document.visibilityState !== 'visible') return;
    if (!('wakeLock' in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      }, { once: true });
    } catch (error) {
      // Компьютер всё равно нельзя переводить в спящий режим.
    }
  }

  function releaseWakeLock() {
    if (!wakeLock) return;
    try {
      wakeLock.release();
    } catch (error) {
      // Не критично.
    }
    wakeLock = null;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestWakeLock();
  });

  function clearScheduleTimers() {
    clearTimeout(scheduleTimer);
    scheduleTimer = null;
    if (worker) {
      try {
        worker.terminate();
      } catch (error) {
        // Не критично.
      }
      worker = null;
    }
  }

  function cancelSchedule() {
    const reject = scheduleReject;
    scheduleReject = null;
    clearScheduleTimers();
    if (reject) reject(new Cancelled());
  }

  function waitForSale(mySerial) {
    return new Promise((resolve, reject) => {
      let finished = false;

      const fire = () => {
        if (finished) return;
        finished = true;
        scheduleReject = null;
        clearScheduleTimers();
        try {
          assertRunning(mySerial);
          resolve();
        } catch (error) {
          reject(error);
        }
      };

      scheduleReject = (error) => {
        if (finished) return;
        finished = true;
        clearScheduleTimers();
        reject(error);
      };

      const fallback = () => {
        if (finished) return;
        const arm = () => {
          if (finished) return;
          const remaining = SALE_AT - Date.now();
          if (remaining <= 0) {
            fire();
            return;
          }
          scheduleTimer = setTimeout(
            arm,
            Math.min(remaining, MAX_TIMER_DELAY)
          );
        };
        arm();
      };

      try {
        const source =
          'let timer=null;' +
          'function arm(at){' +
          'clearTimeout(timer);' +
          'const left=at-Date.now();' +
          'if(left<=0){postMessage({type:"sale"});return;}' +
          'timer=setTimeout(function(){arm(at);},' +
          'Math.min(left,' + MAX_TIMER_DELAY + '));' +
          '}' +
          'onmessage=function(event){' +
          'if(event.data&&event.data.at){arm(Number(event.data.at));}' +
          '};';

        const url = URL.createObjectURL(
          new Blob([source], { type: 'text/javascript' })
        );
        worker = new Worker(url);
        URL.revokeObjectURL(url);

        worker.onmessage = (event) => {
          if (event.data && event.data.type === 'sale') fire();
        };
        worker.onerror = () => {
          if (finished) return;
          if (worker) worker.terminate();
          worker = null;
          fallback();
        };
        worker.postMessage({ at: SALE_AT });
      } catch (error) {
        worker = null;
        fallback();
      }
    });
  }

  function assertRunning(mySerial) {
    if (!active || mySerial !== runSerial) throw new Cancelled();
  }

  async function pause(ms, mySerial) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    assertRunning(mySerial);
  }

  async function waitForApplication(mySerial) {
    for (let i = 0; i < 240; i++) {
      assertRunning(mySerial);
      const app = document.querySelector('#app');
      const appVm = app && app.__vue__;
      if (appVm && appVm.$store && appVm.$router) return appVm;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(
      'Интерфейс билетной системы не найден. ' +
      'Откройте https://ticket.bolshoi.ru/shows.'
    );
  }

  async function api(path) {
    let response;
    try {
      response = await fetch(path, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
    } catch (error) {
      throw new Error('Нет связи с билетной системой: ' + error.message);
    }

    if (response.status === 401 || response.status === 403) {
      throw new AuthError();
    }

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      if (
        /^\s*</.test(text) ||
        (response.redirected && /login/i.test(response.url))
      ) throw new AuthError();
      throw new Error('Сайт вернул неожиданный ответ');
    }

    if (!response.ok) {
      const message = data && (data.message || data.error || data.description);
      throw new Error(
        'HTTP ' + response.status + (message ? ': ' + message : '')
      );
    }
    return data;
  }

  function normalizeTitle(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isTargetShow(show, selectedShow) {
    return (
      normalizeTitle(show.showName) === normalizeTitle(CFG.TITLE) &&
      show.specDate === selectedShow.date &&
      String(show.startTime).slice(0, 5) === selectedShow.time.slice(0, 5)
    );
  }

  function ticketShowId(ticket) {
    return (
      ticket.showId ??
      ticket.show_id ??
      (ticket.showInfo && ticket.showInfo.showId) ??
      (ticket.show && ticket.show.showId)
    );
  }

  function hasTicket(cart, ticketId) {
    if (!Array.isArray(cart)) return false;
    return cart.some((ticket) => {
      const id = ticket.ticketId ?? ticket.ticket_id;
      return id != null && String(id) === String(ticketId);
    });
  }

  function seatDistance(a, b) {
    if (
      !a.coordinates || !b.coordinates ||
      !Number.isFinite(Number(a.coordinates.x)) ||
      !Number.isFinite(Number(a.coordinates.y)) ||
      !Number.isFinite(Number(b.coordinates.x)) ||
      !Number.isFinite(Number(b.coordinates.y))
    ) return Infinity;

    return Math.hypot(
      Number(a.coordinates.x) - Number(b.coordinates.x),
      Number(a.coordinates.y) - Number(b.coordinates.y)
    );
  }

  function adjacent(a, b) {
    if (!a || !b) return false;
    if (String(a.seatId) === String(b.seatId)) return false;

    if (
      a.hallRegionId !== b.hallRegionId ||
      a.hallSectionId !== b.hallSectionId ||
      String(a.seatRow ?? '') !== String(b.seatRow ?? '')
    ) return false;

    const numberA = Number.parseInt(String(a.seatNumber), 10);
    const numberB = Number.parseInt(String(b.seatNumber), 10);

    if (Number.isFinite(numberA) && Number.isFinite(numberB)) {
      const difference = Math.abs(numberA - numberB);
      return difference > 0 && difference <= 2;
    }
    return seatDistance(a, b) <= 20;
  }

  function findPairs(freeSeats) {
    const pairs = [];
    for (let i = 0; i < freeSeats.length; i++) {
      for (let j = i + 1; j < freeSeats.length; j++) {
        const a = freeSeats[i];
        const b = freeSeats[j];
        if (!adjacent(a, b)) continue;
        pairs.push({
          lock: [a, b],
          finalSeats: [a, b],
          sum: Number(a.ticketPrice) + Number(b.ticketPrice),
          distance: seatDistance(a, b),
        });
      }
    }
    return pairs;
  }

  function sortCandidates(candidates) {
    candidates.sort((a, b) => b.sum - a.sum || a.distance - b.distance);
    return candidates;
  }

  function lockTill() {
    const date = new Date(Date.now() + 5 * 60 * 1000);
    const formatted = date.toLocaleString('sv-SE', {
      timeZone: 'Europe/Moscow',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    return Number(formatted.replace(/\D/g, '').slice(0, 14));
  }

  async function lockSeat(seat, showId, tariffId) {
    const requestData = {
      payload: {
        data: [{
          seat_id: seat.seatId,
          ticket_id: seat.ticketId,
          show_id: showId,
          tariff_id: tariffId,
          lock_till: lockTill(),
        }],
      },
    };

    try {
      const response = await store.dispatch('lockSeats', { requestData, seat });
      const status = Number(response && response.status || 0);
      const result = response && response.data
        ? response.data.result
        : response && response.result;

      if (result === false) return false;
      if (status && (status < 200 || status >= 300)) return false;
      if (status >= 200 && status < 300) return true;
      if (result === true) return true;

      const cart = await api('/api/v1/client/checkout');
      return hasTicket(cart, seat.ticketId);
    } catch (error) {
      const cart = await api('/api/v1/client/checkout');
      return hasTicket(cart, seat.ticketId);
    }
  }

  async function releaseSeats(seats) {
    if (!seats.length) return;
    const errors = [];

    for (const seat of seats) {
      try {
        const response = await store.dispatch('unlockSeats', {
          ticketIds: [seat.ticketId],
        });
        const status = Number(response && response.status || 0);
        const result = response && response.data
          ? response.data.result
          : response && response.result;

        if (
          result === false ||
          (status && (status < 200 || status >= 300))
        ) throw new Error('Сервер не подтвердил освобождение места');

        held = held.filter((item) =>
          String(item.ticketId) !== String(seat.ticketId)
        );

        await store.dispatch('setSeatState', {
          seatId: seat.seatId,
          state: 'free',
        }).catch(() => {});
      } catch (error) {
        errors.push(seat.seatNumber + ': ' + error.message);
      }
    }

    if (errors.length) {
      throw new Error(
        'Не удалось освободить некоторые места. Проверьте корзину: ' +
        errors.join('; ')
      );
    }
  }

  function seatDescription(seat) {
    return [
      seat.hallRegionName,
      seat.hallSectionName,
      seat.seatRow != null ? 'ряд ' + seat.seatRow : '',
      'место ' + (seat.seatNumber ?? '?'),
      Number(seat.ticketPrice || 0) + ' ₽',
    ].filter(Boolean).join(' · ');
  }

  async function succeed(tickets, showId, selectedShow) {
    const chosen = tickets.slice(0, 2);
    const total = chosen.reduce(
      (sum, seat) => sum + Number(seat.ticketPrice || 0),
      0
    );

    const description =
      selectedShow.label + '\n' +
      chosen.map(seatDescription).join('\n') +
      '\nИтого: ' + total + ' ₽' +
      '\nОформите и оплатите заказ сразу: бронь временная.';

    active = false;
    runSerial++;
    held = [];
    cancelSchedule();
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    releaseWakeLock();

    saveSettings({
      enabled: false,
      completed: true,
      userStopped: false,
      selectedShowKey: selectedShow.key,
      lastResult: {
        at: Date.now(),
        showKey: selectedShow.key,
        text: description,
      },
    });

    setStatus('✅ Забронированы 2 билета', description, 'success');
    document.title = '✅ Щелкунчик — билеты забронированы';
    notify('Щелкунчик: билеты забронированы', description);

    try {
      await store.dispatch('checkoutTickets', { showId });
    } catch (error) {
      // Переход к оформлению всё равно выполняем.
    }

    try {
      if (vm.$router.currentRoute.path !== '/checkout') {
        await vm.$router.push('/checkout');
      }
    } catch (error) {
      if (location.pathname !== '/checkout') location.assign('/checkout');
    }
  }

  async function hunt(mySerial, deadline, selectedShow) {
    let target = null;
    let attempt = 0;
    let lastProblem = '';

    while (!target && Date.now() <= deadline) {
      assertRunning(mySerial);
      attempt++;

      try {
        const shows = await api('/api/v1/client/shows');
        if (!Array.isArray(shows)) {
          throw new Error('Неожиданный формат списка спектаклей');
        }

        target = shows.find((show) => isTargetShow(show, selectedShow)) || null;

        if (!target) {
          setStatus(
            'Ищу открытие продаж…',
            selectedShow.label + '\nПроверка №' + attempt +
            '. Сеанс пока не появился в продаже.',
            'waiting'
          );
        }
      } catch (error) {
        if (error instanceof AuthError || error instanceof Cancelled) throw error;
        lastProblem = error.message;
        setStatus(
          'Продолжаю проверять…',
          selectedShow.label + '\nПроверка №' + attempt + '. ' + error.message,
          'waiting'
        );
      }

      if (!target) await pause(CFG.POLL_MS, mySerial);
    }

    if (!target) {
      throw new Error(
        'Выбранный сеанс не появился в продаже за отведённое время. ' +
        lastProblem
      );
    }

    const showId = target.showId;
    setStatus(
      'Продажа открыта',
      selectedShow.label + '\nНайден showId ' + showId +
      '. Загружаю схему зала…',
      'waiting'
    );

    const showPath = '/show/' + showId;
    try {
      if (vm.$router.currentRoute.path !== showPath) {
        await vm.$router.push(showPath);
      }
    } catch (error) {
      // Данные можно получить через API даже без SPA-перехода.
    }

    for (let i = 0; i < 40; i++) {
      const opened = store.state && store.state.shows &&
        store.state.shows.openedShow;
      if (
        opened && opened.showInfo &&
        String(opened.showInfo.showId) === String(showId) &&
        Array.isArray(opened.tariffs) && opened.tariffs.length
      ) break;
      await pause(250, mySerial);
    }

    const details = await api('/api/v1/client/shows/' + showId);
    const tariffs = Array.isArray(details.tariffs) ? details.tariffs : [];
    const tariff = tariffs.find((item) => item.isBase === true) ||
      tariffs.find((item) => item.name === 'Полный');

    if (!tariff) throw new Error('Основной тариф «Полный» не найден');
    const tariffId = tariff.tariffId;

    while (Date.now() <= deadline) {
      assertRunning(mySerial);

      try {
        const cart = await api('/api/v1/client/checkout');
        const existing = Array.isArray(cart)
          ? cart.filter((ticket) =>
              String(ticketShowId(ticket)) === String(showId)
            )
          : [];

        if (existing.length >= 2) {
          await succeed(existing.slice(0, 2), showId, selectedShow);
          return;
        }

        const seats = await api(
          '/api/v1/client/shows/' + showId +
          '/tariffs/' + tariffId + '/seats'
        );
        if (!Array.isArray(seats)) {
          throw new Error('Неожиданный формат схемы мест');
        }

        const free = seats.filter((seat) => {
          const price = Number(seat.ticketPrice);
          return (
            seat.ticketState === 'free' &&
            Number.isFinite(price) && price > 0 &&
            price <= CFG.MAX_PRICE_PER_TICKET &&
            seat.uncomfortable !== true &&
            !/СТОЯЧ|НЕУДОБНО/i.test(String(seat.seatNumber || ''))
          );
        });

        let candidates = [];
        let existingBase = null;

        if (existing.length === 1) {
          const ticket = existing[0];
          const ticketId = ticket.ticketId ?? ticket.ticket_id;
          const seatId = ticket.seatId ?? ticket.seat_id;

          existingBase =
            seats.find((seat) =>
              ticketId != null && String(seat.ticketId) === String(ticketId)
            ) ||
            seats.find((seat) =>
              seatId != null && String(seat.seatId) === String(seatId)
            ) ||
            ticket;

          candidates = free
            .filter((seat) => adjacent(existingBase, seat))
            .map((seat) => ({
              lock: [seat],
              finalSeats: [existingBase, seat],
              sum: Number(existingBase.ticketPrice || 0) +
                Number(seat.ticketPrice || 0),
              distance: seatDistance(existingBase, seat),
            }));
        } else {
          candidates = findPairs(free);
        }

        sortCandidates(candidates);

        if (!candidates.length) {
          setStatus(
            'Подходящей пары пока нет',
            selectedShow.label + '\nИщу два соседних места до ' +
            CFG.MAX_PRICE_PER_TICKET + ' ₽ за билет. Обновляю схему…',
            'waiting'
          );
        } else {
          for (const candidate of candidates.slice(0, 12)) {
            assertRunning(mySerial);
            const capturedNow = [];
            let complete = true;

            for (const seat of candidate.lock) {
              const locked = await lockSeat(seat, showId, tariffId);
              if (!locked) {
                complete = false;
                break;
              }

              held.push(seat);
              capturedNow.push(seat);
              await store.dispatch('setSeatState', {
                seatId: seat.seatId,
                state: 'selected',
              }).catch(() => {});
            }

            if (complete) {
              await succeed(candidate.finalSeats, showId, selectedShow);
              return;
            }

            if (capturedNow.length) await releaseSeats(capturedNow);

            if (
              existingBase &&
              held.some((seat) =>
                String(seat.ticketId) === String(existingBase.ticketId)
              )
            ) {
              await releaseSeats([existingBase]);
              break;
            }
          }
        }
      } catch (error) {
        if (error instanceof AuthError || error instanceof Cancelled) throw error;
        lastProblem = error.message;
        setStatus(
          'Продолжаю попытки…',
          selectedShow.label + '\n' + error.message,
          'waiting'
        );
      }

      await pause(CFG.POLL_MS, mySerial);
    }

    throw new Error(
      'Не удалось забронировать два соседних места за отведённое время. ' +
      lastProblem
    );
  }

  function disableOldTemporaryCatcher() {
    const old = window.__nutcrackerCatcher;
    if (old && !old.aborted) {
      clearTimeout(old.timer);
      if (old.worker) {
        try {
          old.worker.terminate();
        } catch (error) {
          // Не критично.
        }
      }
      old.aborted = true;
    }
  }

  async function start(automatic = false) {
    if (active || stopping) return;
    clearTimeout(resumeTimer);
    resumeTimer = null;

    if (held.length) {
      setStatus(
        'Есть неосвобождённые места',
        'Сначала нажмите «Остановить» ещё раз или проверьте корзину.',
        'error'
      );
      return;
    }

    const selectedShow = getSelectedShow();
    saveSettings({
      enabled: true,
      completed: false,
      userStopped: false,
      selectedShowKey: selectedShow.key,
      lastResult: null,
    });
    disableOldTemporaryCatcher();

    if (!acquireLeadership()) {
      active = false;
      setStatus(
        'Поиск уже включён в другой вкладке',
        'Работайте только в одной вкладке. Эта вкладка будет ждать.',
        'waiting'
      );
      resumeTimer = setTimeout(() => {
        if (readSettings().enabled) start(true);
      }, 15000);
      return;
    }

    active = true;
    const mySerial = ++runSerial;
    held = [];
    startHeartbeat();
    requestWakeLock();
    renderButtons();

    try {
      vm = await waitForApplication(mySerial);
      store = vm.$store;

      if (Date.now() < SALE_AT) {
        setStatus(
          '⏳ Автоматический запуск включён',
          selectedShow.label +
          '\nПоиск начнётся 09.12.2026 в 10:00 МСК.\n' +
          'Не закрывайте вкладку и не переводите компьютер в спящий режим.',
          'waiting'
        );
        await waitForSale(mySerial);
      }

      assertRunning(mySerial);
      const deadline = Date.now() < SALE_AT
        ? SALE_AT + CFG.STOP_AFTER_MS
        : Date.now() + CFG.STOP_AFTER_MS;

      setStatus(
        'Начинаю поиск',
        'Выбран сеанс: ' + selectedShow.label,
        'waiting'
      );
      await hunt(mySerial, deadline, selectedShow);
    } catch (error) {
      if (error instanceof Cancelled) return;
      active = false;

      let releaseProblem = '';
      try {
        await releaseSeats(held.slice());
      } catch (releaseError) {
        releaseProblem = '\n' + releaseError.message;
      }

      cancelSchedule();
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
      releaseWakeLock();
      saveSettings({ enabled: false });

      const message = error instanceof AuthError
        ? 'Войдите в личный кабинет'
        : 'Ошибка: ' + error.message;

      setStatus(
        message,
        error instanceof AuthError
          ? 'Войдите на ticket.bolshoi.ru. После перезагрузки ' +
            'поиск будет запущен автоматически.' + releaseProblem
          : 'Поиск остановлен.' + releaseProblem,
        'error'
      );
      notify('Ловец билетов остановлен', message);
    }
  }

  async function stop(manual = true) {
    clearTimeout(resumeTimer);
    resumeTimer = null;

    if (manual) saveSettings({ enabled: false, userStopped: true });

    if (!active && !held.length) {
      active = false;
      cancelSchedule();
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
      releaseWakeLock();
      setStatus(
        'Остановлено',
        'Автоматический перезапуск отключён. Для возобновления нажмите «Запустить».'
      );
      return;
    }

    stopping = true;
    active = false;
    runSerial++;
    cancelSchedule();
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    releaseWakeLock();
    setStatus(
      'Останавливаю…',
      'Освобождаю только места, захваченные этим запуском.'
    );
    renderButtons();

    let problem = '';
    try {
      await releaseSeats(held.slice());
    } catch (error) {
      problem = error.message;
    }

    stopping = false;
    setStatus(
      problem ? 'Остановлено с предупреждением' : 'Остановлено',
      problem || 'Новых броней скрипт больше не создаёт.',
      problem ? 'error' : 'normal'
    );
  }

  startButton.addEventListener('click', async () => {
    await requestNotifications();
    start(false);
  });

  stopButton.addEventListener('click', () => stop(true));

  showSelect.addEventListener('change', async () => {
    const nextShow = AVAILABLE_SHOWS.find(
      (show) => show.key === showSelect.value
    );
    if (!nextShow) return;

    await stop(true);
    saveSettings({
      selectedShowKey: nextShow.key,
      enabled: true,
      completed: false,
      userStopped: false,
      lastResult: null,
    });
    updateTargetLine();
    setStatus('Выбран другой сеанс', nextShow.label, 'waiting');
    await requestNotifications();
    start(false);
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const settings = readSettings();

    if (
      settings.selectedShowKey &&
      AVAILABLE_SHOWS.some((show) => show.key === settings.selectedShowKey)
    ) showSelect.value = settings.selectedShowKey;

    if (!settings.enabled) {
      clearTimeout(resumeTimer);
      resumeTimer = null;
      if (active) stop(false);
    }
  });

  window.addEventListener('beforeunload', () => {
    const leader = readLeader();
    if (leader && leader.id === TAB_ID) {
      try {
        localStorage.removeItem(LEADER_KEY);
      } catch (error) {
        // Не критично.
      }
    }
  });

  const initialSettings = readSettings();

  if (initialSettings.lastResult) {
    setStatus(
      'Последний результат',
      initialSettings.lastResult.text || '',
      'success'
    );
  }

  if (!initialSettings.userStopped && !initialSettings.completed) {
    saveSettings({
      enabled: true,
      selectedShowKey: getSelectedShow().key,
    });
    setStatus(
      'Автозапуск включён',
      getSelectedShow().label +
      '\nОтдельно нажимать «Запускать» не нужно.',
      'waiting'
    );
    setTimeout(() => start(true), 1000);
  } else if (!initialSettings.lastResult) {
    setStatus(
      'Автозапуск отключён',
      'Выберите сеанс или нажмите «Запустить».'
    );
  }
})();
