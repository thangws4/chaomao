# Review sửa lỗi Phase 1–2 và Phase 4 (Codex): Agent Accounts

> Reviewer: Claude Opus 5.5 · Ngày: 20/12/2026 · Phạm vi: `git diff 8ece9bf..82ff50d`, gồm `287c703` (fix(review-1-2)) và `82ff50d` (feat(phase-4)), 57 file.
> Đối chiếu: `docs/PLAN.md` §2, §3.2, §4, §6, §8 và nhật ký thay đổi PLAN ngày 20/12. Review trước: `docs/reviews/phase-1-2.md`.

## 1. Kết luận

**PASS. Phase 2 và Phase 4 đều qua theo §8.** Không có blocker hay major.

- **Đã sửa đủ 19/19 finding của review 1–2** (3 major, 9 minor, 7 nit). Tôi chạy lại các phép thử cũ trên code mới:
  - 429 giữ nguyên windows và message.
  - Mốc reset trôi chỉ còn 1 fetch trong 2 giây (trước đây 190 lần/giây).
  - activate không còn chết với homeRoot `~`, store version 2, account hỏng hay cache hỏng.
  - redact chuỗi 64KB mất 0.2ms (trước đây 3365ms).
  - PowerShell từ chối các đối số mà bản 5.1 truyền sai.
  - Integration test có assert và chạy được trên VS Code 1.95.0.
- **Phase 4 đúng §3.2.**
  - NDJSON, handshake `initialize` → `initialized` → `account/read {refreshToken:false}` → `account/rateLimits/read {excludeResetCreditDetails:true}`.
  - Bỏ qua notification. Ánh xạ lỗi hợp lý. Timeout 15s, khi abort/timeout thì kill cả process group.
  - Đã kiểm bằng `ps` với tiến trình cháu thật: không còn tiến trình mồ côi trong cả 5 kịch bản.
  - Smoke thật với `~/.codex` trả `ok` và 2 window, `resetsAt` đã đổi sang ms. Home rỗng trả `not_signed_in`. mtime `auth.json` không đổi.
  - Không có `--startup-sign-out`. Token không đi vào log, webview hay globalState. Email chỉ giữ trong bộ nhớ.
- Có **3 minor**, mức `P2` trở xuống, nên sửa trước Phase 6:
  - Window có `usedPercent > 100` bị bỏ đi. Đây đúng là lúc người dùng cần thấy nhất.
  - Lỗi refresh token "revoked/already used" không được xếp vào `token_expired`.
  - Trên Windows có race giữa lúc kill app-server và lúc xoá home.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 0 |
| minor | 3 |
| nit | 5 |

## 2. Xác minh fix của review Phase 1–2

Script nằm ở `/tmp/rev4` (ngoài repo). Tôi bundle bằng esbuild từ source và dùng stub `vscode` tối thiểu khi cần gọi `activate`.

