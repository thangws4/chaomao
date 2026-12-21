# Review C1 · Gỡ terminal panel và lõi chat

Ngày 2026-12-21 · Reviewer: Claude Opus 5.5 · Đối tượng: `git diff 0c3eb9a..c2e7200` (`c2e7200 feat(chat-c1)`), kiểm trong worktree tách riêng `/tmp/tui-review-c1`. Đối chiếu PLAN §8, [PLAN-chat](../PLAN-chat.md) §3, §5–§8, [hợp đồng](../chat-contracts.md) và [review C0](chat-c0.md).

Trong lúc review, `main` đã có thêm `ef6cc94 fix(review-chat-c0)`. Finding dưới đây ghi theo `c2e7200`. Ở những chỗ liên quan, tôi đọc `ef6cc94` bằng `git show` (không chạy) và ghi trạng thái vào cột "Đề xuất".

## Kết luận

**Mã C1: PASS có điều kiện. Tách song song C2–C5: CHƯA.**

- Phần gỡ terminal panel sạch: không còn code, alias, setting, lệnh, khóa nls hay dependency mồ côi. ▶ mở terminal VS Code như v1 và đã qua integration. Phần dùng chung đã chuyển sang `src/core/{links,safePath,openLink}.ts`.
- Lõi chat có vòng đời tốt: tiến trình chạy theo process group, có marker để dọn job tách nhóm, timeout khi mở (45 s) và khi dừng (5 s), permission chờ đến khi người dùng chọn, hủy hoặc agent rút yêu cầu. validate từ chối trường thừa, CSP dùng nonce, có kiểm Workspace Trust. Đóng tab, đóng panel hay deactivate đều không để lại tiến trình (integration "cleanup" PASS).
- Có hai lỗi major cần sửa trước khi chia nhánh, vì cả hai nằm trong file dùng chung. (M1) Bộ lọc hiển thị làm sai nội dung chat. (M2) env của VS Code và Orca lọt vào CLI cùng mọi lệnh mà agent chạy. Đây là hồi quy so với `terminalEnv` của panel cũ.
- Hợp đồng chưa đủ để bốn nhánh chạy song song mà không đụng nhau (B1). Provider không có đường nào để đưa dữ liệu ra transcript hay UI. Protocol thiếu những trường và message C2–C5 bắt buộc cần. Bảng quyền sửa chỉ phủ một phần nhỏ phạm vi của từng nhánh. `ef6cc94` còn xác nhận vấn đề: logic riêng của Codex (`session_info_update`) và agy (`update_steps`) đang nằm trong `model.ts` và `session.ts` dùng chung.

Số finding: **1 blocker (chỉ chặn việc tách song song), 2 major, 4 minor, 2 nit.**

## 1. Gỡ terminal panel

| Hạng mục | Cách kiểm | Kết quả |
|---|---|---|
| Code, test và harness | `grep` `terminalPanel`, `agentAccounts.terminal` (viewType), `sendSelection`, `xterm`, `passthrough`, `ownTerminalFocused`, `tabFocused`, `terminal.location`, `confirmClose`, `package-readme`, `terminal-t3` trong `src`, `test`, `webview`, `scripts`, manifest và cấu hình | Không còn. Chỉ còn `terminal.reuseExisting`, đang dùng cho TerminalManager v1. |
| `package.json` | So contributions | Đã bỏ activation `onWebviewPanel:agentAccounts.terminal`, lệnh `sendSelection`, Alt+K, 5 setting `terminal.*`, script `test:terminal-perf` và `package-readme`, cùng 8 gói `@xterm/*`. `openChat` không cần `onCommand` vì engines ^1.95 sinh activation ngầm. Ctrl/Cmd+Esc và `editor/title` chuyển sang `openChat` đúng PLAN-chat §3. |
| `package.nls.json` | Đối chiếu 19 khóa `%…%` trong manifest | Khớp từng khóa, không thừa, không thiếu. |
| ▶ v1 | Integration `play · openTerminal · reuse · Shift · remove · simulated login` trên 1.95.0 và 1.151.1 | PASS. `TerminalManager` đã bỏ tham số `cwd` vốn chỉ panel dùng. |
| Phần dùng chung | Đọc diff | `fileLinks`, `safePath`/`resolveLink`, `openLink` nằm trong `src/core`, có test `links.test.ts`. |
| `.vscodeignore`, VSIX | `vsce ls` | Có `dist/agents/*.mjs`, `chat.{js,css}` và `README.md` gốc. Không có `test/`, `docs/`, fake, fixture hay `node_modules`. |
| ThirdPartyNotices | Đọc diff | Bỏ mục xterm là đúng. Ở `c2e7200` chưa ghi các gói đã bundle (C0 M2). `ef6cc94` thêm 370 dòng. |
| README, CHANGELOG | Đọc diff | README đã bỏ mục Agent Terminal, ảnh và setting. CHANGELOG bị xóa mục 0.2.0 (m2). |

