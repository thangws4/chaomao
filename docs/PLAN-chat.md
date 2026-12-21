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
  | { kind: 'subagent'; id: string; name: string; task: string; state: SubagentState }
  | { kind: 'auth'; id: string; state: 'unauthenticated' }
  | { kind: 'error'; id: string; message: string; retryable: boolean }
  | { kind: 'notice'; id: string; text: string };
```
- agy gửi `update_steps` với `rawInput.steps`, chuyển thành plan. Codex gửi `session_info_update._meta.codex.error` với `message` và `willRetry`, dùng thông báo an toàn và ánh xạ `willRetry` sang `retryable`.
- `-32000 Authentication required` hoặc `auth/status_update.state=unauthenticated` tạo item auth, đóng kết nối và cho phép **Đăng nhập trong terminal** qua v1. Claude có thể trả `authMethods: []` ngay cả khi đã đăng nhập. Không suy ra trạng thái từ danh sách đó.
- `toolKind`, `status`, permission option kind lấy thẳng từ schema ACP.
- Host giữ state chuẩn của từng phiên, gửi patch sang webview, throttle ~30 fps; cắt output; ảo hoá danh sách khi > 300 item.
- Claude và Codex báo thử lại khi bị giới hạn tạm thời. Chỉ khi có dấu hiệu hết hạn mức mới báo lỗi quota và gợi ý "Mở phiên mới bằng tài khoản khác". Không tự chuyển.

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
- CLI tự đọc, ghi và chạy lệnh theo sandbox và quyền hệ điều hành của nó. Khi mở hoặc nạp phiên, đặt Claude và agy về `default`, luôn xác nhận `read-only` cho Codex qua set_mode. Sau đó Claude và agy có thể đổi giữa default và plan theo lựa chọn của người dùng trên bộ chọn hoặc thẻ quyền. Host lọc quyền theo allowedModes, kiểm tra trước từng lượt và ngắt khi đổi mode ngoài dự kiến. Không bypass. Chọn permission theo kind, trả optionId gốc. Giới hạn path khi mở liên kết không ràng buộc công cụ của CLI. UI cảnh báo không có undo cho thay đổi ngoài editor. Diff lấy từ `tool_call.content[type=diff]`.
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

- 2026-12-21 · [Sửa review C1](reviews/chat-c1.md) và [đóng băng hợp đồng C2–C5](chat-contracts.md). Đưa sớm phần host chung cho header, quota trực tiếp, chọn mode/model, đính kèm, diff, lịch sử, chèn code, Alt+K và lệnh mở terminal. Ghim devDependencies markdown-it, highlight.js, @types/markdown-it, diff để đóng băng manifest, lockfile và build. C5 hoàn thiện giao diện. Bổ sung §7 theo review, sau khi mở ở default hoặc read-only, cho chọn thêm plan khi Claude/agy quảng bá, kiểm mode đã chọn trước từng lượt và ngắt nếu đổi ngoài dự kiến. Giới hạn tổng ảnh 5 MiB mỗi lượt. Linux giữ daemon Codex dùng chung và worker. Khôi phục lịch sử phát hành 0.2.0 trong CHANGELOG theo m2 dù §3 gỡ tài liệu terminal panel. Giữ patch thay item ở n1 để che được mẫu bị chia giữa chunk. Nhật ký riêng của từng nhánh đã được gộp vào đây. Chủ dự án đồng ý smoke System default theo §4 cho C2–C4. Vòng sửa C1 không smoke có credential.

### Nhật ký các nhánh trước khi gộp

Các mục dưới đây ghi kết quả tại thời điểm của từng nhánh. Phần sau gộp ở cuối nhật ký cập nhật cách xử lý các finding và kết quả smoke Claude.

### Nhánh `chat-c2` (claude) · C2 · Claude · 2026-12-21

#### Thay đổi

- Giữ bundle ESM `@agentclientprotocol/claude-agent-acp` 0.118.1, SDK 2.15.0 và launch spec của C1. Kiểm phiên bản Claude Code từ 2.1.327, kể cả biên prerelease. Không thêm dependency.
- Hook riêng từng phiên nhận hai dạng auth, quota và `_claude/rateLimit`. Chỉ đưa tên gói đã kiểm và cửa sổ hạn mức sang header/sidebar. Không gọi thêm API usage. Dừng khi mất đăng nhập hoặc khi adapter báo nguồn API key, gateway hay backend ngoài gói. Lỗi quota qua mã ACP, `data.errorKind` hoặc từ chối trong metadata đều có gợi ý đổi tài khoản.
- Dùng `usage_update.used/size` cho context. Nếu thiếu cập nhật trong lượt thì dùng `_meta.quota.token_count.totalTokens` hoặc tổng từ response, giữ kích thước đã biết. C5 chỉ tính phần trăm khi kích thước dương. Trong `claude-perm`, context cuối là 16.150/1.000.000 dù tổng lượt tính cả lần gọi tool là 32.005. Không cộng thêm `model_usage`.
- Kiểm thử bằng fixture C0, agent giả stdio và bundle thật với CLI giả. Kịch bản riêng kiểm quyền theo optionId, xác nhận riêng khi cho phép lâu dài, lỗi quota, subagent, mất đăng nhập. Các đường cho phép đều tổng hợp, không thực thi công cụ. Integration qua Extension Host và CDP kiểm mode trước prompt, phản hồi, gói và hạn mức sidebar, sau đó kiểm PID adapter đã dừng khi CLI nhận `--resume` với đúng ID, cwd và env. Tài khoản kiểm thử được gỡ khỏi danh sách trước reload.

#### Đối chiếu PLAN và hợp đồng

- Theo chính sách bắt buộc của [hợp đồng](chat-contracts.md) và PLAN-chat §6–7, chỉ cho chọn `default` và `plan` khi ACP quảng bá. Không bật `acceptEdits`, `auto` hay bypass dù đề bài C2 có nêu. Giữ `allowDangerouslySkipPermissions: false` cả new/load.
- Dùng `session/load` để phát lại khi khôi phục và `claude --resume` để chuyển sang TUI theo §2. Host C1 không gọi RPC `session/resume` riêng vì RPC đó không phát lại lịch sử.
- Với `clientCapabilities: {}`, adapter thể hiện subagent qua tool Agent/Task. Gộp các phần cập nhật theo toolCallId và hỗ trợ cả `subagent_update` chuẩn. Thử qua stdio cho thấy SDK ghim từ chối hai tag AIR riêng của Tern (`subagent_spawned`, `subagent_state_update`) với -32602 trước khi đến hook. Không thay SDK hay sửa client chung.

#### Smoke và kiểm tra

Smoke Claude System default **hoãn theo quy tắc 4**. Có hai tiến trình Claude Code cùng người dùng đã chạy từ trước, không có `CLAUDE_CONFIG_DIR`. Giữ nguyên cả hai. Không chạy CLI hoặc adapter với credential, 0/5 prompt thật. Chưa kiểm được đăng nhập, refresh, load và TUI thật trên tài khoản này.

Đối chứng không đăng nhập trên Electron VS Code 1.95.0, Linux, `--ozone-platform=x11`, Claude Code 2.1.353 và HOME trống riêng. Dùng launch spec sản phẩm và bundle thật, không sao chép hay liên kết credential. Phiên sinh thẻ auth và dừng như dự kiến, không gửi prompt. Kiểm tên biến của hai CLI con qua `/proc`, không thấy override PLAN §2, Orca, CLAUDECODE, CLAUDE_CODE_PLUGIN_DIRS hay ELECTRON_RUN_AS_NODE. Không có credential trong HOME tạm, không còn tiến trình theo cwd tạm hoặc bundle C2.

Metadata System default ngày 21/12/2026, giờ Bangkok, chỉ đọc để kiểm điều kiện và đối chiếu trước/sau đối chứng.

| Mốc | mtime credential | expiresAt | Còn lại | mtime ~/.claude.json | Số file backups/ |
|---|---|---|---|---|---|
| 07:08:44 | 06:35:02.325 | 14:35:02.294 | 446 phút | 06:55:06.682 | 5 |
| 07:08:46 | 06:35:02.325 | 14:35:02.294 | 446 phút | 06:55:06.682 | 5 |

Không quan sát thấy refresh. Không dùng profile Orca, không login/logout.

Kiểm lại lúc 07:12:09 sau integration, còn 442 phút và cả hai tiến trình cũ vẫn chạy. Các mốc sửa và số backup không đổi. Không còn tiến trình của C2, đã dọn thư mục tạm.

`pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. Vitest 19 file, 156 test đạt, bỏ qua 1 test dành riêng Windows. `xvfb-run -a pnpm test:integration` đạt trên 1.95.0 và stable 1.151.1 với X11.

