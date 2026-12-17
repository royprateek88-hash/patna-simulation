// Story mode overlay: letterbox, subtitles with speaker chips, the phone (lock-screen notification, then
// the chat), title cards, objective banner, key/tap prompts, fades, the flashback "memory" grade and a
// Skip button. Builds its own DOM and injects story.css; nothing here touches index.html.
const CSS_ID = 'storyCss';
let cssUsers = 0;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = () => document.body.classList.contains('touch');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const flag = (e, name, on) => { if (on) e.setAttribute('data-' + name, ''); else e.removeAttribute('data-' + name); };

// speaker -> chip colour; anyone unnamed gets the neutral tone
function tone(who) {
  const w = (who || '').toLowerCase();
  if (w.includes('raghu')) return 'raghu';
  if (w.includes('mama')) return 'mamaji';
  if (/❤|♥|heart/.test(w)) return 'heart';
  return 'other';
}

// a small tile of film grain, made once and shared as a CSS image
let grainURL = '';
function grain() {
  if (grainURL) return grainURL;
  try {
    const c = document.createElement('canvas'); c.width = c.height = 96;
    const g = c.getContext('2d'), img = g.createImageData(96, 96);
    for (let i = 0; i < img.data.length; i += 4) { const v = 128 + (Math.random() - .5) * 200; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0); grainURL = c.toDataURL('image/png');
  } catch { grainURL = ''; }
  return grainURL;
}

const CHAT_ICON = '<svg viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M12 3C6.9 3 3 6.6 3 11c0 2 .8 3.9 2.2 5.3L4.5 21l4.4-1.7c1 .3 2 .5 3.1.5 5.1 0 9-3.6 9-8s-3.9-8.8-9-8.8z"/></svg>';

