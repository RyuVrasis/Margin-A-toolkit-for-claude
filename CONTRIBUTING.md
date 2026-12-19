# Contributing

Thanks for helping improve Margin.

## Setup
1. Clone the repo and load the `extension/` folder with **Load unpacked** in `chrome://extensions` (Developer mode on).
2. Edit files in `extension/`. There's no build step or dependencies.
3. After a change, click the reload arrow on Margin's card, then reload your claude.ai tab.

## Debugging
- **Service worker:** click "service worker" on Margin's card in `chrome://extensions`.
- **Content script:** open DevTools on a claude.ai tab; Margin's logs appear in the console.
- **Side panel / popup:** right-click inside it and choose **Inspect**.

## Guidelines
- Keep everything local. Don't add remote servers, analytics or new host permissions without discussing it in an issue first.
- Only read claude.ai's endpoints; never write to them on the user's behalf without a clear user action.
- claude.ai's page structure changes. Prefer resilient selectors and fail quietly when something isn't found.
- Bump `version` in `extension/manifest.json` and add a line to `CHANGELOG.md` for user-facing changes.

## Reporting bugs
Include your browser and version, your Claude plan if it's about usage, what you expected, and what happened. Please don't paste chat content or backup files that contain private data.
