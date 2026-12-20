# Review C0 · Spike chat ACP

Ngày 2026-12-21 · Reviewer: Claude Opus 5.5 · Đối tượng: `fbf8a18 docs(chat-c0): spikes` (`docs/spikes-chat.md`, `test/fixtures/chat/*`, `test/fixtures/README.md`, nhật ký trong `docs/PLAN-chat.md`). Đối chiếu PLAN §8, [PLAN-chat](../PLAN-chat.md) §3–§8 và Tern `lib/acp/src/{catalog,launch,install,registry,ext,host,client,rpc,traffic}.rs`, `app/tern-acpchat/src/{agy.rs,app/sign_in.rs,app/prompts.rs}`.

## Kết luận: **PASS có điều kiện**

Các kết luận kỹ thuật của spike đều đúng ở những phần kiểm lại được mà không cần model: bundle ESM, CJS hỏng, SDK 2.15.0 không có `ClientSideConnection`, `initialize` qua Electron 1.95.0 và 1.151.1, cờ `agy acp`, kích thước, schema của fixture. Đi tiếp C1 được. Có ba điều kiện:

1. **Trước khi bắt đầu C2**, sửa quy tắc smoke credential (B1) và báo chủ dự án rằng đăng nhập Claude System default có thể đã hỏng. Quy tắc mới phải áp dụng cho cả Codex, không chỉ Claude.
2. **Trong C1**, chốt lại phạm vi `host.ts` (M1). Không adapter nào trong ba agent đã ghim gọi `fs/*` hoặc `terminal/*` của client, nên mô hình an toàn ở §7 không áp dụng như đang viết.
3. **Trước C2, chậm nhất trước khi phân phối VSIX**, chốt giấy phép của Claude Agent SDK đang nằm trong `claude.mjs` (M2).

Số finding: **1 blocker, 2 major, 8 minor, 3 nit**.

## 1. Kiểm lại độc lập

Thư mục tạm `0700` ngoài repo. HOME, `CLAUDE_CONFIG_DIR` và `CODEX_HOME` đều rỗng, không có credential. Env dựng bằng `env` tường minh, không kế thừa biến của Orca. Không gửi prompt, không chạy `session/new` với tài khoản thật. Thư mục tạm đã xoá, `ps` không còn tiến trình nào ngoài hai daemon có từ trước (445863, 445954).