| ID | Kết quả | Bằng chứng |
|---|---|---|
| MA1 (lỗi xoá số liệu cũ) | **Đã sửa** | `usageService.ts:230-236`: lỗi trả về hoặc throw đều giữ snapshot trước, chỉ đổi `status:'error'` + message (đã redact), rồi ghi log qua `onError`. `fixes.ts`: ok(40%) → throw `HTTP 429` cho ra `{"status":"error","windows":[{"key":"five_hour","usedPercent":40}],"message":"HTTP 429 Too Many Requests"}`. Có thêm test `usageService.test.ts` "ok rồi 429…" |
| MA2 (vòng refresh vô hạn) | **Đã sửa** | `usageService.ts:156-157`: chỉ xét mốc `> startedAt` của request gần nhất và kẹp tối thiểu `checkedAt + 1 phút`. `fixes.ts` dùng timer thật, fetch 5ms, đo trong 2s: mốc trôi `now-1000` cho **1** fetch, mốc trôi `now+10` cho 1, mốc cố định trong quá khứ cho 1. Trường hợp xấu nhất còn lại là mốc tương lai trôi liên tục, khi đó refresh tối đa 1 lần/phút (đúng nhật ký PLAN) |
| MA3 (activate chết) | **Đã sửa** | `extension.ts:29-60` có chế độ hạn chế: đăng ký 5 lệnh và sidebar có thông báo, có nút "Mở cài đặt". `homeRoot('~')` và `'~\.agent-accounts'` đều thành `<home>/.agent-accounts`. `fixes.ts` gọi `activate` thật: `~` thì activate bình thường. `rel` và store v2 thì không throw, có 5 lệnh và 1 error message, store v2 giữ nguyên (không ghi). 1 account hỏng thì cách ly và cảnh báo, account còn lại vẫn dùng được. Cache sai shape hoặc item hỏng thì chỉ cảnh báo |
| mi1 (PowerShell 5.1 argv) | **Đã sửa** | `terminalManager.ts:26-28` từ chối `''`, `"`, khoảng trắng + `\` cuối. Script: `""`, `a"b`, `C:\a b\` đều REJECT. `it's` → `'it''s'`, `$(calc)` vẫn literal. Có test round-trip trên Windows (`terminalManager.test.ts:155`, chỉ chạy trên CI Windows, tôi chưa thấy kết quả CI) |
| mi2 (nhận diện shell) | **Đã sửa** | `shellKind`: `pwsh-preview(.exe)` → powershell, fish có nhánh escape riêng, `nu/tcsh/xonsh/elvish/busybox` → `unknown` (bắt buộc dùng shell integration, nếu không có thì từ chối). Git Bash `bash.exe` → posix |
| mi3 (shellIntegration là code chết) | **Đã sửa** | `terminalManager.ts:120-153` chờ `onDidChangeTerminalShellIntegration` đúng terminal, tối đa 3s. Chỉ dùng overload argv khi mọi đối số khớp `^[\w.-]+$`. Probe GUI trên VS Code 1.95.0: integration có sau khi mở terminal, `executeCommand('echo',['login'])` và end event trả về **cùng object** execution, nên `loginEnded` hoạt động |
| mi4 (shim `.cmd` Windows) | **Đã sửa** (chưa kiểm trên Windows thật) | `exec.ts:29-64`: dò theo `PATHEXT`, ưu tiên `codex.exe` native trong `node_modules/@openai/codex-win32-<arch>/vendor/<triple>/bin/`. Đường dẫn này khớp cách `bin/codex.js` của bản 0.179.0 tự phân giải (tôi đã đọc file đó trên máy). Nếu không có thì đi qua `cmd.exe /d /s /c` với `windowsVerbatimArguments`, đồng thời từ chối `"`, `%`, `!`. README đã ghi giới hạn |
| mi5 (symlink nguồn) | **Đã sửa** | `paths.ts:56-64` đi theo symlink và kiểm basename đích (credential/projects/history). `mirrorCodexConfig` trả `'missing'` riêng. Test `paths.test.ts` "phân biệt thiếu, symlink dotfiles…" |
| mi6 (redact bậc hai) | **Đã sửa** | `log.ts:7` cắt 4096 ký tự và đổi tiền tố thành lazy. 64KB `a-`×32000 mất **0.2ms**, `a.` 0.2ms, `a@` 0.6ms. Các mẫu cũ bị lộ nay đã che: `Cookie:`, `"key": …`, `token X`, `ghp_…`, email, UUID, `refresh_token=…`, `account_id=…`, URL |
| mi7 (integration không assert) | **Đã sửa** | `suite.cjs` assert: cùng group `ViewColumn.Two`, hai tab, marker `PASS` khi `env:{X:null}`. `run.mjs` ghim `1.95.0`, xoá biến Orca, dùng HOME tạm. Chạy đạt (mục 4) |
| mi8 (ngữ nghĩa env) | **Đã sửa** | `env(account, target)` đã vào §4. `exec` bắt buộc có `env`, và `childEnv` gỡ mọi override kế thừa trước khi áp patch (`exec.test.ts` "exec không truyền tiếp override"). `detectCli(signal)`. PLAN §3.3 ghi nhánh A agy chỉ dùng trên POSIX |
| mi9 (thiếu hook) | **Đã sửa** | `AccountStore.onDidChange`, `TerminalManager.onDidChange`, event `loading`, `loginEnded` → `readIdentity`. Provider chưa đăng ký trả `cli_missing`, không còn TypeError |
| n1 | Đã sửa | `sidebarProvider.ts:58` escape danh sách biến |
| n2 | Đã sửa | `when` có thêm `terminalFocus && agentAccounts.ownTerminalFocused`. `editor/title` chỉ hiện khi `agentAccounts.hasAccounts`. README có hướng dẫn đổi phím |
| n3 | Đã sửa | `accountStore.ts:64-66` dùng `order ?? index`, có test thứ tự v0 |
| n4 | Đã sửa | PLAN §2 (Restricted Mode), §5 (`env.ts`, `event.ts`) |
| n5 | Đã sửa | `.vscode/tasks.json` dùng `type: shell` |
| n6 | Đã sửa (ghi tài liệu) | README nêu rõ việc copy một lần khi Windows từ chối symlink |
| n7 | Chấp nhận | PLAN giữ chính sách §2 cho tới khi chủ dự án đổi |

