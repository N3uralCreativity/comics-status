// The support helper on the status page: an AI that answers from the Help page, the sites and their
// latest checks (chat/worker.mjs), and hands the reader to staff in a private Discord ticket when it
// can't help. Nothing typed is sent until the reader presses Send.

export const SUPPORT_URL = 'https://discord.gg/U5vbV77w7S';
/** The worker takes at most 24 messages; older ones fall off in pairs so the reader still speaks first. */
const KEEP = 23;

/** "Chrome 143 on Windows", from the user agent, so the helper doesn't have to ask. */
export function browserName(ua) {
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /CrOS/.test(ua)
        ? 'ChromeOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X/.test(ua)
            ? 'macOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'an unknown system';
  // Edge and Opera also say Chrome, and Chrome also says Safari: the first match in this order wins.
  for (const [name, mark] of [
    ['Edge', 'Edg'],
    ['Opera', 'OPR'],
    ['Vivaldi', 'Vivaldi'],
    ['Firefox', 'Firefox'],
    ['Chrome', 'Chrome'],
    ['Safari', 'Version'],
  ]) {
    const version = ua.match(new RegExp(`${mark}/(\\d+)`))?.[1];
    if (version) return `${name} ${version} on ${os}`;
  }
  return `an unknown browser on ${os}`;
}

/** The last messages the worker accepts, starting with the reader's. */
export function trimmed(history) {
  const out = history.slice(-KEEP);
  return out[0]?.role === 'assistant' ? out.slice(1) : out;
}

// The page: the launcher in the corner opens the chat window (#bot). Not run in tests.
if (typeof document !== 'undefined') {
  const root = document.getElementById('bot');
  const launcher = document.getElementById('bot-launcher');
  const log = root.querySelector('.log');
  const options = root.querySelector('.options');
  const form = root.querySelector('form');
  const field = form.querySelector('input');
  const send = form.querySelector('button');
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const CHAT_URL = local ? 'http://127.0.0.1:8791' : 'https://chat.n3uralcreativity.top';
  const browser = browserName(navigator.userAgent);
  const GREETING =
    'Hi, I’m the Comics Downloader helper, an AI. Ask me about the extension or a site, in any language. I can get things wrong; if I can’t sort it out, I’ll get you to a person on our Discord server.';
  const HANDOFF =
    'Staff can take over in a private ticket on our Discord server, with this conversation already in it. The button below signs you in with Discord, adds you to the server if you’re not on it yet, and opens your ticket. Staff only ever answer there, never in DMs.';
  const FAILED = {
    slow: 'You’ve sent a lot of messages in the last hour, so I need a break. A person can take over instead:',
    resting: 'I can’t answer right now. A person can take over instead:',
  };
  let history = [];
  let busy = false;
  let opener = null;

  const add = (node) => {
    log.append(node);
    log.scrollTop = log.scrollHeight;
  };
  /** A message; web addresses in the helper's lines become links. */
  const line = (who, text, error = false) => {
    const p = document.createElement('p');
    p.className = `msg from-${who}${error ? ' is-error' : ''}`;
    for (const part of who === 'bot' ? text.split(/(https?:\/\/[^\s)]*[^\s).,;:!?]|discord\.gg\/\w+)/) : [text]) {
      if (/^(https?:\/\/|discord\.gg\/)/.test(part)) {
        const a = Object.assign(document.createElement('a'), { href: part.startsWith('http') ? part : `https://${part}`, textContent: part, target: '_blank', rel: 'noopener noreferrer' });
        p.append(a);
      } else p.append(part);
    }
    add(p);
  };
  const button = (label, onClick) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    b.addEventListener('click', onClick);
    return b;
  };
  const post = (path, body) =>
    fetch(`${CHAT_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json())
      .catch(() => ({ error: 'resting' }));

  /** The ways on: a person, once there is something to hand over. */
  const showOptions = (ticket) => {
    options.replaceChildren();
    if (ticket) options.append(button('Open my ticket on Discord', () => void openTicket()));
    else if (history.length) options.append(button('Talk to a person', () => (line('bot', HANDOFF), showOptions(true))));
  };

  /** Opens the Discord sign-in in a new tab; the worker then sends the reader straight to their ticket. */
  async function openTicket() {
    // Opened now, while the click still counts, so the popup blocker lets it through; filled in once the link is ready.
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    options.replaceChildren();
    const res = await post('/ticket', { messages: history, browser });
    if (!res.url) {
      tab?.close();
      line('bot', `I couldn’t open the ticket. Post in #help on the Discord server instead: ${SUPPORT_URL}`, true);
      return showOptions(true);
    }
    if (tab) tab.location.href = res.url;
    else location.href = res.url;
    line('bot', 'Discord opened in a new tab. Once you’ve signed in, it takes you to your ticket.');
    showOptions(true);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = field.value.trim();
    if (!text || busy) return;
    field.value = '';
    line('you', text);
    history = trimmed([...history, { role: 'user', content: text }]);
    busy = send.disabled = true;
    options.replaceChildren();
    const dots = document.createElement('p');
    dots.className = 'typing';
    dots.setAttribute('role', 'status');
    dots.setAttribute('aria-label', 'The helper is writing');
    dots.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
    add(dots);
    const res = await post('/chat', { messages: history, browser });
    dots.remove();
    busy = send.disabled = false;
    if (res.reply) {
      history.push({ role: 'assistant', content: res.reply });
      line('bot', res.reply);
      if (res.ticket) line('bot', HANDOFF);
      showOptions(res.ticket);
    } else {
      // Keeps the turns in order for the next message, and tells staff in a ticket what happened.
      history.push({ role: 'assistant', content: '(The helper could not answer this one.)' });
      line('bot', FAILED[res.error] ?? FAILED.resting, true);
      showOptions(true);
    }
    field.focus({ preventScroll: true });
  });

  const restart = () => {
    history = [];
    log.replaceChildren();
    options.replaceChildren();
    line('bot', GREETING);
    field.focus({ preventScroll: true });
  };
  // The bubble by the launcher: shown a few seconds after the page opens, then not for a week once closed
  // or once the helper is opened (remembered in this browser only).
  const teaser = document.getElementById('bot-teaser');
  const TEASER_KEY = 'cdl-helper-teaser';
  const hideTeaser = () => {
    teaser.hidden = true;
    try {
      localStorage.setItem(TEASER_KEY, String(Date.now()));
    } catch {}
  };
  let teased = 0;
  try {
    teased = Number(localStorage.getItem(TEASER_KEY)) || 0;
  } catch {}
  if (Date.now() - teased > 7 * 24 * 3600_000) setTimeout(() => (teaser.hidden = !root.hidden), 2500);
  teaser.querySelector('.bot-teaser-close').addEventListener('click', hideTeaser);

  const open = () => {
    hideTeaser();
    opener = document.activeElement;
    root.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    if (!log.childElementCount) restart();
    else field.focus({ preventScroll: true });
  };
  const close = () => {
    root.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    // Back where the reader came from, unless that was the bubble, which is gone by now.
    (opener instanceof HTMLElement && opener !== document.body && !opener.closest('[hidden]') ? opener : launcher).focus();
  };

  for (const b of document.querySelectorAll('[data-open-bot]')) b.addEventListener('click', open);
  root.querySelector('.bot-close').addEventListener('click', close);
  root.querySelector('.bot-restart').addEventListener('click', restart);
  root.addEventListener('keydown', (e) => e.key === 'Escape' && close());
}
