// Сценарії рушія на макеті Meet: звичайний вхід, затримка виходу, посилання з'являється не одразу,
// немає кнопки входу, мікрофон/камера не вимикаються чи з'являються пізно, очікування, завершення дзвінка, вимкнення запису.
// Запуск: AUTOMEET_BROWSER_PATH=<chromium> xvfb-run -a node test/engine-scenarios.js
const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { Store } = require('../src/store');
const { Engine } = require('../src/engine');

let cfg = {}; let events = []; let courseHits = 0;
const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  const port = server.address().port;
  if (req.url.startsWith('/course')) {
    courseHits++;
    const hasLink = courseHits > (cfg.linkAfter || 0);
    res.end(`<html><body>${hasLink ? `<a href="http://localhost:${port}/meet.google.com/abc">Meet</a>` : 'Посилання ще немає'}</body></html>`);
  } else if (req.url.startsWith('/meet.google.com')) {
    // макет: стан мікрофона/камери, затримка появи кнопок, очікування «впустять», завершення дзвінка
    res.end(`<html><body><div id="root">loading</div><script>
      const C = ${JSON.stringify(cfg)}; const st = { mic: true, cam: true }; const ev = (n) => fetch('/ev?' + n);
      const T = Object.assign({ mic: ['Turn off microphone', 'Turn on microphone', 'd'], cam: ['Turn off camera', 'Turn on camera', 'e'] }, C.labels || {});
      navigator.mediaDevices.enumerateDevices = async () => (C.noCam ? ['audioinput'] : ['audioinput', 'videoinput']).map((kind) => ({ kind }));
      const root = document.getElementById('root'); let inCall = false;
      const btn = (id, label, text, click) => { const b = document.createElement('button'); b.id = id; if (label) b.setAttribute('aria-label', label); b.innerHTML = text; b.onclick = click; root.append(b); return b; };
      const toggle = (k) => { if (k === 'mic' && C.stuckMic) return; st[k] = !st[k]; ev(k + (st[k] ? '-on' : '')); draw(); };
      const media = () => { for (const k of ['mic', 'cam']) { if (k === 'cam' && C.noCam) continue; if (C.weird) btn(k, 'Zzz ' + k, k, () => {}); else btn(k, T[k][st[k] ? 0 : 1] + ' (ctrl + ' + T[k][2] + ')', k, () => toggle(k)); } };
      let mediaReady = !C.mediaDelay;
      function draw() { root.innerHTML = ''; if (mediaReady) media();
        if (inCall) { if (C.host) btn('other', 'Turn off microphone of Petro', 'x', () => ev('muted-other')); btn('leave', C.iconLeave ? '' : 'Leave call', '<i>call_end</i>', () => ev('left')); return; }
        if (!C.noJoin) btn('join', '', 'Join now', () => { ev('joined-mic-' + (st.mic ? 'ON' : 'off') + '-cam-' + (st.cam && !C.noCam ? 'ON' : 'off')); ev('joined');
          if (C.blocked) { root.textContent = "You can't join this video call"; return; }
          root.textContent = 'Asking to be let in...'; if (C.lobby === 'never') return;
          setTimeout(() => { inCall = true; if (C.micBack) st.mic = true; draw(); if (C.endAfter) setTimeout(() => { root.textContent = 'You left the meeting'; }, C.endAfter); }, C.lobby || 0); }); }
      document.addEventListener('keydown', (e) => { if (!mediaReady || !root.querySelector('button')) return; if (e.ctrlKey && e.key === 'd') toggle('mic'); if (e.ctrlKey && e.key === 'e' && !C.noCam) toggle('cam'); });
      setTimeout(draw, C.delay || 0); if (C.mediaDelay) setTimeout(() => { mediaReady = true; draw(); }, C.mediaDelay);
    </script></body></html>`);
  } else if (req.url.startsWith('/ev')) { events.push([req.url.slice(4), Date.now()]); res.end('ok'); }
  else res.end('');
});

