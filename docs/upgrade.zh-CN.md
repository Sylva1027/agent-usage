[Agent Usage](README.zh-CN.md) · [English](upgrade.md)

# 升级、备份和回滚

## 先看版本

[2.0-lite.zip](https://github.com/Sylva1027/agent-usage/releases/download/v2/2.0-lite.zip) 是原版 v2.0，SHA-256 为 `c8c728f72132ab3ce845909e3f966c5c375975f4e1c83fda52bc6472e67d8ca5`。使用 Node.js 26.13.0 或更新的 26.x 版本。解压后运行 `node src/cli.js dashboard`。

v2.0 使用 `~/.codex-usage/agent/active.sqlite`，沿用旧服务登记。首次启动可能从原共享索引承接最近 92 天的记录。需要执行这次承接时，请先停掉另一个旧服务，确保外置历史和相邻清单可用。以下独立目录规则适用于**主分支开发版**。

## 从 v2.0 升级

1. 在旧安装目录执行 `node src/cli.js stop`。曾使用 `--state-file` 时带上原路径。停掉其他可能写入旧库的进程，保留旧安装目录和启动参数。离线备份整个 `~/.codex-usage/agent/`，包含配置和 SQLite 伴随文件。
2. 给完整副本预留空间，在另一个目录启动开发版。原先指定了 `--home-dir` 就沿用它。首次启动会在临时目录校验自有索引、WAL 已提交记录、`imports.json` 和 `codex-quota.json`，通过后启用 `~/.agent-usage/`。全新安装从用户确认的原始日志目录读取，不会自动继承另一个应用的历史或授权。
3. 核对来源和同一日期范围的合计。AU 保留含今天在内的 92 个本地自然日，超期记录会清理。项目日志仍从 `<项目>/.codex-usage/usage.jsonl` 读取。
4. 再次启动时已有新库优先。旧库损坏、空间不足或目标目录存在冲突时，保留两端，排除原因后重试。需要移开不完整的新目录时，先停掉所有写入并另行留存。

开发版的服务登记默认在 `~/.agent-usage/services.json`。首页依次尝试 3766、3768、3770、3772、3774、3776，也可用 `--port` 指定。停止时沿用启动时的 `--home-dir` 和 `--state-file`。服务登记可通过 `AGENT_USAGE_STATE_FILE` 设置，兼容旧的 `CODEX_USAGE_STATE_FILE`。

## 备份、转移与回滚

在安装目录运行以下命令，每次使用新的目标路径。数据库、相邻清单和声明的附属文件要一起保留。

```sh
node src/cli.js history backup ./saved.sqlite
node src/cli.js history verify ./saved.sqlite
node src/cli.js history restore ./saved.sqlite ./recovered.sqlite
```

原生备份保留滚动库标识，配置文件请另外保存。跨项目转移使用历史包。已有兼容的历史包可从校验步骤开始。

```sh
node src/cli.js history export ./exported
node src/cli.js history verify ./exported
node src/cli.js history import ./exported ./imported
```

在安装目录运行下方命令，打开 `http://127.0.0.1:3790` 独立浏览已导入的历史。端口被占用时换一个空闲端口。按 `Ctrl+C` 结束。导入内容不会合并到当前活动库。

```sh
node --input-type=module -e "import { createHistoryArchiveImportServer as open } from './src/server.js'; (await open('./imported')).listen(3790,'127.0.0.1')"
```

回滚前，先对升级后的新增记录做可验证的备份或导出，停掉开发版，另外保留完整的新数据目录。回到原安装目录，用原配置和旧数据启动 v2.0。新产生的记录不会自动回写旧库。
