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
- ⧉ "Mở trong terminal": mở tiếp chính phiên đó bằng TUI gốc trong terminal VS Code, cùng tài khoản (tương đương `tern plain`), ví dụ `claude --resume <id>`, `codex resume <id>`.

## 3. Quyết định kiến trúc

| Vấn đề | Chọn | Lý do / loại bỏ |
|---|---|---|
| Giao thức | ACP v1 qua `@agentclientprotocol/sdk` 2.15.0, `client().onNotification(…).connectWith(ndJsonStream(output, input), …)` | Web Streams ghi stdin, đọc stdout, giữ thứ tự update và tách ID RPC theo chiều. Xem thêm export /unstable khi cần. |
| Claude | `@agentclientprotocol/claude-agent-acp` (0.118.1), env: `CLAUDE_CODE_EXECUTABLE` = đường dẫn tuyệt đối `claude` của người dùng, env tài khoản từ adapter v1 (`CLAUDE_CONFIG_DIR`, gỡ biến kế thừa) | Không đóng gói binary `claude` của SDK. |
| Codex | `@agentclientprotocol/codex-acp` (2.16.1), env: `CODEX_PATH` = `codex` của người dùng, `CODEX_HOME` của tài khoản | Không đóng gói `@openai/codex` (binary nặng). C0 xác nhận dùng CODEX_PATH. |
| Antigravity | `agy acp` trực tiếp với System default, giữ cổng M2 mở | CLI nói ACP sẵn. |
| Cách cung cấp adapter | Bundle ESM bằng esbuild vào `dist/agents/claude.mjs` và `dist/agents/codex.mjs`, loại binary, chạy bằng `process.execPath` + `ELECTRON_RUN_AS_NODE=1`. Resolve CLI tuyệt đối trước spawn, báo rõ nếu thiếu. | C0 xác nhận trên desktop Linux. C6 kiểm Windows shim, Remote, giấy phép và VSIX ≤ 5 MB. |
| Một tiến trình | Một tiến trình ACP mỗi phiên cho cả ba provider | Dọn độc lập, C0 chưa thử prompt đồng thời. |
| Mô hình UI | Sự kiện ACP (`session/update`: `user_message_chunk`, `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`, `available_commands_update`, `current_mode_update`, `usage_update`…) → mô hình `ChatItem` chung (§5) trên host → patch sang webview | Webview không biết provider. |
| Panel | `WebviewPanel` singleton ở `ViewColumn.Beside`, tab phiên do webview vẽ (giữ quyết định tab-trong-panel của v2), `WebviewPanelSerializer` khôi phục tab và nạp lại lịch sử bằng `session/load`. Chỉ dùng `session/resume` khi đã có lịch sử | |
| Host ACP (client capabilities) | `fs/read_text_file` + `fs/write_text_file` qua `workspace.fs`, chỉ trong workspace folder hoặc cwd của phiên; `terminal/*` (agent xin chạy lệnh qua client) chạy bằng `child_process` có giới hạn output, kill khi phiên đóng | Như `lib/acp/src/host.rs` của Tern. |
| Usage | Ưu tiên `quota/status_update` cho cửa sổ tài khoản, phân biệt với context. Nối thêm nguồn trực tiếp: `_claude/rateLimit` (utilization, resetsAt), `_auth/status_update`, quota token mỗi turn → cập nhật header + sidebar; vẫn giữ polling v1 | Như Tern `ext.rs`. |
| Terminal | **Gỡ terminal panel** (mã host của v2, `webview/terminal*.{ts,css}`, `webview/terminalBar.tsx`, `webview/controls.ts` nếu chỉ phục vụ terminal, các dependency của panel, setting `agentAccounts.terminal.location/renderer/scrollback/passthroughKeys/confirmClose`, test/bench/harness chỉ dành cho terminal panel, mục README/CHANGELOG). Giữ `TerminalManager` v1: ▶ mở TUI gốc trong terminal VS Code. Phần còn dùng được (mở `file:line` an toàn trong workspace, quote, kiểm path) chuyển sang `src/core` hoặc `src/chat`. | Chủ dự án không cần terminal panel. Không để lại code chết hay alias. |
| Mở chat từ terminal (như Tern) | Không chặn được lệnh `claude` gõ trong terminal VS Code; thay vào đó: sidebar 💬, `editor/title`, lệnh `agentAccounts.openChat` (`Ctrl/Cmd+Esc`), `Alt+K` gửi vùng chọn vào chat | Giới hạn của VS Code. |
| Markdown | `markdown-it` (`html: false`, link qua host) + `highlight.js` (ngôn ngữ phổ biến) | Không render HTML thô từ model. |
| Diff | Diff gốc của VS Code (`vscode.diff` + `TextDocumentContentProvider` cho bản trước/sau từ `tool_call` content `diff`) | Giống Claude Code extension. |
| Workspace Trust | Chat tắt trong workspace chưa tin cậy | Agent chạy lệnh/ghi file. |