export function createStoryUI() {
  // stylesheet: shared by every instance, removed with the last one
  let link = document.getElementById(CSS_ID);
  if (!link) {
    link = document.createElement('link'); link.id = CSS_ID; link.rel = 'stylesheet';
    link.href = new URL('./story.css', import.meta.url).href;
    document.head.append(link);
  }
  cssUsers++;

  const root = el('div'); root.id = 'storyUI';
  root.setAttribute('aria-live', 'off');
  // hidden until the stylesheet is in, so nothing flashes unstyled
  if (!link.sheet) { root.setAttribute('data-loading', ''); const done = () => root.removeAttribute('data-loading'); link.addEventListener('load', done, { once: true }); link.addEventListener('error', done, { once: true }); setTimeout(done, 3000); }
  const g = grain(); if (g) root.style.setProperty('--st-grain', `url(${g})`);

  const memory = el('div', 'st-memory'); memory.setAttribute('aria-hidden', 'true');
  for (const c of ['tint', 'warm', 'leak', 'grain', 'vig']) memory.append(el('i', c));
  const tap = el('div', 'st-tap');
  const phoneHost = el('div');
  const prompt = el('button', 'st-prompt'); prompt.type = 'button';
  const promptKey = el('kbd'), promptTap = el('i', 'tap'), promptText = el('span');
  promptTap.setAttribute('aria-hidden', 'true'); prompt.append(promptKey, promptTap, promptText);
  const objective = el('div', 'st-objective'); objective.setAttribute('role', 'status');
  const objectiveText = el('span'); objective.append(el('b', null, 'Objective'), objectiveText);
  const barTop = el('i', 'st-bar top'), barBottom = el('i', 'st-bar bottom');
  const fadeEl = el('div', 'st-fade'); fadeEl.setAttribute('aria-hidden', 'true');
  const sub = el('div', 'st-sub'); sub.setAttribute('role', 'status'); sub.setAttribute('aria-live', 'polite');
  const title = el('div', 'st-title'); title.setAttribute('aria-live', 'polite');
  const skip = el('button', 'st-skip'); skip.type = 'button'; skip.hidden = true;
  const skipLabel = el('span', null, 'Skip scene'), skipKey = el('kbd'); skip.append(skipLabel, skipKey);
  root.append(memory, tap, phoneHost, prompt, objective, barTop, barBottom, fadeEl, sub, title, skip);
  document.body.append(root);

  // ------------------------------------------------------------ subtitles
  let line = null; // { el, text, full, shown, done, timer, resolve, reveal }
  function finishLine(current) {
    if (!current || current.closed) return;
    current.closed = true;
    clearTimeout(current.timer); cancelAnimationFrame(current.raf);
    if (line === current) { line = null; root.removeAttribute('data-line'); }
    const node = current.el;
    node.removeAttribute('data-show');
    setTimeout(() => node.remove(), 240);
    current.resolve();
  }
  function arm(current) {
    current.done = true; current.el.setAttribute('data-done', '');
    current.textEl.textContent = current.full;
    clearTimeout(current.timer);
    current.timer = setTimeout(() => finishLine(current), current.hold * 1000);
  }
  // first press completes the typing, the next one moves on
  function advance() {
    if (!line) return false;
    if (!line.done) arm(line); else finishLine(line);
    return true;
  }
  function say({ who = '', text = '', kind = 'say', duration } = {}) {
    if (line) finishLine(line);
    const node = el('div', 'st-line'), chip = el('b', 'st-who'), textEl = el('span', 'st-text'), next = el('i', 'st-next', touch() ? 'tap' : '');
    node.dataset.kind = kind; node.dataset.tone = tone(who);
    textEl.lang = 'hi-Latn';
    chip.textContent = who || '';
    if (kind === 'offscreen' && who) chip.append(el('small', null, '· off-screen'));
    if (kind === 'think' && who) chip.setAttribute('aria-label', who + ' thinks');
    node.append(chip, textEl, next);
    sub.replaceChildren(node);
    // reading time: a base plus per word, from when the line is fully on screen
    const words = text.trim().split(/\s+/).length;
    const hold = duration ?? Math.min(7.5, Math.max(2.2, 1.1 + words * .36));
    let resolve; const done = new Promise((r) => { resolve = r; });
    const current = { el: node, textEl, full: text, hold, resolve, done: false, closed: false, timer: 0, raf: 0 };
    line = current; root.setAttribute('data-line', '');
    node.addEventListener('click', (e) => { e.stopPropagation(); if (line === current) advance(); });
    requestAnimationFrame(() => node.setAttribute('data-show', ''));
    if (reduced() || !text) arm(current);
    else {
      // type the line in (about 42 characters a second), word-safe so wrapping doesn't jump
      const start = performance.now();
      const step = (now) => {
        if (current.done || current.closed) return;
        const n = Math.floor((now - start) / 1000 * 42);
        if (n >= text.length) { arm(current); return; }
        const cut = text.indexOf(' ', n);
        textEl.textContent = text.slice(0, n);
        textEl.append(Object.assign(el('span'), { textContent: text.slice(n, cut < 0 ? text.length : cut), style: 'opacity:0' }));
        current.raf = requestAnimationFrame(step);
      };
      current.raf = requestAnimationFrame(step);
    }
    return done;
  }
  tap.addEventListener('pointerdown', (e) => { if (advance()) e.preventDefault(); });
  const onKey = (e) => {
    if (e.repeat) return;
    const cine = root.hasAttribute('data-letterbox');
    if (line && (e.code === 'Enter' || e.code === 'NumpadEnter' || (cine && e.code === 'Space'))) { e.preventDefault(); advance(); return; }
    if (skipKeyCode && e.code === skipKeyCode && !skip.hidden && onSkip) { e.preventDefault(); e.stopImmediatePropagation(); onSkip(); }
  };
  addEventListener('keydown', onKey, true);

  // ------------------------------------------------------------ phone
  let phoneEl = null;
  function phone({ from = '❤️', text = '', time = '', date = '', app = 'Messages', status = 'online', messages } = {}) {
    phoneEl?.remove();
    const msgs = messages || (Array.isArray(text) ? text : [text]);
    const when = time || new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?[ap]m$/i, '');
    const day = date || new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    const ph = el('div', 'st-phone'); ph.setAttribute('role', 'dialog'); ph.setAttribute('aria-label', 'Phone');
    const screen = el('div', 'screen');
    const bar = el('div', 'status'), icons = el('span', 'icons'), sig = el('span', 'sig');
    for (const h of [35, 55, 75, 100]) { const i = el('i'); i.style.height = h + '%'; sig.append(i); }
    icons.append(el('span', null, '4G'), sig, el('span', 'bat'));
    bar.append(el('span', null, when), icons);
    // lock screen with the banner
    const lock = el('div', 'lock'); lock.append(el('div', 'clock', when), el('div', 'date', day), el('div', 'hint', 'Swipe up to unlock'));
    const note = el('div', 'note'), appIcon = el('span', 'app');
    appIcon.innerHTML = CHAT_ICON;
    const meta = el('div', 'meta'); meta.append(el('span', null, app), el('span', null, '•'), el('span', null, 'now'));
    note.append(appIcon, meta, el('div', 'from', from), el('div', 'msg', msgs[msgs.length - 1] || ''));
    // the chat: the contact is just a heart, so her name never appears
    const chat = el('div', 'chat'), head = el('header'), who = el('div');
    who.append(el('b', null, from), el('small', null, status));
    head.append(el('span', 'back', '‹'), el('span', 'ava', from.length <= 3 ? from : '❤️'), who);
    const thread = el('div', 'thread'); thread.append(el('div', 'day', 'Today'));
    const foot = el('footer'); foot.append(el('span', null, 'Message'), el('i', null, '🎤'));
    chat.append(head, thread, foot);
    screen.append(lock, note, chat, bar, el('i', 'cam'));
    ph.append(screen); phoneHost.append(ph); phoneEl = ph;
    let opened = null;
    const api = {
      el: ph,
      // shows the chat; resolves once every message bubble is in
      open() {
        if (opened) return opened;
        opened = (async () => {
          ph.dataset.screen = 'chat';
          const quick = reduced();
          await sleep(quick ? 150 : 420);
          for (const [i, m] of msgs.entries()) {
            if (i > 0 && !quick) {
              const typing = el('div', 'bubble typing'); typing.append(el('i'), el('i'), el('i'));
              thread.append(typing); await frame(); typing.setAttribute('data-show', ''); await sleep(900); typing.remove();
            }
            const b = el('div', 'bubble', m); b.lang = 'hi-Latn';
            b.append(el('time', null, when)); thread.append(b);
            await frame(); b.setAttribute('data-show', '');
            await sleep(quick ? 80 : 380);
          }
        })();
        return opened;
      },
      // slides the phone away; resolves when it has gone
      async close() {
        if (!ph.isConnected) return;
        ph.removeAttribute('data-show');
        await sleep(reduced() ? 320 : 720);
        ph.remove(); if (phoneEl === ph) phoneEl = null;
      },
    };
    note.addEventListener('click', () => api.open());
    // raise the phone, then drop the banner in
    frame().then(() => { ph.setAttribute('data-show', ''); return sleep(reduced() ? 120 : 650); }).then(() => ph.setAttribute('data-note', ''));
    return api;
  }

  // ------------------------------------------------------------ fades
  let fadeToken = 0;
  function fade(to = 'black', seconds = 1) {
    const token = ++fadeToken;
    const clear = to === 'clear';
    if (!clear) fadeEl.dataset.color = to === 'white' ? 'white' : 'black';
    fadeEl.style.transitionDuration = Math.max(0, seconds) + 's';
    void fadeEl.offsetWidth; // commit the duration before the change, so the transition uses it
    fadeEl.style.opacity = clear ? '0' : '1';
    flag(fadeEl, 'on', !clear);
    return new Promise((r) => setTimeout(() => { if (token === fadeToken && clear) fadeEl.removeAttribute('data-color'); r(); }, Math.max(0, seconds) * 1000 + 30));
  }

  // ------------------------------------------------------------ title card
  let titleToken = 0;
  async function showTitle({ kicker = '', text = '', sub: subText = '', hindi = '', duration = 3.6 } = {}) {
    const token = ++titleToken;
    const parts = [];
    if (hindi) { const h = el('div', 'hi', hindi); h.lang = 'hi'; parts.push(h); }
    parts.push(el('div', 'kick', kicker), el('h2', null, text), el('i', 'rule'), el('small', null, subText));
    title.replaceChildren(...parts);
    await frame(); if (token !== titleToken) return;
    title.setAttribute('data-show', '');
    await sleep(duration * 1000); if (token !== titleToken) return;
    title.removeAttribute('data-show');
    await sleep(700);
  }

  // ------------------------------------------------------------ skip
  let onSkip = null, skipKeyCode = null;
  skip.addEventListener('click', (e) => { e.stopPropagation(); onSkip?.(); });

  return {
    el: root,
    say,
    // advance the current line from outside (e.g. the engine's own input handling)
    advance,
    get speaking() { return Boolean(line); },
    phone,
    letterbox(on = true) {
      flag(root, 'letterbox', on);
      document.body.classList.toggle('story-cine', Boolean(on));
    },
    title: showTitle,
    objective(text) {
      if (text) { objectiveText.textContent = text; objective.setAttribute('data-show', ''); }
      else objective.removeAttribute('data-show');
    },
    // prompt('Hire auto', 'F', onTap): key cap on keyboards, a tap target on touch screens
    prompt(text, key = 'F', onTap = null) {
      promptText.textContent = text; promptKey.textContent = key || '';
      promptKey.hidden = !key;
      prompt.onclick = onTap ? (e) => { e.stopPropagation(); onTap(); } : null;
      prompt.style.cursor = onTap ? 'pointer' : 'default';
      prompt.setAttribute('data-show', '');
    },
    clearPrompt() { prompt.removeAttribute('data-show'); prompt.onclick = null; },
    fade,
    memory(on = true) { flag(memory, 'on', on); },
    // skipButton(onSkip, { label, key }): key is an optional KeyboardEvent.code (e.g. 'Backspace')
    skipButton(handler, { label = 'Skip scene', key = null } = {}) {
      onSkip = handler; skipKeyCode = key;
      skipLabel.textContent = label; skipKey.textContent = key ? key.replace(/^Key/, '') : '';
      skip.hidden = false;
    },
    hideSkip() { skip.hidden = true; onSkip = null; skipKeyCode = null; },
    // drop whatever is on screen (a skipped scene) without tearing the overlay down
    reset() {
      if (line) finishLine(line);
      phoneEl?.remove(); phoneEl = null;
      titleToken++; title.removeAttribute('data-show');
      this.clearPrompt(); this.objective(null); this.memory(false);
    },
    clear() { this.reset(); },
    destroy() {
      if (line) finishLine(line);
      removeEventListener('keydown', onKey, true);
      document.body.classList.remove('story-cine');
      root.remove();
      if (--cssUsers <= 0) { cssUsers = 0; document.getElementById(CSS_ID)?.remove(); }
    },
  };
}
