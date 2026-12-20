# Kế hoạch v2: Chat UI giống Claude Code extension

> Người thực hiện: **GPT-6.3 Astra** · Review: **Claude Opus 5.5** · Quy trình giống `docs/PLAN.md` §7–§8 (mỗi phase: check xanh → commit → review → sửa).
> Nền tảng: MVP v1 (sidebar tài khoản + usage + terminal) đã xong, HEAD `c2efcec`. File này **bổ sung** cho `docs/PLAN.md`; mọi quy tắc của PLAN (§2 bảo mật token, env, quote, §10 quy ước) vẫn áp dụng.

## 1. Mục tiêu

Thay trang terminal bên phải bằng **panel chat** có giao diện và trải nghiệm như Claude Code extension, chạy dưới **đúng tài khoản** đã chọn ở sidebar, cho cả 3 provider.

```text
┌ Activity ┬ Sidebar (giữ nguyên v1) ┬─────────── Editor ───────────┬──────────── Chat panel (ViewColumn.Beside) ─────────────┐
│          │ Claude                  │                              │ [Claude · Công việc ▾ 72%·2g13p] [Opus ▾]  [+] [⟲ lịch sử]│
│          │  Công việc  ▶💬 ⟳ ⋯     │                              │──────────────────────────────────────────────────────────│
│          │  5 giờ ███░ 72%         │                              │ 👤 Sửa bug login trong @src/auth.ts                       │
│          │  Tuần  ████ 86%         │                              │ ✦ Mình sẽ đọc file trước…                                 │
│          │ Codex                   │                              │   ▸ Read src/auth.ts (120 dòng)                           │
│          │  Dự án      ▶💬 ⟳ ⋯     │                              │   ▸ Edit src/auth.ts  +4 −2   [Mở diff]                   │
│          │ Antigravity             │                              │   ┌ Cho phép chạy `pnpm test`? ─────────────────────┐     │
│          │  System default         │                              │   │ [Cho phép] [Luôn cho phép] [Từ chối]           │     │
│          │                         │                              │   └────────────────────────────────────────────────┘     │
│          │                         │                              │──────────────────────────────────────────────────────────│
│          │                         │                              │ ┌──────────────────────────────────────────────────────┐ │
│          │                         │                              │ │ Nhập yêu cầu… (@ để gắn file, / lệnh)                │ │
│          │                         │                              │ └──────────────────────────────────────────────────────┘ │
│          │                         │                              │ [📎 auth.ts:12-40] [Hỏi trước ▾]        ctx 34%  [Gửi ⏎] │
└──────────┴─────────────────────────┴──────────────────────────────┴──────────────────────────────────────────────────────────┘
```

## 2. Quyết định kiến trúc (đã chốt)

| Vấn đề | Chọn | Lý do / loại bỏ |
|---|---|---|
| Nguồn dữ liệu chat | **Giao thức có cấu trúc chính thức của từng CLI**, không parse output terminal | Parse ANSI/TUI vỡ theo mỗi bản CLI. |
| Claude | **`@anthropic-ai/claude-agent-sdk`** (`query()` streaming input) với `pathToClaudeCodeExecutable` = `claude` người dùng đã cài, `env` có `CLAUDE_CONFIG_DIR` của account | SDK lo control protocol (permission `canUseTool`, interrupt, setModel, setPermissionMode). Không tự viết lại stream-json control protocol (không công khai). Không đóng gói binary nền tảng của SDK vào VSIX (bundle JS bằng esbuild, loại `@anthropic-ai/claude-agent-sdk-*` platform packages). |
| Codex | **`codex app-server`** dài hạn: `thread/start`/`thread/resume`, `turn/start`/`turn/interrupt`/`turn/steer`, notification `item/*`, `turn/*`, server request `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/tool/requestUserInput` | Đây là cách Codex IDE extension chính thức dùng; đã có client NDJSON từ v1 (mở rộng từ client ngắn hạn). |
| Antigravity | **`agy acp`** (Agent Client Protocol, stdio) qua `@agentclientprotocol/sdk` | ACP là chuẩn mở, agy hỗ trợ sẵn. |
| Mô hình UI | Một **mô hình sự kiện chung** (§4); mỗi provider có `ChatBackend` dịch giao thức riêng → sự kiện chung | Webview không biết provider nào; thêm provider sau chỉ cần backend mới. |
| Vị trí panel | **`WebviewPanel` ở `ViewColumn.Beside`** (như Claude Code extension), mỗi phiên chat là 1 tab; `retainContextWhenHidden` chỉ bật nếu đo thấy cần (ưu tiên lưu state + `getState/setState`) | Giữ bố cục trái–phải của v1. |
| Terminal v1 | **Giữ** như chế độ phụ: nút ▶ (terminal) và 💬 (chat) trên mỗi account; setting `agentAccounts.defaultOpenMode`: `chat` (mặc định) \| `terminal` | Claude Code extension cũng có chế độ terminal. |
| UI stack | Preact (giữ v1), thêm `markdown-it` (tắt `html`) + `highlight.js` (chỉ ngôn ngữ phổ biến, lazy) | Không render HTML thô từ model. Dependency mới phải ghi lý do vào PLAN §10. |
| Diff | Dùng **diff native VS Code** (`vscode.diff` với `TextDocumentContentProvider` cho bản trước/sau); trong chat chỉ hiện tóm tắt +/− và vài dòng | Giống Claude Code extension, không tự vẽ diff phức tạp. |
| Ghi file | **Chỉ CLI/agent ghi file** (Claude/Codex tự ghi sau khi được duyệt). Với ACP, client implement `fs/read_text_file`/`fs/write_text_file` qua `workspace.fs`, giới hạn trong workspace | Không có đường ghi file thứ hai. |
| Workspace Trust | Chat **bị tắt** trong workspace chưa tin cậy (`capabilities.untrustedWorkspaces: limited`) | Agent chạy lệnh/ghi file. |

