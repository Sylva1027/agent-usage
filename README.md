<p align="right"><strong>English</strong> · <a href="docs/README.zh-CN.md">简体中文</a></p>

# Agent Usage

A local token dashboard for Codex, Claude Code and seven other coding tools. Keep **92 local days**, refresh on demand and trace a spike from a week down to a model or repository.

![The Agent Usage dark dashboard](docs/images/header.webp)

[**Download Agent Usage v2.0**](https://github.com/Sylva1027/agent-usage/releases/download/v2/2.0-lite.zip) · [Release notes](https://github.com/Sylva1027/agent-usage/releases/tag/v2) · [Upgrade and backup](docs/upgrade.md)

**The download is the original v2.0 ZIP.** This repository's main branch contains the next development build. It separates local profiles, ports and service controls. The published ZIP still uses the original paths and startup behavior.

## Start in three steps

1. Install [Node.js 26](https://nodejs.org/dist/latest-v26.x/) at version 26.13.0 or newer in the 26.x series. Extract the release ZIP to a permanent folder. The ZIP includes its runtime files.
2. From that folder, run `node src/cli.js dashboard`. If another copy is already running, [stop it and back up the profile](docs/upgrade.md) before upgrading.
3. Open **Data Sources**, confirm the directories to include and click **Import**. Click **Refresh** when you want new records. Stop the service with `node src/cli.js stop` from the same installation.

The dashboard reads local records from Codex, Claude Code, OpenCode, ZCode, DSH, WorkBuddy, Hermes, Oh My Pi and Antigravity. Counts depend on what your tools recorded. With Codex quota recovery enabled, the local Codex client may contact its provider.

## What changed on Wednesday?

In the example below, Wednesday accounts for **14.76M** of the week's **42.36M** tokens. Open a week under **All** and hover over a bar. One model, `gpt-5.4`, used **10.33M** tokens that day.

[![Daily usage split by model](docs/images/chart-en.webp)](docs/images/chart-en.webp)

<details>
<summary>Explore the full 92-day view</summary>

Select a model to trace it, or press `Esc` to clear the selection. Search and sort the model and repository lists to find the projects behind a spike.

[![Weekly totals with model and repository comparisons](docs/images/weeks-en.webp)](docs/images/weeks-en.webp)

</details>

## Data and updates

| | Released v2.0 | Development branch |
|---|---|---|
| Profile | `~/.codex-usage/agent/` | `~/.agent-usage/` |
| Dashboard default | `3765` | `3766` |
| First use | Can seed recent history and settings from the original shared index | Migrates only an existing Agent Usage profile. A fresh install starts from confirmed sources. |

The 92-day window includes today. Back up records you want to keep before they expire. See [upgrade, recovery and history exchange](docs/upgrade.md) and [building and testing](docs/development.md).

[Waifu Usage](https://github.com/Sylva1027/waifu-usage) uses the same underlying technology and adds full history, automatic refresh, cost estimates, achievements and desktop companions. Both projects are maintained independently.

[MIT license](LICENSE) · [Credits and project history](CREDITS.md)
