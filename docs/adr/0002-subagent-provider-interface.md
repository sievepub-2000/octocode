# OctoCode 子代理系统 + 共享提供商接口设计方案（待三方评审）

## 目标
1. 子代理配置接口：角色预设（代码编写错误修复 / 规划调研分析总结 / 日常工作执行）、模型名称、模型地址、API key
2. 提供商自动探测：一套统一方案，自动识别模型格式、工具调用格式、上下文大小、温度等；全部字段保留手工配置入口
3. 主代理与子代理共用一套供应商接口层
4. 右侧子代理面板：对话输入输出子窗口，用户可通过对话直接控制子代理
5. UI 采用 Claude 设计风格全套元素；底层性能参考 rune（批量更新、合并持久化、避免重渲染风暴）

## 架构分层

### L1 共享提供商接口层 `src/services/model-providers/`（新建，主/子代理共用）
- `types.ts`：`ProviderConnection { baseUrl, apiKeyRef, modelName, apiFormat, toolCallFormat }`、`ProviderCapabilities { contextWindow, supportsTools, temperature, maxTokens }`、`ProbeReport`
- `detect.ts`：**统一探测方案（一套）**：
  1. `GET {base}/models` 与 `GET {base}/v1/models` → 命中即 OpenAI 兼容（覆盖 OpenAI/oMLX/llama.cpp/vLLM/LM Studio/Ollama/Xinference 等绝大多数）
  2. 未命中 → `POST {base}/v1/messages` 错误形状探测 → Anthropic 格式
  3. 模型名启发式（gpt/claude/qwen/glm/deepseek/kimi/llama/mistral/phi）推断工具调用支持与上下文大小
  4. 服务器显式元数据（context_length 等）优先于启发式
  5. 所有探测结果仅作为建议（suggested），用户手工配置永远优先（manual override 语义）
- `client.ts`：`chatCompletion()` 双格式（openai/anthropic）+ SSE 流式 + 取消 + 超时；`fetchImpl` 可注入（测试）
- 主代理接入方式：TS 侧现有 ProviderSettings 流程继续管 Rust runtime 的模型配置；共享层向主代理提供 `detectProvider()` 供设置界面复用（同一套探测代码），避免两份实现

### L2 子代理域 `src/services/subagents/`
- `roles.ts`：三角色预设（system prompt + 推荐温度：coder 0.2 / planner 0.4 / executor 0.3）
- `store.ts`：profile 持久化（globalState JSON）+ API key 存 SecretStorage（`subagent.apiKey.<id>`），配置 JSON 中只存 `apiKeyStored` 布尔
- `session.ts`：`SubAgentSessionManager` — 每 profile 一个会话，历史有界（最近 40 条），`send()` 走 L1 client，流式 delta 经消息桥推给 webview；支持取消
- profile 内嵌 L1 的 `ProviderConnection`/`ProviderCapabilities`（统一设定标准），不做任何重复的探测/客户端实现

### L3 消息协议（packages/types/src/vscode-extension-host.ts）
- Webview→Host：`subagentListRequest` / `subagentSaveProfile` / `subagentDeleteProfile` / `subagentProbeRequest{baseUrl,apiKey?}` / `subagentChatRequest{profileId,message}` / `subagentChatCancel{profileId}`
- Host→Webview：`subagentListResponse{profiles}` / `subagentProbeResponse{requestId,result}` / `subagentChatStarted{profileId}` / `subagentChatDelta{profileId,delta}` / `subagentChatResponse{profileId,content,error?}`
- 处理器：`src/core/webview/subagentMessageHandler.ts`（仿 rulesMessageHandler 拆分模式）

### L4 Webview UI（webview-ui/src/components/subagent/）
- `SubAgentPanel.tsx`：ChatView 右侧可折叠面板（横向 flex 包裹），含代理选择器、对话区、输入框
- `ProfileEditor.tsx`：配置表单 — 角色三卡片选择、名称、模型名、地址、API key（password 输入）、"自动识别"按钮（调 subagentProbeRequest）、高级配置折叠区（格式/工具调用格式/上下文/温度/maxTokens 手工覆盖）
- Claude 设计令牌（getdesign.md 官方 Claude DESIGN.md）：canvas #faf9f5、terracotta #cc785c（active #a9583e）、ink #141413、hairline #e6dfd8、serif 标题（Copernicus→Georgia/serif 回退）、圆角 8/12px；暗色主题映射 surface-dark #181715
- rune 式性能：流式 delta 用 40ms 批量合并（ref 累积 + 定时 flush，避免每 token 重渲染）；消息列表项 React.memo；草稿 250ms 合并持久化