## 3. Giao thức theo provider — mục **[SPIKE]** phải xác minh ở Phase C0 (ghi `docs/spikes-chat.md`)

### 3.1 Claude (Agent SDK)
- [SPIKE] Phiên bản SDK tương thích `claude` 2.1.337 đang cài; `pathToClaudeCodeExecutable` + `env` (`CLAUDE_CONFIG_DIR`, gỡ biến kế thừa theo bảng PLAN) chạy đúng account; SDK có tự refresh token không (CLI tự refresh là hành vi bình thường của CLI, chấp nhận được — khác với extension tự refresh).
- [SPIKE] Message types: `system/init` (model, tools, session_id, permissionMode), `assistant` (content blocks text/thinking/tool_use), `user` (tool_result), `stream_event` khi `includePartialMessages: true`, `result` (usage, cost, is_error). Ghi fixture NDJSON đã redact cho 1 phiên có Read + Edit + Bash.
- [SPIKE] `canUseTool(toolName, input, {signal, suggestions})` → `allow` (có `updatedInput`, `updatedPermissions` cho "luôn cho phép") / `deny`; `permissionMode` (`default`, `acceptEdits`, `plan`, `bypassPermissions`); `interrupt()`, `setModel()`, `setPermissionMode()`; resume bằng `resume: sessionId`; liệt kê phiên cũ (SDK API nếu có, nếu không đọc `<CLAUDE_CONFIG_DIR>/projects/<slug>/*.jsonl` chỉ lấy metadata tiêu đề/thời gian).
- [SPIKE] Slash commands khả dụng (`system/init.slash_commands`), ảnh đính kèm (content block image base64).

### 3.2 Codex (app-server)
- [SPIKE] Sinh TS bindings 0.179.0; luồng: `initialize` → `thread/start {cwd, model?, approvalPolicy, sandbox}` → `turn/start {threadId, input:[text|image|mention]}` → `item/started|completed`, `item/agentMessage/delta`, `item/commandExecution/outputDelta`, `turn/diff/updated`, `turn/plan/updated`, `thread/tokenUsage/updated`, `turn/completed`; approval requests và cách trả lời (accept / acceptForSession / decline / cancel); `turn/interrupt`, `turn/steer`; `thread/list`, `thread/resume`, `model/list`.
- [SPIKE] Một process app-server phục vụ nhiều thread của **cùng account** (một process/account, không phải một process/thread); hành vi khi CODEX_HOME khác nhau.
- Lưu fixture NDJSON redact cho 1 turn có lệnh shell + sửa file + approval.

### 3.3 Antigravity (ACP)
- [SPIKE] `initialize` (protocolVersion, clientCapabilities `fs.readTextFile/writeTextFile`, `terminal`), `authenticate` nếu cần, `session/new {cwd, mcpServers}`, `session/prompt`, `session/cancel`, `session/load` (nếu `loadSession`), `session/set_mode`/model; notification `session/update` (`agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update` có `content` diff, `plan`, `available_commands_update`, `current_mode_update`); client request `session/request_permission` (options allow_once/allow_always/reject_once/reject_always).
- [SPIKE] Cờ `agy acp --app-data-dir` / `--gemini-dir`: có cho phép **cô lập account mà không đổi HOME** không → nếu có, cập nhật cổng M2 của PLAN v1 (ghi đề xuất, không tự bật). Tài khoản agy trên máy hiện "not eligible": spike phần không cần tài khoản hợp lệ, phần còn lại dựng fixture từ schema ACP chính thức (ghi nguồn).