### Nhánh `chat-c3` (codex) · C3 · Codex · 2026-12-21

Nhánh `chat-c3`, Linux x64. Dùng bộ ghim của C1, không thêm dependency. Không sửa file chung.

#### Thực hiện

- Dùng factory Codex với bundle ESM và `CODEX_PATH`. Giữ cơ chế yêu cầu `read-only` của Session trước prompt, kể cả khi load. Kiểm launcher npm cần Node trước khi dò phiên bản, thêm nhận diện shim Windows. Windows mới thử bằng fixture, chờ C6 kiểm trên hệ điều hành thật.
- Đọc gói từ `_auth/status_update` theo danh sách PlanType, chỉ lấy hai meter chính của pool codex từ `quota/status_update`. Chuẩn hóa thời gian về phút và epoch ms, giữ % đã dùng. Không suy ra hết quota từ credits. Giữ `usage_update` cho context, không thay bằng `_meta.quota.token_count` tích lũy. Sidebar và header dùng chung dữ liệu trực tiếp của C1 đến khi polling có kết quả mới.
- Phân loại lỗi ACP -32003, 429, codexErrorInfo và lỗi quota dạng chữ. Hiển thị thông báo an toàn, gợi ý đổi tài khoản. Cập nhật cùng một lỗi khi Codex thử lại trong lượt, tách các lượt khác nhau. Nhận trạng thái đóng, lưu trữ, lỗi hệ thống. Trạng thái active/idle và waitingOnApproval vẫn do prompt và request quyền thực tế quyết định.
- Giữ plan ACP, chuyển thêm `update_steps` theo toolCallId. Lọc hai dòng Account và Session trong phản hồi cục bộ một chunk của `/status` trên 2.16.1. Không gợi ý `/logout`. Hợp đồng C1 không có hook kiểm prompt đi, vì vậy lệnh gõ tay vẫn do CLI xử lý. Không thử lệnh đó.
- Test dùng fixture C0, agent stdio và integration riêng. Integration thay CLI giả của runner trong HOME tạm bằng app-server giả nói chuyện với bundle thật. Kiểm `turn/start` dùng readOnly, networkAccess false, on-request và user. Kiểm plan, quota đổi trên sidebar, xác nhận modal VS Code trước khi gửi đúng execpolicy amendment, lọc /status và chuyển terminal sau khi PID adapter đã thoát. Dù bật useDaemon, resume tài khoản cô lập vẫn có `--no-daemon`, đúng cwd và home.

