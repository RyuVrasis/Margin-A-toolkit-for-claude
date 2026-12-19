'use strict';
const box = document.getElementById('usage');

function fmtIn(t) {
  let m = Math.round((t - Date.now()) / 60000);
  if (m <= 0) return 'now';
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  return 'in ' + [d && d + 'd', h && h + 'h', (!d && m) && m + 'm'].filter(Boolean).join(' ');
}
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

function draw(u) {
  box.replaceChildren();
  if (!u || !u.limits || !u.limits.length) {
    box.append(el('div', 'card mut', u && u.error ? u.error : 'Open claude.ai once to load your usage.'));
    return;
  }
  for (const l of u.limits) {
    const c = el('div', 'card');
    const row = el('div', 'row');
    row.append(el('span', '', l.label), el('span', 'sp'), el('span', 'pct', Math.round(l.pct) + '%'));
    const bar = el('div', 'bar'); const i = el('i');
    const p = Math.min(100, l.pct);
    i.style.width = p + '%';
    i.style.background = p >= 90 ? '#b91c1c' : p >= 70 ? '#b45309' : '#0f766e';
    bar.append(i);
    c.append(row, bar);
    if (l.resetsAt) c.append(el('div', 'mut', 'Resets ' + fmtIn(l.resetsAt)));
    box.append(c);
  }
  box.append(el('div', 'mut', 'Updated ' + new Date(u.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
}

async function activeClaudeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab && tab.url && tab.url.startsWith('https://claude.ai') ? tab : null;
}

(async () => {
  const { usageLatest } = await chrome.storage.local.get('usageLatest');
  draw(usageLatest);
  const tab = await activeClaudeTab();
  if (tab) {
    chrome.tabs.sendMessage(tab.id, { type: 'refreshUsage' }).then(u => u && draw(u)).catch(() => {});
  }
})();

document.getElementById('panel').onclick = async () => {
  const tab = await activeClaudeTab();
  if (tab) {
    chrome.tabs.sendMessage(tab.id, { type: 'openPanel' }).catch(() => {});
    window.close();
  } else {
    await chrome.tabs.create({ url: 'https://claude.ai/new' });
  }
};
document.getElementById('open').onclick = () => chrome.tabs.create({ url: 'https://claude.ai/new' });

let winId = null;
chrome.windows.getCurrent(w => { winId = w.id; });
document.getElementById('side').onclick = () => {
  // must be called straight from the click so Chrome counts it as a user action
  chrome.sidePanel.open({ windowId: winId }).then(() => window.close()).catch(() => {});
};