## 4. Mô hình sự kiện chung

```ts
type ChatSessionRef = { accountId: string; provider: ProviderId; sessionId?: string; cwd: string };

type ChatItem =
  | { kind: 'user'; id; text; attachments: Attachment[] }
  | { kind: 'assistant'; id; markdown; streaming: boolean }
  | { kind: 'thinking'; id; text; streaming: boolean }
  | { kind: 'tool'; id; tool: 'read'|'edit'|'write'|'exec'|'search'|'fetch'|'mcp'|'task'|'other';
      title: string; detail?: string; status: 'pending'|'running'|'done'|'failed'|'denied';
      output?: string /* cắt 20KB */; diff?: { path: string; added: number; removed: number; diffId: string } }
  | { kind: 'plan'; id; entries: { text: string; status: 'pending'|'in_progress'|'done' }[] }
  | { kind: 'permission'; id; requestId: string; title: string; detail?: string;
      options: { id: string; label: string; kind: 'allow_once'|'allow_always'|'deny' }[]; resolved?: string }
  | { kind: 'error'; id; message: string; retryable: boolean }
  | { kind: 'notice'; id; text };   // vd "Đã chuyển sang tài khoản khác", "Đã dừng"

interface ChatBackend extends Disposable {
  start(ref: ChatSessionRef, opts: { model?: string; mode: PermissionMode }): Promise<{ sessionId: string; models: ModelInfo[]; modes: PermissionMode[]; commands: SlashCommand[] }>;
  send(input: { text: string; attachments: Attachment[] }): Promise<void>;   // khi đang chạy: queue hoặc steer (Codex)
  interrupt(): Promise<void>;
  respondPermission(requestId: string, optionId: string): Promise<void>;
  setModel?(model: string): Promise<void>;
  setMode?(mode: PermissionMode): Promise<void>;
  listSessions(cwd: string): Promise<SessionSummary[]>;
  readonly onEvent: Event<ChatEvent>;   // itemAdded | itemUpdated(patch) | turnStarted | turnEnded{usage, contextPercent} | sessionEnded{reason}
}
```
- Host giữ state chuẩn của phiên (danh sách `ChatItem`), gửi **patch** sang webview (không gửi lại toàn bộ khi stream), throttle ~30fps.
- Khi provider trả lỗi rate limit/hết quota → `error` + gợi ý "Mở phiên mới bằng tài khoản khác" (chưa tự động chuyển — để sau).

## 5. Đặc tả UI (bám Claude Code extension)

1. **Header**: chip tài khoản (icon provider, label, mini bar cửa sổ gần cạn nhất + đếm ngược; click → QuickPick đổi account = mở phiên mới cùng cwd với account đó, phiên cũ giữ ở tab cũ), chọn model, nút phiên mới, nút lịch sử (danh sách phiên của account + workspace, resume).
2. **Danh sách tin nhắn**: markdown an toàn, code block có highlight + nút copy + "Chèn vào editor"; thinking thu gọn mặc định; tool card thu gọn 1 dòng (icon theo loại, title, trạng thái, thời gian), mở ra xem input/output; edit card có +/− và nút **Mở diff** (diff native), path click được → mở file tại dòng; plan/todo hiển thị checklist; tự cuộn khi đang ở cuối, nút "↓ tin mới" khi người dùng cuộn lên.
3. **Permission inline**: card nổi bật ngay trong luồng + focus bàn phím; phím tắt `1/2/3`; khi nhiều request chờ thì xếp hàng.
4. **Ô nhập**: textarea tự giãn, `Enter` gửi / `Shift+Enter` xuống dòng (cấu hình được), `@` mở fuzzy file picker (dùng `workspace.findFiles` có giới hạn + cache), `/` gợi ý slash command từ backend, dán ảnh (Claude/Codex nếu hỗ trợ), chip ngữ cảnh tự động: file đang mở + vùng chọn (tắt được), chọn mode (Hỏi trước / Tự nhận sửa / Lên kế hoạch / Bỏ qua quyền — mục cuối cần xác nhận), nút Gửi ↔ Dừng, chỉ báo context % và token của turn cuối.
5. **Lệnh/phím tắt**: `agentAccounts.openChat` (`Ctrl/Cmd+Esc` chuyển sang chat; terminal giữ lệnh riêng), "Gửi vùng chọn vào chat" (`Alt+K`, như Claude Code extension), nút trên `editor/title`.
6. **Sidebar v1**: thêm nút 💬, chấm "đang chạy" khi account có phiên chat đang xử lý; số phiên mở.
7. **Theme/a11y**: chỉ biến `--vscode-*`, codicons; `aria-live="polite"` cho tin nhắn mới (không đọc từng token), điều hướng bàn phím đầy đủ.
8. **Khôi phục**: đóng/mở lại VS Code → `WebviewPanelSerializer` khôi phục tab, nạp lại lịch sử qua resume (không chạy lại turn).

