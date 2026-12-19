'use strict';
// Margin side panel: stays open on any tab. Pins, the live map of your claude.ai chat, prompts, usage.

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const get = async (k, d) => (await chrome.storage.local.get(k))[k] ?? d;
const set = (k, v) => chrome.storage.local.set({ [k]: v });
const roleName = r => r === 'user' ? 'You' : 'Claude';
const estTokens = s => Math.ceil((s || '').length / 3.8);
const ago = t => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + 'm ago';
  if (m < 1440) return Math.round(m / 60) + 'h ago'; return Math.round(m / 1440) + 'd ago';
};
const fmtIn = t => {
  let m = Math.round((t - Date.now()) / 60000); if (m <= 0) return 'now';
  const d = Math.floor(m / 1440); m -= d * 1440; const h = Math.floor(m / 60); m -= h * 60;
  return 'in ' + [d && d + 'd', h && h + 'h', (!d && m) && m + 'm'].filter(Boolean).join(' ');
};
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) { if (k == null || k === false) continue; e.append(k instanceof Node ? k : String(k)); }
  return e;
}
const btn = (label, onclick, cls = '') => h('button', { class: 'b ' + cls, onclick }, label);
let toastTimer;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast' }, msg); document.body.append(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 3000);
}
async function copy(text) { await navigator.clipboard.writeText(text); toast('Copied.'); }

// ---------- talking to the claude.ai tab ----------
async function claudeTab() {
  const tabs = await chrome.tabs.query({ url: 'https://claude.ai/*' });
  if (!tabs.length) return null;
  const inWin = tabs.filter(t => t.windowId === myWindow);
  return (inWin.length ? inWin : tabs).sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)))[0];
}
async function ask(tabId, msg) {
  try { return await chrome.tabs.sendMessage(tabId, msg); } catch { return null; }
}
async function focusTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
async function goToPin(p) {
  const tabs = await chrome.tabs.query({ url: 'https://claude.ai/*' });
  const tab = p.chat ? tabs.find(t => t.url && t.url.includes(p.chat)) : null;
  if (tab) {
    await focusTab(tab);
    if (p.idx != null) await ask(tab.id, { type: 'scrollTo', idx: p.idx });
  } else if (p.url) {
    await chrome.tabs.create({ url: p.url, windowId: myWindow });
  }
}
async function sendToClaude(text) {
  const tab = await claudeTab();
  if (!tab) { await chrome.storage.local.set({ pendingInsert: { id: uid(), text, t: Date.now() } }); await chrome.tabs.create({ url: 'https://claude.ai/new' }); return; }
  await focusTab(tab);
  const r = await ask(tab.id, { type: 'insert', text });
  toast(r && r.ok ? 'Added to the Claude message box.' : 'Reload the claude.ai tab, then try again.');
}

// ---------- views ----------
let view = 'pins';
let myWindow = null;
let pinQ = '';
let lastMapKey = '';
const TABS = [['pins', 'Pins'], ['chat', 'Claude chat'], ['prompts', 'Prompts'], ['usage', 'Usage']];

async function render() {
  const body = document.getElementById('body');
  const scroll = document.scrollingElement.scrollTop;
  document.getElementById('tabs').replaceChildren(...TABS.map(([id, label]) =>
    h('button', { class: 'tab' + (view === id ? ' on' : ''), onclick: () => { view = id; lastMapKey = ''; render(); } }, label)));
  const views = { pins: viewPins, chat: viewChat, prompts: viewPrompts, usage: viewUsage };
  const nodes = [await views[view]()].flat();
  body.replaceChildren(...nodes);
  document.scrollingElement.scrollTop = scroll;
}

const editing = () => document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName);

async function updatePin(key, id, patch) {
  const list = await get(key, []);
  const x = list.find(y => y.id === id); if (!x) return;
  Object.assign(x, patch); await set(key, list);
}