## 2. Lõi chat

| Hạng mục | Đánh giá |
|---|---|
| Vòng đời tiến trình | `spawnCli` chạy `detached`. `killTree` gửi SIGKILL cho cả group, hủy stdio, rồi `reapDetached` dọn các tiến trình mang marker riêng của lần chạy (chỉ trên Linux). `stop` chỉ chạy một lần. Unit test job tách nhóm và integration "cleanup" đều PASS. |
| Lỗi, exit, timeout | Tiến trình thoát hoặc stdout kết thúc thì `ended` resolve và phiên báo "Mất kết nối". Mở phiên quá 45 s, hoặc agent không phản hồi 5 s sau khi hủy, thì phiên chuyển sang failed. `dispose` chờ cancel tối đa 200 ms rồi kill. Thứ tự các lệnh `abort`, `finish` và trạng thái đều đúng. |
| Permission | Request được giữ trong `pending` đến khi người dùng chọn, bấm hủy, lượt bị hủy hoặc agent abort (`$/cancel_request` đi vào signal của handler). Chỉ card đầu tiên chọn được. Chỉ số option được kiểm và trả về optionId gốc. |
| Nhiều phiên | Mỗi tab có một `Session` và một tiến trình độc lập. Update lệch sessionId bị bỏ. Host kiểm tab còn mở và là tab hiện tại. |
| env theo tài khoản | `accountEnv` và `childEnv` gỡ override của provider khác (unit test cho cả 3 provider). Còn lọt env của VS Code và Orca xuống tiến trình cháu (M2). |
| Reducer, patch, throttle | Gộp chunk theo kind và messageId, tool cập nhật đúng vị trí, plan thay theo lượt, output cắt 20 KiB đúng biên UTF-8. PatchQueue gom thay đổi trong 33 ms. Riêng `display()` làm sai nội dung (M1). |
| Panel, serializer, `session/load` | setState chỉ chứa khóa tab ngẫu nhiên. Bản ghi phía host gắn fingerprint SHA-256 của provider, id và home, kèm cwd và sessionId. Chỉ khôi phục khi tài khoản và thư mục còn khớp. Có test cho state bị giả mạo. Integration reload PASS. |
| Webview | `validate` đếm số khóa nên từ chối trường thừa. CSP `default-src 'none'`, script dùng nonce, `localResourceRoots` chỉ là `dist/webview`. Preact escape text. Liên kết được kiểm lại trên host qua `resolveLink`. |
| Workspace Trust | Manifest khai `untrustedWorkspaces: false`, đồng thời `open()`, xử lý message và deserialize đều kiểm `isTrusted`. |