## 6. Bảo mật & tài nguyên (bổ sung checklist PLAN §8)
- Markdown: `html: false`, link chỉ `http(s)`/`file` trong workspace mở qua host (`openExternal` có xác nhận), không `innerHTML` ngoài output đã sanitize của markdown-it; CSP giữ nonce.
- Không gửi token, path ngoài workspace, env sang webview. Ảnh đính kèm giới hạn 5MB.
- `bypassPermissions`/`--dangerously-skip-permissions` chỉ bật khi người dùng xác nhận mỗi phiên; không bao giờ mặc định.
- ACP `fs/*`: từ chối path ngoài workspace folders; ghi file qua `WorkspaceEdit` để có undo.
- Mỗi backend có giới hạn: 1 process/account cho Codex, 1 process/phiên cho Claude SDK và ACP; đóng tab → interrupt + dispose; deactivate → kill cây process; không mồ côi (kiểm bằng `ps` như v1).
- Usage sidebar refresh sau mỗi `turnEnded` của account (debounce 30s, tôn trọng backoff v1).

## 7. Các phase

| Phase | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| C0. Spike | Mọi mục [SPIKE] §3; fixture NDJSON/JSON redact cho 3 provider trong `test/fixtures/chat/` | `docs/spikes-chat.md` + bảng Verified/Unverified/Contradicts; không đổi login thật |
| C1. Core chat | `src/chat/{model.ts, session.ts, backend.ts, patch.ts}`, panel manager + serializer, protocol webview chat, khung webview chat (header/list/input) với backend giả lập test-only | Unit test reducer/patch/throttle; integration: mở panel bên phải, khôi phục sau reload |
| C2. Claude backend | Agent SDK, permission, interrupt, model/mode, resume, lịch sử | Test với fixture NDJSON; smoke thật khi có token hợp lệ (nếu không: ghi cổng như M1) |
| C3. Codex backend | app-server dài hạn, approvals, steer/interrupt, diff, thread list/resume | Test fixture; smoke thật với `~/.codex` (prompt vô hại, `approvalPolicy` yêu cầu duyệt, từ chối mọi lệnh) |
| C4. Antigravity backend | ACP client, permission, fs giới hạn workspace, plan | Test fixture; smoke `initialize` thật |
| C5. UI hoàn chỉnh | §5 đầy đủ: markdown/highlight, tool cards, diff native, @file, /commands, ảnh, mode, context %, lịch sử, Alt+K | Ảnh 3 theme × (phiên dài có tool/diff/permission) trong `docs/reviews/chat-c5/`; 0 lỗi CSP |
| C6. Tích hợp & đóng gói | nút 💬 sidebar, `defaultOpenMode`, refresh usage sau turn, Workspace Trust, README/CHANGELOG, VSIX ≤ 2MB, cài vào VS Code sạch | `pnpm package` không cảnh báo; integration 1.95.0 + stable |

## 8. Ngoài phạm vi v2
Tự động chuyển account khi chạm giới hạn giữa phiên, chuyển ngữ cảnh phiên giữa các provider, checkpoint/rewind file, MCP server quản lý từ UI, chat ở sidebar phụ (secondary sidebar), giọng nói.

## 9. Rủi ro
| Rủi ro | Giảm thiểu |
|---|---|
| Agent SDK/CLI lệch phiên bản | Ghim SDK theo spike, kiểm `claude --version` khi khởi động, báo rõ khi không tương thích |
| `codex app-server` experimental đổi schema | Type sinh theo version, lỗi parse → `error` item, không crash panel |
| Stream lớn làm lag webview | Patch + throttle, cắt output tool 20KB, virtualize danh sách khi > 300 item |
| Token Claude hết hạn trên máy dev (đã gặp) | Smoke Claude là cổng chờ người dùng như M1 |
| agy "not eligible" trên máy dev | Fixture từ schema ACP chính thức; smoke chỉ `initialize` |