| Kết luận của spike | Cách kiểm | Kết quả |
|---|---|---|
| Bundle ESM: Claude 2 610 602 B (gzip 750 167), Codex 1 273 134 B (gzip 319 907) | `npm install` ba prefix rồi chạy đúng lệnh esbuild 0.28.2 trong spike | **Trùng từng byte.** Prefix 379 MiB và 426 MiB. Cài mất 8,5 s vì cache đã ấm, không so được với 30,4 s của spike. |
| CJS hỏng: Claude có 3 lỗi top-level await, Codex lỗi `createRequire(undefined)` | Build `--format=cjs`, chạy bản Codex `.cjs` trên 1.95.0 và 1.151.1 | **Đúng.** Có 3 lỗi TLA. Bản Codex `.cjs` ném `ERR_INVALID_ARG_VALUE` trước khi trả `initialize`. |
| Electron chạy được adapter ESM | `ELECTRON_RUN_AS_NODE=1 .vscode-test/vscode-linux-x64-{1.95.0,1.151.1}/code out/*.mjs`, gửi `initialize` từ fixture | **Đúng.** 1.95.0 (Node 20.18.0): Claude 268–289 ms, Codex 191–285 ms. 1.151.1 (Node 24.22.3): Claude 208–223 ms, Codex 141–209 ms. Đều trả protocolVersion 1, `_meta.steering.supported=true`, Codex có authMethods `api-key, chat-gpt`. |
| SDK 2.15.0 xuất `client()`, không có `ClientSideConnection` | `import * as m` từ `.` và `/unstable` | **Đúng** ở cả hai entry. |
| `client().onNotification('*').connectWith(ndJsonStream(...))` dùng được | Viết client nhỏ, esbuild sang **CJS** (giống `dist/extension.cjs`, 321 713 B), chạy trong Electron 1.95.0 và 1.151.1, spawn adapter bằng `process.execPath` | **Đúng.** Có `initialize` cho cả hai adapter. SDK bundle CJS chạy được trên Node 20.18, không vướng ESM trong extension host. |
| `CODEX_PATH` thay được `@openai/codex` | Đọc `spawnCodexProcess`, chạy với `CODEX_PATH` trỏ tới npm shim | **Đúng**, nhưng shim `#!/usr/bin/env node` cần `node` trên PATH. Thiếu node thì `initialize` trả `{"code":1001,"message":"Codex process has exited with code 127"}` (m3). |
| `agy acp` có `--app-data-dir`, `--gemini-dir` | `agy acp --help`, rồi `initialize` với `--gemini-dir` tạm và `--app-data-dir` tương đối | **Đúng**, giá trị mặc định là `antigravity-cli` và `.gemini` (tương đối), khớp lỗi "must not be absolute". `initialize` mất 163 ms, không có `_meta.steering`. Help còn có `--process-per-session`, `--sandbox`, `--login`, `--dangerously-skip-permissions` mà spike không nhắc. |
| 262 bản tin, 252 qua schema unstable, 8 `_auth/status_update`, 2 lỗi | Validate bằng `zod.gen.js` v1 của SDK, ghép response theo chiều và id | **Khớp.** 238 params/result qua schema **stable** v1, 0 lỗi. Ngoài stable có 8 `_auth/status_update`, 8 `auth/status_update`, 6 `quota/status_update` và 2 lỗi `session/new` (238 + 6 + 8 = 252). Không có response mồ côi. |
| Mỗi provider phát đủ 8 loại update, load phát lại, resume không | Đếm `sessionUpdate` theo provider và file | **Đúng.** Load user/agent: Claude 4/2, Codex 3/2, agy 1/1. Resume 0/0. Chunk lượt đầu 2/2/1. |
| Permission theo kind, stopReason | Đọc `session/request_permission` và câu trả lời của client | **Đúng.** Claude `reject` → end_turn, Codex `cancel` → cancelled (không có `session/cancel`), agy `deny` → end_turn. Riêng Codex có thêm option `allow_always`. |
| `_claude/rateLimit` 0,88 trùng `usedPercent` 88 | So `usage_update` với `quota/status_update` | **Đúng.** `resetsAt` 1797811200 = 2026-12-21T00:00Z, khớp ISO. |
| ID ACP mở được bằng `claude --resume`, `codex resume` | — | **Không kiểm lại được** vì cần credential thật. Chấp nhận theo mô tả. |
| Banner `createRequire` là cần cho Claude | Build Claude **không banner**, chạy `initialize` trên 1.95.0 | Vẫn chạy. Bundle không có `__require` hay `require` tự do nào, vì SDK đã tự `createRequire(import.meta.url)` (n1). |

## 2. Bảng finding