#### Smoke tại chỗ

Codex System default, CLI 0.179.0, codex-acp 2.16.1 chạy bằng Electron VS Code 1.95.0. Dùng launchSpec, childEnv và cwd tạm, bỏ CODEX_HOME và CLAUDE_CONFIG_DIR. Chọn gpt-5.6-luna theo C0. Hợp đồng chỉ cho chọn model, không đổi reasoning effort, không xác nhận được low. Không có bảng giá ACP để xác nhận thứ tự chi phí. Tổng 5/5 prompt, hai yêu cầu quyền đều trả reject_once, không tạo tệp. Không có refresh hay xung đột quan sát được khi chạy lần lượt. Không thử đồng thời trên cùng tài khoản.

Mtime auth.json trước và sau **từng hàng** là `2026-12-19T15:26:41.719Z`. Tuổi last_refresh tính bằng giờ, làm tròn ba chữ số.

| Phép thử | Trước | Sau | Kết quả |
|---|---:|---:|---|
| Bản thử ban đầu, new và 3 prompt | 32.672 | 32.675 | Trả lời đúng, có quota và context, reject hủy lượt, session/cancel hủy lượt tiếp theo |
| Load | 32.675 | 32.676 | Có lịch sử, chỉ đọc |
| Resume ACP | 32.676 | 32.676 | Chỉ đọc, không phát lại |
| List để tìm phiên theo cwd | 32.724 | 32.724 | Đóng adapter. Tên script tạm trùng module Python pty, dừng trước khi chạy TUI |
| List sau khi đổi tên script | 32.728 | 32.728 | Tìm lại phiên, đóng adapter |
| TUI trong PTY, không prompt | 32.728 | 32.729 | Thấy lại lịch sử của phiên ACP |
| Bỏ override env, new và 1 prompt | 32.759 | 32.761 | Adapter mở mode khác, host gọi set_mode trước idle, chỉ đọc, model đúng, stream, quota, context, list và 49 lệnh sau lọc |
| Bỏ override env, load và 1 prompt | 32.761 | 32.763 | Có lịch sử, chỉ đọc, nhận yêu cầu quyền và reject_once, tool không tạo tệp, cancelled |
| Bỏ override env, resume ACP | 32.763 | 32.765 | Chỉ đọc, không phát lại |
| Bản cuối, list | 32.798 | 32.799 | Tìm lại lịch sử trong cwd thử |
| Bản cuối, load không prompt | 32.799 | 32.800 | Ban đầu báo read-only, vẫn gửi set_mode, mở đúng lịch sử và idle |

Kiểm tên biến qua /proc của CLI con trong mỗi lần chạy. Không thấy biến bị cấm theo §4. Kiểm ps theo cwd và adapter sau từng lần, không còn con của smoke. Giữ nguyên hai tiến trình dùng chung 445863 và 445954. Không sao chép hay liên kết credential, không đăng nhập, đăng xuất hoặc yêu cầu refresh. CLI lưu lịch sử tại chỗ theo §4.

#### Điều chỉnh và giới hạn