## 3. Findings mới

### Minor

| ID | file:line | Vấn đề | Bằng chứng | Đề xuất sửa |
|---|---|---|---|---|
| m1 | `src/providers/codex/usageParser.ts:28` | Window có `usedPercent > 100` bị **bỏ hẳn**, không kẹp về 100. Binding `RateLimitWindow.usedPercent: number` không có cận trên. §6.1 cũng định nghĩa trạng thái "≥ 100%" (màu lỗi). Hậu quả: khi vượt hạn mức (giá trị kiểu 100.4 hoặc 104), sidebar mất đúng cửa sổ đã cạn và chỉ còn cửa sổ khác. Nếu cả hai cùng vượt thì status thành `unavailable` | `/tmp/rev4/pu.ts`: `usedPercent 100` cho ra 2 window. **`100.4` và `104` chỉ còn `codex:secondary`**. `33.333333` được giữ nguyên số lẻ | Chỉ loại giá trị không hữu hạn hoặc âm. Kẹp `Math.min(100, …)`, hoặc giữ nguyên giá trị để UI tô màu ≥ 100. Thêm case 104 vào `codex.test.ts` |
| m2 | `src/providers/codex/usageParser.ts:12` | Regex `token_expired` không khớp các lỗi refresh thật của Codex 0.179.0, nên phiên đã bị vô hiệu (đăng nhập nơi khác, refresh token bị rotate hoặc thu hồi) rơi vào `error` + backoff tới 30 phút với thông điệp chung "Không đọc được hạn mức Codex". Người dùng không được gợi ý mở terminal để đăng nhập lại như §2 yêu cầu | `strings` binary codex 0.179.0 có: `Your access token could not be refreshed because your refresh token was already used`, `…was revoked`, `Codex account has no refresh token; sign in again`, `failed to fetch codex rate limits: `. Thử regex hiện tại: "already used" và "revoked" đều cho ra `error` | Thêm `revoked\|already used\|sign in again\|log ?in again\|refresh token` vào nhánh `token_expired`. Thêm fixture tổng hợp từ các chuỗi trên |
| m3 | `src/accountCommands.ts:64-67`; `src/core/usageService.ts:219-221`; `src/core/exec.ts:9-15`; `src/providers/codex/appServerClient.ts:51-61` | Xoá kèm home trên **Windows** có race với app-server đang chạy. `usage.cancel` resolve ngay khi `Promise.race` nhận abort, chứ không chờ child thoát. `killTree` trên Windows lại spawn `taskkill` bất đồng bộ. `onRemoved` cũng chỉ abort `readIdentity` mà không chờ. Vì vậy `rm -r` có thể chạy trong lúc `codex.exe` còn giữ SQLite/log trong home. Windows không xoá được file đang mở nên ra lỗi EBUSY/EPERM, home bị xoá dở (có thể đã mất `auth.json`) và account vẫn nằm trong danh sách. POSIX không bị vì SIGKILL chặn mọi ghi tiếp theo | Đọc code và lần theo luồng. Linux đã kiểm: sau abort/timeout/dispose không còn tiến trình (mục 4.3). Chưa kiểm trên Windows | Cho `finish()` trả về promise chờ `exit`/`close` của child, có trần khoảng 3s, rồi để `UsageService.cancel` và việc huỷ identity chờ promise đó. Gọi `rm(path, { recursive, force, maxRetries: 5, retryDelay: 200 })`. Báo lỗi cụ thể nếu home còn bị khoá |

