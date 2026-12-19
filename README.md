<p align="center">
  <img src="extension/icons/icon128.png" width="96" alt="Margin icon">
</p>

<h1 align="center">Margin</h1>
<p align="center"><b>A toolkit for claude.ai, in a Chrome side panel.</b><br>
Usage limits, a prompt library, prompt history, pins, chat exports and notes. Everything you save stays in your browser.</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/manifest-v3-blue">
  <img alt="Version" src="https://img.shields.io/badge/version-1.1.0-green">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-lightgrey">
</p>

> **Not affiliated with Anthropic.** Margin is an independent, unofficial extension. "Claude" and "claude.ai" are trademarks of Anthropic. See [Privacy](#privacy) for how Margin talks to claude.ai.

---

## Features

| Area | What you get |
| --- | --- |
| **Usage** | Live 5-hour and weekly limits (plus per-model weekly limits where your plan has them), reset times, an alert and desktop notification at a threshold you choose (90% by default), a notification when a limit resets, a run-out forecast, a daily budget, and an estimate of replies left. |
| **Prompts** | A prompt library with categories and search, one-click insert, fill-in blanks with `{{topic}}`, "Save my draft" and "Improve my draft". |
| **History** | Every prompt you send is saved locally and searchable, with a link back to its chat. |
| **This chat** | A conversation map, pin any message, fork from any point, a handoff brief for a new chat (or for another assistant), export to Markdown, text, JSON or PDF, and private per-chat notes. |
| **Side panel** | Pins, a live list of your open Claude chat, prompts and usage, available on **any** tab. |
| **Composer helpers** | Live word and token estimate, a message queue (Alt+Enter while Claude is replying), and a secret guard that warns before you paste an API key or password. |
| **Right-click** | "Ask Claude about…", "Save selection as a Margin prompt", "Pin selection to Margin" on any website. |
| **Your data** | Back up and restore as JSON, or erase everything, from Settings. |

Full details are in [docs/features.md](docs/features.md).

## Install

Margin isn't on the Chrome Web Store, so you load it yourself. It takes about two minutes.

1. Download this repository (**Code → Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (switch at the top right).
4. Click **Load unpacked** and choose the **`extension`** folder inside this repository.
5. Open [claude.ai](https://claude.ai). A round usage button appears at the bottom right.

Pin Margin from the puzzle-piece menu so you can see your limits from any tab. It also works in Edge, Brave and Arc. Keep the folder where it is, since Chrome loads the extension from it.

Step-by-step help, updating and uninstalling: [docs/installation.md](docs/installation.md).

## Usage

| Shortcut | Action |
| --- | --- |
| **Alt+Shift+M** | Open the Margin side panel (works on any tab) |
| **Alt+Shift+K** | Open or close the in-page panel on claude.ai |
| **Alt+Enter** (Option+Enter on Mac) | Queue a message while Claude is still replying |

- **Side panel:** press Alt+Shift+M, or click the toolbar icon and choose **Open side panel**. It stays open while you switch tabs. "Go to" jumps back to a pinned message in your Claude tab, and "Send to Claude" puts it in the message box.
- **In-page panel:** click the usage ring on claude.ai, or press Alt+Shift+K, for the Usage, Prompts, History, This chat and Settings tabs.
- **Prompts with blanks:** write `Explain {{topic}} simply`, and Margin asks for `topic` before inserting.

You can change shortcuts at `chrome://extensions/shortcuts`.

## Privacy

- **No servers, no tracking.** Margin has no backend and sends no analytics. Prompts, history, pins, notes and settings are kept in `chrome.storage.local` in your browser.
- **It uses claude.ai's internal endpoints.** To read your usage and the messages in a chat, Margin makes the same requests the claude.ai website makes, from the claude.ai tab, with your own logged-in session:
  - `GET /api/organizations`
  - `GET /api/organizations/{org}/usage`
  - `GET /api/organizations/{org}/chat_conversations/{id}`

  These are undocumented, read-only, and can change without notice. If claude.ai changes them, parts of Margin may stop working until it is updated.
- **Permissions** are limited to `https://claude.ai/*` plus `storage`, `sidePanel`, `contextMenus`, `notifications` and `alarms`.

Read [docs/privacy.md](docs/privacy.md) for the full breakdown.

## Project structure

```
.
├── extension/          # Load this folder in chrome://extensions
│   ├── manifest.json   # MV3 manifest
│   ├── background.js   # Service worker: context menus, alarms, notifications, shortcuts
│   ├── content.js      # Runs on claude.ai: in-page panel, usage, map, queue, exports
│   ├── sidepanel.html/js
│   ├── popup.html/js
│   └── icons/
├── docs/               # Installation, features, architecture, privacy, troubleshooting
├── CHANGELOG.md
├── CONTRIBUTING.md
└── LICENSE
```

See [docs/architecture.md](docs/architecture.md) for how the pieces talk to each other.

## Docs

- [Installation](docs/installation.md)
- [Features](docs/features.md)
- [Architecture](docs/architecture.md)
- [Privacy](docs/privacy.md)
- [Troubleshooting](docs/troubleshooting.md)

## Contributing

Issues and pull requests are welcome. There's no build step: edit the files in `extension/`, then click the reload arrow on Margin's card in `chrome://extensions`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Margin is not affiliated with, endorsed by, or sponsored by Anthropic.