- Bản thử đặt thêm CODEX_CONFIG và INITIAL_AGENT_MODE để áp read-only ngay ở thread/start. Test cô lập env C1 yêu cầu vắng cả hai. Đã bỏ, giữ đường ACP duy nhất như hợp đồng và smoke lại. Chính sách được xác nhận trước prompt, không giả định mode khi vừa tạo thread.
- Integration bắt thêm ca quyền khôi phục. Khi thread trả readOnly, adapter 2.16.1 có thể giữ restoredPermissions và bỏ cả sandboxPolicy, approvalPolicy và approvalsReviewer khỏi turn/start. Chỉ set_mode khi tên mode khác là chưa đủ. Hook open giữ danh sách lựa chọn qua sink.header, bỏ trường modes khỏi kết quả mở trước khi Session đọc để buộc xác nhận lại. Bỏ qua current_mode_update trước khi open kết thúc. Cách này dựa vào thứ tự hook C1, khi gộp có thể thay bằng một cờ yêu cầu xác nhận mode trong LaunchSpec nếu đổi hợp đồng. Đã hết ngân sách prompt nên kiểm bản cuối bằng load thật không prompt và turn/start với CLI giả.
- Riêng smoke TUI System default dùng `codex --no-daemon resume <id>` để không tạo daemon trên home thật. Sản phẩm giữ `codex resume <id>` cho System default theo §6. Không cấp quyền thật để lấy diff. Các ca cho phép dùng agent hoặc CLI giả.
- Không đổi mô hình khôi phục. Host dùng session/load khi cần lịch sử. Kiểm session/resume trực tiếp bằng SDK trên kết nối mới. Không dùng nó để dựng lại UI trống.

#### Kiểm tra cuối

- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. Vitest chạy 19 file, 155 test đạt, 1 bỏ qua theo nền tảng. Trong đó 11 test mới của C3 đều đạt.
- `xvfb-run -a pnpm test:integration` đạt trên VS Code 1.95.0 và stable 1.151.1, cả hai dùng `--ozone-platform=x11` và HOME tạm. Không cài vào VS Code thật.

### Nhánh `chat-c4` (agy) · C4 · Antigravity · 2026-12-21

#### Phạm vi

- Chat chỉ chạy `agy acp` cho System default. Factory chặn cả env cô lập khi chủ máy đã bật thử nghiệm terminal v1. Không thêm cờ thư mục, quyền tự động hay thao tác đăng nhập. Cổng M2 vẫn mở.
- Dùng vòng đời C1 cho new/load, list, mode default/plan, chọn model từ configOptions, quyền và cancel. Theo §6.5, giữ một prompt đang chạy và một lượt chờ. agy có thể kết thúc prompt cũ ngay khi nhận prompt chồng. Chỉ gửi lượt chờ sau end_turn và bỏ khi hủy hoặc lỗi. Không quảng bá thêm capability.
- Nhận tên gói đã lọc từ tier khi new/load. Context lấy từ usage_update. Hạn mức tài khoản lấy qua `agy usage --json` của v1. Gộp các lượt của mọi tab System default trong 30 giây. Kiểm trust, focus, cài đặt polling và trạng thái lần đọc trước. Lần đọc v1 mới thay lịch đã hẹn. Khi lỗi hoặc timeout, chờ v1 tự retry theo backoff.
- Nhớ toolCallId khi tên update_steps đến trước rawInput. Dùng các bước hợp lệ gần nhất cho plan, giữ nhãn thất bại và bỏ qua. Với invoke_subagent, chỉ hiển thị khởi chạy thành công và vai trò. Với subagent_update, cập nhật tại chỗ theo phiên con. Không đọc transcript, DB hoặc prompt riêng của trợ lý con. Chưa thấy subagent thật trong smoke.
- Lỗi -32000, yêu cầu đăng nhập dạng văn bản và trạng thái unauthenticated dẫn tới item auth. Phân biệt eligibility, kể cả trong error.data.message và notice. Bỏ nội dung riêng và URL xác minh. Kiểm bằng fixture C0 agy-main, agy-file, agy-perm, agy-load, mẫu lỗi usage v1 và kịch bản tổng hợp trong `test/fakes/scenarios/agy/turns.mjs`.
- Không thêm dependency. Không sửa file chung, fixture C0 hoặc nhật ký PLAN-chat.

#### Smoke System default trên Linux

Dùng cwd tạm trống, HOME thật, bỏ CLAUDE_CONFIG_DIR và CODEX_HOME, env sản phẩm. Hai lần xem help trước smoke không làm đổi các mốc bên dưới. Chạy Session và factory đã bundle trên runtime Node của VS Code 1.95.0 với X11, thêm cờ tắt telemetry và chuyển log CLI sang /dev/null như C0. Kiểm tên biến trong /proc của cả ba tiến trình ACP, không thấy override bị cấm. Các CLI chạy lần lượt. Chọn Gemini Hydrogen và thought_level low được quảng bá, không có bảng giá trong ACP.

| Lần thử | Kết quả | Mtime keyring chung trước → sau (UTC) |
|---|---|---|
| New, prompt 1–2 | Mode default, có plan, tier và context. Trả đúng câu ngắn. Lượt yêu cầu hỏi quyền cho printf chưa kết thúc sau 45 giây, harness đóng phiên. Không có lỗi auth. | 20/12 22:48:13.163 → 21/12 00:05:13.220 |
| New và list, 0 prompt | Tìm lại đúng một phiên trước trong cwd tạm. | 21/12 00:05:13.220 → giữ nguyên |
| Load, prompt 3–4 | Phát lại hai câu người dùng và câu trả lời đầu. Cancel sau khoảng 450 ms trả cancelled. Từ chối yêu cầu tạo tệp bằng reject_once, tool failed, lượt end_turn. Cwd vẫn trống. | 21/12 00:05:13.220 → giữ nguyên |
| Usage sau khi đóng ACP | Adapter v1 trả ok với một cửa sổ. | 21/12 00:05:13.220 → giữ nguyên |
| TUI qua PTY, 0 prompt | Help có --conversation và alias --resume. Thử --conversation bằng ID ACP tại cùng cwd sau khi đóng ACP. Phát hiện chuỗi yêu cầu đăng nhập trước khi xác nhận lịch sử. Dừng smoke, báo chủ dự án, không thử lại. | 21/12 00:05:13.220 → giữ nguyên |

