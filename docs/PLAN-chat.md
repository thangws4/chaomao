# Kế hoạch v3: Khung chat cho CLI (theo cách Tern làm)

> Người thực hiện: **GPT-6.3 Astra** · Review: **Claude Opus 5.5** · Quy trình giống `docs/PLAN.md` §7–§8 (mỗi phase: check xanh → commit → review → sửa).
> Nền tảng: 0.2.0 (`ab03269`): sidebar tài khoản + usage (v1), terminal panel (v2, `docs/PLAN-terminal-ui.md`). Mọi quy tắc của PLAN §2 (token, env, quote), §8 (checklist), §10 (quy ước) vẫn áp dụng.
> Chủ dự án đã chốt (2026-12-21):
> - Panel bên phải là **khung chat cố định**: tin nhắn ở trên, ô nhập cố định ở dưới, giống Claude Code extension.
> - Phía sau vẫn là **CLI thật của từng tài khoản** (`claude`, `codex`, `agy`), đúng thư mục đăng nhập của tài khoản, usage tính vào gói của tài khoản. Không dùng API key.
> - Làm **theo cách của Tern** (`stencil-hq/tern`, `lib/acp`, `app/tern-acpchat`): mọi agent nói chuyện qua **ACP** (Agent Client Protocol).
> - **Gỡ bỏ terminal panel** của 0.2.0. Nút ▶ quay về terminal gốc của VS Code như v1.

## 1. Tern làm thế nào (đã đọc mã nguồn, commit `main` 2026-12-21)

| Điểm | Tern | Nguồn |
|---|---|---|
| Giao thức | Một client ACP duy nhất (JSON-RPC, mỗi dòng một object, qua stdin/stdout) cho mọi agent | `lib/acp/src/lib.rs` |
| Claude Code | Adapter npm `@agentclientprotocol/claude-agent-acp` (bọc Claude Agent SDK); biến `CLAUDE_CODE_EXECUTABLE` trỏ vào `claude` người dùng đã cài | `lib/acp/src/catalog.rs:119,134-142`, `launch.rs:63-78` |
| Codex | Adapter npm `@agentclientprotocol/codex-acp`; biến `CODEX_PATH` trỏ vào `codex` người dùng đã cài | `catalog.rs:120,145-153` |
| Antigravity | CLI nói ACP sẵn: `agy acp` | `catalog.rs:163-166` |
| Cài adapter | Cài bằng npm/bun vào thư mục state của Tern (`agents/<id>/node_modules`, `installed.json`, khoá `.lock`), phiên bản theo ACP registry | `lib/acp/src/install.rs` |
| Mở chat | Gõ `claude`/`codex`/`agy` trong shell của Tern → mở chat ACP ngay trong pane đó (kể cả qua alias, `env`, đường dẫn đầy đủ); cờ như `--resume`, `--model`, `--yolo`, `--allowedTools` được chuyển sang; `tern plain claude` chạy TUI gốc; lệnh không tương tác (`claude -p`, `codex exec`) chạy như thường | `docs/src/guide/agents.md:44-61` |
| Phần mở rộng ngoài chuẩn ACP | Steering (`_session/steering`), trạng thái tài khoản (`_auth/status_update`), quota token theo turn (`_meta.quota`), rate limit Claude (`usage_update._meta["_claude/rateLimit"]` có `utilization`, `resetsAt`), subagent (`subagent_spawned`, `subagent_state_update`), fork | `lib/acp/src/ext.rs` |
| Ghi nhật ký | Ghi toàn bộ traffic JSON-RPC, đã che secret; `TERN_ACP_LOG` | `lib/acp/src/traffic.rs` |

Kết luận áp dụng: dùng **một client ACP** cho cả 3 provider, đúng như Tern. Khác Tern ở chỗ khung chat là webview của VS Code (VS Code không vẽ được UI riêng bên trong terminal).

## 2. Mục tiêu