## 4. [SPIKE] Phase C0 — phải xác minh trước khi viết code (ghi `docs/spikes-chat.md`)

1. **Adapter Claude**: đóng gói `claude-agent-acp` bằng esbuild có chạy được không (ESM/CJS, `import.meta`, file phụ trợ, worker); chạy bằng `process.execPath` + `ELECTRON_RUN_AS_NODE=1` của VS Code 1.95.0 và stable (dưới xvfb hoặc Node tương đương phiên bản Electron); `CLAUDE_CODE_EXECUTABLE` + `CLAUDE_CONFIG_DIR` có dùng đúng tài khoản không; `initialize` trả gì (authMethods, capabilities, `_meta.steering`); `session/new` → `session/prompt` một câu ngắn vô hại, ghi toàn bộ traffic (đã che) làm fixture; `session/request_permission` khi agent muốn đọc/chạy lệnh (trả `reject`); `session/cancel`; `session/load`/`resume`; mode/model; `_claude/rateLimit`; danh sách slash command. Kích thước bundle.
2. **Adapter Codex**: tương tự với `codex-acp`; adapter có gọi `codex app-server` qua `CODEX_PATH` không, có cần `@openai/codex` không; `CODEX_HOME` tạm sao chép `auth.json` chỉ đọc; không để daemon trên `~/.codex`; approval → `reject`; quota/`session_info_update._meta.codex`. Kích thước bundle.
3. **agy acp**: `initialize`, `session/new` (nếu tài khoản không đủ điều kiện thì ghi lỗi thật trả về); cờ `--app-data-dir`/`--gemini-dir` có cô lập tài khoản mà không đổi HOME không (đề xuất cập nhật cổng M2, không tự bật).
4. **Dự phòng cài kiểu Tern** (chỉ khi 1 hoặc 2 không đóng gói được): `npm install --prefix <tmp>` adapter ghim phiên bản, thời gian và dung lượng.
5. **Chế độ "Mở trong terminal"**: session id của ACP có dùng được với `claude --resume <id>` / `codex resume <id>` không (cùng cwd, cùng tài khoản).
6. Kết luận lựa chọn cung cấp adapter, phiên bản ghim, danh sách sự kiện thật thấy được cho từng provider.

Quy tắc smoke cho chat (thay quy tắc "không gửi prompt" của v2): mỗi provider tối đa **5 prompt ngắn, vô hại** mỗi phase (ví dụ "trả lời đúng một từ: ok", "đọc file README.md trong thư mục này rồi tóm tắt 1 câu"), cwd là thư mục tạm, mọi yêu cầu quyền chạy lệnh/ghi file trả `reject` trừ khi test cần đọc file trong thư mục tạm, không bao giờ dùng chế độ bỏ qua quyền, dùng model rẻ nhất có sẵn nếu chọn được.