Tổng cộng 4/5 prompt, không cấp quyền. Mtime credential-user-scope giữ nguyên 08/12 17:01:29.979 UTC trong mọi lần thử. Không có file antigravity-oauth-token ở thư mục agy mặc định trước và sau. Keyring dùng chung đổi mtime một lần. Chỉ kiểm metadata nên không xác định được CLI có refresh token hay không. Không đọc nội dung keyring, sao chép credential, tự refresh, login hay logout. Đã kiểm ps, không còn agy hoặc tiến trình của cwd tạm, đã dọn thư mục tạm. Không lưu traffic thật.

#### Khác biệt và lưu ý khi gộp

- Giữ ẩn nút chuyển terminal theo canResume. Phiên agy có metadata Antigravity nhận thông báo chưa xác minh được mở đúng phiên. Chưa thể kết luận về login TUI từ phép thử này.
- C4 dùng hook turn và lệnh refresh theo tài khoản để đi qua UsageService. Factory không nhận account hoặc lifetime, nên dùng WeakMap theo đối tượng env của adapter để nối lịch dùng chung mà không đưa mã tài khoản vào biến môi trường. Timer thuộc tài khoản, unref và hủy khi xóa tài khoản hoặc bắt đầu đọc usage. C6 nên chuyển lịch này vào UsageService khi có hook kết thúc lượt chung, tránh chạy hai lịch. Khi mất focus ở thời điểm hẹn, bỏ lượt cập nhật và để v1 tiếp tục polling.
- Hợp đồng classify chỉ nhận auth hoặc quota. Với lỗi RPC eligibility, host còn thêm thông báo lỗi chung sau thông báo cụ thể của agy, có thể kèm gợi ý thử lại. Có thể bổ sung cách trả lỗi đã lọc ở host khi gộp. Với notice, chỉ hiện lỗi cụ thể.

#### Kiểm tra cuối

- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. 20 file test, 155 ca đạt, bỏ qua một ca shell chỉ chạy trên Windows.
- `xvfb-run -a pnpm test:integration` đạt trên VS Code 1.95.0 và stable 1.151.1 với `--ozone-platform=x11`. Tab riêng C4 hiển thị plan, subagent, lỗi eligibility và hành động đăng nhập qua CLI giả. Đóng tab trước khi kiểm reload hai tab ban đầu.

### Nhánh `chat-c5` (ui) · C5 · Giao diện chat · 2026-12-21

Áp dụng [PLAN-chat §6](PLAN-chat.md) và [hợp đồng C1](chat-contracts.md). Chỉ thay tệp thuộc nhánh ui. Không thêm dependency. Người gộp kiểm thông báo giấy phép của markdown-it, các gói phụ thuộc được bundle và highlight.js ở C6.

#### Kết quả

- Tab theo tài khoản kèm trạng thái, quota và đếm ngược theo v1, mode, model, lịch sử và chuyển sang terminal theo khả năng của phiên. Nút đổi tài khoản mở phiên mới cùng thư mục.
- Markdown dùng token của markdown-it với HTML tắt. Preact dựng các phần tử cho phép, không tải ảnh trong phản hồi. Chỉ dùng màu và phông của VS Code, codicons và biểu tượng provider v1. Khối mã có highlight, sao chép và chèn vào vùng chọn. Thẻ công cụ có vị trí, kết quả và số dòng thêm, xóa. VS Code mở diff gốc từ hai tài liệu ảo.
- Kế hoạch, suy nghĩ thu gọn, trợ lý phụ, đăng nhập, lỗi và thông báo. Đưa focus vào yêu cầu quyền đầu tiên, phím 1–4 theo thứ tự gốc. Host xác nhận riêng lựa chọn luôn cho phép. Codex có cảnh báo từ chối có thể hủy lượt.
- Nháp và tệp riêng cho từng tab. Tìm tệp theo @ có giới hạn và cache, gợi ý lệnh /, dán ảnh theo capability, chip tệp hoặc vùng chọn cần bấm để đính kèm. Alt+K đưa văn bản vào nháp. Giữ một lượt chờ, không gửi steering. Chỉ xóa phần nháp host đã nhận. Thêm hai message riêng UI là copy và submitted.
- Mỗi trang tối đa 300 mục. Cố định điểm cuối trang khi cuộn lên, cho phép quay lại cuối. Vùng aria-live chỉ nhận tin trợ lý hoàn chỉnh. C1 đã sửa các finding chung của [review C1](reviews/chat-c1.md) trước khi tách nhánh. C5 giữ kiểm thử m3 khi gửi đồng thời với đổi tab. Khi xem ảnh lần đầu phát hiện màu code bị chìm ở High Contrast, đã sửa và chụp lại.