## 3. Bảng finding

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| B1 | **blocker** (chỉ chặn tách C2–C5) | `docs/chat-contracts.md:17,48-57`; `src/chat/agents.ts:10-24`; `src/chat/protocol.ts:5-16` | Xem mục 5. `observe(event): void` không có đầu ra. Protocol thiếu header, mode, model, context, lệnh, đính kèm và diff. Bảng quyền sửa bỏ sót `src/providers/<provider>`, phần host của UI, integration chat (đang nằm trong `suite.cjs`/`interact.mjs` dùng chung) và các kịch bản của agent giả. Ở `ef6cc94`, logic riêng của Codex và agy đã phải đặt trong `model.ts` và `session.ts` dùng chung. | Sửa hợp đồng và tạo khung trong C1 theo mục 5 trước khi chia nhánh. |
| M1 | **major** | `src/chat/patch.ts:8-10` (gọi `redact` của `src/core/log.ts:10-13`); test ghim hành vi ở `test/unit/chat.test.ts:58` | `display()` dùng bộ che log cho nội dung chat, áp vào user, assistant, thinking, plan và tool output. Chạy bản bundle của `patch.ts`: `The basic idea is simple; the token expires.` → `The basic [redacted] is simple; the token [redacted]`. `const apiKey = loadKey(); monkey = 3` → `const apiKey = [redacted] monkey = [redacted]`. `Run /help, or a / b, see </div>` → `Run […] or a […] b, see <[…]>`. `x = a // 2` → `x = a […] 2`. Như vậy câu văn, code, slash command (kể cả prompt người dùng tự gõ) và thẻ markdown đều bị sửa. C5 render markdown và gợi ý `/lệnh` sẽ nhận dữ liệu sai. `ef6cc94` chưa sửa. | Bỏ `redact` khỏi đường hiển thị. Chỉ giữ mẫu secret có tiền tố rõ (`sk-`, `eyJ`, `ghp_`, `ya29.`, `AIza`). Thay regex đường dẫn bằng mẫu tuyệt đối có ít nhất hai đoạn, ví dụ `(?<![\w.:/])\/(?:[^\s"'<>/]+\/)+[^\s"'<>/]*`, và chỉ che khi nằm ngoài cwd và workspace. Thêm test cho các câu ở trên và cập nhật assert ở `chat.test.ts:58`. |
| M2 | **major** | `src/chat/agents.ts:37-40`; `src/chat/agents/claude.ts:5`; `src/chat/agents/codex.ts:5`; `esbuild.mjs:6-10`; `src/chat/host.ts:15-16,95` | Panel cũ lọc `^(VSCODE_\|ELECTRON_RUN_AS_NODE$\|ELECTRON_NO_ATTACH_CONSOLE$\|CHROME_DESKTOP$\|GDK_BACKEND$)` (`0c3eb9a:src/terminalPanel/ptyHost.ts:28`). C1 xóa bộ lọc mà không chuyển sang chat. Thử với bundle `codex.mjs`, CLI giả và `env -i`: tiến trình được spawn qua `CODEX_PATH` thấy `ELECTRON_RUN_AS_NODE`, `VSCODE_PID`, `CODEX_PATH` và marker. Cả hai bundle đều spawn với `{...process.env}` (`grep` thấy trong `claude.mjs` và `codex.mjs`). Hệ quả là mọi lệnh Bash của Claude hay Codex thừa kế `ELECTRON_RUN_AS_NODE=1`. Ví dụ agent chạy `pnpm test:integration` của chính repo này thì VS Code dưới test sẽ khởi động như Node. Job `terminal/*` của host nhận nguyên env của extension host. Integration agy chỉ kiểm `CODEX_HOME$CLAUDE_CONFIG_DIR`, còn harness cũ kiểm cả `ELECTRON_RUN_AS_NODE$VSCODE_PID`. | Đưa một bộ lọc chung vào `src/core/env.ts`, dùng cho mọi spawn của chat: `VSCODE_*`, `ELECTRON_*`, `CHROME_DESKTOP`, `GDK_BACKEND` cùng biến của Orca và Claude Code (C0 m2). Banner bundle xóa `ELECTRON_RUN_AS_NODE`. Agent giả ghi **tên** biến của tiến trình con ra file để test so. Ở `ef6cc94`: banner đã xóa `ELECTRON_RUN_AS_NODE`, `launcherOverrides` gỡ Orca và CLAUDECODE, `host.ts` đã bị bỏ, nhưng **vẫn lọt `VSCODE_*`, `GDK_BACKEND`, `CHROME_DESKTOP`** và chưa có test cho tiến trình cháu. |
| m1 | minor | `src/chat/process.ts:8-20` | Panel cũ không kill server dùng chung: `sharedServer(argv)` loại `app-server --managed-daemon` và `daemon pid-update-loop` (`0c3eb9a:src/terminalPanel/processTree.ts:12-15`). `reapDetached` gửi SIGKILL cho mọi tiến trình mang marker. Nếu daemon Codex được tạo trong cây của một phiên chat (ví dụ Claude chạy `codex` System default), đóng tab sẽ kill daemon mà các TUI khác đang dùng. `ef6cc94` không đổi file này. | Đọc thêm `/proc/<pid>/cmdline` và bỏ qua server dùng chung cùng các tiến trình con của nó như code cũ. Viết unit test với một tiến trình giả có argv tương ứng. |
| m2 | minor | `CHANGELOG.md:1-3`; `README.md:9`; `package.json:5` | Mục `## 0.2.0` của bản đã phát hành bị xóa, trong khi version vẫn là 0.2.0 và README vẫn hướng dẫn cài `agent-accounts-0.2.0.vsix`. Hai VSIX cùng tên giờ khác nhau: một bản có terminal panel, một bản có chat. Cũng không có dòng nào báo terminal panel đã bị gỡ. `ef6cc94` vẫn vậy. | Khôi phục mục 0.2.0. Thêm mục "Chưa phát hành" ghi việc gỡ Agent Terminal và các setting `terminal.*`, cùng bản xem trước chat. Có thể để C6 đổi số phiên bản, nhưng không xóa lịch sử. |
| m3 | minor | `src/chat/panel.ts:82`; `webview/chat.tsx:68-75` | Host bỏ qua `prompt` khi `m.tab !== this.active` mà không báo lại, còn webview đã xóa draft. Có thể xảy ra khi đang gõ mà một tab mới được mở bằng Ctrl+Esc, sidebar hoặc khôi phục. Prompt mất mà người dùng không biết. `ef6cc94` vẫn vậy. | Với `prompt`/`enqueue`, chỉ cần kiểm tab còn tồn tại và trạng thái idle, không đòi tab active. Hoặc chỉ xóa draft khi thấy item user mới xuất hiện trong patch. |
| m4 | minor | `README.md:30-32`; `src/chat/panel.ts:93-98,147-150` | Mục "Dữ liệu và quyền truy cập" chưa nói chat lưu sessionId, cwd và fingerprint tài khoản trong `workspaceState`, cũng chưa nói CLI tự chạy công cụ với quyền của người dùng. Khi người dùng đóng panel, `clear()` không gọi `serializer.save([])`, nên bản ghi cũ còn mãi. | Bổ sung README. Khi `onDidDispose` chạy mà `!this.disposed` (người dùng đóng panel, không phải deactivate), xóa bản ghi. |
| n1 | nit | `src/chat/patch.ts:37-53`; `Patch` trong `protocol.ts:6` | Mỗi 33 ms, host gửi lại toàn bộ item đang stream và chạy lại toàn bộ bộ lọc trên chuỗi tích lũy, nên chi phí theo độ dài câu trả lời là O(n²). | Nếu cần thì thêm thao tác append cho text đang stream **trước khi** C5 bắt đầu, vì đó là thay đổi protocol. |
| n2 | nit | `package.json:16` | [Suy luận, chưa thử] Ai nâng cấp từ 0.2.0 khi đang mở Agent Terminal sẽ được VS Code khôi phục một webview `agentAccounts.terminal` không có serializer, nên thấy một tab trống. | Ghi vào CHANGELOG để người dùng tự đóng tab. |

