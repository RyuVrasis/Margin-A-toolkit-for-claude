'use strict';
// Margin background service worker: context menus, notifications, reset alarms.

const CLAUDE_NEW = 'https://claude.ai/new';
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

const DEFAULT_PROMPTS = [
  { title: 'Explain it simply', category: 'Study', body: 'Explain {{topic}} as if I am a first-year student. Start with the intuition, then the formal definition, then one worked example.' },
  { title: 'Revision notes', category: 'Study', body: 'Turn the following into concise revision notes: key definitions, formulas, and 3 likely exam questions with short answers.\n\n{{content}}' },
  { title: 'Quiz me', category: 'Study', body: 'Quiz me on {{topic}} with 5 questions, one at a time. Wait for my answer before giving feedback and the next question.' },
  { title: 'Debug my code', category: 'Code', body: 'Here is my code and the error. Find the bug, explain why it happens, and show the fixed code.\n\nCode:\n{{code}}\n\nError:\n{{error}}' },
  { title: 'Summarize', category: 'Writing', body: 'Summarize this in 5 bullet points, then list anything that is unclear or missing:\n\n{{text}}' }
];

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'mk-ask', title: 'Ask Claude about "%s"', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'mk-save-prompt', title: 'Save selection as a Margin prompt', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'mk-sidepanel', title: 'Open Margin side panel', contexts: ['page', 'action'] });
    chrome.contextMenus.create({ id: 'mk-capture', title: 'Pin selection to Margin', contexts: ['selection'] });
  });
  if (reason === 'install') {
    const { prompts } = await chrome.storage.local.get('prompts');
    if (!prompts || !prompts.length) {
      await chrome.storage.local.set({
        prompts: DEFAULT_PROMPTS.map(p => ({ ...p, id: uid(), t: Date.now(), uses: 0 }))
      });
    }
  }
});

async function openWithInsert(text) {
  const id = uid();
  await chrome.storage.local.set({ pendingInsert: { id, text, t: Date.now() } });
  await chrome.tabs.create({ url: `${CLAUDE_NEW}#mk=${id}` });
}

async function pushTo(key, item, max = 2000) {
  const r = await chrome.storage.local.get(key);
  const list = r[key] || [];
  list.unshift(item);
  await chrome.storage.local.set({ [key]: list.slice(0, max) });
}

function notify(title, message) {
  chrome.notifications.create('mk-' + uid(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message,
    priority: 1
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'mk-sidepanel') { if (tab) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {}); return; }
  const sel = (info.selectionText || '').trim();
  if (!sel) return;
  if (info.menuItemId === 'mk-ask') {
    const src = tab && tab.url && !tab.url.startsWith('https://claude.ai') ? `\n\n(From: ${tab.title || ''} ${tab.url})` : '';
    await openWithInsert(`"${sel}"${src}\n\n`);
  } else if (info.menuItemId === 'mk-save-prompt') {
    await pushTo('prompts', { id: uid(), title: sel.slice(0, 50), body: sel, category: 'Saved', t: Date.now(), uses: 0 });
    notify('Prompt saved', 'Find it in the Prompts tab of the Margin panel.');
  } else if (info.menuItemId === 'mk-capture') {
    await pushTo('captures', { id: uid(), text: sel, url: tab ? tab.url : '', title: tab ? tab.title : '', t: Date.now() });
    notify('Pinned', 'Find it under Pins in the Margin side panel (Alt+Shift+M).');
  }
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === 'notify') {
      notify(msg.title, msg.message);
    } else if (msg.type === 'scheduleReset') {
      const name = `reset|${msg.label}|${msg.when}`;
      const existing = await chrome.alarms.get(name);
      if (!existing && msg.when > Date.now()) chrome.alarms.create(name, { when: msg.when + 30000 });
    } else if (msg.type === 'openInsert') {
      await openWithInsert(msg.text);
    }
    reply({ ok: true });
  })();
  return true;
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name.startsWith('reset|')) {
    const label = alarm.name.split('|')[1] || 'Your limit';
    notify('Claude is available again', `${label} has reset. You can start chatting again.`);
  }
});

chrome.notifications.onClicked.addListener(() => {
  chrome.tabs.create({ url: CLAUDE_NEW });
});

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd === 'open-side-panel') {
    if (tab) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    return;
  }
  if (cmd !== 'toggle-panel') return;
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.url && tab.url.startsWith('https://claude.ai')) {
    chrome.tabs.sendMessage(tab.id, { type: 'togglePanel' }).catch(() => {});
  }
});