#### Phạm vi và kiểm tra

- Chọn phân trang theo đề bài C5 thay cho ảo hóa liên tục ở §5. Giới hạn highlight ở 50.000 ký tự mỗi khối để tránh khóa luồng giao diện, vẫn hiển thị mã dài dạng văn bản. Sao chép và chèn tối đa 100.000 ký tự mỗi thao tác. Sidebar, defaultOpenMode và refresh sau lượt thuộc C6 theo §8 và bảng quyền sửa.
- Chỉ dùng agent giả stdio, HOME và workspace tạm, Xvfb và --ozone-platform=x11. Không smoke, chạy CLI hay adapter thật, truy cập credential, đăng nhập hoặc refresh OAuth. Giữ nguyên runner chung. Do host.mjs mặc định khởi động hai adapter thật trước suite, các lần chạy C5 dùng NODE_OPTIONS với hook Node tạm bỏ duy nhất lời gọi checkBundles trong bộ nhớ. Kết quả dưới đây không kiểm chứng initialize hai adapter. Lệnh mặc định không có hook vẫn chạy bước đó.
- pnpm typecheck, pnpm lint, pnpm test và pnpm build đều đạt. Vitest có 149 test đạt và 1 bỏ qua theo nền tảng.
- Chụp bằng xvfb-run -a node test/integration/screenshots.mjs --chat sau build trên 1.95.0. [Dark+](reviews/chat-c5/dark.png), [Light+](reviews/chat-c5/light.png), [High Contrast](reviews/chat-c5/contrast.png) đều có phiên dài, tool, diff và quyền. CDP ghi nhận 0 lỗi CSP và 0 lỗi webview. Các cửa sổ quota và tên gói trên ảnh là dữ liệu tổng hợp do test gửi qua patch vì agent giả agy không có quota tài khoản. Mở trong terminal bị vô hiệu hóa theo canResume của agy.
- xvfb-run -a pnpm test:integration đạt trên VS Code 1.95.0 và stable 1.151.1 với phạm vi agent giả nêu trên. Đã kiểm tra hai bản diff, cột mở diff, undo sau chèn, cấu hình Enter, lệnh và tệp, ảnh, hàng đợi gửi, rút quyền theo ID, reload và dọn tiến trình. Kiểm tra ps sau cùng không còn tiến trình thử nghiệm hay adapter của C5.

### 2026-12-21 · Sửa sau gộp trên main từ 365cbe7

- [C2](reviews/chat-c2.md) M1 và [C3](reviews/chat-c3.md) m1 thay đổi [hợp đồng](chat-contracts.md). Host lọc quyền đổi mode, giữ quyền từ chối và đặt mode dự kiến ngay khi người dùng chọn một đích hợp lệ. Claude cho phép EnterPlanMode và duyệt thủ công ExitPlanMode. Ẩn cả lựa chọn ghi có thể kèm setMode(acceptEdits). agy nhận đích tường minh trên thẻ switch_mode, mới kiểm bằng dữ liệu tổng hợp. Đổi mode trái quyết định vẫn ngắt phiên. Codex luôn xác nhận read-only qua set_mode khi mở hoặc nạp, bỏ việc sửa kết quả open. Hộp xác nhận quyền dài hạn nêu cả phạm vi phiên hiện tại và các phiên sau.
- C2 m1–m3, n2–n3 và C3 m2, n1–n2. Phân biệt lỗi tạm thời với hết hạn mức bằng mã có cấu trúc, tránh lặp thông báo Codex khi cùng pool vẫn hết. Cấu hình Claude dùng API key hoặc gateway dừng bằng lỗi riêng. Nhận tên gói có tiền tố Claude, dùng khóa extra_usage và nhãn Codex theo polling v1, bỏ cửa sổ hết hạn. Smoke cho thấy adapter ưu tiên utilization_precise nên đồng bộ cách đọc này ở v1 khi có giá trị hợp lệ. Giữ utilization khi thiếu trường chính xác. Không thay luồng OAuth.
- [C4](reviews/chat-c4.md) m1–m3 và n1–n2, C2 n1. Báo eligibility một lần cho lỗi RPC, không gợi ý thử lại. Tách thời điểm nhận gói khỏi thời điểm đo hạn mức. Giữ tier agy khi polling thiếu gói và giữ nguyên trạng thái, lỗi và tuổi dữ liệu khi chỉ nhận tier. Bỏ thông báo chuyển terminal lặp trong transcript. Provider gửi mã máy của trợ lý phụ, webview dịch.
- C4 n3. Nhật ký cũ chỉ xác nhận không cấp quyền khi thử printf. Không có dữ liệu lưu để xác định có thẻ quyền, đã trả phương án nào hoặc PTY agy có DBUS_SESSION_BUS_ADDRESS và ngữ cảnh keyring hay không. Không suy diễn từ môi trường hiện tại. Không thử lại agy. M2 và resume TUI agy vẫn chưa xác minh.
- [C5](reviews/chat-c5.md) M1–M2, m1–m2, n1–n2 và M1 của C3/C4. Giữ tên tab đầy đủ, kiểm nút gửi và nút resume bị khóa cho agy. Enter trên lệnh đã khớp gửi theo cài đặt, Tab vẫn hoàn thành. Tìm @ theo đường dẫn, áp dụng các khóa true của files.exclude và search.exclude, luôn bỏ node_modules. Hỗ trợ một nhóm lựa chọn trong glob loại trừ, bỏ dạng ngoặc lồng. Cuộn lên không báo tin mới cho cập nhật cùng mục, cuộn về cuối trang chứa đuôi phiên bật lại tự cuộn. Host trả submitted=false khi bỏ yêu cầu để giữ nháp. C5 n3 giữ bundle hiện tại, kiểm ThirdPartyNotices ở C6.
- Gộp nhật ký bốn nhánh và bỏ phân quyền sửa song song. Không đổi dependency, manifest hoặc phạm vi C6.

