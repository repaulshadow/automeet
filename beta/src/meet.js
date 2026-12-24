'use strict';
// Усе, що залежить від верстки Google Meet: стан мікрофона/камери, кнопка входу, чи ми в дзвінку.
// Якщо Meet змінить написи, правити треба тут.

const KINDS = {
  mic: {
    title: 'мікрофон', acc: 'мікрофон', key: 'd', device: 'audioinput',
    words: ['microphone', 'мікрофон', 'микрофон'],
    // напис на кнопці — це ДІЯ: «Вимкнути…» означає, що зараз увімкнено
    on: ['turn off microphone', 'вимкнути мікрофон', 'отключить микрофон', 'выключить микрофон'],
    off: ['turn on microphone', 'увімкнути мікрофон', 'ввімкнути мікрофон', 'включить микрофон'],
  },
  cam: {
    title: 'камера', acc: 'камеру', key: 'e', device: 'videoinput',
    words: ['camera', 'камер'],
    on: ['turn off camera', 'вимкнути камеру', 'отключить камеру', 'выключить камеру'],
    off: ['turn on camera', 'увімкнути камеру', 'ввімкнути камеру', 'включить камеру'],
  },
};

const JOIN = ['Join now', 'Ask to join', 'Приєднатися', 'Попросити приєднатися', 'Присоединиться', 'Попросить войти']
  .map((t) => `button:has-text("${t}")`);
const LEAVE = ['leave call', 'вийти з дзвінка', 'покинуть'];
const BLOCKED = ["you can't join this", 'you can’t join this', 'ви не можете приєднатися до ц', 'вы не можете присоединиться к эт'];

/**
 * Стан пристрою на сторінці: 'on' | 'off' | 'problem' (Meet сам пише про проблему з пристроєм) | 'unknown'.
 * 'unknown' — кнопки ще немає або напис незнайомий; це НЕ означає «вимкнено».
 * strict — у дзвінку: лише власна кнопка, а не «Вимкнути мікрофон учасника …».
 */
async function mediaState(page, kind, strict = false) {
  const k = KINDS[kind];
  try {
    return await page.evaluate(({ words, on, off, key, strict }) => {
      let res = 'unknown';
      for (const el of document.querySelectorAll('[aria-label]')) {
        const label = el.getAttribute('aria-label').toLowerCase().replace(/\s+/g, ' ').trim();
        const bare = label.replace(/\s*\([^)]*\)$/, '');
        const hit = (list) => list.some((x) => (strict ? bare === x : label.includes(x)));
        if (!el.getClientRects().length) continue;
        if (hit(on)) return 'on';
        if (hit(off)) { res = 'off'; continue; }
        // незнайома мова: власну кнопку видно за скороченням «+ d» / «+ e» та ознакою data-is-muted
        if (new RegExp(`\\+\\s*${key}\\)`).test(label) && el.hasAttribute('data-is-muted')) {
          if (el.getAttribute('data-is-muted') === 'false') return 'on';
          res = 'off'; continue;
        }
        if (res === 'unknown' && words.some((w) => label.includes(w)) &&
            /problem|not found|blocked|проблем|не знайден|не найден|заблок/.test(label)) res = 'problem';
      }
      return res;
    }, { words: k.words, on: k.on, off: k.off, key: k.key, strict });
  } catch { return 'unknown'; }
}

/** Чи немає на комп'ютері такого пристрою взагалі (тоді й вмикати нічого). */
async function deviceMissing(page, kind) {
  try {
    return await page.evaluate(async (type) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return false;
      return !(await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === type);
    }, KINDS[kind].device);
  } catch { return false; }
}

/** 'in' — у дзвінку, 'blocked' — Meet не дає приєднатися, 'out' — ні те, ні те (очікування, завантаження). */
async function callState(page) {
  try {
    return await page.evaluate(({ LEAVE, BLOCKED }) => {
      // значок «call_end» однаковий для всіх мов
      for (const el of document.querySelectorAll('button i, button span')) if (el.textContent.trim() === 'call_end') return 'in';
      for (const el of document.querySelectorAll('[aria-label]')) {
        const l = el.getAttribute('aria-label').toLowerCase();
        if (LEAVE.some((x) => l.includes(x))) return 'in';
      }
      const text = ((document.body && document.body.innerText) || '').toLowerCase();
      return BLOCKED.some((x) => text.includes(x)) ? 'blocked' : 'out';
    }, { LEAVE, BLOCKED });
  } catch { return 'out'; }
}

const LEAVE_SELECTORS = ['button:has(i:text-is("call_end"))', '[aria-label*="Leave call" i]', '[aria-label*="Вийти з дзвінка" i]', '[aria-label*="Покинуть" i]'];

module.exports = { KINDS, JOIN, LEAVE_SELECTORS, mediaState, deviceMissing, callState };