Đã hết hiệu lực ở `ef6cc94` (không tính vào số finding): hạn chế của `host.ts` (`safePath` ném lỗi khi thư mục cha chưa tồn tại, nên ghi tệp vào thư mục mới bị từ chối, và mọi argv đều bị coi là đường dẫn). Lý do là `ef6cc94` đã bỏ `host.ts` và đặt `clientCapabilities: {}` theo C0 M1.

## 4. Agent giả và test

- **Bắt được bug thật:** có. Agent giả thoát với mã riêng khi có sai lệch: thiếu capability, cwd khác, sessionId của load sai, prompt chồng hoặc prompt trước khi đặt mode an toàn, optionId không phải `reject_once`, kết quả `fs/read` sai. Unit test kiểm: lựa chọn ngoài phạm vi bị bỏ, hủy khi đang chờ quyền, traffic chỉ gồm tên RPC, symlink và junction thoát root, output UTF-8 bị cắt, job tách nhóm bị dọn, state serializer bị giả mạo. Integration chạy qua CDP: stream, permission, cancel, lỗi quota không lộ chi tiết, liên kết mở đúng dòng, hai tab, reload và `session/load`.
- **Lỗ hổng:** (1) `chat.test.ts:58` ghim chính hành vi sai của M1. (2) Không có test env cho tiến trình cháu (M2). (3) Chưa có ca agent thoát giữa lượt, timeout 45 s hoặc 5 s, `session/load` thất bại, hay hai tab cùng chạy prompt một lúc. (4) "cleanup" chỉ tìm tiến trình theo HOME, cwd hoặc biến home trong HOME tạm. Tiến trình mất cả ba dấu hiệu đó sẽ lọt qua.
- **VSIX:** `vsce ls` không có fake hay fixture. `suite.cjs` dưới `INSTALLED_TEST` còn kiểm regex `docs|test|node_modules|bench|harness|fixture|.map`. `pnpm test:vsix` PASS.

## 5. Sẵn sàng song song C2–C5?

**Chưa.** Theo PLAN-chat §6 và §8, mỗi nhánh đều cần sửa những file mà hợp đồng xếp vào loại dùng chung và "chỉ bổ sung". Các nhánh sẽ cùng thêm nhánh vào những union và switch giống nhau (`ClientMessage`, `validate`, router trong `panel.ts`, `Transcript.update`, `catch` trong `session.ts`), nên xung đột khi gộp gần như chắc chắn xảy ra.

### 5.1 Chỗ thiếu, theo từng nhánh

| Nhánh | Phạm vi theo PLAN | Phải đụng file dùng chung |
|---|---|---|
| C2 Claude | permission, cancel, mode/model, load/resume, rate limit trực tiếp, Mở trong terminal | `session.ts` (chính sách mode, `set_config_option`, phân loại lỗi quota/auth), `model.ts`/`protocol.ts` (usage, header), `accountCommands.ts` và `terminalManager.ts` (resume), `extension.ts` (đẩy rate limit sang sidebar), `src/providers/claude/**` |
| C3 Codex | như C2 | Như C2. Thêm `session_info_update._meta.codex` mà `ef6cc94` đã đặt trong `model.ts`. `--no-daemon` khi resume nằm trong `src/providers/codex/**`. |
| C4 agy | như C2 | `update_steps` → plan (đã nằm trong `model.ts` ở `ef6cc94`), lỗi -32000, `src/providers/antigravity/**` |
| C5 UI | markdown, diff, @file, /lệnh, ảnh, mode, context %, lịch sử, Alt+K, ảnh 3 theme | `protocol.ts` (header, message mới), `panel.ts` (mở diff, `findFiles`, chèn vào editor), `session.ts` (prompt kèm đính kèm), `patch.ts` (M1), `package.json` (Alt+K, dependency markdown-it/highlight.js), `pnpm-lock.yaml`, `extension.ts` (đăng ký lệnh), `test/fakes`, `suite.cjs`/`interact.mjs`, `screenshots.mjs`/`visual.cjs` |