```text
┌ Sidebar (v1, giữ) ┬──── Editor ────┬──────────── Panel "Agent Chat" (ViewColumn.Beside) ────────────┐
│ Claude            │                │ [Claude·Công việc ●] [Codex·Dự án] [+]                          │ ← tab phiên chat
│  Công việc 💬▶⟳⋯  │                │ ✺ Công việc  Pro   5g ███░ 72% · 2g13p   Tuần ██ 40%   [⧉] [⟲] │ ← header tài khoản
│  5 giờ ███░ 72%   │                │─────────────────────────────────────────────────────────────────│
│ Codex             │                │ Bạn: sửa bug login trong @src/auth.ts                           │
│  Dự án    💬▶⟳⋯   │                │ Claude: Mình sẽ đọc file trước…                                 │
│ Antigravity       │                │  ▸ Đọc src/auth.ts                                              │
│  System default   │                │  ▸ Sửa src/auth.ts  +4 −2   [Mở diff]                           │
│                   │                │  ┌ Cho phép chạy `pnpm test`? ─────────────────────────┐        │
│                   │                │  │ [Cho phép] [Luôn cho phép] [Từ chối]               │        │
│                   │                │  └────────────────────────────────────────────────────┘        │
│                   │                │─────────────────────────────────────────────────────────────────│
│                   │                │ ┌─────────────────────────────────────────────────────────────┐ │ ← ô nhập cố định
│                   │                │ │ Nhập yêu cầu… (@ gắn file, / lệnh)                          │ │
│                   │                │ └─────────────────────────────────────────────────────────────┘ │
│                   │                │ [📎 auth.ts:12-40] [Hỏi trước ▾] [Sonnet ▾]   ctx 34%  [Gửi ⏎] │
└───────────────────┴────────────────┴─────────────────────────────────────────────────────────────────┘
```
- ⧉ **Mở trong terminal** đóng adapter rồi mở tab terminal mới cùng cwd và tài khoản. Dùng argv của ▶ v1, thêm `--resume <id>` cho Claude hoặc `resume <id>` cho Codex. Codex cô lập luôn dùng `codex --no-daemon resume <id>`. Host kiểm ID và quote theo PLAN §2, xem §6.2.

## 3. Quyết định kiến trúc