async function viewPins() {
  const [pins, caps] = await Promise.all([get('pins', []), get('captures', [])]);
  const out = [];
  const noteBox = h('textarea', { placeholder: 'Pin a quick note or snippet…' });
  out.push(noteBox, h('div', { class: 'row', style: 'margin:6px 0 4px' },
    btn('Pin note', async () => {
      const text = noteBox.value.trim(); if (!text) return;
      const list = await get('captures', []);
      list.unshift({ id: uid(), text, url: '', title: 'Note', t: Date.now() });
      await set('captures', list); noteBox.value = ''; render();
    }, 'p'),
    h('span', { class: 'sp' }),
    h('span', { class: 'mut' }, 'Right-click any selected text → "Pin selection to Margin"')));
  const search = h('input', { type: 'text', placeholder: 'Search pins', value: pinQ, style: 'margin-top:8px' });
  search.addEventListener('input', e => { pinQ = e.target.value; draw(); });
  const box = h('div');
  const draw = () => {
    const q = pinQ.toLowerCase();
    const match = x => !q || ((x.text || '') + ' ' + (x.note || '') + ' ' + (x.title || '')).toLowerCase().includes(q);
    const kids = [];
    const mp = pins.filter(match);
    kids.push(h('div', { class: 'h2' }, `Claude messages (${mp.length})`));
    if (!pins.length) kids.push(h('div', { class: 'mut' }, 'Pin messages from the "Claude chat" tab here, or from the conversation map inside claude.ai.'));
    for (const p of mp) {
      const item = h('div', { class: 'item' },
        h('div', { class: 'row mut' }, h('span', { class: 'chip' }, roleName(p.role)), (p.title || '').slice(0, 40), h('span', { class: 'sp' }), ago(p.t)),
        h('div', { class: 'clip', title: 'Click to expand', onclick: () => item.classList.toggle('open') }, p.text),
        h('input', { type: 'text', placeholder: 'Add a note', value: p.note || '', onchange: e => updatePin('pins', p.id, { note: e.target.value }) }),
        h('div', { class: 'row', style: 'margin-top:6px' },
          btn('Go to', () => goToPin(p)), btn('Copy', () => copy(p.text)), btn('Send to Claude', () => sendToClaude(p.text)),
          h('span', { class: 'sp' }), btn('Unpin', async () => { await set('pins', (await get('pins', [])).filter(x => x.id !== p.id)); render(); }, 'danger')));
      kids.push(item);
    }
    const cp = caps.filter(match);
    kids.push(h('div', { class: 'h2' }, `Highlights and notes (${cp.length})`));
    if (!caps.length) kids.push(h('div', { class: 'mut' }, 'Nothing pinned from the web yet.'));
    for (const c of cp) {
      const item = h('div', { class: 'item' },
        h('div', { class: 'row mut' }, (c.title || '').slice(0, 45), h('span', { class: 'sp' }), ago(c.t)),
        h('div', { class: 'clip', title: 'Click to expand', onclick: () => item.classList.toggle('open') }, c.text),
        h('input', { type: 'text', placeholder: 'Add a note', value: c.note || '', onchange: e => updatePin('captures', c.id, { note: e.target.value }) }),
        h('div', { class: 'row', style: 'margin-top:6px' },
          c.url && btn('Source', () => c.chat ? goToPin(c) : chrome.tabs.create({ url: c.url })),
          btn('Copy', () => copy(c.text)), btn('Send to Claude', () => sendToClaude(c.text)),
          h('span', { class: 'sp' }), btn('Unpin', async () => { await set('captures', (await get('captures', [])).filter(x => x.id !== c.id)); render(); }, 'danger')));
      kids.push(item);
    }
    box.replaceChildren(...kids);
  };
  draw();
  out.push(search, box);
  return out;
}

