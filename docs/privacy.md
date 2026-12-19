# Privacy

Margin is built to keep your data on your machine.

## What Margin stores
Prompts, prompt history, pins, highlights, notes, reference chats, settings and recent usage numbers. All of it is kept in `chrome.storage.local` in your browser profile. Nothing is synced or uploaded.

## What Margin sends, and where
- Margin has **no server** and **no analytics**.
- The only network requests it makes are to **claude.ai**, from your claude.ai tab, using your existing login. It uses claude.ai's **internal, undocumented endpoints** (the same ones the website uses) to read your usage limits and the messages in the chat you have open. See [architecture.md](architecture.md#data-from-claudeai) for the list.
- When you choose "Improve my draft", "Fork" or "Ask Claude about…", Margin opens a new claude.ai chat and puts text in the message box. You decide whether to send it.

## Permissions
| Permission | Why |
| --- | --- |
| `https://claude.ai/*` | Run on claude.ai and read your usage and chat data there. |
| `storage`, `unlimitedStorage` | Save your data locally; history can grow large. |
| `sidePanel` | The side panel. |
| `contextMenus` | Right-click actions. |
| `notifications`, `alarms` | Usage alerts and reset notifications. |

## Your control
- **Settings → Back up (JSON)** downloads everything Margin has stored.
- **Settings → Erase all** deletes it.
- Removing the extension deletes it too.

## Not affiliated with Anthropic
Margin is an independent project. It is not made, endorsed or supported by Anthropic. Because it relies on claude.ai's internal endpoints, use it at your own discretion and check that it fits Anthropic's terms for your account.