| # | Mức | Vị trí | Vấn đề và bằng chứng | Đề xuất |
|---|---|---|---|---|
| B1 | **blocker** (trước C2) | `spikes-chat.md:13,84,148`. PLAN-chat §4 dòng 78, §8 C3 dòng 130. Bản working tree của C1 thêm đoạn "Codex giữ CODEX_HOME tạm và auth.json chỉ đọc" | Cho CLI chạy trên **bản sao hoặc symlink** của credential là làm xoay vòng refresh token, và login gốc mất token hợp lệ. Với Claude rủi ro đã xảy ra: lúc 06:04, access token trong `~/.claude/.credentials.json` mặc định đã **hết hạn khoảng 1 giờ** và file không đổi từ 20/12 21:52. Như vậy file vẫn giữ refresh token cũ, trong khi CLI trong home tạm đã nhận token mới, và bản mới đã bị xoá theo §1 (chỉ đọc metadata, không in token). Lần chạy `claude` mặc định tới sẽ refresh bằng token cũ. Codex cũng có cơ chế phát hiện dùng lại token: binary 0.179.0 chứa thông báo "Your access token could not be refreshed because your refresh token was already used". Vậy mà C3 và bản PLAN đang sửa vẫn giữ cách sao chép `auth.json` sang CODEX_HOME tạm. C0 an toàn với Codex chỉ vì `last_refresh` mới cách 1,3 ngày. Chỉ `initialize` cũng đã chạm credential: claude-agent-acp chạy `claude auth status --json` ở `initialize` và đầu mỗi prompt (`auth-status.js`), còn codex-acp spawn `codex app-server` ngay ở `initialize` (đã thấy state sqlite được tạo trong CODEX_HOME rỗng). Tiêu chí C0 "không đổi login thật" vì thế không chứng minh được là đạt. | Báo ngay chủ dự án (§4). Thay quy tắc smoke bằng §6: **không bao giờ** sao chép, symlink hay bind-mount credential. CLI có credential chỉ chạy **tại chỗ** trên đúng thư mục của tài khoản. Sửa §4 và C3 trước khi bắt đầu C2. |
| M1 | **major** | PLAN-chat §3 dòng 61 (Host ACP), §7 dòng 118, C1 `host.ts (fs/terminal)` và tiêu chí "host fs/terminal giới hạn path". Spike chỉ thử `clientCapabilities: {}` | Không agent nào trong ba bản đã ghim gọi `fs/*` hay `terminal/*` của client. claude-agent-acp 0.118.1: `readTextFile` và `writeTextFile` chỉ là API thư viện (`v1/acp-agent.js:7049`), không có nơi gọi. `clientCapabilities` chỉ đổi cách hiển thị (`_meta.terminal_output`), elicitation và terminal-auth. codex-acp 2.16.1 không có nơi gọi. Binary agy 1.6.1 chỉ chứa `request_permission`, không có `read_text_file` hay `terminal/create`. Tern cần `host.rs` vì có Copilot, Gemini và agent tuỳ chỉnh. Hệ quả: CLI tự ghi file và chạy lệnh trong tiến trình của nó. "Từ chối path ngoài workspace" và "ghi qua `WorkspaceEdit` để có undo" ở §7 **không bảo vệ gì**. Kiểm soát thật chỉ là mode hỏi quyền, câu trả lời permission và sandbox của CLI. | C1: không quảng bá `fs` hay `terminal` (giữ `{}` như C0) và bỏ `host.ts`, hoặc giữ nhưng ghi rõ chỉ dành cho agent tuỳ chỉnh sau này (§9). Viết lại §7: an toàn dựa trên mode (`default`, `read-only`) đặt **trước** prompt, không bao giờ dùng bypass, và cảnh báo rằng file đổi ngoài editor không có undo. Diff lấy từ `tool_call.content[type=diff]`. |
| M2 | **major** | PLAN-chat §3 "Cách cung cấp adapter", spike §6.1 ("giấy phép tại phase tích hợp") | `claude.mjs` chứa nguyên mã `@anthropic-ai/claude-agent-sdk` 0.3.347. `package.json` của SDK ghi `"license": "SEE LICENSE IN README.md"`, còn `LICENSE.md` ghi "© Anthropic PBC. All rights reserved. Use is subject to the Legal Agreements…". Hai adapter và SDK ACP dùng Apache-2.0, các phụ thuộc còn lại (zod, diff, open, cross-spawn, vscode-jsonrpc) là MIT hoặc BSD. Tern cài adapter bằng npm vào máy người dùng nên không phân phối lại. Đóng gói vào VSIX là phân phối lại mã độc quyền, khác về bản chất. Working tree của C1 đang xoá `ThirdPartyNotices.txt` (trước đây cho xterm). | Chốt với chủ dự án **trước C2**: (a) chỉ phân phối nội bộ, ghi ràng buộc này vào §3 và README, hoặc (b) Claude dùng phương án cài kiểu Tern (`npm install --omit=optional` vào `globalStorageUri`, vẫn có `CLAUDE_CODE_EXECUTABLE`), Codex vẫn bundle. Dù chọn cách nào, C6 cũng phải sinh `ThirdPartyNotices` cho phần Apache và MIT đã bundle. |
| m1 | minor | Commit chỉ sửa nhật ký `PLAN-chat.md:145`, thân §3 và §4 vẫn ghi `ClientSideConnection`, `.cjs` và các dấu `[SPIKE]` | Thân kế hoạch mâu thuẫn với kết luận. C1 đang sửa trong working tree (chưa commit). | Khi commit C1, kiểm lại §3, §4, §7 theo các đề xuất ở §5 dưới đây, nhất là đoạn smoke mới đang chép lại cách làm có rủi ro của B1. |
| m2 | minor | Spike "Cách đo chung" (env allowlist), `src/core/env.ts` `childEnv()` | Spike dựng env theo **allowlist**, còn sản phẩm sẽ dùng `childEnv()` (`process.env` trừ override). Vì thế adapter sẽ nhận `ELECTRON_RUN_AS_NODE=1` và truyền tiếp xuống CLI cùng mọi lệnh agent chạy: cả hai bundle không có code nào gỡ biến này. Ứng dụng Electron do agent chạy trực tiếp sẽ khởi động như Node. Ngoài ra còn lọt các biến của Orca hay Claude Code như `CLAUDECODE`, `CLAUDE_CODE_PLUGIN_DIRS` (nạp plugin của Orca vào tài khoản) và `CLAUDE_CODE_SSE_PORT`. | Entry adapter (wrapper hoặc banner) gọi `delete process.env.ELECTRON_RUN_AS_NODE` ngay khi khởi động, vì Electron chỉ đọc biến này lúc start. Bổ sung danh sách gỡ riêng cho chat. Ở smoke C2–C4, kiểm tên biến (không đọc giá trị) trong `/proc/<pid CLI>/environ`. |
| m3 | minor | Spike §2 ("launcher riêng vẫn cần Node trên PATH"), PLAN §3 "không cần Node/npm trên máy" | Đã tái hiện: PATH không có `node` thì `initialize` trả lỗi 1001 "exited with code 127" không rõ nguyên nhân. Codex cài bằng npm hoặc nvm là cách cài phổ biến. | `agents/codex.ts` nhận diện shebang `env node`. Nếu PATH thiếu node thì báo rõ trước khi spawn. Sửa câu "không cần Node" ở §3 thành "không cần Node cho adapter". |
| m4 | minor | Spike §1, PLAN.md §3.1 dòng 60 | claude-agent-acp chạy `claude auth status --json` ở **mỗi** `initialize` và đầu **mỗi** prompt. PLAN.md ghi rằng lệnh này ghi `.claude.json` và `backups/`, nên v1 tránh gọi thường xuyên. Với một tiến trình mỗi phiên, mỗi lần mở tab và mỗi lượt chat đều ghi config của tài khoản, có thể cùng lúc với TUI. | Ghi tác dụng phụ này vào PLAN §3 và §10. C2 kiểm mtime `.claude.json` và số file trong `backups/` sau smoke. Không gọi thêm `auth status` từ phía extension. |
| m5 | minor | PLAN-chat §5–§6 so với Tern `ext.rs` và `app/` | Thiếu một số điểm Tern đã xử lý: (1) agy steer bằng một `session/prompt` thứ hai và **trả lời prompt cũ ngay** (`ext::prompt_steering`). Nếu client lỡ gửi prompt chồng thì việc theo dõi lượt bị hỏng, nên phải xếp hàng nghiêm ngặt theo phiên. (2) agy gửi danh sách bước dưới dạng tool call `update_steps`, Tern chuyển thành plan. (3) `session_info_update._meta.codex.error {message, willRetry}` là nguồn lỗi lượt của Codex. (4) `-32000 Authentication required` (Codex, agy) và Claude `authMethods: []` cần dẫn tới login trong terminal của v1, không phải item lỗi chung (Tern `sign_in.rs`). (5) Agent có thể rút yêu cầu bằng `$/cancel_request`, khi đó card permission phải đóng. (6) Adapter Claude đòi Claude Code ≥ 2.1.327 (`outdatedCliError`). | Thêm các mục này vào §5, §6.5 và §10 như ở §5 dưới đây. |
| m6 | minor | Spike §5, PLAN-chat §2 ("`codex resume <id>`") | Spike chạy `codex resume "$sid"` không có `--no-daemon`, nên để lại managed daemon theo CODEX_HOME và phải dọn tay. v1 dùng `--no-daemon` cho tài khoản cô lập (`src/providers/codex/adapter.ts:33`). Session id do agent trả về được đưa vào dòng lệnh terminal. | "Mở trong terminal" dùng chung argv với ▶ của v1 (thêm `--no-daemon` khi cần). Kiểm sessionId theo `^[A-Za-z0-9._-]{1,128}$` và quote theo PLAN §2 trước `sendText`. |
| m7 | minor | `test/fixtures/chat/*`, README fixture | Redact đủ (§3), nhưng thiếu dữ liệu cho C1, C2 và C5: không có `plan`, `agent_thought_chunk`, `current_mode_update`, tool có nội dung `diff`, đường cho phép (`allow_once` rồi tool chạy), lỗi rate limit hoặc quota, `-32000` thật của Claude. `plan` và `_meta.claudeCode.kind` bị che dù không nhạy cảm (v1 vẫn lưu plan) và header lại cần giá trị này. | C2–C4 bổ sung fixture từ smoke (thêm `allow_once` cho một lệnh vô hại trong cwd tạm, và một lượt có Edit tạo diff trong cwd tạm). Giữ `plan` dạng enum. Phần còn lại dựng tổng hợp và đánh dấu "synthetic" như fixture v1. |
| m8 | minor | PLAN-chat §7 bản HEAD ("che secret như `traffic.rs`") | `traffic.rs` của Tern chỉ che các key bí mật (`token`, `apiKey`, `authorization`…). Nó **giữ** `email`, `label`, `organization` trong `_auth/status_update` và `auth/status_update`, trái quy tắc của PLAN §2 và §8. Bản working tree đã đổi sang "allowlist tên thao tác, bỏ payload", là hướng đúng. | Giữ cách allowlist của working tree khi commit. Thêm test rằng log không chứa giá trị nào của `email`, `label`, `organization` hay đường dẫn ngoài cwd. |
| n1 | nit | Spike "Cài và bundle" dòng 46, 57 | Banner `createRequire` của Claude thừa: build không banner vẫn chạy `initialize`, và bundle không có `require` tự do. | Bỏ banner, hoặc ghi rõ luồng nào cần nó. |
| n2 | nit | Spike §6.2, PLAN §3 "Giao thức" | `connectWith` đóng kết nối khi callback kết thúc, tiện cho phép đo một lần. Phiên chat sống lâu nên hợp với `client().connect(stream)`, vốn trả `ClientConnection` có `agent`, `closed`, `close()`. `connect(agentApp)` còn cho agent giả của C1 chạy ngay trong tiến trình. | Ghi `connect()` cho phiên, `connectWith()` cho probe. |
| n3 | nit | Spike §6.1 ("Kiểm tiếp Windows shim") | Đừng chép bộ lọc `.cmd` của Tern (`launch.rs:is_batch_shim`). Tern bỏ biến CLI để adapter quay về binary đi kèm, nhưng bundle của ta không có binary dự phòng. Hai adapter đã ghim tự xử lý shim: Claude đổi `claude.cmd` thành `@anthropic-ai/claude-code/bin/claude.exe` (`claude-cli.js:33`), Codex dùng `cross-spawn` trên win32. | Truyền đường dẫn `.cmd` nguyên vẹn. C6 kiểm trên Windows. |