### Nit

| ID | file:line | Vấn đề | Đề xuất |
|---|---|---|---|
| n1 | `webview/main.tsx:22` | Hiển thị `usedPercent` thô, nên giá trị lẻ ra dạng `33.333333% đã dùng` | `Math.round` (hoặc 1 chữ số thập phân) khi render. Để đến Phase 6 cũng được |
| n2 | `src/core/terminalManager.ts:152-153` | Khi không có shell integration (fallback `sendText`), `login.set(terminal, undefined)` không bao giờ khớp end event. Vì vậy identity và usage chỉ cập nhật khi đóng tab login, hoặc ở lần poll tiếp theo (≤ 10 phút). Đây là fallback có chủ đích, nhưng tiêu chí Phase 4 "login → sidebar hiện email/plan" khi đó bị chậm | Với login, theo dõi `auth.json` trong home bằng `FileSystemWatcher` (chỉ đọc mtime), hoặc refresh khi terminal login không còn active. Ghi chú trong README |
| n3 | `src/accountCommands.ts:91-95` | `catch {}` nuốt lỗi và không ghi log. Lỗi xoá home, `prepareHome` hay terminal đều chỉ hiện thông báo chung, nên không chẩn đoán được | Truyền `log` vào và ghi `redact(error.message)` |
| n4 | `src/accountCommands.ts:9`, `src/core/terminalManager.ts:112`, `src/extension.ts:106`; `src/providers/codex/usageParser.ts:31-35` | Tên provider bị lặp 3 nơi. Nhãn window ('Tuần', 'giờ', 'Chính') viết cứng tiếng Việt, không qua `l10n`. Bucket ngoài `codex` dùng `limitId` thô làm nhãn dù đã có `limitName` | Gom tên provider vào một hằng dùng chung. Gửi key/`windowMinutes` sang webview để dịch. Ưu tiên `limitName` (đã lọc ký tự) |
| n5 | `src/core/usageService.ts:137-146` + `src/extension.ts:37` | Trong lúc xoá, `accounts()` loại id đang xoá, nên mọi lần `schedule()` (ví dụ do đóng terminal) đều xoá cache usage của account đó. Nếu việc xoá thất bại sau đó (terminal không đóng trong 5s, rm lỗi), account còn lại nhưng mất số liệu cũ cho tới lần fetch kế tiếp | Chỉ dọn cache theo `store.list()`, còn `removing` chỉ dùng để chặn job mới |

### Ghi chú (không phải finding)

- **Refresh do chính Codex thực hiện.** Binary 0.179.0 có các chuỗi `failed to refresh token while getting account:` và `Failed to refresh token`. Nghĩa là khi access token hết hạn, `account/rateLimits/read` có thể khiến **chính app-server** tự refresh rồi ghi lại `auth.json`. Extension không chủ động refresh, `refreshToken:false` vẫn được giữ, và Codex tự lưu token mới nên không gây đăng xuất như trường hợp Claude. Rủi ro còn lại là hai tiến trình (app-server poll và TUI của người dùng) cùng refresh một refresh token. Nên ghi vào PLAN §9.
- App-server ghi khoảng 18 file (SQLite, log) vào home rỗng ngay ở lần đọc đầu. Điều này khớp §3.2, kể cả với System default (`~/.codex`).

## 4. Kết quả kiểm tra

Môi trường: Node v26.13.1, pnpm 12.25.1, codex-cli 0.179.0, `xvfb-run`.