| Vấn đề | Chọn | Lý do / loại bỏ |
|---|---|---|
| Giao thức | ACP v1 qua `@agentclientprotocol/sdk/unstable` 2.15.0, `client().onNotification(…).onRequest(…).connect(ndJsonStream(output, input))` | Phiên dài dùng `connection.agent`, `closed`, `close()`. Chỉ dùng `connectWith` cho probe. Web Streams giữ thứ tự, phân biệt ID RPC theo chiều. Agent giả stdio kiểm cả vòng đời tiến trình. |
| Claude | `@agentclientprotocol/claude-agent-acp` (0.118.1), env: `CLAUDE_CODE_EXECUTABLE` = đường dẫn tuyệt đối `claude` của người dùng, env tài khoản từ adapter v1 (`CLAUDE_CONFIG_DIR`, gỡ biến kế thừa) | Không đóng gói binary `claude` của SDK. |
| Codex | `@agentclientprotocol/codex-acp` (2.16.1), env: `CODEX_PATH` = `codex` của người dùng, `CODEX_HOME` của tài khoản | Không đóng gói `@openai/codex` (binary nặng). C0 xác nhận dùng CODEX_PATH. |
| Antigravity | `agy acp` trực tiếp với System default, giữ cổng M2 mở | CLI nói ACP sẵn. |
| Cách cung cấp adapter | Bundle ESM bằng esbuild vào `dist/agents/claude.mjs` và `dist/agents/codex.mjs`, loại binary. Chạy bằng `process.execPath` + `ELECTRON_RUN_AS_NODE=1`, entry xóa biến ngay. Không cần banner createRequire. | Adapter không cần Node/npm riêng. Resolve CLI tuyệt đối trước spawn, giữ nguyên shim Windows .cmd cho adapter. Shim Codex `env node` cần node trong PATH, báo thiếu trước cả --version. C6 kiểm Windows, Remote và VSIX ≤ 5 MB. |
| Phạm vi phân phối | Chủ dự án chọn đóng gói cả hai adapter để dùng cá nhân/nội bộ, không đăng Marketplace, không phân phối công khai. Giữ `private: true`, README và `ThirdPartyNotices.txt` trong VSIX. | Cài được ngoại tuyến, pin đúng bản đã thử. `claude.mjs` chứa mã Claude Agent SDK 0.3.347 “All rights reserved”. Loại binary vẫn còn mã SDK. |
| Tác dụng phụ Claude | Adapter chạy `claude auth status --json` khi initialize và đầu mỗi prompt. Chat không gọi thêm. | CLI có thể ghi `.claude.json` và `backups/`, kể cả khi mở tab. |
| Một tiến trình | Một tiến trình ACP mỗi phiên cho cả ba provider | Dọn độc lập, C0 chưa thử prompt đồng thời. |
| Mô hình UI | Sự kiện ACP (`session/update`: `user_message_chunk`, `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`, `available_commands_update`, `current_mode_update`, `usage_update`…) → mô hình `ChatItem` chung (§5) trên host → patch sang webview | Webview không biết provider. |
| Panel | `WebviewPanel` singleton ở `ViewColumn.Beside`, tab phiên do webview vẽ (giữ quyết định tab-trong-panel của v2), `WebviewPanelSerializer` khôi phục tab và nạp lại lịch sử bằng `session/load`. Chỉ dùng `session/resume` khi đã có lịch sử | |
| Host ACP | `clientCapabilities: {}`, chỉ xử lý request quyền. SDK trả `-32601` cho `fs/*`, `terminal/*` và request chưa hỗ trợ. | Cả ba CLI tự chạy công cụ. An toàn dựa trên mode, phản hồi permission và sandbox CLI (§7). |
| Usage | Ưu tiên `quota/status_update` cho cửa sổ tài khoản, phân biệt với context. Nối thêm nguồn trực tiếp: `_claude/rateLimit` (utilization, resetsAt), `_auth/status_update`, `auth/status_update`, quota token mỗi turn → cập nhật header + sidebar; vẫn giữ polling v1 | Như Tern `ext.rs`. |
| Terminal | **Gỡ terminal panel** (mã host của v2, `webview/terminal*.{ts,css}`, `webview/terminalBar.tsx`, `webview/controls.ts` nếu chỉ phục vụ terminal, các dependency của panel, setting `agentAccounts.terminal.location/renderer/scrollback/passthroughKeys/confirmClose`, test/bench/harness chỉ dành cho terminal panel, mục README/CHANGELOG). Giữ `TerminalManager` v1: ▶ mở TUI gốc trong terminal VS Code. Phần còn dùng được (mở `file:line` an toàn trong workspace, quote, kiểm path) chuyển sang `src/core` hoặc `src/chat`. | Chủ dự án không cần terminal panel. Không để lại code chết hay alias. |
| Mở chat từ terminal (như Tern) | Không chặn được lệnh `claude` gõ trong terminal VS Code; thay vào đó: sidebar 💬, `editor/title`, lệnh `agentAccounts.openChat` (`Ctrl/Cmd+Esc`), `Alt+K` gửi vùng chọn vào chat | Giới hạn của VS Code. |
| Markdown | `markdown-it` (`html: false`, link qua host) + `highlight.js` (ngôn ngữ phổ biến) | Không render HTML thô từ model. |
| Diff | Diff gốc của VS Code (`vscode.diff` + `TextDocumentContentProvider` cho bản trước/sau từ `tool_call` content `diff`) | Giống Claude Code extension. |
| Workspace Trust | Chat tắt trong workspace chưa tin cậy | Agent chạy lệnh/ghi file. |

## 4. Kết luận C0 và quy tắc smoke C2–C4

[Spike C0](spikes-chat.md) xác nhận hai bundle ESM, `agy acp`, stream, quyền, hủy, load và resume trên Linux. `session/load` phát lại lịch sử, `session/resume` không phát lại. Cả hai TUI nhận ID ACP. Hai cờ thư mục agy vẫn truy cập kho chung. Claude CLI đã xoay token trong home thử và thay symlink, nên **chưa chứng minh được login System default còn hiệu lực**. Không lặp lại phương pháp credential của C0 cho bất kỳ provider nào.

