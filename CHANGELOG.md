# OctoCode changelog

## 4.0.0

### New Features
- **Sub-agent system**: user-configurable sub-agents with three role presets (code fixing / planning-research / daily execution), model name/endpoint/API key inputs (keys in SecretStorage), one-click provider auto-detection, and full manual overrides (API format, tool-call format, context window, temperature, max tokens).
- **Shared provider interface (ADR 0002)**: single source of truth for provider connections and capabilities (\src/services/model-providers\), unified detection scheme (OpenAI-compatible + Anthropic + model heuristics), dual-format chat client with SSE streaming, usage reporting, first-byte timeout and cancellation.
- **Right-side SubAgent panel** (Claude design system): conversational I/O window per sub-agent with 40ms delta batching (rune-style), collapsible layout, dark/light support, embedded profile editor.
- **Orchestration defaults**: main agent defaults to lead + group-discussion mode with a built-in work plan template; solo mode when no sub-agents are configured; distinct model assignment per agent with reuse only when choices are scarce.
- **Security policy hardening**: shell-chaining and command-substitution analysis, quote-aware splitting, blacklist-first evaluation, network widening heuristics that agent-supplied flags cannot suppress, capability gate on workbench MCP invocations.
- **Harness2 as default harness**: base guidance merges project AGENTS.md/CLAUDE.md and grok harness conventions within the upstream budget (see desktop-shell environment-scripts).

### Quality
- 6400+ unit tests passing; tri-party review (GLM + Qwen + architect subagent) findings fixed; full-repo lint and type checks clean.

## 3.0.0

### Bug Fixes
- **Startup file-not-found error**: Fixed stale editor entries in workspace storage causing "无法找到文件" prompts at launch. Added `restoreMissingEditors` utility to prune missing tabs on activation.
- **Model selection during active tasks**: New conversations can now select different models while a task is running (previously blocked by session override logic).
- **Custom provider model fetching**: Extended OpenAI-native panel with full model list fetching capability, matching OpenAI-compatible provider functionality. Added error handling to prevent UI spinner hangs on failure.
- **Attachment handling during execution**: Removed premature clearing of attachment requests in `newChat` handler, allowing in-flight file dialogs to complete and attach to new conversations.

### UI Improvements
- **Attachment column layout**: Moved attachments from floating overlay to vertical column at far right of chat bar. Added hover tooltips showing full filenames, improved styling with opacity transitions for remove buttons.

### Technical
- Updated extension version from 0.1.22 to 3.0.0
- Updated CLI version from 0.1.17 to 3.0.0
- TypeScript compilation verified clean across src and webview-ui
- Code intelligence diagnostics passed with no errors

## 0.1.0

- Introduced the Rust runtime host, SQLite/FTS/vector persistence, and unified provider routing.
- Integrated Grok as the only reasoning, planning, and execution harness.
- Retained VS Code as the editor, terminal, diagnostics, code-intelligence, and extension workbench.
- Added the local knowledge service, multimodal workspace, 17-language UI, and optional sign-in gate.