## 3. So với Tern

| Điểm Tern xử lý | Spike hoặc PLAN | Ghi chú |
|---|---|---|
| Tìm CLI trên PATH (`which`), `available` khi có CLI và runner | Có, "resolve CLI tuyệt đối trước spawn" | Thêm kiểm `node` cho npm shim của Codex (m3). |
| Shim `.cmd` trên Windows (`is_batch_shim`) | Hoãn tới C6 | Adapter đã tự xử lý, không chép bộ lọc (n3). |
| Phiên bản adapter lấy theo ACP registry (`registry.rs`, cache 1 giờ), pin dự phòng 0.116.0 và 2.13.0 | Ghim cứng 0.118.1 và 2.16.1 | Ghim là hợp lý cho bundle. Cần ghi phiên bản CLI tối thiểu và cách báo lệch (m5 mục 6, §10). |
| Cài adapter bằng npm/bun với `.lock`, `installed.json`, `--save-exact` | Chỉ là phương án dự phòng | Có thể thành lựa chọn chính cho Claude nếu giấy phép không cho bundle (M2). |
| `_session/steering` với `idleBehavior: promptRequired` và 4 outcome; agy steer qua prompt | Chưa thử, xếp hàng | Thêm điểm agy trả prompt cũ ngay (m5). |
| `_auth/status_update` (Tern), `auth/status_update` | Spike thấy cả hai | PLAN §3 bản HEAD chỉ ghi dạng `_`. |
| `_claude/rateLimit`, `_meta.quota` | Có, kèm `quota/status_update` | Tốt. Đúng là Tern chưa dùng `quota/status_update`. |
| `_meta.codex` `threadStatus`, `closed`, `archived`, `error.willRetry` | Mới có `threadStatus` | Thiếu `error` (m5). |
| Subagent, `update_steps` của agy | PLAN có subagent | Thiếu `update_steps` (m5). |
| `host.rs` fs và terminal | PLAN C1 làm theo | Không agent nào trong ba bản ghim dùng (M1). |
| `$/cancel_request`, `elicitation/create`, request lạ phải trả `METHOD_NOT_FOUND` | Client của spike trả lỗi cho request lạ | SDK tự trả methodNotFound (`core/jsonrpc.js:763`). Thêm `$/cancel_request` vào §6.4. Chưa quảng bá elicitation thì không cần. |
| `rpc.rs`: agent là trưởng process group riêng, đóng stdin, chờ `GRACE` rồi kill | PLAN §7 "kill cây tiến trình" | Đã thử SIGKILL adapter Codex: `codex app-server` con thoát khi stdin đóng, sau 2 s không còn tiến trình mồ côi. Vẫn nên spawn `detached` để kill cả nhóm trên POSIX. |
| `traffic.rs` che secret theo key | PLAN bản HEAD chép theo | Không đủ cho email và label (m8). |
| agy đọc model mặc định từ `~/.gemini/antigravity-cli/settings.json` | Chọn qua `set_config_option` | Không cần với ACP configOptions. |

