// ==UserScript==
// @name         Ловец билетов на Щелкунчика
// @namespace    local.bolshoi.ticket-hunter
// @version      2.2.1
// @description  Выбирает сеанс и цену, ждёт продажи и бронирует только два непосредственно соседних места без оплаты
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

(async function () {
  'use strict';

  if (window.__bolshoiHunter?.version === '2.2.1') {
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
  const POLL_MS = 700;
  const STOP_AFTER_MS = 15 * 60 * 1000;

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
    <b>🎟 Ловец «Щелкунчика» 2.2.1</b>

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
  `;

  const showSelect = panel.querySelector('.bh-show');
  const priceSelect = panel.querySelector('.bh-price');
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

  /* ==================== ДИАГНОСТИКА ==================== */

  const debug = window.__bolshoiHunter = {
    version: '2.2.1',
    state: 'boot',
    running: false,
    error: null,
    lastCheckAt: null,
    lastShowId: null,
    freeCount: 0,
    pairCount: 0,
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
      ' · 2 соседних места · до ' +
      getMaxPrice().toLocaleString('ru-RU') +
      ' ₽/билет';

    console.log('[BTH 2.2.1]', text);
  }

  /* ==================== СОСТОЯНИЕ ==================== */

  let runId = 0;
  let worker = null;
  let timer = null;
  let scheduleCancel = null;

  let held = [];
  let vm = null;
  let store = null;

  function cancel() {
    runId++;
    debug.running = false;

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

  function cartHasTicket(cart, seat) {
    return (
      Array.isArray(cart) &&
      cart.some((ticket) => {
        return (
          String(ticketId(ticket)) ===
          String(ticketId(seat))
        );
      })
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

      if (
        (status >= 200 && status < 300) ||
        result === true
      ) {
        return true;
      }

      // Не считаем undefined успешным ответом:
      // дополнительно проверяем корзину.
      const cart = await api(
        '/api/v1/client/checkout'
      );

      return cartHasTicket(cart, seat);
    } catch (error) {
      // Запрос мог выполниться,
      // несмотря на ошибку чтения ответа.
      const cart = await api(
        '/api/v1/client/checkout'
      );

      return cartHasTicket(cart, seat);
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
    const chosen = tickets.slice(0, 2);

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
    });

    const description =
      '✅ Забронированы 2 соседних билета!\n' +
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
    location.assign('/checkout');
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

  /* ==================== ОСНОВНОЙ ЦИКЛ ==================== */

  async function hunt(
    currentRunId,
    selectedShow,
    deadline
  ) {
    let target = null;
    let lastProblem = '';

    while (
      !target &&
      debug.running &&
      currentRunId === runId &&
      Date.now() < deadline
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

    log(
      'Сеанс найден: ' +
      targetShowId +
      '\nИщу непосредственно соседние места ' +
      'без перезагрузки страницы…'
    );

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

    while (
      debug.running &&
      currentRunId === runId &&
      Date.now() < deadline
    ) {
      try {
        const cart = await api(
          '/api/v1/client/checkout'
        );

        const existing = Array.isArray(cart)
          ? cart.filter((ticket) => {
              return (
                String(showId(ticket)) ===
                String(targetShowId)
              );
            })
          : [];

        if (existing.length >= 2) {
          await finish(
            existing,
            targetShowId,
            selectedShow
          );

          return;
        }

        const seats = await api(
          '/api/v1/client/shows/' +
          targetShowId +
          '/tariffs/' +
          tariff.tariffId +
          '/seats'
        );

        // Цена считывается заново при каждой проверке.
        const limit = getMaxPrice();

        const free = seats.filter((seat) => {
          return isFreeSeat(seat, limit);
        });

        let pairs = [];
        let existingBase = null;

        if (existing.length === 1) {
          const ticket = existing[0];

          existingBase =
            seats.find((seat) => {
              return (
                String(ticketId(seat)) ===
                String(ticketId(ticket))
              );
            }) ||
            seats.find((seat) => {
              return (
                String(seat.seatId) ===
                String(
                  ticket.seatId ??
                  ticket.seat_id
                )
              );
            }) ||
            ticket;

          pairs = free
            .filter((seat) => {
              return adjacent(
                existingBase,
                seat
              );
            })
            .map((seat) => ({
              lock: [seat],
              finalSeats: [
                existingBase,
                seat,
              ],
              sum:
                Number(
                  existingBase.ticketPrice || 0
                ) +
                Number(seat.ticketPrice || 0),
              distance: seatDistance(
                existingBase,
                seat
              ),
            }));
        } else {
          for (
            let i = 0;
            i < free.length;
            i++
          ) {
            for (
              let j = i + 1;
              j < free.length;
              j++
            ) {
              const a = free[i];
              const b = free[j];

              if (!adjacent(a, b)) {
                continue;
              }

              pairs.push({
                lock: [a, b],
                finalSeats: [a, b],
                sum:
                  Number(a.ticketPrice) +
                  Number(b.ticketPrice),
                distance: seatDistance(a, b),
              });
            }
          }
        }

        pairs.sort((a, b) => {
          return (
            b.sum - a.sum ||
            a.distance - b.distance
          );
        });

        debug.lastCheckAt =
          new Date().toISOString();

        debug.freeCount = free.length;
        debug.pairCount = pairs.length;

        log(
          'Лимит: ' +
          limit +
          ' ₽/билет' +
          '\nСвободных мест в бюджете: ' +
          free.length +
          '\nНепосредственно соседних пар: ' +
          pairs.length +
          '\nПроверено: ' +
          new Date().toLocaleTimeString('ru-RU')
        );

        for (
          const pair of pairs.slice(0, 20)
        ) {
          const capturedNow = [];
          let complete = true;

          for (const seat of pair.lock) {
            if (
              !debug.running ||
              currentRunId !== runId
            ) {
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
            await finish(
              pair.finalSeats,
              targetShowId,
              selectedShow
            );

            return;
          }

          // Если второе место не удалось захватить,
          // освобождаем первое из этой попытки.
          if (capturedNow.length) {
            await releaseSeats(capturedNow);
          }

          if (
            existingBase &&
            held.some((seat) => {
              return (
                String(ticketId(seat)) ===
                String(ticketId(existingBase))
              );
            })
          ) {
            await releaseSeats([
              existingBase,
            ]);

            break;
          }
        }
      } catch (error) {
        lastProblem = error.message;

        log(
          'Продолжаю: ' +
          error.message,
          'waiting',
          error
        );
      }

      await sleep(POLL_MS);
    }

    if (
      debug.running &&
      currentRunId === runId
    ) {
      throw new Error(
        'Не удалось забронировать ' +
        'непосредственно соседнюю пару ' +
        'за 15 минут. ' +
        lastProblem
      );
    }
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

      const deadline =
        Date.now() < SALE_AT
          ? SALE_AT + STOP_AFTER_MS
          : Date.now() + STOP_AFTER_MS;

      await hunt(
        currentRunId,
        selectedShow,
        deadline
      );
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
    });

    setTimeout(start, 300);
  } else {
    log(
      'Автозапуск отключён. ' +
      'Выберите сеанс и цену, ' +
      'затем нажмите «Запустить».',
      'idle'
    );
  }
})();
