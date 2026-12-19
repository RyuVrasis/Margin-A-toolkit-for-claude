'use strict';
// Margin content script for claude.ai. Builds a side panel (in a shadow root) with
// usage tracking, prompts, history, chat tools (map, fork, handoff, export), pins and notes.
(() => {
  if (window.top !== window || window.__mkLoaded) return;
  window.__mkLoaded = true;

  // ---------- basics ----------
  const DEFAULT_SETTINGS = {
    launcher: true, tokenCounter: true, notify: true, alertAt: 90,
    secretGuard: true, queue: true, historyDays: 30, highlightBubble: true
  };
  let settings = { ...DEFAULT_SETTINGS };
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const store = {
    async get(k, d) { if (!alive()) return d; const r = await chrome.storage.local.get(k); return r[k] ?? d; },
    async set(k, v) { if (alive()) await chrome.storage.local.set({ [k]: v }); }
  };
  const send = msg => { if (alive()) chrome.runtime.sendMessage(msg).catch(() => {}); };
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const estTokens = s => Math.ceil((s || '').length / 3.8);
  const countWords = s => ((s || '').trim().match(/\S+/g) || []).length;
  const fmtNum = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n);
  const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const fmtDay = t => {
    const d = new Date(t), now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay ? fmtTime(t) : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ' ' + fmtTime(t);
  };
  const fmtIn = t => {
    let m = Math.round((t - Date.now()) / 60000);
    if (m <= 0) return 'now';
    const d = Math.floor(m / 1440); m -= d * 1440;
    const h = Math.floor(m / 60); m -= h * 60;
    return 'in ' + [d && d + 'd', h && h + 'h', (!d && m) && m + 'm'].filter(Boolean).join(' ');
  };
  const ago = t => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    if (m < 1440) return Math.round(m / 60) + 'h ago';
    return Math.round(m / 1440) + 'd ago';
  };
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked') e.checked = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      e.append(k instanceof Node ? k : String(k));
    }
    return e;
  }
  const btn = (label, onclick, cls = '') => h('button', { class: 'b ' + cls, onclick }, label);

  // ---------- claude.ai page adapters ----------
  const SEL = {
    composer: ['div.ProseMirror[contenteditable="true"]', '[data-testid="chat-input"] [contenteditable="true"]', 'fieldset [contenteditable="true"]', 'div[contenteditable="true"]', 'textarea'],
    send: ['button[aria-label="Send message"]', 'button[aria-label="Send Message"]', 'button[aria-label*="Send" i]', 'fieldset button[type="submit"]'],
    stop: ['button[aria-label="Stop response"]', 'button[aria-label*="Stop" i]'],
    user: '[data-testid="user-message"]',
    assistant: '[data-is-streaming], .font-claude-response'
  };
  const q1 = list => { for (const s of list) { const e = document.querySelector(s); if (e) return e; } return null; };
  const composer = () => q1(SEL.composer);
  const composerText = el => !el ? '' : el.tagName === 'TEXTAREA' ? el.value : el.innerText;
  const isStreaming = () => !!q1(SEL.stop) || !!document.querySelector('[data-is-streaming="true"]');
  const chatId = () => (location.pathname.match(/\/chat\/([0-9a-f-]{36})/) || [])[1] || null;
  const chatTitle = () => (document.title || '').replace(/\s*[-|]\s*Claude\s*$/i, '').trim() || 'Untitled chat';

  async function waitFor(fn, ms = 10000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(150); }
    return null;
  }

  async function insertText(text, { replace = false } = {}) {
    const el = await waitFor(composer, 15000);
    if (!el) { toast('Could not find the message box on this page.'); return false; }
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, replace ? text : el.value + text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    if (!replace) range.collapse(false);
    sel.removeAllRanges(); sel.addRange(range);
    if (replace) document.execCommand('delete');
    const before = el.innerText;
    const paste = () => {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    };
    if (text.length > 3000) { paste(); return true; } // long text: let claude.ai turn it into a pasted attachment
    document.execCommand('insertText', false, text);
    await sleep(50);
    if (el.innerText === before) paste();
    return true;
  }
  function clearComposer() {
    const el = composer(); if (!el) return;
    el.focus();
    if (el.tagName === 'TEXTAREA') { insertText('', { replace: true }); return; }
    const r = document.createRange(); r.selectNodeContents(el);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    document.execCommand('delete');
  }
  function clickSend() {
    const b = q1(SEL.send);
    if (b && !b.disabled) { b.click(); return true; }
    const el = composer();
    if (el) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
    return !!el;
  }
  function turnEls() {
    const all = [...document.querySelectorAll(`${SEL.user}, ${SEL.assistant}`)];
    return all.filter(el => !all.some(o => o !== el && o.contains(el)));
  }
  const domTurns = () => turnEls().map(el => ({ role: el.matches(SEL.user) ? 'user' : 'assistant', text: el.innerText.trim(), el }));

  // ---------- claude.ai data (same-origin, your own session) ----------
  let orgId = null;
  async function getOrgId() {
    if (orgId) return orgId;
    const m = document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]+)/);
    if (m) return (orgId = decodeURIComponent(m[1]));
    const r = await fetch('/api/organizations', { credentials: 'include' });
    if (!r.ok) throw new Error('organizations ' + r.status);
    const list = await r.json();
    const pick = list.find(o => (o.capabilities || []).includes('chat')) || list[0];
    if (!pick) throw new Error('no organization');
    return (orgId = pick.uuid);
  }
  function msgText(m) {
    if (Array.isArray(m.content) && m.content.length) {
      return m.content.map(p => {
        if (p.type === 'text') return p.text || '';
        if (p.type === 'tool_use') return `[Used tool: ${p.name || 'tool'}]`;
        return '';
      }).filter(Boolean).join('\n\n');
    }
    return m.text || '';
  }
  async function fetchConversation(id) {
    const org = await getOrgId();
    const r = await fetch(`/api/organizations/${org}/chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`, { credentials: 'include' });
    if (!r.ok) throw new Error('conversation ' + r.status);
    const j = await r.json();
    let msgs = j.chat_messages || [];
    if (j.current_leaf_message_uuid && msgs.some(m => m.parent_message_uuid)) {
      const byId = new Map(msgs.map(m => [m.uuid, m]));
      const branch = [];
      let cur = byId.get(j.current_leaf_message_uuid);
      while (cur) { branch.push(cur); cur = byId.get(cur.parent_message_uuid); }
      msgs = branch.reverse();
    } else {
      msgs = [...msgs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    }
    return {
      id, title: j.name || chatTitle(), model: j.model || null, created: j.created_at, updated: j.updated_at,
      messages: msgs.map(m => ({
        role: m.sender === 'human' ? 'user' : 'assistant',
        text: msgText(m),
        at: m.created_at,
        files: [...(m.attachments || []), ...(m.files || [])].map(f => f.file_name || f.name).filter(Boolean)
      }))
    };
  }
  // Transcript: full-fidelity from claude.ai's own data, falling back to what is on screen.
  async function getTranscript() {
    const id = chatId();
    if (id) {
      try {
        const c = await fetchConversation(id);
        if (c.messages.length) return { ...c, source: 'api' };
      } catch (e) { /* fall back */ }
    }
    return { id, title: chatTitle(), messages: domTurns().map(({ role, text }) => ({ role, text })), source: 'page' };
  }
  const roleName = r => r === 'user' ? 'You' : 'Claude';
  function toMarkdown(c) {
    const head = `# ${c.title}\n\n_Exported from claude.ai on ${new Date().toLocaleString()}_\n\n`;
    return head + c.messages.map(m => `## ${roleName(m.role)}\n\n${m.files && m.files.length ? '_Attachments: ' + m.files.join(', ') + '_\n\n' : ''}${m.text}`).join('\n\n---\n\n') + '\n';
  }
  const toPlain = c => `${c.title}\n${'='.repeat(Math.min(c.title.length, 60))}\n\n` + c.messages.map(m => `${roleName(m.role).toUpperCase()}:\n${m.text}`).join('\n\n') + '\n';
  function transcriptBlock(messages, maxChars = 120000) {
    let parts = messages.map(m => `[${roleName(m.role)}]\n${m.text}`);
    let s = parts.join('\n\n');
    if (s.length > maxChars) {
      // keep the first message (the goal) and as much of the recent end as fits
      const first = parts[0];
      let tail = [];
      let len = first.length;
      for (let i = parts.length - 1; i > 0; i--) {
        if (len + parts[i].length > maxChars) break;
        tail.unshift(parts[i]); len += parts[i].length;
      }
      s = [first, '[... earlier turns omitted ...]', ...tail].join('\n\n');
    }
    return s;
  }

  // ---------- usage tracking ----------
  const LIMIT_LABELS = {
    five_hour: '5-hour session', seven_day: 'Weekly (all models)', seven_day_opus: 'Weekly Opus',
    seven_day_sonnet: 'Weekly Sonnet', seven_day_oauth_apps: 'Weekly (apps)'
  };
  const pretty = k => k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  let usage = { limits: [], at: 0, error: null };
  let preSend = null;

  function parseUsage(j) {
    const out = [];
    for (const [k, v] of Object.entries(j || {})) {
      if (v && typeof v === 'object' && typeof v.utilization === 'number') {
        out.push({ key: k, label: LIMIT_LABELS[k] || pretty(k), pct: Math.max(0, v.utilization), resetsAt: v.resets_at ? Date.parse(v.resets_at) : null });
      }
    }
    const order = k => k === 'five_hour' ? 0 : k === 'seven_day' ? 1 : 2;
    return out.sort((a, b) => order(a.key) - order(b.key));
  }

  async function refreshUsage() {
    try {
      const org = await getOrgId();
      const r = await fetch(`/api/organizations/${org}/usage`, { credentials: 'include' });
      if (!r.ok) throw new Error('usage ' + r.status);
      const limits = parseUsage(await r.json());
      usage = { limits, at: Date.now(), error: limits.length ? null : 'Claude did not return usage numbers for this plan.' };
    } catch (e) {
      usage = { ...usage, at: Date.now(), error: 'Could not read usage from claude.ai (' + e.message + ').' };
    }
    await store.set('usageLatest', usage);
    if (usage.limits.length) { await recordSample(); await checkAlerts(); }
    renderLauncher();
    if (panelOpen && tab === 'usage') render();
    return usage;
  }

  async function recordSample() {
    const samples = await store.get('usageSamples', []);
    const v = Object.fromEntries(usage.limits.map(l => [l.key, l.pct]));
    const last = samples[samples.length - 1];
    const changed = !last || Object.keys(v).some(k => last.v[k] !== v[k]);
    if (changed || Date.now() - last.t > 10 * 60000) samples.push({ t: Date.now(), v });
    const cutoff = Date.now() - 8 * 86400000;
    await store.set('usageSamples', samples.filter(s => s.t > cutoff).slice(-3000));
  }

  async function checkAlerts() {
    const alerted = await store.get('alerted', {});
    let dirty = false;
    for (const l of usage.limits) {
      const tag = l.key + '|' + (l.resetsAt || '');
      if (l.pct >= settings.alertAt && !alerted[tag]) {
        alerted[tag] = Date.now(); dirty = true;
        const when = l.resetsAt ? ` It resets at ${fmtDay(l.resetsAt)}.` : '';
        if (settings.notify) send({ type: 'notify', title: `${Math.round(l.pct)}% of your ${l.label} used`, message: `Heads up: you are close to the limit.${when}` });
        toast(`${Math.round(l.pct)}% of your ${l.label} limit used.${when}`);
      }
      if (l.pct >= 100 && l.resetsAt && settings.notify) send({ type: 'scheduleReset', label: l.label, when: l.resetsAt });
    }
    if (dirty) {
      for (const k of Object.keys(alerted)) if (Date.now() - alerted[k] > 9 * 86400000) delete alerted[k];
      await store.set('alerted', alerted);
    }
  }

  // Linear pace since the last reset, over a recent window.
  function forecast(l, samples) {
    const windowMs = l.key === 'five_hour' ? 3 * 3600000 : 48 * 3600000;
    const pts = [];
    for (let i = samples.length - 1; i >= 0; i--) {
      const s = samples[i], v = s.v[l.key];
      if (v == null || s.t < Date.now() - windowMs) break;
      if (pts.length && v > pts[0].v + 0.001) break; // older value higher: a reset happened
      pts.unshift({ t: s.t, v });
    }
    if (pts.length < 2) return null;
    const a = pts[0], b = pts[pts.length - 1];
    if (b.t - a.t < 10 * 60000 || b.v <= a.v) return null;
    const rate = (b.v - a.v) / (b.t - a.t);
    const eta = Date.now() + (100 - l.pct) / rate;
    return { eta, before: l.resetsAt ? eta < l.resetsAt : true };
  }

  function dailyBudget(l, samples) {
    if (l.key !== 'seven_day' || !l.resetsAt) return null;
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const todays = samples.filter(s => s.t >= midnight.getTime() && s.v[l.key] != null);
    let base = todays.length ? todays[0].v[l.key] : null;
    if (base == null || base > l.pct) base = base == null ? null : 0;
    const daysLeft = Math.max(1, Math.ceil((l.resetsAt - midnight.getTime()) / 86400000));
    const budget = base == null ? (100 - l.pct) / daysLeft : (100 - base) / daysLeft;
    return { budget, used: base == null ? null : l.pct - base, daysLeft };
  }

  async function onReplyDone() {
    await sleep(2500);
    const before = preSend; preSend = null;
    await refreshUsage();
    if (before && usage.limits.length) {
      const now5 = usage.limits.find(l => l.key === 'five_hour');
      const nowW = usage.limits.find(l => l.key === 'seven_day');
      if (now5 && before.five && now5.resetsAt === before.five.resetsAt && now5.pct >= before.five.pct) {
        const costs = await store.get('replyCosts', []);
        costs.unshift({ t: Date.now(), d5: now5.pct - before.five.pct, dW: nowW && before.week ? Math.max(0, nowW.pct - before.week.pct) : null });
        await store.set('replyCosts', costs.slice(0, 40));
      }
    }
    if (panelOpen) render();
    processQueue();
  }

  // ---------- sending: history, secret guard, queue ----------
  const SECRET_RULES = [
    [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, 'API key (sk-...)'],
    [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
    [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'GitHub token'],
    [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
    [/\bxox[abposr]-[A-Za-z0-9-]{10,}/, 'Slack token'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'Private key'],
    [/\b(?:password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*\S{6,}/i, 'Password or secret'],
    [/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/, 'Card-like number']
  ];
  const findSecrets = text => SECRET_RULES.filter(([re]) => re.test(text)).map(([, name]) => name);
  let bypassGuard = false;
  let queue = [];

  async function recordHistory(text) {
    const list = await store.get('history', []);
    if (list[0] && list[0].text === text && Date.now() - list[0].t < 4000) return;
    list.unshift({ id: uid(), text, t: Date.now(), chat: chatId(), title: chatTitle(), url: location.href });
    const cutoff = Date.now() - settings.historyDays * 86400000;
    await store.set('history', list.filter(x => x.t > cutoff).slice(0, 5000));
  }

  function beforeSend(text) {
    if (!text) return true;
    if (!bypassGuard && settings.secretGuard) {
      const found = findSecrets(text);
      if (found.length) { showSecretWarning(found); return false; }
    }
    bypassGuard = false;
    preSend = {
      five: usage.limits.find(l => l.key === 'five_hour'),
      week: usage.limits.find(l => l.key === 'seven_day')
    };
    recordHistory(text);
    return true;
  }

  document.addEventListener('keydown', e => {
    const comp = composer();
    if (!comp || !comp.contains(e.target)) return;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const text = composerText(comp).trim();
    if (!text) return;
    if (e.altKey && settings.queue && isStreaming()) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (queue.length >= 5) { toast('The queue holds 5 messages.'); return; }
      queue.push({ text, chat: chatId() });
      clearComposer();
      toast(`Queued. It will send when Claude finishes (${queue.length} waiting).`);
      updatePill();
      return;
    }
    if (!beforeSend(text)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  document.addEventListener('click', e => {
    const b = e.target && e.target.closest && e.target.closest(SEL.send.join(','));
    if (!b) return;
    const text = composerText(composer()).trim();
    if (!beforeSend(text)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  async function processQueue() {
    if (!queue.length || isStreaming()) return;
    const next = queue[0];
    if (next.chat !== chatId()) { queue = []; updatePill(); return; }
    queue.shift();
    updatePill();
    await insertText(next.text, { replace: true });
    await sleep(500);
    bypassGuard = true;
    clickSend();
  }

  // Watch for Claude finishing a reply.
  let wasStreaming = false;
  setInterval(() => {
    if (!alive()) return;
    const s = isStreaming();
    if (wasStreaming && !s) onReplyDone();
    wasStreaming = s;
  }, 700);

  // ---------- UI shell ----------
  const host = h('div', { id: 'mk-host' });
  const root = host.attachShadow({ mode: 'open' });
  document.documentElement.append(host);
  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .theme { --bg:#ffffff; --bg2:#f6f5f2; --fg:#1f1e1c; --mut:#6b6862; --line:#e4e1da; --acc:#0f766e; --acc2:#e6f2f1; --warn:#b45309; --bad:#b91c1c; --ok:#15803d; }
  .theme.dark { --bg:#262624; --bg2:#30302e; --fg:#f1efe9; --mut:#a8a49b; --line:#3f3e3a; --acc:#2dd4bf; --acc2:#183a37; --warn:#f59e0b; --bad:#f87171; --ok:#4ade80; }
  .launcher { position: fixed; right: 18px; bottom: 96px; z-index: 2147483000; width: 46px; height: 46px; border-radius: 50%;
    background: var(--bg); border: 1px solid var(--line); box-shadow: 0 4px 14px rgba(0,0,0,.15); cursor: pointer; display:flex; align-items:center; justify-content:center; padding:0; }
  .launcher svg { display:block; }
  .launcher .lt { position:absolute; font-size:11px; font-weight:700; color: var(--fg); }
  .panel { position: fixed; top: 0; right: 0; height: 100vh; width: 390px; max-width: 100vw; z-index: 2147483001; background: var(--bg); color: var(--fg);
    border-left: 1px solid var(--line); box-shadow: -8px 0 24px rgba(0,0,0,.12); display:flex; flex-direction:column; font-size: 13px; }
  .hd { display:flex; align-items:center; gap:8px; padding: 12px 14px 8px; }
  .hd .name { font-weight: 700; font-size: 15px; flex:1; }
  .x { border:0; background:transparent; color:var(--mut); font-size:20px; cursor:pointer; line-height:1; }
  .tabs { display:flex; gap:2px; padding: 0 8px; border-bottom:1px solid var(--line); overflow-x:auto; }
  .tab { border:0; background:transparent; color:var(--mut); padding:8px 8px; cursor:pointer; font-size:12.5px; border-bottom:2px solid transparent; white-space:nowrap; }
  .tab.on { color: var(--fg); border-bottom-color: var(--acc); font-weight:600; }
  .body { flex:1; overflow-y:auto; padding: 12px 14px 40px; }
  .card { background: var(--bg2); border:1px solid var(--line); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; }
  .row { display:flex; align-items:center; gap:6px; flex-wrap: wrap; }
  .sp { flex:1; }
  .mut { color: var(--mut); font-size: 12px; }
  .h2 { font-weight:700; font-size: 13px; margin: 14px 0 6px; }
  .big { font-size: 22px; font-weight: 700; }
  .bar { height: 7px; background: var(--line); border-radius: 4px; overflow:hidden; margin: 6px 0; }
  .bar i { display:block; height:100%; background: var(--acc); border-radius:4px; }
  .bar i.w { background: var(--warn); } .bar i.d { background: var(--bad); }
  .b { border:1px solid var(--line); background: var(--bg); color: var(--fg); border-radius: 7px; padding: 4px 9px; font-size: 12px; cursor:pointer; }
  .b:hover { border-color: var(--acc); }
  .b.p { background: var(--acc); border-color: var(--acc); color: #fff; }
  .dark .b.p { color: #062a27; }
  .b.s { padding: 2px 7px; font-size: 11.5px; }
  .b.danger { color: var(--bad); }
  input[type=text], input[type=number], textarea, select { width:100%; border:1px solid var(--line); background: var(--bg); color: var(--fg); border-radius: 7px; padding: 6px 8px; font-size: 12.5px; }
  textarea { resize: vertical; min-height: 70px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .item { border:1px solid var(--line); border-radius: 9px; padding: 8px 10px; margin-bottom: 7px; background: var(--bg); }
  .item .t { font-weight: 600; }
  .clip { display:-webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow:hidden; white-space: pre-wrap; word-break: break-word; color: var(--fg); margin: 3px 0 5px; font-size: 12.5px; }
  .chip { font-size: 10.5px; padding: 1px 6px; border-radius: 9px; background: var(--acc2); color: var(--acc); }
  .turn { display:flex; gap:8px; padding: 6px 4px; border-bottom: 1px dashed var(--line); align-items: flex-start; }
  .turn .n { color: var(--mut); width: 22px; font-size: 11px; padding-top: 2px; }
  .turn .who { font-weight: 600; font-size: 11.5px; }
  .turn .txt { cursor:pointer; flex:1; min-width: 0; }
  .turn .txt .clip { -webkit-line-clamp: 2; }
  .pill { position: fixed; z-index: 2147483000; font-size: 11px; color: var(--mut); background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 2px 8px; pointer-events: none; }
  .toast { position: fixed; left: 50%; transform: translateX(-50%); bottom: 24px; z-index: 2147483002; background: var(--fg); color: var(--bg); padding: 9px 14px; border-radius: 9px; font-size: 13px; max-width: 520px; box-shadow: 0 6px 20px rgba(0,0,0,.25); }
  .modal { position: fixed; inset: 0; z-index: 2147483003; background: rgba(0,0,0,.35); display:flex; align-items:center; justify-content:center; }
  .modal .box { background: var(--bg); color: var(--fg); border-radius: 12px; padding: 18px; width: 420px; max-width: 92vw; font-size: 13.5px; }
  .bubble { position: fixed; z-index: 2147483000; }
  label.ck { display:flex; gap:8px; align-items:flex-start; margin: 7px 0; cursor:pointer; }
  a { color: var(--acc); }
  .empty { color: var(--mut); text-align:center; padding: 20px 0; }
  `;
  const theme = h('div', { class: 'theme' });
  root.append(h('style', {}, CSS), theme);
  function syncTheme() {
    const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
    const dark = bg ? (0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]) < 128 : matchMedia('(prefers-color-scheme: dark)').matches;
    theme.classList.toggle('dark', dark);
  }

  let toastTimer;
  function toast(msg, ms = 3500) {
    theme.querySelector('.toast')?.remove();
    const t = h('div', { class: 'toast' }, msg);
    theme.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), ms);
  }
  function modal(title, bodyNodes, actions) {
    const m = h('div', { class: 'modal', onclick: e => { if (e.target === m) m.remove(); } },
      h('div', { class: 'box' }, h('div', { class: 'h2', style: 'margin-top:0;font-size:15px' }, title), bodyNodes,
        h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:14px' }, actions.map(([label, fn, cls]) => btn(label, () => { m.remove(); fn && fn(); }, cls)))));
    theme.append(m);
  }
  function showSecretWarning(found) {
    modal('This message looks like it contains a secret',
      [h('div', {}, 'Margin found: ' + found.join(', ') + '.'), h('div', { class: 'mut', style: 'margin-top:6px' }, 'Anything you send is stored in your Claude chat history. Remove it if you did not mean to share it.')],
      [['Edit message', () => composer()?.focus()], ['Send anyway', () => { bypassGuard = true; clickSend(); }, 'p']]);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = h('textarea', { style: 'position:fixed;left:-9999px' }); ta.value = text;
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast('Copied to clipboard.');
  }
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const safeName = s => (s || 'chat').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'chat';

  // ---------- launcher ring ----------
  const launcher = h('button', { class: 'launcher', title: 'Margin for Claude', onclick: () => togglePanel() });
  theme.append(launcher);
  function ringColor(p) { return p >= 90 ? 'var(--bad)' : p >= 70 ? 'var(--warn)' : 'var(--acc)'; }
  function renderLauncher() {
    launcher.style.display = settings.launcher && !panelOpen ? 'flex' : 'none';
    const l = usage.limits[0];
    const p = l ? Math.min(100, l.pct) : 0;
    const C = 2 * Math.PI * 18;
    launcher.replaceChildren();
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '44'); svg.setAttribute('height', '44'); svg.setAttribute('viewBox', '0 0 44 44');
    const mk = (attrs) => { const c = document.createElementNS(svgNS, 'circle'); for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, v); return c; };
    svg.append(mk({ cx: 22, cy: 22, r: 18, fill: 'none', stroke: 'var(--line)', 'stroke-width': 4 }));
    if (l) svg.append(mk({ cx: 22, cy: 22, r: 18, fill: 'none', stroke: ringColor(p), 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-dasharray': `${C * p / 100} ${C}`, transform: 'rotate(-90 22 22)' }));
    launcher.append(svg, h('span', { class: 'lt' }, l ? Math.round(l.pct) + '%' : 'M'));
    launcher.title = l ? `${l.label}: ${Math.round(l.pct)}% used${l.resetsAt ? ', resets ' + fmtIn(l.resetsAt) : ''}. Click for Margin.` : 'Open Margin';
  }

  // ---------- token pill on the composer ----------
  const pill = h('div', { class: 'pill', style: 'display:none' });
  theme.append(pill);
  function updatePill() {
    const el = composer();
    if (!settings.tokenCounter || !el) { pill.style.display = 'none'; return; }
    const text = composerText(el).trim();
    if (!text && !queue.length) { pill.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    if (!r.width) { pill.style.display = 'none'; return; }
    pill.textContent = [text && `${countWords(text)} words · ~${fmtNum(estTokens(text))} tokens`, queue.length && `${queue.length} queued`].filter(Boolean).join(' · ');
    pill.style.display = 'block';
    pill.style.left = Math.max(8, r.left) + 'px';
    pill.style.top = Math.max(4, r.top - 26) + 'px';
  }
  document.addEventListener('input', () => requestAnimationFrame(updatePill), true);
  window.addEventListener('resize', updatePill);

  // ---------- highlight bubble ----------
  const bubble = h('div', { class: 'bubble', style: 'display:none' }, btn('Save highlight', () => saveSelection(), 'p s'));
  theme.append(bubble);
  let lastSel = '';
  document.addEventListener('mouseup', e => {
    if (!settings.highlightBubble || e.composedPath().includes(host)) return;
    setTimeout(() => {
      const s = window.getSelection();
      const text = s ? s.toString().trim() : '';
      const comp = composer();
      if (!text || text.length < 3 || (comp && s.anchorNode && comp.contains(s.anchorNode))) { bubble.style.display = 'none'; return; }
      lastSel = text;
      const r = s.getRangeAt(0).getBoundingClientRect();
      bubble.style.left = Math.min(window.innerWidth - 130, r.right - 60) + 'px';
      bubble.style.top = Math.max(4, r.top - 34) + 'px';
      bubble.style.display = 'block';
    }, 10);
  });
  document.addEventListener('mousedown', e => { if (!e.composedPath().includes(host)) bubble.style.display = 'none'; });
  async function saveSelection() {
    bubble.style.display = 'none';
    if (!lastSel) return;
    const list = await store.get('captures', []);
    list.unshift({ id: uid(), text: lastSel, url: location.href, title: chatTitle(), chat: chatId(), t: Date.now() });
    await store.set('captures', list.slice(0, 2000));
    toast('Highlight saved to the Saved tab.');
  }

  // ---------- panel ----------
  let panelOpen = false;
  let tab = 'usage';
  const TABS = [['usage', 'Usage'], ['prompts', 'Prompts'], ['history', 'History'], ['chat', 'This chat'], ['saved', 'Saved'], ['settings', 'Settings']];
  const panel = h('div', { class: 'panel', style: 'display:none' });
  theme.append(panel);
  const ui = { promptQ: '', promptCat: '', editing: null, histQ: '', fill: null };

  function togglePanel(force) {
    panelOpen = force ?? !panelOpen;
    panel.style.display = panelOpen ? 'flex' : 'none';
    renderLauncher();
    if (panelOpen) { syncTheme(); render(); }
  }

  async function render() {
    if (!panelOpen) return;
    const scroll = panel.querySelector('.body')?.scrollTop || 0;
    const body = h('div', { class: 'body' });
    panel.replaceChildren(
      h('div', { class: 'hd' }, h('span', { class: 'name' }, 'Margin'), h('span', { class: 'mut' }, 'for claude.ai'), h('button', { class: 'x', title: 'Close (Alt+Shift+K)', onclick: () => togglePanel(false) }, '×')),
      h('div', { class: 'tabs' }, TABS.map(([id, label]) => h('button', { class: 'tab' + (tab === id ? ' on' : ''), onclick: () => { tab = id; render(); } }, label))),
      body
    );
    const views = { usage: viewUsage, prompts: viewPrompts, history: viewHistory, chat: viewChat, saved: viewSaved, settings: viewSettings };
    try { body.append(...[await views[tab]()].flat()); }
    catch (e) { body.append(h('div', { class: 'empty' }, 'Something went wrong: ' + e.message)); }
    body.scrollTop = scroll;
  }

  // ----- Usage view -----
  async function viewUsage() {
    const out = [];
    if (!usage.at) await refreshUsage();
    const samples = await store.get('usageSamples', []);
    const costs = await store.get('replyCosts', []);
    if (usage.error && !usage.limits.length) {
      out.push(h('div', { class: 'card' }, h('div', {}, usage.error),
        h('div', { class: 'mut', style: 'margin:6px 0' }, 'You can still see your limits on Claude\'s own page.'),
        h('div', { class: 'row' }, btn('Retry', async () => { await refreshUsage(); render(); }), h('a', { href: '/settings/usage' }, 'Open Settings > Usage'))));
    }
    for (const l of usage.limits) {
      const p = Math.min(100, l.pct);
      const f = forecast(l, samples);
      const d = dailyBudget(l, samples);
      out.push(h('div', { class: 'card' },
        h('div', { class: 'row' }, h('span', { style: 'font-weight:600' }, l.label), h('span', { class: 'sp' }), h('span', { class: 'big', style: `color:${ringColor(p)}` }, Math.round(l.pct) + '%')),
        h('div', { class: 'bar' }, h('i', { class: p >= 90 ? 'd' : p >= 70 ? 'w' : '', style: `width:${p}%` })),
        l.resetsAt && h('div', { class: 'mut' }, `Resets ${fmtIn(l.resetsAt)} (${fmtDay(l.resetsAt)})`),
        f && h('div', { class: 'mut', style: `color:${f.before ? 'var(--warn)' : 'var(--ok)'}` }, f.before ? `At this pace you run out around ${fmtDay(f.eta)}.` : 'At this pace it lasts until the reset.'),
        d && h('div', { class: 'mut', style: 'margin-top:4px' }, d.used == null
          ? `Daily budget: about ${d.budget.toFixed(1)}% per day for the next ${d.daysLeft} day(s).`
          : `Today: ${d.used.toFixed(1)}% used of your ${d.budget.toFixed(1)}% daily budget${d.used > d.budget ? ' (over)' : ''}.`)
      ));
    }
    const recent = costs.filter(c => c.d5 > 0).slice(0, 10);
    const five = usage.limits.find(l => l.key === 'five_hour');
    if (costs.length) {
      const avg = recent.length ? recent.reduce((a, c) => a + c.d5, 0) / recent.length : 0;
      out.push(h('div', { class: 'card' },
        h('div', { style: 'font-weight:600' }, 'Cost per reply'),
        h('div', { class: 'mut' }, `Last reply used ${costs[0].d5.toFixed(1)}% of your 5-hour session${costs[0].dW != null ? ` and ${costs[0].dW.toFixed(1)}% of the week` : ''}.`),
        avg > 0 && five && h('div', { class: 'mut' }, `About ${Math.max(0, Math.floor((100 - five.pct) / avg))} replies left this session at your recent average (${avg.toFixed(1)}% each).`)));
    }
    out.push(h('div', { class: 'row mut' }, usage.at ? 'Updated ' + ago(usage.at) : '', h('span', { class: 'sp' }), btn('Refresh', async () => { await refreshUsage(); render(); }, 's')));
    out.push(h('div', { class: 'mut', style: 'margin-top:10px' }, 'Numbers come from claude.ai\'s own usage data for your account. Forecasts are estimates from your recent pace.'));
    return out;
  }

  // ----- Prompts view -----
  const varsOf = body => [...new Set([...(body || '').matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map(m => m[1]))];
  async function usePrompt(p) {
    const vars = varsOf(p.body);
    if (vars.length) { ui.fill = { p, vals: {} }; render(); return; }
    await doInsertPrompt(p, p.body);
  }
  async function doInsertPrompt(p, text) {
    await insertText(text);
    const list = await store.get('prompts', []);
    const it = list.find(x => x.id === p.id); if (it) { it.uses = (it.uses || 0) + 1; it.last = Date.now(); await store.set('prompts', list); }
    toast('Inserted into the message box.');
  }
  async function improveDraft() {
    const draft = composerText(composer()).trim();
    if (!draft) { toast('Type a draft in the message box first.'); return; }
    send({ type: 'openInsert', text: `Rewrite the prompt below so it is clearer and more specific. Keep my intent, add any missing context or output format I should ask for, and reply with only the improved prompt.\n\n<prompt>\n${draft}\n</prompt>` });
  }
  async function viewPrompts() {
    const prompts = await store.get('prompts', []);
    const cats = [...new Set(prompts.map(p => p.category || 'General'))].sort();
    const out = [];
    if (ui.fill) {
      const { p, vals } = ui.fill;
      out.push(h('div', { class: 'card' }, h('div', { style: 'font-weight:600;margin-bottom:6px' }, 'Fill in: ' + p.title),
        varsOf(p.body).map(v => [h('div', { class: 'mut', style: 'margin-top:6px' }, v), h('textarea', { style: 'min-height:44px', value: vals[v] || '', oninput: e => { vals[v] = e.target.value; } })]),
        h('div', { class: 'row', style: 'margin-top:8px' }, btn('Insert', async () => {
          const text = p.body.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, k) => vals[k] ?? '');
          ui.fill = null; render(); await doInsertPrompt(p, text);
        }, 'p'), btn('Cancel', () => { ui.fill = null; render(); }))));
    }
    if (ui.editing) {
      const e = ui.editing;
      out.push(h('div', { class: 'card' }, h('div', { style: 'font-weight:600;margin-bottom:6px' }, e.id ? 'Edit prompt' : 'New prompt'),
        h('input', { type: 'text', placeholder: 'Title', value: e.title || '', oninput: ev => { e.title = ev.target.value; } }),
        h('input', { type: 'text', placeholder: 'Category (e.g. Study, Code)', value: e.category || '', style: 'margin-top:6px', oninput: ev => { e.category = ev.target.value; } }),
        h('textarea', { placeholder: 'Prompt text. Use {{name}} for blanks to fill in.', style: 'margin-top:6px;min-height:120px', value: e.body || '', oninput: ev => { e.body = ev.target.value; } }),
        h('div', { class: 'row', style: 'margin-top:8px' }, btn('Save', async () => {
          if (!(e.body || '').trim()) { toast('The prompt text is empty.'); return; }
          const list = await store.get('prompts', []);
          const item = { id: e.id || uid(), title: (e.title || e.body.slice(0, 50)).trim(), body: e.body, category: (e.category || 'General').trim(), t: e.t || Date.now(), uses: e.uses || 0 };
          const i = list.findIndex(x => x.id === item.id);
          if (i >= 0) list[i] = item; else list.unshift(item);
          await store.set('prompts', list); ui.editing = null; render();
        }, 'p'), btn('Cancel', () => { ui.editing = null; render(); }))));
    }
    out.push(h('div', { class: 'row' },
      btn('+ New prompt', () => { ui.editing = {}; render(); }, 'p'),
      btn('Save my draft', () => { const d = composerText(composer()).trim(); if (!d) { toast('The message box is empty.'); return; } ui.editing = { body: d, title: d.slice(0, 50) }; render(); }),
      btn('Improve my draft', improveDraft)));
    const search = h('input', { type: 'text', placeholder: 'Search prompts', value: ui.promptQ, style: 'margin-top:10px' });
    const sel = h('select', { style: 'margin-top:6px' }, h('option', { value: '' }, 'All categories'), cats.map(c => h('option', { value: c }, c)));
    sel.value = ui.promptCat;
    const listBox = h('div', { style: 'margin-top:10px' });
    const draw = () => {
      const q = ui.promptQ.toLowerCase();
      const items = prompts.filter(p => (!ui.promptCat || (p.category || 'General') === ui.promptCat) && (!q || (p.title + ' ' + p.body).toLowerCase().includes(q)))
        .sort((a, b) => (b.last || 0) - (a.last || 0) || (b.uses || 0) - (a.uses || 0));
      listBox.replaceChildren(...(items.length ? items.map(p => h('div', { class: 'item' },
        h('div', { class: 'row' }, h('span', { class: 't' }, p.title), h('span', { class: 'chip' }, p.category || 'General')),
        h('div', { class: 'clip' }, p.body),
        h('div', { class: 'row' }, btn('Insert', () => usePrompt(p), 'p s'), btn('Copy', () => copy(p.body), 's'), btn('Edit', () => { ui.editing = { ...p }; render(); }, 's'),
          h('span', { class: 'sp' }), btn('Delete', async () => { await store.set('prompts', prompts.filter(x => x.id !== p.id)); render(); }, 's danger'))))
        : [h('div', { class: 'empty' }, prompts.length ? 'No prompts match.' : 'No saved prompts yet.')]));
    };
    search.addEventListener('input', e => { ui.promptQ = e.target.value; draw(); });
    sel.addEventListener('change', e => { ui.promptCat = e.target.value; draw(); });
    draw();
    out.push(search, sel, listBox);
    return out;
  }

  // ----- History view -----
  async function viewHistory() {
    const list = await store.get('history', []);
    const search = h('input', { type: 'text', placeholder: `Search ${list.length} sent prompts`, value: ui.histQ });
    const box = h('div', { style: 'margin-top:10px' });
    const draw = () => {
      const q = ui.histQ.toLowerCase();
      const items = list.filter(x => !q || x.text.toLowerCase().includes(q) || (x.title || '').toLowerCase().includes(q)).slice(0, 200);
      box.replaceChildren(...(items.length ? items.map(x => h('div', { class: 'item' },
        h('div', { class: 'row mut' }, fmtDay(x.t), '·', x.url ? h('a', { href: x.url, title: x.title }, (x.title || 'chat').slice(0, 40)) : ''),
        h('div', { class: 'clip' }, x.text),
        h('div', { class: 'row' }, btn('Reuse', () => insertText(x.text), 'p s'), btn('Copy', () => copy(x.text), 's'),
          btn('Save as prompt', () => { tab = 'prompts'; ui.editing = { body: x.text, title: x.text.slice(0, 50) }; render(); }, 's'))))
        : [h('div', { class: 'empty' }, list.length ? 'Nothing matches.' : 'Prompts you send from claude.ai will appear here.')]));
    };
    search.addEventListener('input', e => { ui.histQ = e.target.value; draw(); });
    draw();
    return [search, box, list.length ? h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'mut' }, `Kept for ${settings.historyDays} days.`), h('span', { class: 'sp' }),
      btn('Clear history', () => modal('Clear prompt history?', [h('div', {}, 'This deletes every saved prompt-history entry in this browser.')], [['Cancel'], ['Clear', async () => { await store.set('history', []); render(); }, 'p']]), 's danger')) : null];
  }

  // ----- This chat view -----
  async function exportChat(kind) {
    const c = await getTranscript();
    if (!c.messages.length) { toast('No messages found to export.'); return; }
    const base = safeName(c.title) + ' ' + new Date().toISOString().slice(0, 10);
    if (kind === 'md') download(base + '.md', toMarkdown(c), 'text/markdown');
    else if (kind === 'txt') download(base + '.txt', toPlain(c), 'text/plain');
    else if (kind === 'json') download(base + '.json', JSON.stringify({ title: c.title, id: c.id, model: c.model, exported: new Date().toISOString(), messages: c.messages }, null, 2), 'application/json');
    else if (kind === 'print') {
      const w = window.open('', '_blank');
      if (!w) { toast('Allow pop-ups for claude.ai to print.'); return; }
      const d = w.document;
      d.title = c.title;
      const st = d.createElement('style');
      st.textContent = 'body{font:14px/1.55 Georgia,serif;max-width:760px;margin:30px auto;padding:0 20px;color:#111}h1{font-size:22px}h2{font-size:14px;font-family:system-ui;text-transform:uppercase;letter-spacing:.05em;color:#555;margin:22px 0 6px}pre{white-space:pre-wrap;font:inherit;margin:0}';
      d.head.append(st);
      const h1 = d.createElement('h1'); h1.textContent = c.title; d.body.append(h1);
      for (const m of c.messages) {
        const h2 = d.createElement('h2'); h2.textContent = roleName(m.role);
        const pre = d.createElement('pre'); pre.textContent = m.text;
        d.body.append(h2, pre);
      }
      setTimeout(() => w.print(), 300);
    }
    if (kind !== 'print') toast(`Exported ${c.messages.length} messages${c.source === 'page' ? ' (from the page)' : ''}.`);
  }
  async function forkAt(domIndex) {
    const c = await getTranscript();
    const domCount = turnEls().length;
    let msgs = c.messages;
    if (domIndex != null) msgs = (c.source === 'api' && c.messages.length === domCount) ? c.messages.slice(0, domIndex + 1) : domTurns().slice(0, domIndex + 1).map(({ role, text }) => ({ role, text }));
    if (!msgs.length) { toast('Nothing to fork yet.'); return; }
    const text = `I'm continuing from an earlier conversation titled "${c.title}". Here is the transcript up to this point:\n\n<transcript>\n${transcriptBlock(msgs)}\n</transcript>\n\nTake this as our shared context. Briefly confirm where we left off, then wait for my next message.`;
    send({ type: 'openInsert', text });
    toast('Opening a new chat with the context. Review it, then press send.');
  }
  async function handoffBrief() {
    const c = await getTranscript();
    if (!c.messages.length) return null;
    const firstUser = c.messages.find(m => m.role === 'user');
    return `# Handoff brief: ${c.title}\n\nI was working on this with another AI assistant and need to continue here.\n\n## Original goal\n${(firstUser?.text || '').slice(0, 2000)}\n\n## Conversation so far\n${transcriptBlock(c.messages, 60000)}\n\n## What I need from you\nRead the above, summarize in 3 bullets where we are (decisions made, open questions, next step), then continue from the last message.`;
  }
  async function viewChat() {
    const id = chatId();
    if (!id) return [h('div', { class: 'empty' }, 'Open a chat to use the chat tools: map, fork, handoff, export, notes and pins.')];
    const turns = domTurns();
    const totalTok = turns.reduce((a, t) => a + estTokens(t.text), 0);
    const out = [];
    out.push(h('div', { class: 'card' },
      h('div', { style: 'font-weight:700' }, chatTitle()),
      h('div', { class: 'mut' }, `${turns.length} messages on screen · ~${fmtNum(totalTok)} tokens of conversation`),
      h('div', { class: 'h2' }, 'Export'),
      h('div', { class: 'row' }, btn('Markdown', () => exportChat('md'), 's'), btn('Text', () => exportChat('txt'), 's'), btn('JSON', () => exportChat('json'), 's'), btn('Print / PDF', () => exportChat('print'), 's')),
      h('div', { class: 'h2' }, 'Continue elsewhere'),
      h('div', { class: 'row' },
        btn('Fork whole chat', () => forkAt(null), 's'),
        btn('Handoff: new Claude chat', async () => { const b = await handoffBrief(); if (b) send({ type: 'openInsert', text: b }); }, 's'),
        btn('Copy handoff brief', async () => { const b = await handoffBrief(); if (b) copy(b); }, 's'),
        btn('ChatGPT', async () => { const b = await handoffBrief(); if (b) { await copy(b); window.open('https://chatgpt.com/', '_blank'); toast('Brief copied. Paste it into ChatGPT.'); } }, 's'),
        btn('Gemini', async () => { const b = await handoffBrief(); if (b) { await copy(b); window.open('https://gemini.google.com/app', '_blank'); toast('Brief copied. Paste it into Gemini.'); } }, 's'),
        btn('Ask Claude for a summary', () => insertText('Write a handoff brief of this conversation so far: the goal, key decisions and facts, what was produced, open questions, and the next step. Keep it under 300 words so I can paste it into a new chat.'), 's')),
      h('div', { class: 'row', style: 'margin-top:8px' }, btn('Save as reference chat', async () => {
        const refs = await store.get('refs', []);
        if (!refs.some(r => r.chat === id)) { refs.unshift({ id: uid(), chat: id, title: chatTitle(), url: location.href, t: Date.now() }); await store.set('refs', refs); }
        toast('Saved. Insert it as context from the Saved tab in any chat.');
      }, 's'))
    ));
    const notes = await store.get('notes', {});
    let noteTimer;
    out.push(h('div', { class: 'h2' }, 'Notes for this chat'),
      h('textarea', { placeholder: 'Private notes, saved automatically.', value: notes[id]?.text || '', oninput: e => {
        clearTimeout(noteTimer); const v = e.target.value;
        noteTimer = setTimeout(async () => { const n = await store.get('notes', {}); if (v.trim()) n[id] = { text: v, title: chatTitle(), url: location.href, t: Date.now() }; else delete n[id]; await store.set('notes', n); }, 400);
      } }));
    const pins = (await store.get('pins', [])).filter(p => p.chat === id);
    out.push(h('div', { class: 'h2' }, 'Conversation map'));
    if (!turns.length) out.push(h('div', { class: 'empty' }, 'No messages on screen yet.'));
    turns.forEach((t, i) => {
      const pinned = pins.find(p => p.idx === i);
      out.push(h('div', { class: 'turn' },
        h('span', { class: 'n' }, i + 1),
        h('div', { class: 'txt', title: 'Jump to this message', onclick: () => turnEls()[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
          h('div', { class: 'who' }, roleName(t.role), h('span', { class: 'mut', style: 'font-weight:400' }, ` · ~${fmtNum(estTokens(t.text))} tok`), pinned ? ' 📌' : ''),
          h('div', { class: 'clip' }, t.text.slice(0, 300))),
        h('div', { style: 'display:flex;flex-direction:column;gap:3px' },
          btn(pinned ? 'Unpin' : 'Pin', async () => {
            const all = await store.get('pins', []);
            if (pinned) await store.set('pins', all.filter(p => p.id !== pinned.id));
            else { all.unshift({ id: uid(), chat: id, idx: i, role: t.role, text: t.text.slice(0, 600), title: chatTitle(), url: location.href, note: '', t: Date.now() }); await store.set('pins', all); }
            render();
          }, 's'),
          btn('Fork', () => forkAt(i), 's'))));
    });
    return out;
  }

  // ----- Saved view -----
  async function viewSaved() {
    const [pins, caps, refs, notes] = await Promise.all([store.get('pins', []), store.get('captures', []), store.get('refs', []), store.get('notes', {})]);
    const out = [];
    const go = (item) => {
      if (item.chat && item.chat === chatId() && item.idx != null) turnEls()[item.idx]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else if (item.url) location.href = item.url;
    };
    out.push(h('div', { class: 'h2', style: 'margin-top:0' }, `Pinned messages (${pins.length})`));
    if (!pins.length) out.push(h('div', { class: 'mut' }, 'Pin messages from the conversation map in "This chat".'));
    for (const p of pins) {
      out.push(h('div', { class: 'item' },
        h('div', { class: 'row mut' }, roleName(p.role), '·', (p.title || '').slice(0, 40), '·', ago(p.t)),
        h('div', { class: 'clip' }, p.text),
        h('input', { type: 'text', placeholder: 'Add a note', value: p.note || '', onchange: async e => { const all = await store.get('pins', []); const x = all.find(y => y.id === p.id); if (x) { x.note = e.target.value; await store.set('pins', all); } } }),
        h('div', { class: 'row', style: 'margin-top:5px' }, btn('Go to', () => go(p), 's'), btn('Copy', () => copy(p.text), 's'), h('span', { class: 'sp' }),
          btn('Remove', async () => { await store.set('pins', pins.filter(x => x.id !== p.id)); render(); }, 's danger'))));
    }
    out.push(h('div', { class: 'h2' }, `Highlights (${caps.length})`));
    if (!caps.length) out.push(h('div', { class: 'mut' }, 'Select text in a chat and click "Save highlight", or right-click any selection on the web.'));
    for (const c of caps) {
      out.push(h('div', { class: 'item' },
        h('div', { class: 'row mut' }, (c.title || '').slice(0, 40), '·', ago(c.t)),
        h('div', { class: 'clip' }, c.text),
        h('div', { class: 'row' }, btn('Insert', () => insertText(c.text), 's'), btn('Copy', () => copy(c.text), 's'), c.url && btn('Source', () => go(c), 's'), h('span', { class: 'sp' }),
          btn('Remove', async () => { await store.set('captures', caps.filter(x => x.id !== c.id)); render(); }, 's danger'))));
    }
    out.push(h('div', { class: 'h2' }, `Reference chats (${refs.length})`));
    if (!refs.length) out.push(h('div', { class: 'mut' }, 'Save a chat as a reference in "This chat", then insert its content as context in any other chat.'));
    for (const r of refs) {
      out.push(h('div', { class: 'item' }, h('div', { class: 't' }, r.title),
        h('div', { class: 'row', style: 'margin-top:5px' },
          btn('Insert as context', async () => {
            try {
              const c = await fetchConversation(r.chat);
              await insertText(`Use this earlier chat ("${c.title}") as reference:\n\n<reference>\n${transcriptBlock(c.messages, 60000)}\n</reference>\n\n`);
            } catch (e) { toast('Could not load that chat: ' + e.message); }
          }, 'p s'),
          btn('Open', () => { location.href = r.url; }, 's'), h('span', { class: 'sp' }),
          btn('Remove', async () => { await store.set('refs', refs.filter(x => x.id !== r.id)); render(); }, 's danger'))));
    }
    const noteList = Object.entries(notes).sort((a, b) => b[1].t - a[1].t);
    out.push(h('div', { class: 'h2' }, `Chat notes (${noteList.length})`));
    for (const [cid, n] of noteList) {
      out.push(h('div', { class: 'item' }, h('div', { class: 'row' }, h('a', { href: n.url }, n.title || cid), h('span', { class: 'sp' }), h('span', { class: 'mut' }, ago(n.t))), h('div', { class: 'clip' }, n.text)));
    }
    return out;
  }

  // ----- Settings view -----
  async function viewSettings() {
    const set = async (k, v) => { settings[k] = v; await store.set('settings', settings); renderLauncher(); updatePill(); };
    const ck = (k, label, sub) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: settings[k], onchange: e => set(k, e.target.checked) }), h('div', {}, label, sub && h('div', { class: 'mut' }, sub)));
    return [
      ck('launcher', 'Show the usage ring button', 'Bottom-right corner of claude.ai. The panel also opens with Alt+Shift+K.'),
      ck('tokenCounter', 'Show word and token count while typing'),
      ck('notify', 'Desktop notifications', 'Near-limit alerts, and a ping when a limit you hit has reset.'),
      h('label', { class: 'ck' }, h('div', { style: 'flex:1' }, 'Alert when a limit reaches'), h('input', { type: 'number', min: 50, max: 100, value: settings.alertAt, style: 'width:70px', onchange: e => set('alertAt', Math.min(100, Math.max(50, +e.target.value || 90))) }), '%'),
      ck('secretGuard', 'Warn before sending secrets', 'Checks your message on this device for API keys, passwords and private keys.'),
      ck('queue', 'Message queue', 'While Claude is replying, press Alt+Enter (Option+Enter on Mac) to queue your next message. Up to 5.'),
      ck('highlightBubble', 'Show "Save highlight" when selecting text'),
      h('label', { class: 'ck' }, h('div', { style: 'flex:1' }, 'Keep prompt history for'), h('input', { type: 'number', min: 1, max: 3650, value: settings.historyDays, style: 'width:80px', onchange: e => set('historyDays', Math.max(1, +e.target.value || 30)) }), 'days'),
      h('div', { class: 'h2' }, 'Your data'),
      h('div', { class: 'mut' }, 'Everything Margin saves stays in this browser. Nothing is sent anywhere except claude.ai itself.'),
      h('div', { class: 'row', style: 'margin-top:8px' },
        btn('Back up (JSON)', async () => { const all = await chrome.storage.local.get(null); download(`margin-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(all, null, 2), 'application/json'); }, 's'),
        btn('Restore…', () => {
          const inp = h('input', { type: 'file', accept: '.json,application/json' });
          inp.onchange = async () => {
            try { const data = JSON.parse(await inp.files[0].text()); delete data.pendingInsert; await chrome.storage.local.set(data); await loadSettings(); toast('Backup restored.'); render(); }
            catch (e) { toast('That file is not a Margin backup.'); }
          };
          inp.click();
        }, 's'),
        btn('Erase all', () => modal('Erase all Margin data?', [h('div', {}, 'Prompts, history, pins, notes, highlights and settings in this browser will be deleted.')], [['Cancel'], ['Erase', async () => { await chrome.storage.local.clear(); await loadSettings(); render(); toast('All Margin data erased.'); }, 'p']]), 's danger')),
      h('div', { class: 'mut', style: 'margin-top:18px' }, 'Margin is an independent tool and is not affiliated with Anthropic. Shortcuts: Alt+Shift+K opens this panel; Alt+Enter queues a message while Claude replies.')
    ];
  }

  // ---------- wiring ----------
  async function loadSettings() { settings = { ...DEFAULT_SETTINGS, ...(await store.get('settings', {})) }; }

  async function consumePendingInsert() {
    const p = await store.get('pendingInsert', null);
    if (!p || Date.now() - p.t > 120000) return;
    const hashMatch = location.hash === '#mk=' + p.id;
    if (!hashMatch && !(location.pathname.startsWith('/new') && document.visibilityState === 'visible' && Date.now() - p.t < 60000)) return;
    if (!(await waitFor(composer, 20000))) return; // page not ready (e.g. a check page): leave it for the reload
    const again = await store.get('pendingInsert', null);
    if (!again || again.id !== p.id) return; // another tab took it
    await store.set('pendingInsert', null);
    if (hashMatch) history.replaceState(null, '', location.pathname + location.search);
    await insertText(p.text);
    toast('Context added to the message box. Review it, then send.');
  }

  let lastUrl = location.href;
  let mutTimer;
  const mo = new MutationObserver(() => {
    clearTimeout(mutTimer);
    mutTimer = setTimeout(() => {
      if (!alive()) { mo.disconnect(); return; }
      updatePill();
      if (panelOpen && tab === 'chat' && !panel.contains(root.activeElement)) {
        const n = turnEls().length;
        if (n !== render.lastTurns) { render.lastTurns = n; render(); }
      }
    }, 800);
  });

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === 'togglePanel') togglePanel();
    else if (msg.type === 'openPanel') { tab = msg.tab || tab; togglePanel(true); }
    else if (msg.type === 'refreshUsage') refreshUsage().then(u => reply(u));
    else if (msg.type === 'getTurns') {
      reply({ chat: chatId(), title: chatTitle(), url: location.href, streaming: isStreaming(),
        turns: domTurns().map(({ role, text }) => ({ role, text: text.slice(0, 1500) })) });
    } else if (msg.type === 'scrollTo') {
      const el = turnEls()[msg.idx];
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.style.transition = 'background .4s'; const bg = el.style.background; el.style.background = 'rgba(45,212,191,.18)'; setTimeout(() => { el.style.background = bg; }, 1500); }
      reply({ ok: !!el });
    } else if (msg.type === 'insert') {
      insertText(msg.text).then(ok => reply({ ok }));
      return true;
    } else if (msg.type === 'getTranscript') {
      getTranscript().then(c => reply(c));
      return true;
    }
    return msg.type === 'refreshUsage';
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !panelOpen) return;
    const keys = { prompts: 'prompts', history: 'history', pins: 'saved', captures: 'saved', refs: 'saved' };
    if (Object.keys(changes).some(k => keys[k] === tab) && !panel.contains(root.activeElement)) render();
  });

  (async () => {
    await loadSettings();
    syncTheme();
    renderLauncher();
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    refreshUsage();
    consumePendingInsert();
    setInterval(() => {
      if (!alive()) return;
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        consumePendingInsert();
        if (panelOpen && tab === 'chat') render();
      }
      syncTheme();
    }, 1000);
    setInterval(() => { if (alive() && document.visibilityState === 'visible') refreshUsage(); }, 120000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - usage.at > 60000) refreshUsage(); });
  })();
})();