## 4. Sự cố refresh token Claude

**Đánh giá rủi ro: cao, đã có điều kiện để xảy ra.** Theo metadata đọc được (không đọc token): access token của System default đã hết hạn, file không được ghi lại từ trước C0. Spike xác nhận refresh token trong home tạm khác bản gốc, và bản tạm đã bị xoá. Lần dùng `claude` mặc định tiếp theo (TUI, extension v1 hay chat C2 cho System default) sẽ refresh bằng token cũ. Nếu máy chủ thu hồi token đã xoay vòng thì System default bị đăng xuất. Không phục hồi được bằng cách chép ngược, vì bản mới đã mất. Reviewer **không** thử refresh để xác nhận, theo đúng quy tắc.

Việc cần làm:
- Báo chủ dự án ngay: lần tới dùng Claude System default, nếu gặp lỗi OAuth hay yêu cầu đăng nhập thì chủ dự án tự chạy `claude auth login` (hoặc `/login`). Agent không tự login.
- Các profile của Orca dùng `CLAUDE_CONFIG_DIR` riêng nên không bị ảnh hưởng, trừ khi profile đó đã từng được symlink theo cách tương tự.
- Codex chưa bị ảnh hưởng (`last_refresh` cách 1,3 ngày, bản gốc và bản sao giữ nguyên mtime) nhưng có cùng cơ chế. Vì vậy cách "CODEX_HOME tạm + bản sao `auth.json` 0400" phải dừng ngay (B1).
- Cách smoke T4 của v2 (symlink credential Claude tới đích gắn chỉ đọc) cũng không an toàn: CLI thay chính symlink trong home tạm, không ghi vào đích, nên cờ chỉ đọc không ngăn được việc xoay vòng.