### 4.1. Lệnh của dự án

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | Đạt |
| `pnpm lint` | Đạt |
| `pnpm test` | Đạt: 9 file, **63 passed, 1 skipped** (round-trip PowerShell/cmd chỉ chạy trên Windows), 1.11s |
| `pnpm build` | Đạt: `dist/extension.cjs` 36.4kb, `main.js` 12.3kb, `main.css` 26.4kb, codicon 78.3kb |
| `xvfb-run -a pnpm test:integration` | Đạt (exit 0, 3.8s) trên **VS Code 1.95.0**, bản đã có sẵn trong `.vscode-test`. Suite có assert group, số tab và marker `PASS` |

### 4.2. Smoke thật, chỉ đọc (`/tmp/rev4/smoke.ts`)

| Trường hợp | Kết quả |
|---|---|
| `readCodex({CODEX_HOME: ~/.codex}, …, 'usage')` + `parseUsage` | `status ok`, **2 window**, mọi `resetsAt > 1e12` (đơn vị ms), 1.9s |
| `CodexAdapter.fetchUsage` với account riêng có home tạm rỗng | `status not_signed_in`, 0 window, 115ms, 18 file được tạo trong home tạm (đã xoá) |
| `ps` tìm `codex … app-server` trước, sau mỗi lần gọi | 0 / 0 / 0 |
| `stat -c %Y ~/.codex/auth.json` trước và sau | Không đổi (`last_refresh` khoảng 22 giờ trước, nên không tới ngưỡng tự refresh của Codex) |

### 4.3. Kill cây process (`/tmp/rev4/kill.ts`)

Dùng `codex` giả đặt đầu PATH. Script này spawn thêm một tiến trình cháu `sleep 311…`. Đếm cả tiến trình giả lẫn tiến trình cháu bằng `ps`:

| Kịch bản | Kết quả | Tiến trình còn lại |
|---|---|---|
| Thành công (NDJSON, có `configWarning` xen giữa) | `ok`, account chatgpt, có limits | 0 |
| Abort sau 500ms khi server không trả lời | reject `Aborted` (đang chạy: 2 tiến trình) | **0** |
| Server bỏ qua SIGTERM | Vẫn dọn sạch (dùng SIGKILL cho cả group) | 0 |
| Timeout khi server không trả lời | reject `Timeout` sau 15.3s (đang chạy: 2) | **0** |
| `UsageService.dispose()` khi job đang chạy qua `CodexAdapter` | Job bị huỷ | **0** |

Với codex thật (shim Node → binary native), sau smoke cũng không còn `app-server`. Nguyên nhân là `detached` + `kill(-pgid)` bao luôn cả binary native.

### 4.4. Checklist §3.2/§8 cho Phase 4

