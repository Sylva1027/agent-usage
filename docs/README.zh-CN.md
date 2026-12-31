<p align="right"><a href="../README.md">English</a> · <strong>简体中文</strong></p>

# Agent Usage

在本地查看 Codex、Claude Code 等九种编程工具的 Token 用量。深色界面，手动刷新，保留**含今天在内的最近 92 个本地自然日**。可以按周查看，也可以追到某一天、某个模型或仓库。

![Agent Usage 深色首页](images/header.webp)

[**下载 Agent Usage v2.0**](https://github.com/Sylva1027/agent-usage/releases/download/v2/2.0-lite.zip) · [发布说明](https://github.com/Sylva1027/agent-usage/releases/tag/v2) · [升级与备份](upgrade.zh-CN.md)

**下载的是原版 v2.0 ZIP。** 主分支是尚未发布的开发版，已经分开数据目录、端口和服务管理。已发布的 ZIP 仍沿用原路径和首次启动规则。

## 三步开始

1. 安装 [Node.js 26](https://nodejs.org/dist/latest-v26.x/)，版本至少为 26.13.0，低于 27。把发布 ZIP 解压到固定目录，无需另装依赖。
2. 在解压目录运行 `node src/cli.js dashboard`。如果是升级，先按[升级指南](upgrade.zh-CN.md)停掉旧服务并备份。
3. 打开「数据来源」，确认目录并点「导入」。想看最新用量时点「刷新」。停止服务时，在同一目录运行 `node src/cli.js stop`。

支持 Codex、Claude Code、OpenCode、ZCode、DSH、WorkBuddy、Hermes、Oh My Pi 和 Antigravity。统计以本地日志实际记录为准。启用 Codex 额度恢复时，本机 Codex 客户端可能向服务商查询额度。

## 周三的 14.76M 是谁用的？

这一周的示例用量为 **42.36M Token**。在「全部」里点开这一周，悬停在周三的柱子上，可以看到 `gpt-5.4` 用了 **10.33M**，约占当天的七成。

[![按模型拆分周三用量](images/chart.webp)](images/chart.webp)

<details>
<summary>查看 92 天的周视图和仓库对比</summary>

点选模型名可以单独查看它的走势，按 `Esc` 恢复。模型和仓库都能搜索、排序和展开查看。

[![最近 92 天的周视图及模型、仓库对比](images/weeks.webp)](images/weeks.webp)

</details>

## 版本与数据目录

| | 已发布的 v2.0 | 主分支开发版 |
|---|---|---|
| 数据目录 | `~/.codex-usage/agent/` | `~/.agent-usage/` |
| 默认端口 | `3765` | `3766` |
| 首次启动 | 可从原共享索引承接近期历史及配置 | 只迁移已有的 Agent Usage 资料。全新安装从确认的来源开始。 |

想长期保存某段记录，请在过期前[备份或导出](upgrade.zh-CN.md)。开发者可查阅[构建与测试](development.md)。

同源的 [Waifu Usage](https://github.com/Sylva1027/waifu-usage) 支持完整历史、自动刷新、费用估算、成就和桌宠。两个项目各自维护、独立发布。

[MIT 许可](../LICENSE) · [致谢与项目来源](../CREDITS.md)