### 5.2 Yêu cầu sửa hợp đồng và khung trong C1, trước khi chia nhánh

1. **Hook provider có đầu ra.** Trong `agents.ts`:
   ```ts
   export interface AgentSink {
     put(item: DistributiveOmit<ChatItem, 'id'>): void   // host cấp id
     usage(value: TabUsage): void
     login(): void
   }
   export interface LaunchSpec {
     // …
     observe?(event: AgentEvent, sink: AgentSink): void
     mapUpdate?(update: SessionUpdate): SessionUpdate | null | undefined   // null = nuốt, undefined = giữ nguyên
     classify?(error: unknown, phase: 'open' | 'prompt'): 'auth' | 'quota' | undefined
   }
   ```
   Thêm `AgentEvent` `{ type: 'error'; phase; error }`. Chuyển code `update_steps` của agy và `session_info_update` của Codex (hiện ở `model.ts` của `ef6cc94`) cùng regex quota của `session.ts` sang `agents/<provider>.ts`. Sau bước này, C2–C4 chỉ cần sửa file của mình.
2. **Định nghĩa đủ protocol ngay bây giờ**, kèm validator và test, để C2–C4 điền dữ liệu và C5 hiển thị mà không ai phải sửa type:
   - `Tab.header?: { plan?; windows?: {label; used; resetsAt}[]; model?; models?; mode?; modes?; context?: {used; size}; commands?: {name; description}[]; image?: boolean }`, lấy dữ liệu từ `Transcript.configOptions/commands/usage/mode` vốn đã có nhưng chưa gửi đi.
   - `ClientMessage` thêm sẵn: `setMode {tab, mode}`, `setOption {tab, id, value}`, `openDiff {tab, id, index}`, `insert {tab, text}`, `files {tab, query}` ↔ `HostMessage files`, `prompt.attachments?`.
   - Router: `panel.ts` chuyển message của UI sang `src/chat/ui.ts` (thuộc C5), message của provider sang `Session`. Thêm loại mới thì thêm vào file của nhánh, không sửa switch chung.
3. **Mở rộng bảng quyền sửa:** C2/C3/C4 thêm `src/providers/<provider>/**` và `test/unit/<provider>.test.ts`. C5 thêm `src/chat/ui.ts`, `src/chat/diff.ts`, `src/chat/files.ts`, `test/integration/chat.cjs` và `chatInteract.mjs`. C1 cần **chuyển** các bước chat hiện có ra khỏi `suite.cjs` và `interact.mjs` sang hai file này, vì hợp đồng ghi `test/integration/chat*` thuộc C5 nhưng thực tế file đó chưa tồn tại.
4. **Mỗi file nóng có một chủ:**
   - `package.json` và `pnpm-lock.yaml`: chỉ C5 được sửa. Thêm sẵn `markdown-it` và `highlight.js` cùng contribution của Alt+K (`agentAccounts.chat.sendSelection`) và "Mở trong terminal" ngay trong C1. Nhánh khác cần dependency thì đưa qua một commit nhỏ lên `main` trước, rồi rebase.
   - `esbuild.mjs`: đóng băng sau khi sửa banner (M2). C2 và C3 không cần sửa.
   - `src/extension.ts`, `src/accountCommands.ts`: C1 thêm sẵn hook `resume(accountId, cwd, sessionId)` gọi TerminalManager. Sau đó đóng băng đến C6.
   - Nhật ký `PLAN-chat.md` và `chat-contracts.md`: các nhánh **không** sửa. Mỗi nhánh ghi vào `docs/reviews/chat-cN-notes.md`, người điều phối gộp sau khi merge. Nếu nhiều nhánh cùng append vào cuối một file thì lần nào cũng xung đột.
   - `test/unit/helpers.ts`: đóng băng. Helper riêng để trong file của nhánh.
5. **Agent giả theo plugin:** `test/fakes/acpAgent.mjs` nạp `test/fakes/scenarios/{claude,codex,agy,ui}.mjs`, mỗi file thuộc một nhánh và đăng ký theo từ khóa prompt. Fixture C0 (`codex-main`, `agy-perm`, `agy-load`) mà agent giả đang đọc phải để chỉ đọc. Nhánh nào cần dữ liệu khác thì thêm file với hậu tố mới.
6. **Chốt chính sách trước khi chia nhánh**, vì mỗi điểm làm đổi hành vi của cả ba provider:
   - Mode: hiện cứ có `current_mode_update` khác mode đã đặt là phiên failed, trong khi C2 lại có "đổi mode/model". Cần chốt cho phép mode nào, có đặt lại trước prompt hay không, và chỗ cấu hình nằm trong LaunchSpec.
   - Bộ lọc hiển thị (M1) và env (M2).
   - Giấy phép bundle Claude (C0 M2): `ef6cc94` đã ghi "chỉ dùng nội bộ".
