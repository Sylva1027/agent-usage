[Agent Usage](../README.md) · [简体中文](upgrade.zh-CN.md)

# Upgrade and protect your history

## Pick the right instructions

The **v2.0 download** is the original [2.0-lite.zip](https://github.com/Sylva1027/agent-usage/releases/download/v2/2.0-lite.zip). Its SHA-256 is `c8c728f72132ab3ce845909e3f966c5c375975f4e1c83fda52bc6472e67d8ca5`. Run it with Node.js 26.13.0 or later in the 26.x series. Extract the ZIP before running `node src/cli.js dashboard`.

That version uses `~/.codex-usage/agent/active.sqlite`, shares the old service registry, and can initialize from the last 92 days of the original shared index. For that initial transfer keep any registered external history and its manifests available. Stop the other old dashboard first. The separate paths below apply to the **development branch**.

## Move an existing profile

1. Run `node src/cli.js stop` from the old installation. Include your original `--state-file` if you set one. Stop any other writers to the old database. Keep the installation, launch options and an offline backup of `~/.codex-usage/agent/`, including SQLite sidecars and configuration.
2. Start the development build from a different folder with the same `--home-dir` if you used one. Leave room for a complete second copy. The first launch checks a staged copy of the old active database and any committed WAL records, `imports.json` and `codex-quota.json`. It activates `~/.agent-usage/` only after verification. A new installation can confirm raw log directories independently. It never automatically reads another dashboard's index or permissions.
3. Confirm the sources and compare the totals for the same dates. Agent Usage keeps 92 local days including today. Older records expire, even if you previously imported them. Project logs remain at `<project>/.codex-usage/usage.jsonl`.
4. A complete new index takes precedence on restart. An invalid source, missing space or conflicting partial destination can stop migration. Keep both folders. Fix the cause and retry. If you need to move a partial destination aside, stop all writers and preserve it under a different name first.

The development service uses `~/.agent-usage/services.json`. It tries port 3766 then 3768, 3770, 3772, 3774 and 3776 for the dashboard. Use `--port` to pin a port. Repeat `--home-dir` and any `--state-file` when stopping. The default registry can also be set with `AGENT_USAGE_STATE_FILE`. The older `CODEX_USAGE_STATE_FILE` remains a fallback.

## Backup, transfer and rollback

Use a new output name each time. Run these commands in the installation folder. Keep the database, its adjacent manifest and any declared sidecars together.

```sh
node src/cli.js history backup ./saved.sqlite
node src/cli.js history verify ./saved.sqlite
node src/cli.js history restore ./saved.sqlite ./recovered.sqlite
```

A native backup retains the rolling profile identity. Keep a separate copy of configuration files. For transfer or to read an existing compatible bundle, use separate directories.

```sh
node src/cli.js history export ./exported
node src/cli.js history verify ./exported
node src/cli.js history import ./exported ./imported
```

To view the verified import separately, run the following from the installation folder and open `http://127.0.0.1:3790`. Use a free port and stop with `Ctrl+C`. This does not merge the import into the active index.

```sh
node --input-type=module -e "import { createHistoryArchiveImportServer as open } from './src/server.js'; (await open('./imported')).listen(3790,'127.0.0.1')"
```

To roll back, preserve any new records with a verified backup or export, stop the development service and copy its entire profile to a safe location. Restart v2.0 from the original installation with its original data. Changes made after the split do not automatically flow back.