Áp dụng nguyên [9 quy tắc của review C0](reviews/chat-c0.md#6-quy-tắc-smoke-cho-c2c4) kể cả khi chỉ chạy `initialize`. Cả hai adapter có thể chạm credential ngay bước này. Không dùng profile Orca, không tự đăng nhập, đăng xuất hoặc refresh OAuth. Không lưu giá trị credential hay định danh cá nhân. M2 ở quy tắc 8 là cổng cô lập agy của v1.

1. **Không bao giờ sao chép, symlink, hard link hay bind-mount** credential (`.credentials.json`, `auth.json`, token hoặc keyring của agy) sang một thư mục khác để chạy CLI hay adapter. Home tạm chỉ dùng cho đối chứng **không đăng nhập**.
2. CLI có credential chỉ chạy **tại chỗ** trên đúng thư mục gốc của tài khoản, để refresh (nếu có) ghi vào đúng nơi và đi qua khoá của chính CLI:
   - Tài khoản cô lập: `CLAUDE_CONFIG_DIR` hoặc `CODEX_HOME` = home của tài khoản trong `homeRoot` của extension. Ưu tiên một **tài khoản thử riêng do chủ dự án đăng nhập** qua extension.
   - System default: không đặt `CLAUDE_CONFIG_DIR`/`CODEX_HOME`, HOME thật. Chỉ dùng khi chủ dự án đồng ý cho phase đó, vì lịch sử phiên sẽ ghi vào `~/.claude/projects` và `~/.codex/sessions`.
   - Env dựng bằng đúng hàm của sản phẩm (`childEnv` cộng danh sách gỡ cho chat), không dùng allowlist riêng của prototype.
3. **Trước smoke**, chỉ ghi metadata, không in token: mtime, tuổi của `expiresAt` (Claude), tuổi của `last_refresh` (Codex). Nếu access token Claude đã hết hạn hoặc còn dưới 1 giờ, hoặc `last_refresh` của Codex quá 7 ngày, thì hoãn smoke và để chủ dự án dùng CLI bình thường một lần trước.
4. Không chạy hai tiến trình CLI của cùng tài khoản cùng lúc trong smoke. "Mở trong terminal" chỉ chạy sau khi adapter đã đóng. Dùng `--no-daemon` cho Codex cô lập, dọn `app-server` theo CODEX_HOME.
5. **Sau smoke**, so lại metadata. Credential được refresh tại chỗ là bình thường. Xuất hiện file credential ở nơi khác, hoặc CLI báo lỗi đăng nhập, thì **dừng và báo chủ dự án ngay**, không tự thử lại hay login.
6. Kiểm env của tiến trình CLI con qua **tên biến** trong `/proc/<pid>/environ` (không đọc giá trị): không có `ELECTRON_RUN_AS_NODE`, `CLAUDECODE`, `CLAUDE_CODE_PLUGIN_DIRS` hay biến override của PLAN §2.
7. Giữ các quy tắc cũ: tối đa 5 prompt ngắn và vô hại mỗi provider mỗi phase, cwd tạm, model rẻ nhất, không bypass. Chỉ được `allow_once` cho **một** lệnh vô hại trong cwd tạm khi cần fixture đường cho phép (m7). Còn lại đều `reject_once`.
8. agy: giữ cổng M2, smoke C4 chỉ chạy với System default và không dùng `--gemini-dir`/`--app-data-dir`. Phép thử M2 do chủ dự án làm theo đề xuất ở spike §3.
9. Sau mỗi smoke, kiểm `ps` không còn tiến trình con. Không đụng daemon `--managed-daemon` có từ trước.

Ghi kết quả trước và sau mỗi lần thử bằng metadata, chỉ nêu loại tài khoản và provider. Báo rõ nếu CLI tự refresh. Kiểm tra tiến trình theo cwd tạm, home tài khoản và adapter Node, dọn thư mục tạm. Không tự cấp quyền ghi để lấy diff. Dùng fixture tổng hợp khi chưa đủ điều kiện thử thật.

## 5. Mô hình chung (host)

Đọc configOptions kể cả khi thiếu models. Đặt mode hỏi quyền trước prompt (Claude có thể bắt đầu ở auto). Xét kind khi hiển thị và chọn quyền, trả nguyên optionId. Tool có thể failed dù lượt end_turn, cancelled có thể do từ chối quyền. Cả ba có available_commands_update, config_option_update, session_info_update, agent_message_chunk, usage_update, tool_call, tool_call_update và user_message_chunk. Plan và thought cần test bổ sung bằng agent giả.

```ts
type ChatItem =
  | { kind: 'user'; id: string; text: string; attachments: Attachment[] }
  | { kind: 'assistant'; id: string; markdown: string; streaming: boolean }
  | { kind: 'thinking'; id: string; text: string; streaming: boolean }
  | { kind: 'tool'; id: string; toolKind: 'read'|'edit'|'delete'|'move'|'search'|'execute'|'think'|'fetch'|'switch_mode'|'other';
      title: string; status: 'pending'|'in_progress'|'completed'|'failed'; locations: { path: string; line?: number }[];
      output?: string /* cắt 20 KB */; diffs?: { path: string; added: number; removed: number; diffId: string }[] }
  | { kind: 'plan'; id: string; entries: { content: string; priority: string; status: 'pending'|'in_progress'|'completed' }[] }
  | { kind: 'permission'; id: string; toolCallId: string; title: string;
      options: { optionId: string; name: string; kind: 'allow_once'|'allow_always'|'reject_once'|'reject_always' }[]; resolved?: string }
  | { kind: 'subagent'; id: string; name: string; task: string; state: string }
  | { kind: 'auth'; id: string; state: 'unauthenticated' }
  | { kind: 'error'; id: string; message: string; retryable: boolean }
  | { kind: 'notice'; id: string; text: string };
```
- agy gửi `update_steps` với `rawInput.steps`, chuyển thành plan. Codex gửi `session_info_update._meta.codex.error` với `message` và `willRetry`, dùng thông báo an toàn và ánh xạ `willRetry` sang `retryable`.
- `-32000 Authentication required` hoặc `auth/status_update.state=unauthenticated` tạo item auth, đóng kết nối và cho phép **Đăng nhập trong terminal** qua v1. Claude có thể trả `authMethods: []` ngay cả khi đã đăng nhập. Không suy ra trạng thái từ danh sách đó.
- `toolKind`, `status`, permission option kind lấy thẳng từ schema ACP.
- Host giữ state chuẩn của từng phiên, gửi patch sang webview, throttle ~30 fps; cắt output; ảo hoá danh sách khi > 300 item.
- Lỗi rate limit/hết quota → item `error` + gợi ý "Mở phiên mới bằng tài khoản khác" (chưa tự chuyển).

## 6. Đặc tả UI (bám Claude Code extension)

1. **Tab phiên**: icon provider, `Provider · tài khoản`, chấm trạng thái (đang trả lời / chờ quyền / rảnh / lỗi), ×; `+` chọn tài khoản → phiên mới.
2. **Header**: tài khoản, plan, mini bar usage + đếm ngược reset (format v1, cập nhật trực tiếp từ rate limit ACP), chọn model, nút ⧉ Mở trong terminal, ⟲ Lịch sử phiên (`session/list` nếu agent hỗ trợ, nếu không thì phiên đã lưu của extension), đổi tài khoản = mở phiên mới cùng cwd. Khi chuyển sang TUI (§2), chỉ dùng ID do host giữ khớp `^[A-Za-z0-9._-]{1,128}$`, loại tiền tố `-`, `.` và `..` đứng riêng. Dùng Shell Integration với argv đã kiểm hoặc `quoteArgv` trước `sendText`.
3. **Danh sách tin nhắn**: markdown an toàn, code block có highlight + Copy + Chèn vào editor; thinking thu gọn mặc định; tool card một dòng (icon theo `toolKind`, tiêu đề, trạng thái), mở ra xem output; card sửa file có +/− và **Mở diff**; path click được mở file tại dòng; plan dạng checklist; subagent card; tự cuộn khi ở cuối, nút "↓ Tin mới" khi đã cuộn lên.
4. **Permission inline**: card ngay trong luồng, tự focus, phím `1/2/3/4` theo thứ tự option; nhiều yêu cầu thì xếp hàng. Khi nhận `$/cancel_request` đóng đúng card theo requestId. Với Codex ghi rõ từ chối có thể hủy lượt. Xác nhận riêng trước `allow_always`, nhất là `accept_execpolicy_amendment` có thể sửa quy tắc lâu dài.
5. **Ô nhập cố định dưới cùng**: textarea tự giãn (tối đa ~40% chiều cao), `Enter` gửi / `Shift+Enter` xuống dòng (cấu hình được); `@` chọn file (`workspace.findFiles` có giới hạn + cache) → resource link ACP; `/` gợi ý từ `available_commands_update`; dán ảnh nếu agent báo `promptCapabilities.image`; chip ngữ cảnh file đang mở + vùng chọn (tắt được); chọn mode từ `modes`/`current_mode_update` (không cho phép bypass); nút Gửi ↔ Dừng (`session/cancel`); gửi khi đang chạy: chỉ dùng `_session/steering` khi `_meta.steering.supported` và đã kiểm chứng, còn lại xếp hàng theo phiên. Tối đa một `session/prompt` đang chạy. agy coi prompt chồng là steer và trả lời prompt cũ ngay. Chờ response trước khi gửi tiếp. Hiện mode và cảnh báo CLI có thể sửa tệp ngoài editor, không có undo của VS Code. Hiển thị chỉ báo context %/token.
6. **Sidebar v1**: thêm nút 💬 (mặc định), ▶ vẫn mở TUI trong terminal VS Code; chấm "đang chạy" khi tài khoản có phiên đang trả lời. Setting `agentAccounts.defaultOpenMode`: `chat` (mặc định) | `terminal`.
7. **Theme/a11y**: chỉ biến `--vscode-*` + codicons; `aria-live="polite"` cho tin nhắn hoàn chỉnh (không đọc từng token); điều hướng bàn phím đầy đủ.

## 7. Bảo mật & tài nguyên (bổ sung checklist PLAN §8)
- CSP nonce; markdown không HTML; link `http(s)` mở qua host có xác nhận; `file:` chỉ trong workspace/cwd.
- Webview không nhận token, env, path ngoài workspace/cwd. Ảnh đính kèm ≤ 5 MB.
- CLI tự đọc, ghi và chạy lệnh theo sandbox và quyền hệ điều hành của nó. Đặt Claude và agy về `default`, Codex về `read-only` trước prompt, kiểm tra trước từng lượt, ngắt khi đổi mode ngoài dự kiến. Không bypass. Chọn permission theo kind, trả optionId gốc. Giới hạn path khi mở liên kết không ràng buộc công cụ của CLI. UI cảnh báo không có undo cho thay đổi ngoài editor. Diff lấy từ `tool_call.content[type=diff]`.
- Dùng `childEnv` và env tài khoản, gỡ override PLAN §2, các biến Orca, `CLAUDECODE`, `CLAUDE_CODE_PLUGIN_DIRS`, `CLAUDE_CODE_SSE_PORT` và ngữ cảnh phiên kế thừa. Xóa `ELECTRON_RUN_AS_NODE` trước khi adapter sinh CLI. Không sao chép hoặc liên kết credential.
- Ghi traffic ACP theo danh sách tên thao tác cho phép (bỏ payload, kể cả hai dạng auth và chuỗi bị chia giữa các chunk) vào output channel khi bật `agentAccounts.chat.logTraffic`. Gỡ `APP_SERVER_LOGS` và `CLAUDE_AGENT_LOGS` để không bật log thô của adapter.
- Đóng tab → `session/cancel` + kill tiến trình; deactivate → kill cây tiến trình; không tiến trình mồ côi (kiểm `ps`).
- Refresh usage sidebar sau mỗi turn kết thúc (debounce 30 s, tôn trọng backoff v1).

## 8. Các phase

| Phase | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| C0. Spike | Kết quả §4; fixture traffic ACP đã che trong `test/fixtures/chat/` | `docs/spikes-chat.md` có bảng Verified/Unverified/Contradicts + quyết định cung cấp adapter; login Claude mặc định chưa xác minh, xem B1 |
| C1. Gỡ terminal panel + lõi chat | Gỡ toàn bộ terminal panel (§3 dòng Terminal); `src/chat/{acpClient.ts, agents.ts + agents/<provider>.ts (launch spec và bundle ESM), session.ts, model.ts, patch.ts, panel.ts, serializer.ts, protocol.ts}`; webview chat tối thiểu (tab, danh sách, ô nhập, Gửi/Dừng) chạy với agent ACP giả lập test-only | Unit test reducer/patch/throttle, client không quảng bá fs/terminal, từ chối RPC tương ứng; integration: mở panel bên phải, gửi tin tới agent giả, permission, cancel, khôi phục sau reload; không còn tham chiếu mã hay dependency của panel v2 ngoài tài liệu lịch sử |
| C2. Claude | Adapter Claude thật, permission, cancel, mode/model, load/resume, rate limit trực tiếp, Mở trong terminal | Test fixture, smoke theo §4 trên cả 1.95.0, đo mtime .claude.json và số file backups/ trước và sau |
| C3. Codex | Adapter Codex thật, như C2 | Test fixture, smoke tại chỗ theo §4, quan sát xung đột refresh |
| C4. Antigravity | `agy acp`, như C2 trong phạm vi tài khoản cho phép | Test fixture, smoke System default theo §4 khi được phép |
| C5. UI hoàn chỉnh | §6 đầy đủ: markdown/highlight, tool/diff/plan/subagent card, @file, /lệnh, ảnh, mode, context %, lịch sử, Alt+K | Ảnh 3 theme (Dark+, Light+, High Contrast) với phiên dài có tool/diff/permission (agent giả) trong `docs/reviews/chat-c5/`; 0 lỗi CSP |
| C6. Tích hợp & đóng gói | Nút 💬 sidebar, `defaultOpenMode`, refresh usage sau turn, Workspace Trust, README/CHANGELOG 0.3.0, VSIX ≤ 5 MB, cài vào VS Code sạch | `pnpm package` không cảnh báo; integration 1.95.0 + stable |

## 9. Ngoài phạm vi
Tự chuyển tài khoản khi chạm giới hạn, chuyển ngữ cảnh giữa provider, checkpoint/rewind/fork, quản lý MCP server từ UI, Copilot và agent ACP tuỳ chỉnh (thiết kế để thêm sau: chỉ cần một launch spec mới).

## 10. Rủi ro
| Rủi ro | Giảm thiểu |
|---|---|
| Giấy phép | Claude Agent SDK độc quyền. VSIX chỉ dùng nội bộ, kiểm lại NOTICE và nội dung VSIX khi nâng pin. |
| Ghi cấu hình Claude và refresh đồng thời | Adapter Claude gọi auth status khi initialize và mỗi prompt, kiểm mtime và backups/ ở C2. C3 theo dõi nhiều app-server cùng tài khoản giữa chat, polling v1 và TUI. Khi smoke chỉ chạy lần lượt. |
| Adapter/CLI đổi phiên bản | Kiểm --version lúc mở. Claude Code ≥ 2.1.327 với adapter 0.118.1. Codex ACP 2.16.1 khai báo @openai/codex ^0.178.0, C0 thử 0.179.0. Báo lệch bản đã thử, không suy diễn bản tối thiểu Codex. |
| Phần mở rộng ngoài chuẩn (`_claude/rateLimit`, steering) đổi | Coi là tuỳ chọn: thiếu thì quay về polling v1 / xếp hàng |
| Stream lớn làm lag webview | Patch + throttle + cắt output + ảo hoá |
| Tài khoản agy "not eligible" trên máy dev | Fixture từ lỗi thật + schema ACP; smoke chỉ tới mức tài khoản cho phép |

## 11. Nhật ký thay đổi
- 2026-12-21: Viết lại theo cách Tern làm (ACP cho cả 3 provider qua adapter `claude-agent-acp`/`codex-acp` và `agy acp`). Thay `docs/PLAN-terminal-ui.md` (terminal panel bị gỡ ở C1).
- 2026-12-21 · [C0](spikes-chat.md) xác minh cả ba provider, chưa đổi code. Cập nhật cho §3 và C1: ghim SDK 2.15.0 với `client().connectWith(ndJsonStream(...), …)` (không xuất `ClientSideConnection`), bundle ESM `dist/agents/{claude,codex}.mjs` thay CJS, ghim adapter 0.118.1 và 2.16.1. Giữ một tiến trình mỗi phiên để cô lập, dù cả ba tạo được hai phiên. Dùng `session/load` để phát lại, đọc `configOptions`, `auth/status_update` và `quota/status_update` khi có. agy chạy được, hai cờ thư mục vẫn chạm kho chung, M2 tiếp tục mở. Claude CLI tự refresh và thay symlink trong home thử bằng file riêng. Không dùng lại cách symlink cho smoke sau. Xem §6 của spike về giới hạn và đề xuất. Hai file kế hoạch đã có trong `e5d8ec0`.
- 2026-12-21 · C1 áp dụng toàn bộ đề xuất [C0 §6](spikes-chat.md#6-đề-xuất-sửa-plan-chat) vào §3–§8. Ba gói ACP ghim trong devDependencies, bundle khi build, không cài runtime. Giới hạn cwd chat ở thư mục workspace tin cậy để không mặc định cấp quyền đọc HOME khi chưa mở thư mục. Dùng khóa tab ngẫu nhiên trong webview và đối chiếu metadata phiên phía host khi khôi phục. Chặn thao tác ghi và tạo terminal của host cho tới khi người dùng xác nhận.
- 2026-12-21 · [Hợp đồng C1](chat-contracts.md) chốt registry, protocol và phạm vi C2–C5. Thêm switch_mode theo SDK. C1 hiển thị tối đa 300 item mỗi trang, C5 hoàn thiện cuộn danh sách dài. Kiểm tra đường dẫn, xác nhận và undo của host chỉ áp dụng cho RPC client nhận được. Ba CLI có thể tự chạy công cụ ngoài host. [Review C0](reviews/chat-c0.md) đến trong C1, để vòng sửa riêng theo phân công. C1 chỉ kiểm bằng home trống và CLI giả.

- 2026-12-21 · [Sửa review C0](reviews/chat-c0.md) trên C1. §4 thay toàn bộ hướng dẫn smoke trước, kể cả đề xuất cuối spike. Chủ dự án chốt VSIX cá nhân/nội bộ do giấy phép SDK. Gỡ ChatHost vì CLI tự chạy công cụ, giữ kiểm tra link và dùng agent giả stdio để thử tiến trình. Dùng connect cho phiên dài. Đưa sớm luồng đăng nhập và chuyển TUI của §6 vào vòng sửa, luôn tắt daemon khi resume Codex cô lập dù ▶ cho phép bật. Gửi sau giữ một yêu cầu mỗi phiên, bỏ khi hủy hoặc lỗi. Chặn ID dạng option và hard link tệp cấu hình để tránh bí danh credential. m7 dùng fixture tổng hợp đánh dấu riêng, giữ nguyên dữ liệu C0 đã che. Chỉ bổ sung mẫu thật khi đủ điều kiện §4, không cho phép ghi tệp để lấy diff. Không smoke có credential vòng này.

- 2026-12-21 · [Sửa review C1](reviews/chat-c1.md) và [đóng băng hợp đồng C2–C5](chat-contracts.md). Đưa sớm phần host chung cho header, quota trực tiếp, chọn mode/model, đính kèm, diff, lịch sử, chèn code, Alt+K và lệnh mở terminal. Ghim devDependencies markdown-it, highlight.js, @types/markdown-it, diff để đóng băng manifest, lockfile và build. C5 hoàn thiện giao diện. Bổ sung §7 theo review, sau khi mở ở default hoặc read-only, cho chọn thêm plan khi Claude/agy quảng bá, kiểm mode đã chọn trước từng lượt và ngắt nếu đổi ngoài dự kiến. Giới hạn tổng ảnh 5 MiB mỗi lượt. Linux giữ daemon Codex dùng chung và worker. Khôi phục lịch sử phát hành 0.2.0 trong CHANGELOG theo m2 dù §3 gỡ tài liệu terminal panel. Giữ patch thay item ở n1 để che được mẫu bị chia giữa chunk. Mỗi nhánh ghi `docs/chat-log/<nhánh>.md` để người gộp chép vào đây. Chủ dự án đồng ý smoke System default theo §4 cho C2–C4. Vòng sửa C1 không smoke có credential.