#### Smoke bổ sung C2 · Claude System default

Chủ dự án cho phép chạy cùng các tiến trình Claude có sẵn khi access token còn ít nhất hai giờ. Chỉ chạy từng bước của smoke lần lượt, không đụng tiến trình có sẵn. Dùng HOME mặc định tại chỗ, gỡ CLAUDE_CONFIG_DIR và CODEX_HOME, launchSpec và childEnv sản phẩm, runtime Electron của VS Code 1.95.0 với --ozone-platform=x11. Cwd tạm chỉ có sample.txt. Bổ sung quy tắc hỏi quyền Bash, Edit, Write, Read trong options của phiên thử. Không thay cấu hình quyền trên đĩa. Kiểm tên biến CLI con qua /proc, không thấy các override bị cấm. Không chạy Codex hay agy thật vòng này.

- Xác nhận cả hai dạng auth báo tài khoản, gói pro, có auto được quảng bá, host về default, chọn haiku. Có 102 lệnh sau lượt đầu. 5/5 prompt. Lượt 1 trả đúng câu ngắn, context khớp usage_update, cả quota/status_update và _claude/rateLimit đều đến. Lượt 2 từ chối Bash, tool failed. Theo giới hạn riêng của vòng này, lượt 3 chỉ allow_once cho Read đúng sample.txt trong cwd tạm thay cho việc duyệt lệnh shell. Đọc thành công. Lượt 4 hủy sau khoảng 450 ms, nhận cancelled. Lượt 5 ở plan, từ chối ghi và từ chối ExitPlanMode. Thẻ còn exit-plan-default và reject, lượt cancelled, phiên vẫn idle. Đường duyệt thật không được chọn, đã kiểm bằng agent giả.
- Sau khi đóng ACP, dùng PTY và argv claude --resume với ID host đã kiểm. Những lần đầu dừng tại bước trust, hết thời gian hoặc thoát trước khi thấy lịch sử. Dùng session/list tìm lại đúng một phiên trong cwd, đóng adapter trước từng lần mở PTY. Sau khi chọn xác nhận tin cậy đúng thư mục tạm qua giao diện CLI, TUI hiện lại lịch sử. Không bypass và không gửi prompt qua TUI. session/load trên kết nối mới phát lại cả user và assistant, tìm thấy câu trả lời đầu, về default. Reload cửa sổ VS Code được kiểm riêng bằng integration với CLI giả.
- Lần đối chiếu đầu tiên khớp khóa và giá trị giữa header và sidebar, nhưng seven_day khác polling v1. Đối chiếu quota/status khi load không prompt cho thấy chênh 0,4 và 0,7 điểm phần trăm so với utilization, cả hai khớp utilization_precise làm tròn một chữ số. Sau sửa parser v1, đối chiếu lại cả five_hour và seven_day đều lệch 0,00 điểm phần trăm. Chỉ harness gọi quota/status để đo.

Metadata UTC ngày 21/12/2026. Trong mọi lần đo, mtime credential giữ nguyên 20/12 23:35:02.325, expiresAt giữ nguyên 21/12 07:35:02.294, số tệp backups/ là 5. Không thấy refresh, lỗi đăng nhập hoặc credential phát sinh ở vị trí khác. Mtime ~/.claude.json dưới đây là quan sát trên cấu hình dùng chung.

