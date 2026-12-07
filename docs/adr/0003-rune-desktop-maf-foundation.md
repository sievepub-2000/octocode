# ADR 0003: Rune 桌面 UI + MAF 编排底座 + 内置执行层

- 状态：Accepted（用户决策，2026-12-07）
- 取代：VSIX 作为主要交付形态

## 决策

1. **产品形态**：抛弃 VSIX 安装模式。桌面 UI 采用 rune（Rust 原生 GPU 渲染 UI 框架，anomalyco/rune）重建。后端去掉 VSIX 依赖，但保留代码生成树与 GitHub 融合等功能（借鉴 openidea），以 Rust/服务形式复用 octocode-core 既有能力。
2. **编排底座**：子代理集群编排采用 Microsoft Agent Framework（MAF），以 Python sidecar 服务落地（MAF 无 TS/Rust 实现）。sidecar 经本地 JSON-RPC/ACP 与 Rust 桌面端通信；提供图编排（DAG/并行/条件）、中间件管道、Agent Skills、OpenTelemetry。现有 TS agent-orchestration 脚手架保留至 sidecar 接管后删除。
3. **执行层**：内置默认执行模块——Windows 默认 PowerShell 7（pwsh），Linux/macOS 默认 bash。执行层归 Rust host 统一管理（进程生命周期、取消、超时、输出流），不经 VS Code 终端 API。
4. **UI 设计语言**：沿用 Claude 设计令牌（权威来源 webview-ui/src/components/subagent/tokens.ts：奶油画布 #faf9f5、赤陶 accent #cc785c、衬线标题、8/12px 圆角）与 rune 式性能模式（40ms delta 批量合并、弹簧动画替代关键帧）。

## 架构分层（目标态）

```
rune 桌面 UI（Rust, GPU 渲染, Claude 设计令牌）
  聊天主区 / 子代理面板 / 设置 / 代码生成树 / GitHub 视图
octocode-host（Rust，保留演进）
  任务会话、ACP harness 调度（harness2 默认）、执行层（pwsh7/bash）、
  代码生成树、GitHub 融合、凭据存储（DPAPI/OS keychain）
MAF sidecar（Python, agent-framework）
  子代理集群编排：图工作流、中间件、技能、OTel
model-providers 语义（ADR 0002 统一供应商接口标准）
  Rust 侧实现同一 schema：ProviderConnection/ProviderCapabilities/探测/双格式客户端
```

## 兼容与迁移

- **保留**：octocode-core 服务语义（security-policy、subagents 配置模型、model-providers 探测/客户端 schema、orchestration 默认行为——lead-group-discussion/solo/多模型差异化分配）作为规范来源；Rust 实现遵循同一 schema 与默认值。
- **VSIX**：0.1.x–4.0.0 系列继续可用（维护模式），不再作为主要交付；桌面安装包（Inno Setup + rune UI）成为主载体。
- **harness2**：仍为默认 harness（ADR 0002 决议不变），由 Rust host 调度。
- **执行层**：destructive-command-guard、security-policy 命令评估接入 pwsh7/bash 执行路径（Rust 侧按统一 schema 重实现，TS 实现作为行为参照与测试基线）。

## 后果

- 正面：原生性能与低资源占用；摆脱 VS Code 宿主限制；统一跨平台执行层；MAF 提供生产级编排。
- 代价：rune 为早期框架（rune-ref 已克隆评估）；MAF sidecar 引入 Python 依赖（harness2 已引入，增量可控）；TS→Rust 迁移需以现有 6400+ 测试为基线移植关键用例。
- 缓解：分阶段——骨架（窗口/面板/执行层通路）→ 功能迁移（代码树/GitHub/子代理），每阶段以测试与三方评审把关。