7. **Thứ tự gộp:** C2, C3, C4 chỉ đụng file riêng nên gộp trước theo bất kỳ thứ tự nào. C5 rebase sau cùng. Mọi thay đổi vào file dùng chung đi qua một PR "hợp đồng" nhỏ lên `main`, rồi các nhánh rebase lại.

## 6. Kết quả lệnh (trong `/tmp/tui-review-c1`, `c2e7200`)

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | PASS. Vitest: 16 file, 122 test pass, 1 skip (test theo nền tảng). Build: `extension.cjs` 237.9 KB, `chat.js` 17.5 KB, `chat.css` 2.2 KB, `main.js` 21.1 KB, `agents/codex.mjs` 1.2 MB, `agents/claude.mjs` 2.5 MB. |
| `xvfb-run -a pnpm test:integration` | PASS trên 1.95.0 và 1.151.1 (source): activate · add · CLI recovery · openTerminal · reuse · Shift · chat tabs · permission · cancel · reload · cleanup · env · remove · simulated login · quota |
| `pnpm package` | PASS, không cảnh báo. `agent-accounts-0.2.0.vsix` gồm **26 file, 1 253 929 B (1.2 MB)**. |
| `vsce ls --no-dependencies` | `CHANGELOG.md, LICENSE, README.md, ThirdPartyNotices.txt, package.json, package.nls.json, dist/extension.cjs, dist/agents/{claude,codex}.mjs, dist/webview/{chat.js, chat.css, main.js, main.css, codicon-*.ttf, claude-*.svg, codex-*.svg, antigravity-*.svg}, media/{accounts,antigravity,claude,codex,icon}.svg, media/icon.png, scripts/verify-agy-isolation.sh` |
| `xvfb-run -a pnpm test:vsix` (thêm) | PASS trên 1.95.0 và 1.151.1 (VSIX) |
| Thử env (M2) | `env -i`, HOME và `CODEX_HOME` tạm, CLI giả thay `codex`. Chỉ ghi tên biến. Sau đó `ps` sạch. |
| Thử `display()` (M1) | Bundle `src/chat/patch.ts` bằng esbuild vào `/tmp` rồi chạy bằng node |

An toàn: không chạy adapter với CLI thật, không gửi prompt, không đụng credential, không login, logout hay refresh. Không chạm daemon 445863 và 445954. Không còn tiến trình mồ côi. Repo chính chỉ có thêm file này.

## Xác minh a142ef3

Ngày 2026-12-21 · Reviewer: Claude Opus 5.5 · Đối tượng: `git diff 3232525..a142ef3` (`a142ef3 fix(review-chat-c1)`), kiểm trong worktree tách riêng `/tmp/tui-review-rc1` (đã gỡ). `cp -al .vscode-test` báo lỗi cross-device vì `/tmp` là tmpfs, nên tôi chép bằng `cp -a`. Dòng `file:line` dưới đây ghi theo `a142ef3`.

**Kết luận: PASS. Có thể tách song song C2–C5.** Không còn blocker hay major. Còn mở 3 minor và 3 nit. Không mục nào bắt nhánh phải sửa file chung trước khi bắt đầu. R1 và R2 nằm trong file chỉ người gộp được sửa, nên cần một commit hợp đồng nhỏ trên `main`, tốt nhất trước khi gộp C5 (R1) và C2/C3 (R2).

### Kết quả lệnh

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | PASS. Vitest: 18 file, 144 test pass, 1 skip. Build: `extension.cjs` 257.0 KB, `chat.js` 18.5 KB, `chat.css` 2.5 KB, `agents/codex.mjs` 1.2 MB, `agents/claude.mjs` 2.5 MB. |
| `xvfb-run -a pnpm test:integration` | PASS trên 1.95.0 và 1.151.1 (source): activate · add · CLI recovery · openTerminal · reuse · Shift · chat tabs · permission · cancel · reload · cleanup · env · remove · simulated login · quota. Cặp `chat-ui-selection.{cjs,mjs}` được runner tự nạp và chạy trước bước reload. |
| Thử `display()` | Bundle `src/chat/patch.ts` bằng esbuild vào `/tmp` rồi chạy bằng node với root `/tmp/ws`. Kết quả ở R1. |

An toàn: chỉ dùng agent và CLI giả của repo. Không chạy adapter với CLI thật, không gửi prompt, không đụng credential, không login hay logout. Sau khi chạy, `ps` không còn tiến trình nào của worktree. Repo chính chỉ có thêm mục này.

### Trạng thái finding cũ