| Mục | Đánh giá |
|---|---|
| NDJSON framing | Đạt: mỗi message `JSON.stringify + '\n'`, đọc bằng `readline` (`crlfDelay: Infinity`). Test chia chunk và nhiều dòng trong một chunk |
| Handshake, thứ tự request | Đạt, unit test so khớp đúng 4 message |
| `refreshToken:false` | Đạt, là chỗ duy nhất trong `src`. Không có `--startup-sign-out` |
| Bỏ message không có `id` / server request | Đạt (`id !== expected \|\| method`) |
| Timeout 15s + kill group | Đạt (mục 4.3). Timer bao cả `mkdir` |
| Ánh xạ status | `account null` → `not_signed_in`. apiKey/khác chatgpt → `unavailable`. -32600 auth → `not_signed_in`. -32603 → `error` + backoff. -32601/-32602 → `unavailable`. ENOENT → `cli_missing`. Timeout và child thoát sớm → `error`. Riêng refresh bị thu hồi chưa ánh xạ đúng (m2) |
| Parser | Giữ nguyên `usedPercent`, `resetsAt` ×1000 và loại giá trị null/0/không hữu hạn. Ưu tiên `rateLimitsByLimitId`, fallback `rateLimits`, không cộng trùng. Credits và plan lấy từ bucket chính. Không copy `accountId`/`rateLimitUpsell`. Giá trị > 100 bị bỏ (m1) |
| Copy config.toml | Đạt: chỉ áp dụng cho account riêng, chạy trước mỗi lần tạo terminal. Nguồn thiếu thì bỏ qua, nguồn rỗng hoặc lỗi thì giữ bản cũ và cảnh báo. Đích là symlink thì từ chối |
| Env System default / account riêng | Đạt: System default gỡ `CODEX_HOME` cùng 4 biến Codex và biến Claude. Account riêng đặt `CODEX_HOME=<home>`. `childEnv` gỡ mọi override kế thừa cho tiến trình phụ. Test có CLI giả kiểm env |
| Token/định danh | Không vào log (chỉ chuỗi cố định), globalState (account chỉ lưu `plan`, cache theo whitelist) hay message lỗi (không chuyển message của backend). Email chỉ nằm trong `Map` bộ nhớ rồi gửi sang webview để hiển thị, đúng §6.1 |
| Add/Remove | Add có QuickPick + InputBox (`\p{Cc}` bị chặn). System default chỉ đọc phiên sẵn có. Remove có modal xác nhận, System default không có tuỳ chọn xoá home (chặn hai lớp: UI và `removeAccountHome`). Đóng terminal và chờ `onDidCloseTerminal` (5s) trước khi xoá. Chỉ xoá đúng `<root>/codex/<uuid>`, không đi qua symlink. Race trên Windows ở m3 |
| Validate message webview | Đạt: type nằm trong whitelist và `accountId` phải có trong danh sách. Webview không nhận path hay token. CSP giữ nguyên |
| Kiểm thử | Tốt: fake process cho framing/timeout/exit/abort/error/rpc, CLI giả qua pipe thật để kiểm env và home, fixture thật cùng fixture tổng hợp. Thiếu case > 100 (m1) và các chuỗi refresh bị thu hồi (m2) |

### 4.5. An toàn khi review

- Không login/logout, không sửa `~/.claude*`, `~/.codex`, `~/.config/orca` hay keyring.
- Với `~/.codex/auth.json`, chỉ đọc `last_refresh` và tên các key. Không in token, email hay account id.
- Probe GUI (mục 2, mi3) có gửi `codex login` qua `executeCommand` trong VS Code test instance. Instance này dùng `HOME` tạm và không có `CODEX_HOME`. Terminal bị dispose sau khoảng 8s, thư mục tạm đã xoá, login thật không bị ảnh hưởng.

## 5. Mức sẵn sàng của API cho các phase sau

- **Phase 3 (Claude):** sẵn sàng về khung.
  - Có sẵn `ProviderAdapter` (env theo target, `detectCli(signal)`), `linkConfig('claude')`, `loginEnded` → `readIdentity`, cache theo whitelist có `plan`.
  - Còn thiếu hai việc. (1) Cơ chế "401 → không gọi lại cho tới khi mtime credential đổi" (§3.1). Adapter có thể tự giữ mtime, nhưng nên có hook `nextAllowedAt`/`retryAfterMs` trong kết quả fetch để `UsageService` lên lịch. (2) Dùng `Retry-After` của 429 thay cho backoff cố định.
  - M1 (`claude-usage-200.json` thật) vẫn chặn Phase 3.
- **Phase 5 (agy):** `accountEnv(…, 'process')` đã có HOME/XDG. `launchArgs` có thể là `['env', …]` (đi đường `sendText` do có `/` và `=`, quote vẫn an toàn).
  - Thiếu hook dọn dẹp khi xoá (`agy server stop` trong env account, §3.3). `remove()` hiện không gọi adapter. Nên thêm `adapter.beforeRemove?(account, signal)`.
  - Nhánh B cần lệnh `activate` và message `activate {accountId}`, hiện chưa có trong `protocol.ts`.
  - M2 vẫn là cổng.
- **Phase 6 (UI):** `protocol.ts` đang ở dạng tối giản, chưa có `providers`, `now`, `rename`, `reorder`, `revealHome`, `newTab`. `AccountStore.reorder` đã có. Khi mở rộng cần giữ nguyên cách validate: whitelist type + `accountId` tồn tại, và với `reorder` kiểm hoán vị đủ id (`reorder` đã làm). Webview nên nhận `windowMinutes` và key thay vì nhãn tiếng Việt cứng (n4).