const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`); };
const has = (n) => events.some((e) => e[0] === n);

(async () => {
  await new Promise((r) => server.listen(0, r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-scn-'));
  const store = new Store(dir, path.join(__dirname, '..', '..'));
  const notes = [];
  const profile = { id: 'p1', enabled: true, mode: 'student', group: 'КІ-31', map: {} };
  store.state.profiles = [profile];
  const engine = new Engine(store, { ask: async () => null, notify: (t) => notes.push(t), browsersDir: dir, nodeBinary: process.execPath }, profile);
  engine.browserCandidates = () => [[null, path.join(dir, 'prof')]];
  engine.retryPauseMs = 400;
  engine.joinWaitMs = 5000;
  const url = `http://localhost:${server.address().port}/course`;
  const reset = (c) => { cfg = c; events = []; courseHits = 0; notes.length = 0; };

  // 1. Звичайний вхід + затримка виходу 3 с після кінця
  reset({});
  engine.sched = { ...store.loadSchedule(), leave_after_min: 0.05 };
  let end = Date.now() + 5000;
  let ok = await engine.attendReliably('Тест 1', url, end);
  const left = events.find((e) => e[0] === 'left');
  check('звичайний вхід: mic, cam, joined, left', ok && ['mic', 'cam', 'joined', 'left'].every(has));
  check('вихід ПІСЛЯ кінця пари (+3 с)', left && left[1] >= end + 2500 && left[1] <= end + 6000, left ? `(+${left[1] - end} мс)` : '');
  check('жодних повідомлень про помилки', notes.length === 0);

  // 2. Нульова затримка → вихід у кінець
  reset({});
  engine.sched = { ...store.loadSchedule(), leave_after_min: 0 };
  end = Date.now() + 4000;
  ok = await engine.attendReliably('Тест 2', url, end);
  const l2 = events.find((e) => e[0] === 'left');
  check('leave_after_min=0: вихід у кінець пари', ok && l2 && l2[1] >= end - 300 && l2[1] <= end + 3000, l2 ? `(+${l2[1] - end} мс)` : '');

  // 3. Посилання на Meet з'являється не одразу → повторні спроби
  reset({ linkAfter: 1 });
  engine.sched = { ...store.loadSchedule(), leave_after_min: 0 };
  engine.linkWaitMs = 1500;
  end = Date.now() + 6 * 60000 + 8000; // >5 хв до кінця, щоб дозволені повтори; перерахуємо вихід нижче
  const p3 = engine.attendReliably('Тест 3', url, Date.now() + 6 * 60000);
  const t0 = Date.now();
  while (!has('joined') && Date.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 200));
  check('посилання з’явилось з 2-ї спроби → зайшов', has('joined'), `(відвідувань курсу: ${courseHits})`);
  check('жодного повідомлення про невдачу', notes.length === 0);
  engine.stop(); await engine.shutdown(); await p3; // вихід чекає кінця (6 хв) — завершуємо тест примусово

  // 4. Немає кнопки входу → повтори, одне повідомлення
  engine.ctx = null;
  reset({ noJoin: true });
  engine.sched = { ...store.loadSchedule(), leave_after_min: 0 };
  ok = await engine.attendReliably('Тест 4', url, Date.now() + 10 * 60000);
  check('немає кнопки входу: false + рівно одне повідомлення', ok === false && notes.length === 1 && /Не вдалося зайти/.test(notes[0]), JSON.stringify(notes));
  check('було кілька спроб (кілька відвідувань курсу)', courseHits >= 3, `(${courseHits})`);

  // 5. Остання спроба не робиться, якщо до кінця менше 5 хв
  reset({ noJoin: true });
  ok = await engine.attendReliably('Тест 5', url, Date.now() + 2 * 60000);
  check('до кінця <5 хв: одна спроба, без зайвих повторів', ok === false && courseHits === 1, `(${courseHits})`);

  // 6. Мікрофон не вимикається → НЕ заходить і пояснює чому
  engine.mediaWaitMs = 4000;
  reset({ stuckMic: true });
  ok = await engine.attendReliably('Тест 6', url, Date.now() + 60000);
  check('мікрофон «завис»: не заходить, одне зрозуміле повідомлення', !ok && !has('joined') && notes.length === 1 && /мікрофон/.test(notes[0]), JSON.stringify(notes));
  engine.mediaWaitMs = undefined; engine.joinWaitMs = undefined;

  // 7. Повільний Meet: кнопки з'являються пізно → усе одно заходить вимкненим
  for (const c of [{ delay: 1500 }, { delay: 5000 }, { mediaDelay: 3000 }]) {
    reset(c);
    ok = await engine.attend('Тест 7', url, Date.now() + 12000);
    check(`повільний Meet ${JSON.stringify(c)}: зайшов з вимкненими`, ok && has('joined-mic-off-cam-off') && has('left'), events.map((e) => e[0]).join());
  }

  // 8. Українські написи та зовсім незнайомі
  reset({ labels: { mic: ['Вимкнути мікрофон', 'Увімкнути мікрофон', 'd'], cam: ['Вимкнути камеру', 'Увімкнути камеру', 'e'] } });
  ok = await engine.attend('Тест 8', url, Date.now() + 5000);
  check('українські написи: зайшов з вимкненими', ok && has('joined-mic-off-cam-off'));
  engine.mediaWaitMs = 6500;
  reset({ weird: true });
  ok = await engine.attend('Тест 8б', url, Date.now() + 60000);
  check('незнайомі кнопки: стан невідомий → не заходить', !ok && !has('joined'));
  engine.mediaWaitMs = undefined;

  // 9. Комп'ютер без камери → заходить
  reset({ noCam: true });
  ok = await engine.attend('Тест 9', url, Date.now() + 12000);
  check('ПК без камери: заходить, мікрофон вимкнено', ok && has('joined-mic-off-cam-off'));

  // 10. Мікрофон увімкнувся після входу → вимикає свій, чужих не чіпає
  reset({ micBack: true, host: true, iconLeave: true });
  ok = await engine.attend('Тест 10', url, Date.now() + 7000);
  check('після входу мікрофон знову вимкнено, учасників не чіпає, вихід за значком', ok && events.filter((e) => e[0] === 'mic').length === 2 && !has('muted-other') && has('left'), events.map((e) => e[0]).join());

  // 11. Очікування, не впустили, дзвінок завершився, Meet не пускає
  engine.admitWarnMs = 2000; engine.goneWarnMs = 1500;
  reset({ lobby: 'never' });
  ok = await engine.attend('Тест 11а', url, Date.now() + 7000);
  check('не впускають: рівно одне попередження', notes.length === 1 && /не впустили/.test(notes[0]), JSON.stringify(notes));
  reset({ lobby: 3500 });
  ok = await engine.attend('Тест 11б', url, Date.now() + 9000);
  check('впустили пізніше: лишається й виходить нормально', ok && has('left'));
  reset({ endAfter: 1500 });
  ok = await engine.attend('Тест 11в', url, Date.now() + 9000);
  check('дзвінок завершили раніше: одне сповіщення, без повторного входу', ok && notes.length === 1 && /раніше/.test(notes[0]) && courseHits === 1, JSON.stringify(notes));
  reset({ blocked: true });
  ok = await engine.attendReliably('Тест 11г', url, Date.now() + 10 * 60000);
  check('Meet не дає приєднатися: повтори й пояснення', !ok && courseHits === 4 && notes.length === 1 && /не дає/.test(notes[0]), JSON.stringify(notes));

  // 12. Вимкнули «Працює» посеред пари та до її початку; потім увімкнули знову
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  reset({});
  const p12 = engine.attendReliably('Тест 12', url, Date.now() + 20 * 60000);
  while (!has('joined')) await pause(100);
  engine.stop(); await engine.shutdown();
  ok = await p12; await pause(2500);
  check('вимкнули посеред пари: вийшов і не повернувся', ok === false && courseHits === 1 && !engine.ctx && notes.length === 0, `(${courseHits}) ${JSON.stringify(notes)}`);
  reset({});
  profile.map = { X: url };
  const st = new Date(Date.now() + 62000), en = new Date(Date.now() + 20 * 60000);
  const p12b = engine.handlePair('1', ['X'], st, en);
  await pause(300); engine.stop(); await p12b; await pause(3000);
  check('вимкнули до початку: не заходить', courseHits === 0 && !engine.ctx);
  const p12c = engine.handlePair('1', ['X'], st, en);
  const t12 = Date.now(); while (!has('joined') && Date.now() - t12 < 20000) await pause(100);
  check('увімкнули знову: заходить', has('joined'));
  engine.stop(); await engine.shutdown(); await p12c;

  await engine.shutdown(); server.close();
  const bad = results.filter((r) => !r).length;
  console.log(bad ? `SCENARIOS FAIL (${bad})` : 'SCENARIOS OK');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
