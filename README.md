# dsh-capability-panel

DSH Settings 只读「能力总览」分栏插件（适配 `DSH NEXT 2.0.32-next` / `@deepseek-ai/dsh* 0.4.0-rc.2`，兼容 `0.2.x` 旧版运行时）。

## 功能范围（纯只读、克制聚焦）

在 DSH **设置 → 能力总览** 展示当前环境部署的三个核心能力区块（不包含插件管理页，也不包含模型/子代理路由配置）：

1. **Skills**：合并 `ctx.skills.snapshot({ cwd })` 与本地项目/用户技能目录（`.dsh/skills`、`.agents/skills`、`~/.dsh/skills`、`~/.agents/skills`），按 `项目级 / 用户级 / 内置` 分组展示、标出同名覆盖关系（`shadowed`），支持点击展开只读预览 `SKILL.md` 正文。
2. **MCP 服务**：合并 `ctx.mcpManager?.list()`、`cordis.patch.yml` 中的 `@deepseek-ai/dsh-mcp-client` 条目、`dsh-workspace-mcp` 节点（`config.servers[]`，标注 `scope: "workspace"` 与适用 `workspaces`）、当前工作区可选的 `.dsh/mcp.json`，以及 `ctx.tools` 的实时工具清单（`dsh-tools 0.4.x` 优先读取 `getAll()` / `visible()`，旧版回退 `definitions()` / `view()`），脱敏展示传输方式、超时、工作区、命令摘要与 `env`/`headers` 键名（绝不暴露密钥值）。
3. **指令与记忆**：只读展示 `~/.dsh/AGENTS.md` 与当前工作区 `AGENTS.md` 状态及正文预览，以及 `~/.dsh/memory-vault` 全局与各项目记忆条数统计；同时根据 profile `package.json`（依赖或 `dsh.profile.bundles`）与 `ctx.tools` 中的 `memory_search` 工具输出 `memoryPluginActive` / `memoryPlugin` 状态，避免把残留的 vault 目录误判为插件已挂载。
4. **Antigravity 桥接体检**：当检测到已安装 `dsh-agy-link` 时，只读检查 `~/.dsh/agy-link/runtime-overrides.json` 中的 `mcpBridge` 与 `forwardSystemPrompt` 状态；任一未开启时在顶部展示醒目告警横幅，防止 Antigravity 会话与 DSH 宿主能力静默断链。

## 安全边界

- **HTTP 端点**（注册于 `ctx.webServer` 前缀 `/plugins/capability-panel`）：
  - `GET /plugins/capability-panel/snapshot?cwd=...`
  - `GET /plugins/capability-panel/skill/:name?cwd=...`
  - `GET /plugins/capability-panel/instruction?scope=global|project&cwd=...`
- 仅放行 `loopback`（`127.0.0.1` / `localhost` / `[::1]`）、`dsh-app://app` 或同源无 `Origin` 的 `GET` / `HEAD` 请求；非本机 `Origin` 与 `Sec-Fetch-Site: cross-site` 一律返回 `403`，所有响应带 `Cache-Control: no-store`。
- `/skill/:name` 仅返回已登记快照内的技能，`/instruction` 严格限死读写 `global` / `project` 下的 `AGENTS.md`，拦截路径穿越、`..`、`.env` 及非法符号链接。

## 本地挂载与回滚（Desktop Profile）

通过 `link:` 挂载到 `C:\Users\a\.dsh\profiles\desktop\`，零侵入 DSH 安装目录：

1. 在 `package.json` 的 `dependencies` 添加 `"dsh-capability-panel": "link:C:/DSH_workplace/dsh-capability-panel"`，并在 `dsh.profile.bundles` 添加 `"dsh-capability-panel"`；
2. 在 `node_modules\dsh-capability-panel` 建立指向本仓库的目录联接；
3. 重启 DSH NEXT。

**一键回滚**：从桌面 profile `package.json` 的 `dependencies` 与 `dsh.profile.bundles` 中移除 `"dsh-capability-panel"` 并删除对应的 `node_modules\dsh-capability-panel` 联接即可。

## 开发与测试

```bash
node --test test/*.test.mjs
```