## 5. Đề xuất sửa PLAN-chat

Áp vào bản C1 đang sửa trong working tree. Mỗi mục ghi theo mục của PLAN.

1. **§3 "Cách cung cấp adapter"**: ghi điều kiện giấy phép (M2): "Claude Agent SDK là mã độc quyền. Bundle chỉ khi phân phối nội bộ, nếu không thì cài kiểu Tern với `--omit=optional`." Đổi "không cần Node/npm" thành "adapter không cần Node, nhưng `codex` cài bằng npm cần `node` trên PATH, phải kiểm trước khi spawn" (m3). Thêm: entry adapter xoá `ELECTRON_RUN_AS_NODE` khi khởi động (m2).
2. **§3 "Giao thức"**: `client().onNotification(…).onRequest(…).connect(ndJsonStream(...))` cho phiên sống lâu, `connectWith` cho probe. Agent giả C1 dùng `agent()` của SDK (n2).
3. **§3 "Host ACP" và §7**: đổi thành "Không quảng bá `fs`/`terminal` (C0: không agent nào trong ba bản ghim gọi). An toàn file dựa trên mode hỏi quyền đặt trước prompt, permission theo kind và sandbox của CLI. File đổi ngoài editor thì không có undo, nên UI phải nói rõ." Bỏ `host.ts` khỏi C1 hoặc chuyển sang §9 (M1).
4. **§3 "Usage" và §5**: ghi cả `auth/status_update` và `_auth/status_update`. Thêm nguồn lỗi `_meta.codex.error` (map `willRetry` sang `retryable`). Thêm một item mới, ví dụ `{ kind: 'auth'; state: 'unauthenticated' }`, cho `-32000` (Codex, agy) và cho `auth/status_update.state=unauthenticated` (Claude, vốn có `authMethods: []`). Item này có nút "Đăng nhập trong terminal" dùng luồng login của v1 (m5).
5. **§6.4 Permission**: đóng card khi nhận `$/cancel_request` theo id. Với Codex, chọn `reject_once` sẽ huỷ cả lượt (cancelled), nên UI phải hiện rõ. Option `allow_always` của Codex có id `accept_execpolicy_amendment`. Theo tên thì đây là sửa execpolicy lâu dài, chưa kiểm, nên cần xác nhận riêng.
6. **§6.5 Ô nhập**: "Một prompt đang chạy mỗi phiên. Steering chỉ qua `_session/steering` khi có `_meta.steering.supported`. Với agy, không gửi `session/prompt` chồng, vì agy coi đó là steer và trả lời prompt cũ ngay." Chuyển tool call `update_steps` của agy thành `plan` (m5).
7. **§2 và §6.2 "Mở trong terminal"**: dùng chung argv với ▶ của v1 (Codex `--no-daemon` cho tài khoản cô lập), kiểm định dạng sessionId và quote theo PLAN §2 (m6).
8. **§4 và §8 C2–C4**: thay câu "Codex giữ CODEX_HOME tạm và auth.json chỉ đọc" và tiêu chí C3 "smoke thật với `CODEX_HOME` tạm" bằng quy tắc ở §6 dưới đây (B1).
9. **§10 Rủi ro**: thêm (a) adapter Claude chạy `claude auth status` ở mỗi `initialize` và mỗi prompt, ghi `.claude.json` (m4); (b) phiên bản CLI tối thiểu: Claude Code ≥ 2.1.327 cho adapter 0.118.1, và codex-acp 2.16.1 được build với `@openai/codex` ^0.178, nên kiểm `--version` khi mở phiên và báo khi lệch; (c) nhiều tiến trình cùng tài khoản (N `codex app-server` của chat, appServer của v1, TUI) có thể refresh cùng lúc, C3 cần quan sát; (d) giấy phép (M2).
10. **§7 Ghi traffic**: giữ cách allowlist tên thao tác của working tree, thêm test không lộ `email`, `label`, `organization` (m8).