| # | Trạng thái | Bằng chứng |
|---|---|---|
| B1 | **Đã đóng** | (1) Hook có đầu ra: `AgentSink` gồm put(key)/header/usage/login, `mapUpdate`, `classify`, `allowedModes`, cùng `AgentEvent` error/notification (`src/chat/agents.ts:12-39`), đều đã nối vào `session.ts:35-52,74-82,139-154`. (2) Code riêng của provider đã rời khỏi `model.ts` và `session.ts`: agy `update_steps` → `agents/antigravity/index.ts:19-32`, Codex `session_info_update` → `agents/codex/index.ts:14-22`, regex quota → `agents/common.ts:7-9`. `grep` không còn codex/agy/update_steps/willRetry trong model, session, patch và protocol. (3) Protocol cho C5 có đủ `Tab.header`, setMode/setOption, attachments, files/history/load/insert/openDiff/link, selection/editor/settings, có validator và test từ chối khóa thừa (`protocol.ts:8-96`, `ui/protocol.ts`, `chatContracts.test.ts:33-61`). Router đẩy UiMessage sang `src/chat/ui/` (`panel.ts:163-171`), nên C5 thêm message mà không phải sửa switch chung. (4) Agent giả tự nạp `test/fakes/scenarios/<nhánh>/*.mjs` và dừng nếu trùng tên (`acpAgent.mjs:11-21`). Integration tự nạp `chat-<nhánh>*.[cm]js` (`suite.cjs:78-82`). (5) Mỗi nhánh có nhật ký riêng `docs/chat-log/<nhánh>.md`. Bảng quyền sửa phủ `src/providers/<provider>/**`, `src/chat/ui/**` và integration của C5. Dependency và contribution của C5 đã được thêm sẵn. Chính sách mode đã chốt. |
| M1 | **Đã đóng phần câu thường, còn dư → R1** | `display()` không còn dùng bộ che log (`patch.ts:8-12`). Cả bốn câu mẫu của M1 giờ giữ nguyên, đã kiểm lại. Có test ở `chatContracts.test.ts:14-29`. Vẫn còn làm sai một số dạng code phổ biến (R1). |
| M2 | **Đã đóng** | `launcherOverrides` gỡ `VSCODE_*`, `ELECTRON_*`, `GDK_BACKEND`, `CHROME_DESKTOP`, Orca, `CLAUDECODE` và biến log/cấu hình adapter (`src/core/env.ts:21-28`). Banner bundle xóa `ELECTRON_RUN_AS_NODE` (`esbuild.mjs:9`). Test `ui-env` ghi **tên** biến của tiến trình cháu và so với 16 biến cấm (`chatContracts.test.ts:73-84`). Bộ lọc cũng áp cho terminal ▶ qua `accountEnv('shell')`. Tôi đã kiểm: VS Code vốn đã lọc `VSCODE_*`/`ELECTRON_*` khỏi terminal, còn `VSCODE_IPC_HOOK_CLI` thì terminal remote tự đặt lại, nên không có hồi quy. |
| m1 | **Đã đóng** | `jobs()` loại `app-server --managed-daemon`, `daemon pid-update-loop` và cây con của chúng. Khi có server chung thì không gửi tín hiệu cho cả group (`process.ts:8-66`). Có test cho cả hai dạng argv (`chatProcess.test.ts:28-47`). |
| m2 | **Đã đóng** | Đã khôi phục `## 0.2.0`. Mục "Chưa phát hành" ghi việc gỡ Agent Terminal và năm setting. README ghi rõ bản 0.2.0 dùng Agent Terminal. |
| m3 | **Đã đóng** | `prompt`/`enqueue` được xử lý trước bước kiểm tab active (`panel.ts:151`). |
| m4 | **Đã đóng** | README có thêm mục `workspaceState` và mục CLI tự chạy công cụ. `onDidDispose` gọi `save([])` khi người dùng đóng panel, còn deactivate thì giữ bản ghi (`panel.ts:180-181`, có test ở `chatPanel.test.ts`). |
| n1 | **Còn mở (nit)** | Patch vẫn gửi lại toàn bộ item đang stream. Muốn sửa phải đổi protocol, nên đó là việc của người gộp, không phải của C5. |
| n2 | **Đã đóng** | CHANGELOG có dòng hướng dẫn đóng tab Agent Terminal trống. |

### Finding mới