async function viewChat() {
  const tab = await claudeTab();
  if (!tab) return [h('div', { class: 'empty' }, 'No claude.ai tab is open.'), h('div', { class: 'row', style: 'justify-content:center' }, btn('Open claude.ai', () => chrome.tabs.create({ url: 'https://claude.ai/new' }), 'p'))];
  const data = await ask(tab.id, { type: 'getTurns' });
  if (!data) return [h('div', { class: 'empty' }, 'Reload your claude.ai tab once so Margin can read it.'), h('div', { class: 'row', style: 'justify-content:center' }, btn('Reload it', async () => { await chrome.tabs.reload(tab.id); setTimeout(render, 2500); }, 'p'))];
  lastMapKey = mapKey(data);
  if (!data.chat) return [h('div', { class: 'empty' }, 'Open a chat in your claude.ai tab to see and pin its messages here.')];
  const pins = (await get('pins', [])).filter(p => p.chat === data.chat);
  const out = [h('div', { class: 'card' },
    h('div', { style: 'font-weight:700' }, data.title),
    h('div', { class: 'mut' }, `${data.turns.length} messages${data.streaming ? ' · Claude is replying…' : ''} · updates live`),
    h('div', { class: 'row', style: 'margin-top:6px' }, btn('Show tab', () => focusTab(tab)),
      btn('Copy chat as Markdown', async () => {
        const c = await ask(tab.id, { type: 'getTranscript' });
        if (c && c.messages) copy(`# ${c.title}\n\n` + c.messages.map(m => `## ${roleName(m.role)}\n\n${m.text}`).join('\n\n'));
      })))];
  data.turns.forEach((t, i) => {
    const pinned = pins.find(p => p.idx === i);
    out.push(h('div', { class: 'turn' + (pinned ? ' pinned' : '') },
      h('span', { class: 'n' }, i + 1),
      h('div', { class: 'txt', title: 'Show this message in the Claude tab', onclick: async () => { await focusTab(tab); ask(tab.id, { type: 'scrollTo', idx: i }); } },
        h('div', { class: 'who' }, roleName(t.role), h('span', { class: 'mut', style: 'font-weight:400' }, ` · ~${estTokens(t.text)} tok`)),
        h('div', { class: 'clip' }, t.text)),
      h('div', { style: 'display:flex;flex-direction:column;gap:3px' },
        btn(pinned ? 'Unpin' : 'Pin', async () => {
          const all = await get('pins', []);
          if (pinned) await set('pins', all.filter(p => p.id !== pinned.id));
          else { all.unshift({ id: uid(), chat: data.chat, idx: i, role: t.role, text: t.text, title: data.title, url: data.url, note: '', t: Date.now() }); await set('pins', all); }
          render();
        }, pinned ? '' : 'p'),
        btn('Copy', () => copy(t.text)))));
  });
  return out;
}
const mapKey = d => d ? `${d.chat}|${d.turns.length}|${d.streaming}|${d.turns.length ? d.turns[d.turns.length - 1].text.length : 0}` : 'none';

async function viewPrompts() {
  const prompts = await get('prompts', []);
  if (!prompts.length) return [h('div', { class: 'empty' }, 'No saved prompts yet. Add them from the Prompts tab inside claude.ai.')];
  return prompts.map(p => h('div', { class: 'item' },
    h('div', { class: 'row' }, h('span', { class: 't' }, p.title), h('span', { class: 'chip' }, p.category || 'General')),
    h('div', { class: 'clip' }, p.body),
    h('div', { class: 'row' }, btn('Send to Claude', () => sendToClaude(p.body), 'p'), btn('Copy', () => copy(p.body)))));
}

async function viewUsage() {
  const u = await get('usageLatest', null);
  if (!u || !u.limits || !u.limits.length) return [h('div', { class: 'empty' }, u && u.error ? u.error : 'Open claude.ai once to load your usage.')];
  return [...u.limits.map(l => {
    const p = Math.min(100, l.pct);
    const col = p >= 90 ? 'var(--bad)' : p >= 70 ? 'var(--warn)' : 'var(--acc)';
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, l.label), h('span', { class: 'sp' }), h('span', { class: 'big', style: `color:${col}` }, Math.round(l.pct) + '%')),
      h('div', { class: 'bar' }, h('i', { style: `width:${p}%;background:${col}` })),
      l.resetsAt && h('div', { class: 'mut' }, 'Resets ' + fmtIn(l.resetsAt)));
  }), h('div', { class: 'mut' }, 'Updated ' + ago(u.at) + '. More detail in the panel inside claude.ai.')];
}

// ---------- live updates ----------
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || editing()) return;
  const rel = { pins: ['pins', 'chat'], captures: ['pins'], prompts: ['prompts'], usageLatest: ['usage'] };
  if (Object.keys(changes).some(k => (rel[k] || []).includes(view))) render();
});
setInterval(async () => {
  if (view !== 'chat' || document.hidden || editing()) return;
  const tab = await claudeTab();
  const d = tab ? await ask(tab.id, { type: 'getTurns' }) : null;
  if (mapKey(d) !== lastMapKey) render();
}, 3000);
chrome.tabs.onActivated.addListener(() => { if (view === 'chat') render(); });

(async () => {
  myWindow = (await chrome.windows.getCurrent()).id;
  render();
})();
