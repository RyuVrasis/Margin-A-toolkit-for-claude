# Architecture

Margin is a Manifest V3 extension with no build step and no dependencies.

```
             ┌──────────────────────────┐
             │  background.js (worker)  │  context menus, alarms,
             │                          │  notifications, shortcuts
             └──────▲───────────▲───────┘
      runtime msgs  │           │  chrome.storage.local
┌───────────────────┴──┐   ┌────┴──────────────────┐
│ content.js           │   │ sidepanel.js / popup.js│
│ (on claude.ai tabs)  │◄──┤ tabs.sendMessage:      │
│ in-page panel, usage │   │ getTurns, scrollTo,    │
│ polling, map, queue  │   │ insert                 │
└──────────┬───────────┘   └────────────────────────┘
           │ same-origin fetch, your session
           ▼
      claude.ai /api/...
```

## Files
| File | Role |
| --- | --- |
| `manifest.json` | Permissions, content script on `https://claude.ai/*`, side panel, commands. |
| `background.js` | Seeds starter prompts on install, builds context menus, schedules reset alarms, shows notifications, handles the Alt+Shift+M / Alt+Shift+K commands. |
| `content.js` | Everything on the claude.ai page: the in-page panel and its tabs, usage polling, history capture, conversation map, forks, exports, composer helpers. Answers messages from the side panel. |
| `sidepanel.html/js` | The side panel UI: Pins, Claude chat, Prompts, Usage. |
| `popup.html/js` | The toolbar popup: latest usage and a button to open the side panel. |

## Data from claude.ai
`content.js` calls these from the claude.ai origin with `credentials: 'include'`, which means they run as you, exactly as the website does:

| Endpoint | Used for |
| --- | --- |
| `GET /api/organizations` | Find your organization id. |
| `GET /api/organizations/{org}/usage` | `five_hour`, `seven_day` and per-model limits, each with `utilization` and `resets_at`. |
| `GET /api/organizations/{org}/chat_conversations/{id}?tree=True&rendering_mode=messages` | Messages of the current chat for the map, exports, forks and handoff. |

These are internal and undocumented. Code that depends on them should fail gracefully.

## Storage (`chrome.storage.local`)
| Key | Contents |
| --- | --- |
| `settings` | User preferences. |
| `prompts` | Prompt library. |
| `history` | Sent prompts with chat links. |
| `pins`, `captures` | Pinned messages and selections pinned from other sites. |
| `notes`, `refs` | Per-chat notes and reference chats. |
| `usageLatest`, `usageSamples`, `replyCosts`, `alerted` | Usage snapshot, history for forecasts, last-reply cost, alert state. |
| `pendingInsert` | Text waiting to be inserted when a new claude.ai tab opens. |