| # | Mức | Vị trí | Bằng chứng | Đề xuất | Ảnh hưởng nhánh |
|---|---|---|---|---|---|
| R1 | minor | `src/chat/patch.ts:10-11` | Regex đường dẫn che mọi đường dẫn tuyệt đối từ hai đoạn trở lên nằm ngoài root, và nhánh UNC khớp mọi cặp `\\`. Kết quả chạy thử: `fetch('/api/v1/users')` → `fetch('[…]')`, `app.get("/users/:id", h)` → `app.get("[…]", h)`, `#!/usr/bin/env node` → `#![…] node`, `sudo vim /etc/nginx/nginx.conf` → `sudo vim […]`, `line.split('\\n')` → `line.split('[…]')`, `Pattern.compile("\\d+\\s")` → `Pattern.compile("[…]")`. Đoạn cuối của đường dẫn còn nuốt cả dấu câu phía sau: `[intro](/docs/intro/start)` → `[intro]([…]`, `see (/opt/app/x), ok` → `see ([…] ok`. Hợp đồng ghi "giữ code" (`chat-contracts.md:43`), nhưng route API, shebang và chuỗi regex có escape đều bị sửa, còn link markdown mất dấu `)`. | Chỉ che đường dẫn bắt đầu bằng home, tmpdir hoặc các gốc dữ liệu người dùng (`/home/`, `/Users/`, `/root/`, `/private/`, `/var/folders/`, `X:\Users\`), cộng với UNC có dạng `\\host\share\…`. Bỏ `)]},;.` ở cuối khỏi phần khớp. Thêm các câu trên vào `chatContracts.test.ts:14`. | **C5**: markdown và code block hiển thị sai, mà C5 không được sửa `patch.ts`. Người gộp nên sửa trên `main` trước khi gộp C5. C2–C4 bị ảnh hưởng ở output tool. |
| R2 | minor | `src/chat/patch.ts:17-18`; `src/extension.ts:155,165` | Mỗi lần `sink.usage` chạy, toàn bộ `windows` của bản polling bị thay bằng danh sách mới (`{...snapshot, ...latest}`), và `projectUsage` còn đặt lại `key` thành chỉ số. Hệ quả: (a) nếu provider chỉ gửi cửa sổ vừa thay đổi (ví dụ một sự kiện rate limit cho 5 giờ), cửa sổ tuần và Opus biến khỏi sidebar và header đến lần polling sau. (b) `windowLabel` ở `webview/format.ts:6-8` dựa vào hậu tố `:primary`/`:secondary` của `key`, nên cửa sổ Codex thiếu `windowMinutes` mất nhãn thời lượng trong sidebar. | Lưu vào `live` giá trị đã lọc nhưng còn giữ `key`, rồi gộp theo `key` với `snapshot.windows`. Chỉ gán `key` bằng chỉ số trong `projectHeader` khi gửi sang webview. Nếu không sửa thì phải ghi vào hợp đồng là `sink.usage` luôn gửi đủ mọi cửa sổ. | **C2, C3** (rate limit trực tiếp). File chung, người gộp sửa hoặc chốt câu hợp đồng trước khi gộp C2/C3. |
| R3 | minor | `src/chat/ui/index.ts:53-55` | `findFiles(RelativePattern(cwd, '**/*'), undefined, 1000)` chỉ áp `files.exclude`, không áp `search.exclude`, và lấy 1000 kết quả theo thứ tự tùy ý **trước** khi lọc theo query. Trong repo có `node_modules` hay thư mục build, @file thường không tìm được tệp nguồn. | Đưa query vào glob (escape ký tự glob), truyền exclude từ `search.exclude` và `files.exclude` (tối thiểu `**/node_modules/**`), rồi mới giới hạn số kết quả. | **C5** (file thuộc C5, tự sửa được, người gộp không cần làm gì). |
| R4 | nit | `test/fakes/acpAgent.mjs:32-46` | Kịch bản của nhánh chỉ gắn vào `session/prompt`. Response của initialize, new và load cố định: capability từ `agy-load`, modes default/auto/plan, model small/large. C2 và C3 không dựng được modes và models kiểu Claude hay Codex, hay `_meta` lúc mở phiên, qua agent giả. | Các nhánh gọi thẳng `spec.observe`/`mapUpdate` với event tổng hợp trong unit test của mình. Nếu cần chạy qua agent giả, người gộp thêm một export tùy chọn `open` cho file kịch bản. | C2, C3, C4 (chỉ hạn chế cách test). |
| R5 | nit | `src/chat/panel.ts:202` | `readOnly: account.provider === 'codex'` là chính sách riêng của provider nhưng nằm trong file chung. | Lấy từ `LaunchSpec` (ví dụ `allowedModes`/`mode`) khi người gộp có dịp sửa `panel.ts`. | C3 (không đổi được nếu chính sách mode của Codex thay đổi). |

**Lưu ý cho C2 [suy luận, chưa thử với CLI thật].** Theo chính sách mode đã chốt, mọi `current_mode_update` hay `config_option_update` báo mode khác mode dự kiến đều làm phiên failed (`session.ts:84-88,141-142`). Adapter Claude có công bố mode do Claude Code tự đổi (`claude-agent-acp/dist/session-mode.js:255-262`). Nếu Claude rời `plan` sau khi người dùng duyệt kế hoạch, phiên sẽ bị ngắt. C2 không được sửa `session.ts`. Nếu smoke xác nhận chuyện này, hãy ghi vào `docs/chat-log/claude.md` để người gộp đổi hợp đồng.
