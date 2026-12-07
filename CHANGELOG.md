# OctoCode changelog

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