| Thử nghiệm theo thứ tự | UTC trước → sau | Giờ còn lại trước → sau | Mtime ~/.claude.json trước → sau |
|---|---|---|---|
| New và 5 prompt | 00:39:07 → 00:39:20 | 6,932 → 6,928 | 00:35:51.164 → 00:39:10.335 |
| PTY đến trust, load | 00:39:20 → 00:39:21 | 6,928 → 6,928 | 00:39:10.335 → 00:39:21.491 |
| List, PTY hết thời gian, load | 00:40:33 → 00:40:56 | 6,908 → 6,902 | 00:39:21.491 → giữ nguyên |
| List, PTY, load và đối chiếu quota | 00:41:15 → 00:41:21 | 6,896 → 6,895 | 00:39:21.491 → 00:41:20.966 |
| List, PTY, load và đối chiếu sau sửa | 00:41:54 → 00:42:00 | 6,886 → 6,884 | 00:41:20.966 → giữ nguyên |
| List và kiểm tùy chọn trust lần 1 | 00:42:18 → 00:42:20 | 6,879 → 6,878 | 00:41:20.966 → giữ nguyên |
| List và kiểm tùy chọn trust lần 2 | 00:42:26 → 00:42:28 | 6,877 → 6,876 | 00:41:20.966 → giữ nguyên |
| List và TUI hiện lịch sử | 00:42:33 → 00:42:35 | 6,875 → 6,874 | 00:41:20.966 → 00:42:35.826 |

Đã kiểm ps theo cwd, biến thư mục cấu hình và bundle adapter, không còn tiến trình thử. Đã xóa harness và thư mục tạm. CLI giữ lịch sử và cấu hình tại chỗ theo §4. Không lưu traffic thật hoặc định danh vào dự án.

#### Kiểm tra sau gộp

- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. Vitest có 24 tệp, 196 ca đạt và 1 ca dành cho Windows được bỏ qua trên Linux.
- `xvfb-run -a pnpm test:integration` đạt trên VS Code 1.95.0 và stable 1.151.1 với `--ozone-platform=x11`, chạy cả checkBundles. Không còn tiến trình thử nghiệm sau khi kết thúc.

### 2026-12-21 · C6 · Tích hợp và đóng gói 0.3.0

- Tên tài khoản, Ctrl+Esc (Cmd+Esc trên macOS) và nút trên thanh tiêu đề trình soạn thảo theo `agentAccounts.defaultOpenMode`, mặc định `chat`. Giữ Shift khi bấm tên để tạo terminal mới như v1. Nút 💬 và ▶ luôn mở theo biểu tượng. Chấm cạnh 💬 sáng khi bất kỳ tab nào của tài khoản đang trả lời hoặc chờ quyền.
- Session báo kết thúc mỗi lần gửi, gồm lượt hủy và lỗi. UsageService gộp theo tài khoản trong 30 giây bằng timer v1, sau thời gian chờ do lỗi và khi có focus. Lần đọc bắt đầu sau lượt thay lịch hẹn. Tắt polling xóa hẹn. Bỏ WeakMap, timer và lệnh refresh thủ công riêng của agy ở C4. Khi mất focus, yêu cầu đến hạn đợi lần có focus tiếp theo theo v1.
- Giữ tắt extension trong Restricted Mode, bổ sung mô tả lý do, điều kiện cho lệnh, nút và phím tắt. Kiểm tra lại trust sau khi chọn tài khoản. Unit test chặn mở panel trong workspace chưa tin cậy. Harness VS Code chạy workspace thử tin cậy.
- C5 n3. Đối chiếu đầu vào esbuild và các module đã gộp sẵn trong codex-acp với ThirdPartyNotices.txt. Bổ sung giấy phép markdown-it, highlight.js, entities, linkify-it, mdurl, punycode.js và uc.micro. Giữ giấy phép adapter và SDK. Theo yêu cầu C6, VSIX chỉ dùng cá nhân vì chứa mã Claude Agent SDK. Không đổi dependency. README nguồn dùng ảnh C5, bản đóng gói bỏ khối ảnh và liên kết review.
- Theo phạm vi nghiệm thu C6 của chủ dự án, chỉ kiểm Linux x64. Windows, macOS và Remote chưa kiểm. M2 và chuyển phiên agy sang TUI vẫn chưa xác minh. Không smoke có credential, dùng agent giả và adapter đã bundle với CLI giả, HOME và workspace tạm. Không gửi prompt thật, đăng nhập, đăng xuất hoặc làm mới OAuth.

#### Kiểm tra cuối C6

- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. Vitest chạy 24 tệp, 200 ca đạt và 1 ca dành cho Windows bỏ qua trên Linux.
- `pnpm package` không cảnh báo. `agent-accounts-0.3.0.vsix` có 22 tệp, 1.368.698 byte, dưới 5 MB. Đã kiểm CRC, đối chiếu bundle với dist và kiểm nội dung gói. Không có test, agent giả, fixture, ảnh review hay liên kết tới ảnh bị loại.
- `xvfb-run -a pnpm test:integration` và `xvfb-run -a pnpm test:vsix` đều đạt trên VS Code 1.95.0 và stable 1.151.1 với `--ozone-platform=x11`. Xác nhận cửa sổ stable bằng xwininfo. Cả hai bộ đã mở chat, kiểm nút, phím, trạng thái, quyền, hủy, chuyển terminal và reload. Lượt VSIX stable đầu gặp lỗi kiểm tiêu đề QuickPick. Đã đổi test để đợi danh sách hiện, chọn tài khoản và xác nhận terminal nhận focus, chạy lại cả hai bộ. Kiểm ps và thư mục tạm sau cùng không còn tiến trình thử hay adapter.