## 6. Quy tắc smoke cho C2–C4

Thay cho câu smoke "Sau C0…" ở §4. Áp dụng cả khi chỉ chạy `initialize`, vì cả hai adapter đều chạm credential ngay ở bước này.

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

## 7. Rủi ro cho C1–C6

| Rủi ro | Đánh giá | Giảm thiểu |
|---|---|---|
| VSIX ≤ 5 MB | Thấp. Bản 0.2.0 là 298 475 B và còn xterm. Phần thêm vào: hai adapter ≈ 1,07 MB (gzip), SDK trong extension ≈ 0,1 MB, cộng markdown-it và highlight.js. Ước lượng tổng 1,5–2 MB. Khi cài sẽ giải nén ≈ 4,5 MB. | C6 đo VSIX thật. Có thể bỏ locale của zod nằm trong bundle Codex. |
| Giấy phép | Trung bình đến cao (M2) | Chốt trước C2. |
| ESM trong extension host 1.95 | Thấp. Adapter là tiến trình `.mjs` riêng. SDK bundle CJS đã chạy được trên Node 20.18 (§1). | Giữ `dist/extension.cjs`, không dùng top-level await trong mã host. |
| `engines.node >=22` của adapter Claude so với Node 20.18 của 1.95 | Thấp đến trung bình. `initialize` chạy được, các luồng sâu chưa thử trên 1.95. | C2 chạy smoke cả trên 1.95.0, như spike đã làm cho `perm`. |
| Remote, WSL (`extensionKind: workspace`) | Chưa kiểm. Trên remote, `process.execPath` là node của VS Code Server, `ELECTRON_RUN_AS_NODE` vô hại. CLI phải được cài ở phía remote. | C6 thử ít nhất một remote (SSH hoặc WSL), hoặc ghi rõ là chưa hỗ trợ. |
| Windows | Adapter tự xử lý shim (n3). Chưa chạy thử. | C6. |
| Xoay vòng token khi nhiều tiến trình cùng tài khoản | Trung bình với Codex: mỗi phiên một `app-server`, cộng appServer của v1 và TUI | Quan sát ở C3. Có thể giới hạn số phiên đồng thời của mỗi tài khoản Codex. |
| `.claude.json` bị ghi thường xuyên (m4) | Thấp đến trung bình | Ghi vào §10, kiểm ở C2. |

