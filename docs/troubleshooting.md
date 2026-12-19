# Troubleshooting

**The usage ring doesn't appear on claude.ai.**
Reload the claude.ai tab. If you just installed or updated Margin, tabs opened before that don't have it yet. Also check that **Show the usage ring button** is on in Settings.

**"Manifest file is missing or unreadable" when loading.**
You picked the wrong folder. Choose the `extension` folder, the one that directly contains `manifest.json`.

**Usage shows nothing or "not available".**
Some plans don't expose usage percentages. Otherwise, claude.ai may have changed its internal usage endpoint; open an issue.

**Alt+Shift+M or Alt+Shift+K does nothing.**
Another extension or the OS may own that shortcut. Set a new one at `chrome://extensions/shortcuts`.

**"Go to" or "Claude chat" in the side panel is empty.**
The side panel needs an open claude.ai tab with a chat. Open one, then reload it if Margin was just updated.

**The map, queue or insert stopped working after a claude.ai update.**
Margin reads the page's structure, which claude.ai can change. Open an issue with your browser version and what broke.

**"Extension context invalidated" in the console.**
Margin was reloaded while the tab was open. Reload the tab.

**I want to move my data to another computer.**
Settings → **Back up (JSON)** on the old one, then **Restore** on the new one.
