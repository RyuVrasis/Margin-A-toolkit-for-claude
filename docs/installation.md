# Installation

Margin is loaded as an unpacked extension. It works in Chrome and in Chromium browsers that support the side panel API (Edge, Brave, Arc).

## Install
1. Get the code: **Code → Download ZIP** on GitHub and unzip it, or run `git clone <repo-url>`.
2. Go to `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the `extension` folder (the one that contains `manifest.json`).
5. Open or reload https://claude.ai. The usage ring appears at the bottom right.
6. Optional: pin Margin from the puzzle-piece menu in the toolbar.

Don't move or delete the folder afterwards. Chrome reads the extension from it each time it starts.

## Update
1. Download the new version, or `git pull`.
2. Replace the old `extension` folder with the new one (same location).
3. In `chrome://extensions`, click the reload arrow on Margin's card.
4. Reload your claude.ai tabs.

Your saved data lives in the browser, not the folder, so it is kept across updates. Use **Settings → Back up (JSON)** first if you want to be safe.

## Shortcuts
| Default | Action |
| --- | --- |
| Alt+Shift+M | Open the side panel |
| Alt+Shift+K | Toggle the in-page panel on claude.ai |
| Alt+Enter | Queue a message while Claude replies |

If a shortcut doesn't fire, another extension may already use it. Set your own at `chrome://extensions/shortcuts`.

## Uninstall
Click **Remove** on Margin's card in `chrome://extensions`. This also deletes everything Margin stored. Back up first if you want to keep it.