## 8. Fixture

- **Redact đạt.** Không có email, UUID, token (`sk-`, `eyJ`, `ya29.`, `1//`), đường dẫn `/home` hay `/Users`, `rollout`, `.codex`, `.claude` hay `installation_id`. Session, tool và message dùng bí danh `id-N`, cwd chuẩn hoá thành `/tmp/acp/work`, kể cả khi bị chia giữa các chunk. Các trường đã che: `email`, `label`, `organization`, `plan`, `kind`, `description`, `title`, URL (`example.invalid`), tên lệnh cục bộ của agy (`custom-9`, `custom-10`). Session id thật (UUID) không bí mật nhưng trỏ tới file lịch sử, nên dùng bí danh là đúng. `overageDisabledReason: "org_level_disabled"` và các mốc `resetsAt` vẫn còn, không định danh được ai, chấp nhận được.
- **Đủ cho agent giả C1** với các luồng initialize, new, set_mode/set_config_option, stream, permission bị từ chối, cancel, load và resume. Id hai chiều trùng nhau (Codex id 0, agy "1") là ca test tốt. Thiếu những gì đã liệt kê ở m7. Nên giữ `plan` dạng enum để test header.

## 9. Lệnh đã chạy

`npm install --prefix` ba gói vào thư mục tạm; esbuild 0.28.2 với đúng tham số của spike (ESM, CJS, ESM không banner); `ELECTRON_RUN_AS_NODE=1 .vscode-test/vscode-linux-x64-{1.95.0,1.151.1}/code` với `initialize` (home rỗng, CLI giả rồi CLI thật); client SDK bundle CJS chạy trên Electron; SIGKILL adapter Codex rồi kiểm `ps`; `agy acp --help` và `initialize` với `--gemini-dir` tạm; validate fixture bằng `zod.gen.js` của SDK; `grep` mã của adapter, `strings` binary của codex, claude và agy; đọc metadata (mtime, tuổi `expiresAt`, `last_refresh`) của credential mặc định, không in token. Không gửi prompt, không login, logout hay refresh. Không build hay test trong repo. Thư mục tạm đã xoá.