Đề xuất của spike C0 cho các lần thử sau (cần xử lý [review B1](reviews/chat-c0.md#4-sự-cố-refresh-token-claude) trước khi smoke có credential) — smoke Claude System default giữ HOME mặc định và unset CLAUDE_CONFIG_DIR cùng các override, tránh symlink credential. Codex giữ CODEX_HOME tạm và auth.json chỉ đọc. agy giữ M2 mở, xem [phép thử XDG và keyring dùng một lần](spikes-chat.md#3-antigravity).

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
  | { kind: 'error'; id: string; message: string; retryable: boolean }
  | { kind: 'notice'; id: string; text: string };
```
- `toolKind`, `status`, permission option kind lấy thẳng từ schema ACP.
- Host giữ state chuẩn của từng phiên, gửi patch sang webview, throttle ~30 fps; cắt output; ảo hoá danh sách khi > 300 item.
- Lỗi rate limit/hết quota → item `error` + gợi ý "Mở phiên mới bằng tài khoản khác" (chưa tự chuyển).

## 6. Đặc tả UI (bám Claude Code extension)

1. **Tab phiên**: icon provider, `Provider · tài khoản`, chấm trạng thái (đang trả lời / chờ quyền / rảnh / lỗi), ×; `+` chọn tài khoản → phiên mới.
2. **Header**: tài khoản, plan, mini bar usage + đếm ngược reset (format v1, cập nhật trực tiếp từ rate limit ACP), chọn model, nút ⧉ Mở trong terminal, ⟲ Lịch sử phiên (`session/list` nếu agent hỗ trợ, nếu không thì phiên đã lưu của extension), đổi tài khoản = mở phiên mới cùng cwd.
3. **Danh sách tin nhắn**: markdown an toàn, code block có highlight + Copy + Chèn vào editor; thinking thu gọn mặc định; tool card một dòng (icon theo `toolKind`, tiêu đề, trạng thái), mở ra xem output; card sửa file có +/− và **Mở diff**; path click được mở file tại dòng; plan dạng checklist; subagent card; tự cuộn khi ở cuối, nút "↓ Tin mới" khi đã cuộn lên.
4. **Permission inline**: card ngay trong luồng, tự focus, phím `1/2/3/4` theo thứ tự option; nhiều yêu cầu thì xếp hàng.
5. **Ô nhập cố định dưới cùng**: textarea tự giãn (tối đa ~40% chiều cao), `Enter` gửi / `Shift+Enter` xuống dòng (cấu hình được); `@` chọn file (`workspace.findFiles` có giới hạn + cache) → resource link ACP; `/` gợi ý từ `available_commands_update`; dán ảnh nếu agent báo `promptCapabilities.image`; chip ngữ cảnh file đang mở + vùng chọn (tắt được); chọn mode từ `modes`/`current_mode_update` (chế độ bỏ qua quyền cần xác nhận mỗi phiên); nút Gửi ↔ Dừng (`session/cancel`); gửi khi đang chạy: dùng steering nếu agent hỗ trợ, nếu không thì xếp hàng; chỉ báo context %/token.
6. **Sidebar v1**: thêm nút 💬 (mặc định), ▶ vẫn mở TUI trong terminal VS Code; chấm "đang chạy" khi tài khoản có phiên đang trả lời. Setting `agentAccounts.defaultOpenMode`: `chat` (mặc định) | `terminal`.
7. **Theme/a11y**: chỉ biến `--vscode-*` + codicons; `aria-live="polite"` cho tin nhắn hoàn chỉnh (không đọc từng token); điều hướng bàn phím đầy đủ.

## 7. Bảo mật & tài nguyên (bổ sung checklist PLAN §8)
- CSP nonce; markdown không HTML; link `http(s)` mở qua host có xác nhận; `file:` chỉ trong workspace/cwd.
- Webview không nhận token, env, path ngoài workspace/cwd. Ảnh đính kèm ≤ 5 MB.
- `fs/*` và `terminal/*` của ACP: từ chối path ngoài workspace/cwd; ghi file qua `WorkspaceEdit` để có undo; `terminal/*` giới hạn output và kill khi phiên đóng.
- Ghi traffic ACP theo danh sách tên thao tác cho phép (bỏ payload, kể cả hai dạng auth và chuỗi bị chia giữa các chunk) vào output channel khi bật `agentAccounts.chat.logTraffic`.
- Đóng tab → `session/cancel` + kill tiến trình; deactivate → kill cây tiến trình; không tiến trình mồ côi (kiểm `ps`).
- Refresh usage sidebar sau mỗi turn kết thúc (debounce 30 s, tôn trọng backoff v1).

## 8. Các phase

| Phase | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| C0. Spike | Mọi mục §4; fixture traffic ACP đã che trong `test/fixtures/chat/` | `docs/spikes-chat.md` có bảng Verified/Unverified/Contradicts + quyết định cung cấp adapter; không đổi login thật |
| C1. Gỡ terminal panel + lõi chat | Gỡ toàn bộ terminal panel (§3 dòng Terminal); `src/chat/{acpClient.ts, agents.ts + agents/<provider>.ts (launch spec và bundle ESM), host.ts (fs/terminal), session.ts, model.ts, patch.ts, panel.ts, serializer.ts, protocol.ts}`; webview chat tối thiểu (tab, danh sách, ô nhập, Gửi/Dừng) chạy với agent ACP giả lập test-only | Unit test reducer/patch/throttle, host fs/terminal giới hạn path; integration: mở panel bên phải, gửi tin tới agent giả, permission, cancel, khôi phục sau reload; không còn tham chiếu mã hay dependency của panel v2 ngoài tài liệu lịch sử |
| C2. Claude | Adapter Claude thật, permission, cancel, mode/model, load/resume, rate limit trực tiếp, Mở trong terminal | Test với fixture; smoke thật theo §4 |
| C3. Codex | Adapter Codex thật, như C2 | Test fixture; smoke thật với `CODEX_HOME` tạm |
| C4. Antigravity | `agy acp`, như C2 trong phạm vi tài khoản cho phép | Test fixture; smoke `initialize` + `session/new` thật |
| C5. UI hoàn chỉnh | §6 đầy đủ: markdown/highlight, tool/diff/plan/subagent card, @file, /lệnh, ảnh, mode, context %, lịch sử, Alt+K | Ảnh 3 theme (Dark+, Light+, High Contrast) với phiên dài có tool/diff/permission (agent giả) trong `docs/reviews/chat-c5/`; 0 lỗi CSP |
| C6. Tích hợp & đóng gói | Nút 💬 sidebar, `defaultOpenMode`, refresh usage sau turn, Workspace Trust, README/CHANGELOG 0.3.0, VSIX ≤ 5 MB, cài vào VS Code sạch | `pnpm package` không cảnh báo; integration 1.95.0 + stable |

## 9. Ngoài phạm vi
Tự chuyển tài khoản khi chạm giới hạn, chuyển ngữ cảnh giữa provider, checkpoint/rewind/fork, quản lý MCP server từ UI, Copilot và agent ACP tuỳ chỉnh (thiết kế để thêm sau: chỉ cần một launch spec mới).

## 10. Rủi ro
| Rủi ro | Giảm thiểu |
|---|---|
| Adapter không đóng gói được hoặc cần binary nền tảng | Dự phòng cài kiểu Tern (§4 mục 4) |
| Adapter/CLI đổi phiên bản | Ghim phiên bản adapter đã test; kiểm `claude --version`/`codex --version` khi mở phiên, báo rõ khi lệch |
| Phần mở rộng ngoài chuẩn (`_claude/rateLimit`, steering) đổi | Coi là tuỳ chọn: thiếu thì quay về polling v1 / xếp hàng |
| Stream lớn làm lag webview | Patch + throttle + cắt output + ảo hoá |
| Tài khoản agy "not eligible" trên máy dev | Fixture từ lỗi thật + schema ACP; smoke chỉ tới mức tài khoản cho phép |

## 11. Nhật ký thay đổi
- 2026-12-21: Viết lại theo cách Tern làm (ACP cho cả 3 provider qua adapter `claude-agent-acp`/`codex-acp` và `agy acp`). Thay `docs/PLAN-terminal-ui.md` (terminal panel bị gỡ ở C1).
- 2026-12-21 · [C0](spikes-chat.md) xác minh cả ba provider, chưa đổi code. Cập nhật cho §3 và C1: ghim SDK 2.15.0 với `client().connectWith(ndJsonStream(...), …)` (không xuất `ClientSideConnection`), bundle ESM `dist/agents/{claude,codex}.mjs` thay CJS, ghim adapter 0.118.1 và 2.16.1. Giữ một tiến trình mỗi phiên để cô lập, dù cả ba tạo được hai phiên. Dùng `session/load` để phát lại, đọc `configOptions`, `auth/status_update` và `quota/status_update` khi có. agy chạy được, hai cờ thư mục vẫn chạm kho chung, M2 tiếp tục mở. Claude CLI tự refresh và thay symlink trong home thử bằng file riêng. Không dùng lại cách symlink cho smoke sau. Xem §6 của spike về giới hạn và đề xuất. Hai file kế hoạch đã có trong `e5d8ec0`.
- 2026-12-21 · C1 áp dụng toàn bộ đề xuất [C0 §6](spikes-chat.md#6-đề-xuất-sửa-plan-chat) vào §3–§8. Ba gói ACP ghim trong devDependencies, bundle khi build, không cài runtime. Giới hạn cwd chat ở thư mục workspace tin cậy để không mặc định cấp quyền đọc HOME khi chưa mở thư mục. Dùng khóa tab ngẫu nhiên trong webview và đối chiếu metadata phiên phía host khi khôi phục. Chặn thao tác ghi và tạo terminal của host cho tới khi người dùng xác nhận.
- 2026-12-21 · [Hợp đồng C1](chat-contracts.md) chốt registry, protocol và phạm vi C2–C5. Thêm switch_mode theo SDK. C1 hiển thị tối đa 300 item mỗi trang, C5 hoàn thiện cuộn danh sách dài. Kiểm tra đường dẫn, xác nhận và undo của host chỉ áp dụng cho RPC client nhận được. Ba CLI có thể tự chạy công cụ ngoài host. [Review C0](reviews/chat-c0.md) đến trong C1, để vòng sửa riêng theo phân công. C1 chỉ kiểm bằng home trống và CLI giả.