## 统一设定标准（系统级约束）
系统内以及各模块间的所有接口统一使用一套设定标准（single source of truth）：
1. **唯一模式源**：`model-providers/types.ts` 定义规范 schema——`ProviderConnection { baseUrl, modelName, apiKeyRef, apiFormat, toolCallFormat }` 与 `ProviderCapabilities { contextWindow, supportsTools, temperature, maxTokens }`。任何模块（子代理、主代理设置、workbench、未来模块）**禁止本地重定义**这些字段，一律 import。
2. **子代理 profile 组合而非复制**：`SubAgentProfile` 内嵌 `connection: ProviderConnection` 与 `capabilities: ProviderCapabilities`，不再平铺 baseUrl/modelName 等字段。
3. **主代理兼容适配器**：现有 `ProviderSettings`（Rust runtime 使用）通过单向 adapter 映射到 `ProviderConnection`；不改动 Rust 侧，但 TS 侧新代码只认规范 schema。
4. **消息协议统一约定**：webview↔host 消息全部走 `packages/types` 的判别联合（`type` 字段 + payload），处理器按域拆分文件；探测/聊天/存储在三个模块间共用同一 `ProbeReport`/`ChatClientResult` 结果形状。
5. **命名与默认值统一**：温度、上下文、超时等默认值只在 `model-providers` 定义一处；角色预设只引用不覆写。

## 三方评审决议（2026-12-07：GLM glm53 + Qwen4-35B + 架构子代理）
已按评审意见修复并验证（145 项测试通过）：
- **B3（GLM+子代理）**: Anthropic 误判——错误形状判定改为 `type==="error" && error.type` 双条件（AND），OpenAI 错误体不再误判
- **B2（三方一致）**: `supportsTools` 改三态 `"auto"|true|false`，探测永不能否决手工值
- **B4**: DOMException 超时判定改为按 name 匹配（不依赖 instanceof Error）
- **B5**: 超时只约束首字节（响应头到达即解除定时器），长生成不被掐断
- **B6**: 用户取消与错误区分（`cancelled` 标志）
- **B7**: o 系模型自动改用 `max_completion_tokens`
- **B8**: 移除 Anthropic 硬编码 200k 上下文建议
- **B1（部分）**: client 现按 `toolCallFormat` 序列化 `tools`（openai/anthropic 双格式，"none" 剥离）；完整工具执行仍属后续（需 harness 侧配合）
- **Qwen**: 流式 usage 上报（OpenAI `stream_options.include_usage` + Anthropic `message_delta`）；profile 持久化加 `schemaVersion` 信封 + 旧数组迁移；SecretStorage 丢失检测（apiKeyStored=true 但 key 缺失时报错而非静默无鉴权请求）
- **Qwen/子代理**: L1 边界表述修正——共用面为"探测 + TS 客户端 + schema"；主代理 Rust runtime 不经 L1 client，经单向 adapter 映射 schema（adapter 归属设置层）
- **子代理**: `withApiVersion` 识别 `/v1beta`、`/api/v1` 等已含版本段 URL；Ollama 经其 `/v1` 兼容层覆盖；Gemini 原生端点需经 OpenAI 兼容代理（文档化）
- **收敛计划**: `code-index/embedders/openai-compatible.ts` 是既有第三份 OpenAI 兼容实现，后续迭代收敛到 L1（本次不动，避免回归）

## 编排默认行为（用户指定，2026-12-07 追加）
实现于 `src/services/subagents/orchestration-defaults.ts`：
1. **默认工作模式**：用户未指定时，有子代理 → `lead-group-discussion`（主 agent 领导 + 群聊讨论，附默认工作计划模板 `DEFAULT_WORK_PLAN_TEMPLATE`，含目标澄清/拆解分工/并行执行/汇总审查/总结交付五步）；无子代理 → `solo`（主 agent 自行配置并执行）
2. **多模型差异化**：`assignDistinctModels()` — 供应商有多个模型时各 agent 默认用不同模型（未钉住的 agent 优先分配未用模型），模型少于 agent 数时才轮询复用；用户已钉住的模型永不被覆盖
3. 显式用户配置永远优先于默认值

## 请评审重点
1. 统一探测方案是否有遗漏的主流提供商形态？顺序是否合理？
2. manual override 语义（探测只给建议）是否正确？
3. API key 存 SecretStorage + globalState 只存布尔的做法有无风险？
4. 消息协议字段是否够用/冗余？
5. 主/子代理共用 L1 的边界划分是否合理（Rust runtime 不改动的前提下）？
6. "统一设定标准"（单一模式源 + 组合而非复制 + 单向适配器）是否完整？有无遗漏的统一面？