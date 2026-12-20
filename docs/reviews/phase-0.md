# Review Phase 0 (Spike): Agent Accounts

> Reviewer: Claude Opus 5.5 · Ngày: 20/12/2026 · Phạm vi: `docs/spikes.md` và 7 file trong `test/fixtures/` (repo chưa có git nên "diff" là toàn bộ các file này).
> Đối chiếu với: `docs/PLAN.md` §3, §4, §7 (Phase 0), §8, §12.

## 1. Kết luận

**PASS có điều kiện.** Không có blocker. Còn **3 major**. Hai việc được làm ngay: Phase 1 (Scaffold) và Phase 2 (Core) không phụ thuộc vào các major này.

- **Phase 3 (Claude)** bị chặn bởi M1 cho tới khi có fixture HTTP 200 thật, hoặc chủ dự án chấp nhận bằng văn bản là dùng mẫu công khai.
- **Phase 5 (Antigravity)** bị chặn bởi M2 và M3 cho tới khi người dùng chạy xong phép kiểm tra §4.4 đã sửa (mục 5 bên dưới) và PLAN có quyết định về tác dụng phụ của việc đổi `HOME`.
- Theo §8, Phase 0 chỉ được coi là đóng hẳn khi 3 major trên đã xử lý xong.

Chất lượng chung của spike tốt. Mọi claim quan trọng mà tôi chạy lại đều khớp: Codex NDJSON, `initialize`, `usedPercent` là % đã dùng, `resetsAt` tính bằng giây, agy 1.6.1, `remaining_fraction` và `remaining_amount`, `TerminalEditorLocationOptions` có từ 1.64, Claude `CLAUDE_CONFIG_DIR` trên home rỗng, công thức Keychain. Phần redaction đạt yêu cầu. Spike tách rõ cái đã đo trên máy với cái lấy từ nguồn công khai, và không âm thầm thu hẹp phạm vi.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 3 |
| minor | 9 |
| nit | 3 |

## 2. Kiểm chứng lại các claim (lệnh chỉ-đọc, output đã redact)

Tất cả chạy trong `mktemp -d /tmp/rev0.XXXXXXXX`. Thư mục này đã xoá sau khi xong. mtime của `~/.claude/.credentials.json` và `~/.codex/auth.json` trước và sau review vẫn lần lượt là `1795871541` và `1797694001`. Tôi không login, logout hay refresh token nào.

| # | Claim trong spikes.md | Lệnh tôi chạy | Kết quả | Đánh giá |
|---|---|---|---|---|
| V1 | Codex dùng stdio NDJSON, không có Content-Length, không cần trường `jsonrpc` (spikes.md:293) | Script Node tạm spawn `codex app-server`. Lần 1: `CODEX_HOME=$T/empty`. Lần 2: `~/.codex` mặc định chạy trong `bwrap --overlay-src ~/.codex --tmp-overlay ~/.codex --ro-bind ~/.codex/auth.json …`, gửi `initialize` → `initialized` → `account/read {refreshToken:false}` → `account/rateLimits/read {excludeResetCreditDetails:true}` | Cả 3 response là JSON đơn dòng có `id`. Xen giữa có 4 notification không có `id`: `configWarning`, `remoteControl/status/changed`, `skills/changed`, `account/updated` | Đúng. Riêng notification chưa được ghi lại (m6) |
| V2 | Params của `initialize` (spikes.md:161-171) | `codex app-server generate-ts --out $T/ts` (0.179.0, ra 97 file) | `InitializeParams = { clientInfo: ClientInfo, capabilities: InitializeCapabilities \| null }`, `ClientInfo = { name, title: string\|null, version }`. Gửi `capabilities:null` được chấp nhận | Đúng |
| V3 | `usedPercent` là % đã dùng | `generate-json-schema`: `usedPercent` kiểu `integer/int32`. `strings` trên binary Rust của codex: `used_percent`, `% used`, `% left`. Response thật: primary 16, secondary 2 | Đúng. Giữ nguyên giá trị, không lấy `100 -` |
| V4 | `resetsAt` là epoch giây | Schema: `resetsAt` kiểu `integer\|null, int64`. `date -u -d @1797774679` ra `2026-12-20 13:51:19 UTC`. Fixture ghi lúc `12:03:50 UTC`, tức reset sau 1g48p, nằm trong cửa sổ 300 phút. Secondary rơi vào 27/12, khớp cửa sổ 7 ngày. Nếu hiểu là ms thì ra năm 1970 | Đúng, nhân 1000 |
| V5 | `GetAccountParams.refreshToken` | Đọc comment trong `GetAccountParams.ts` | "When `true`, requests a proactive token refresh … triggers the normal refresh-token flow" | Bắt buộc gửi `refreshToken:false`, đúng như spike đề xuất |
| V6 | Thiếu `CODEX_HOME` | `CODEX_HOME=$T/nonexist codex app-server </dev/null` | exit 1, stderr `CODEX_HOME points to "…", but that path does not exist`, stdout 0 byte | Spike chưa ghi lại (m6) |
| V7 | agy 1.6.1 | `agy --version` | `1.6.1` | Đúng. PLAN đang ghi 1.5.28 |
| V8 | `remaining_fraction` và `remaining_amount` đều omitempty | `strings -a agy \| grep remaining_` | `RemainingFraction json:"remaining_fraction,omitempty"`, `RemainingAmount json:"remaining_amount,omitempty"`, `*printmode.{quota,group,bucket}JSON`. Changelog nhúng trong binary: JSON bỏ hẳn hai field khi thiếu dữ liệu, bucket có thể `disabled`, group có thể không có bucket nào, có thể thiếu reset timestamp | Đúng. Fixture còn thiếu các case này (m3) |
| V9 | Đường dẫn token agy phụ thuộc HOME | `strace` lệnh `agy server status` với HOME tạm | `cli-server.json` và `cli-server.lock` nằm ở `$HOME/.gemini/antigravity-cli/daemon/` | Daemon "shared CLI server" cũng tách theo HOME, ủng hộ nhánh A. Spike chưa nhắc tới daemon này (m5) |
| V10 | `agy login --status` trả 0/1 | Chạy với HOME tạm, không D-Bus | exit 1, `Error: not signed in` | Đúng |
| V11 | `TerminalOptions.location` có từ 1.64 | Tải `@types/vscode` 1.63.0, 1.64.0, 1.92.0, 1.93.0, 1.95.0 từ registry vào `/tmp`, rồi grep | 1.63 có 0 chỗ `TerminalEditorLocationOptions`, 1.64 có. `executeCommand(executable, args)` chỉ có ở 1.93. Bản mới nhất trên npm là `1.150.0` | Đúng. Mốc 1.95 hợp lệ |
| V12 | (bổ sung) API tìm group chứa terminal | So sánh 1.66/1.67 | `window.tabGroups` và `TabInputTerminal` có từ 1.67. `TabInputTerminal` không tham chiếu tới `Terminal` | Spike chưa xét (m7) |
| V13 | Claude với `CLAUDE_CONFIG_DIR` trỏ vào temp dir rỗng | `bwrap --ro-bind ~/.claude --ro-bind ~/.claude.json`, rồi `strace` lệnh `claude auth status --json` | exit 1, `loggedIn:false`, `authMethod:"none"`. `configDirectory` và `projectsDirectory` đều nằm trong `$T`. Sinh ra `.claude.json` và `backups/.claude.json.backup.<ts>`. Không có lần truy cập thành công nào vào `~/.claude*`. Chỉ có một lần thử mở `~/.claude/state/unattended-serving-consent.json`, file này không tồn tại | Đúng. Cô lập được credential và config |
| V14 | Công thức service Keychain | `grep -a` đoạn `C9e` trong binary 2.1.337 | `e=process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR, n=e!==void 0?!e:!process.env.CLAUDE_CONFIG_DIR, … sha256 … substring(0,8)`. Account lấy từ `process.env.USER\|\|username` | Đúng. Spike chưa nhắc tới account `-a` (n1) |
| V15 | Fixture lấy từ nguồn công khai | Đọc trang caleb.software và bài trên discuss.ai.google.dev | `claude-usage-public.json` khớp nguyên văn với bài blog. `agy-usage.json` là bản đã **cắt bớt và sửa** từ bài forum (CLI 1.5.22, macOS): bỏ `response`, `usage`, `duration_seconds`, mọi `description`; đổi id `gemini-weekly`/`gemini-5h`/`3p-weekly`/`3p-5h` thành `bucket-1..4` | Nguồn có thật, nhưng phần cắt sửa chưa được ghi rõ (m1, m2) |
| V16 | Redaction | grep tìm UUID, chuỗi hex ≥16 ký tự, `/home/`, username, URL có query, email, mẫu token (`sk-ant`, `eyJ`, `ya29.`, `GOCSPX`, `AIza`), IP | Không có UUID hay path cá nhân. URL có query duy nhất đã được thay bằng `?<redacted>`. Email chỉ có `user@example.com`. Số 16 chữ số duy nhất khớp là phần thập phân của fraction | Đạt |
| V17 | Môi trường cha có `CLAUDE_CONFIG_DIR` và `CODEX_HOME` | So sánh `readlink -f` (không in giá trị) | Cả hai đang trỏ vào profile của Orca, không phải `~/.claude` hay `~/.codex` | Xác nhận rằng System default **phải** gỡ hai biến này |

## 3. Bảng findings

| ID | Mức | file:line | Vấn đề | Bằng chứng | Đề xuất sửa |
|---|---|---|---|---|---|
| M1 | **major** | `docs/spikes.md:113-115`, `test/fixtures/claude-usage.json:1-8` | Mục [SPIKE] ở §3.1 yêu cầu lưu **một response 200 thật** làm `claude-usage.json`, nhưng hiện chưa có. File mang tên đó chứa body 401. Mẫu thành công duy nhất là bài blog từ tháng 1/2026. Trong khi đó bundle 2.1.337 đã xử lý thêm `limits`, `cinder_cove`, `wattle_ember` và gọi các biến thể `/api/oauth/usage?skip_spend=1`, nên schema rất có thể đã đổi | spikes.md:113 ghi "Không thể lấy 200". V15. `grep -a '/api/oauth/usage'` trên binary ra `?kind_fountain=1`, `?skip_spend=1`, `?at_wall=1`. Máy hiện có một login Claude còn hợp lệ (profile Orca, V17) nhưng spike chủ động không dùng | Trước Phase 3: người dùng chạy GET chỉ-đọc với một login hợp lệ do họ chọn (lệnh ở mục 6), output đi qua `jq` giữ đúng các key có `utilization`/`resets_at`, rồi lưu thành `claude-usage-200.json`. Nếu không có thì chủ dự án ghi rõ trong PLAN là chấp nhận mẫu công khai, kèm rủi ro schema. Khi chụp, ghi lại luôn header nào là bắt buộc (bài blog nói thiếu `User-Agent` có thể bị lỗi "OAuth authentication is not supported") |
| M2 | **major** | `docs/spikes.md:465-469`, `docs/spikes.md:485` | Phép kiểm tra nhánh A ở §4.4 chặn D-Bus (`DBUS_SESSION_BUS_ADDRESS=unix:path=$d/no-bus`). Terminal thật của extension thì **có** D-Bus. Biến thể có D-Bus lại chỉ được nêu như tuỳ chọn ("lặp lại trên user Linux thử nghiệm"). Như vậy chiều ghi khi login có D-Bus, với `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, chưa có điều kiện bắt buộc nào kiểm. Nếu agy vẫn ghi vào Secret Service theo cùng thuộc tính thì login của account sẽ **ghi đè login mặc định**, đúng rủi ro mà §2 muốn tránh | spikes.md:448 chỉ xác minh chiều đọc. Binary có `NewCompositeTokenStorage` và `KeyringTokenStorage` (V8). Tôi đã chạy thử thành công công thức keyring dùng một lần: `env -i HOME=$K/home XDG_RUNTIME_DIR=$K/run dbus-run-session -- sh -c 'printf throwaway \| gnome-keyring-daemon --unlock --components=secrets; busctl --user …'` ra `org.freedesktop.secrets`, collection `login` có `Locked=false`, keyring tạo trong `$K/home/.local/share/keyrings/`. Keyring thật không đổi mtime, không còn daemon nào sót | Biến thể có D-Bus phải là **bắt buộc** trước khi chốt A. Dùng Secret Service dùng một lần như trên, không cần tạo user Linux. Thêm tiêu chí: file `login.keyring` của keyring tạm **không đổi** sau `agy login`, và token chỉ xuất hiện dưới `$root/a/.gemini/antigravity-cli/`. Script đề xuất ở mục 5 |
| M3 | **major** | `docs/spikes.md:452`, `docs/PLAN.md:76`, `docs/PLAN.md:121`, `docs/PLAN.md:180` | Nhánh A được đánh giá thuần theo việc cô lập login. Spike bỏ qua tác dụng phụ của `HOME`/`XDG_*` lên **cả terminal**: PLAN §6.2 truyền `adapter.env(account)` cho cả shell. Hệ quả là shell đọc rc từ home giả, nên mất PATH, nvm, alias, và có thể không tìm thấy `agy` ở `~/.local/bin`. Mọi tool mà agent của agy gọi (git, ssh, npm) dùng `~/.gitconfig`, `~/.ssh`, `$XDG_CONFIG_HOME/git` giả, nên `git commit`/`git push` trong terminal agy sẽ thiếu danh tính và khoá. Cấu hình agy của người dùng (`~/.gemini/config`, MCP) cũng không theo sang | `strings` agy không có biến nào kiểu `AGY_HOME`/`GEMINI_CLI_HOME` (đã grep `*_HOME`, `*_DIR`), nên chỉ có thể cô lập qua `HOME`. Go `os.UserHomeDir()` đọc `$HOME`. V9 | PLAN §3.3 thêm tiêu chí chốt A và quy tắc: (a) **không** đặt `HOME` cho shell của terminal, mà chỉ cho tiến trình agy qua `launchArgs = ['env', 'HOME=…', 'XDG_CONFIG_HOME=…', …, 'agy']` (argv đã quote theo shell); (b) tool con của agy vẫn kế thừa HOME giả, nên thêm `agentAccounts.antigravity.linkHomeEntries` (mặc định `.gitconfig`, `.config/git`; `.ssh` để opt-in) để symlink vào home account, không bao giờ link `.gemini/antigravity-cli/*token*`; (c) README và UI phải nói rõ giới hạn này. Nếu chủ dự án không chấp nhận (b) thì chọn B |
| m1 | minor | `test/fixtures/claude-usage.json:1`, `test/fixtures/agy-usage.json:1` | Tên fixture gây hiểu nhầm và thiếu nguồn gốc ngay trong repo. `claude-usage.json` là body 401, trong khi PLAN dùng tên này cho response thành công. `agy-usage.json` không phải output thật nhưng trùng tên với file output thật mà PLAN mong đợi. Nguồn chỉ được ghi trong spikes.md, file JSON không mang dấu hiệu gì | V15. spikes.md:110 và 429 | Đổi tên: `claude-usage.json` → `claude-usage-401-revoked.json`, `claude-usage-401.json` → `claude-usage-401-invalid.json`, `agy-usage.json` → `agy-usage-public.json`. Thêm `test/fixtures/README.md` liệt kê cho từng file: nguồn (máy thật/công khai/tổng hợp), version CLI, ngày lấy, URL, những gì đã redact hoặc cắt |
| m2 | minor | `test/fixtures/agy-usage.json:5-46` | Fixture agy đã bị cắt bớt so với nguồn: bỏ `response`, `usage`, `duration_seconds` và mọi `description`, lại còn đổi id gốc. Parser vì thế không được thử với field thừa có thật (§8.2 "Parser chịu được field thừa"). Id gốc (`gemini-weekly`, `3p-5h`) không mang thông tin định danh, giữ lại thì làm `UsageWindow.key` ổn định tốt hơn, nên việc đổi id là thừa. Nguồn là CLI 1.5.22 trên macOS, không phải 1.6.1 | V15 | Dùng nguyên văn JSON của bài forum (đây là nội dung công khai, không có dữ liệu định danh), giữ id gốc, và ghi version 1.5.22 vào README |
| m3 | minor | `test/fixtures/*` | Fixture chưa đủ case cho Phase 3–5 (danh sách đầy đủ ở mục 4): thiếu `account/read` ok và null cho Codex, lỗi mạng -32603, nhiều `limitId`, window null, `resetsAt` null; agy thiếu not-signed-in, `remaining_amount`, bucket thiếu field, `disabled`, group rỗng; Claude thiếu 429, window theo model khác null, key lạ, credit đang bật | Đối chiếu bằng `jq` với type sinh ra và changelog agy (V8) | Bổ sung fixture: lấy thật khi có thể, còn lại tổng hợp theo type và đặt hậu tố `-synthetic` |
| m4 | minor | `docs/spikes.md:139`, `docs/spikes.md:467`, `docs/spikes.md:546` | Danh sách biến môi trường kế thừa cần gỡ chưa đủ. Spike mới nêu `CLAUDE_SECURESTORAGE_CONFIG_DIR`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`. Các CLI còn đọc những biến có thể **thay thế login OAuth của account**: Claude có `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_PROFILE`, `ANTHROPIC_CONFIG_DIR`; Codex có `OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`, `CODEX_SQLITE_HOME`; agy có `AGY_ADC_AUTH`, `GOOGLE_APPLICATION_CREDENTIALS`, `XDG_CACHE_HOME`, `XDG_STATE_HOME` | `grep -a -c 'process.env.<VAR>'` trên binary claude: `CLAUDE_CODE_OAUTH_TOKEN` 4, `ANTHROPIC_API_KEY` 2, `ANTHROPIC_AUTH_TOKEN` 2. `strings` codex: `OPENAI_API_KEY` 18, `CODEX_ACCESS_TOKEN` 4, `CODEX_API_KEY` 1, `CODEX_SQLITE_HOME` 2. `strings` agy: `AGY_ADC_AUTH` 22 ("unset AGY_ADC_AUTH to use other sign in methods"), `GOOGLE_APPLICATION_CREDENTIALS` 1, `XDG_CACHE_HOME` 2 | Đưa vào PLAN §2/§3 một bảng "biến gỡ bỏ (`null`)" cho từng provider. Đổi kiểu `env()` thành `Record<string, string \| null>` để `TerminalOptions.env` xoá được biến. Lệnh phụ xoá biến khỏi bản sao `process.env`. Sidebar cảnh báo khi phát hiện biến loại API key trong môi trường của VS Code |
| m5 | minor | `docs/spikes.md:436-452` | Spike không nhắc tới "shared CLI server" và remote-control daemon của agy. Mặc định, session tương tác sẽ attach vào hoặc khởi động một server nền sống qua nhiều terminal (`agy server start\|status\|stop`, flag `--no-server`). Nếu không quản lý, mỗi account sẽ để lại một daemon. Khi xoá account mà daemon còn chạy, có thể còn giữ file trong home | V9. Help `agy --help`: `--no-server  Run with an embedded language server instead of attaching to or starting a shared server`. Chuỗi `cli-server.lock is held by pid %d` | PLAN §3.3: daemon tách theo HOME (đã kiểm), mỗi account có daemon riêng. Khi xoá account hoặc đổi home thì chạy `agy server stop` trong env của account trước khi xoá thư mục. Cân nhắc `--no-server` trong `launchArgs`, để chủ dự án quyết |
| m6 | minor | `docs/spikes.md:293-300`, `docs/spikes.md:367` | Spike chưa ghi lại các hành vi app-server ảnh hưởng tới `appServerClient`: (1) server tự đẩy notification không có `id` xen giữa các response; (2) `CODEX_HOME` không tồn tại thì process thoát với exit 1 trước khi trả lời `initialize`, nên client phải reject các request đang chờ khi nhận `exit` thay vì đợi hết 15s; (3) có flag nguy hiểm `--startup-sign-out` | V1, V6. `codex app-server --help` có `--startup-sign-out  Sign out using the managed auth path …` | PLAN §3.2 bổ sung: bỏ qua message không có `id`; `prepareHome` tạo `CODEX_HOME` trước khi spawn; xử lý `exit`/`error` của child; cấm dùng `--startup-sign-out`; poll nền gửi `excludeResetCreditDetails:true` (đã chạy thử thành công) |
| m7 | minor | `docs/spikes.md:15`, `docs/spikes.md:534` | Tiêu chí Phase 0 "chạy thử `createTerminal` với `location.viewColumn`" chưa làm (không có GUI). Spike cũng chưa xét cơ chế "mở vào **cùng** editor group bên phải" ở §6.2. `TabInputTerminal` (≥1.67) không chứa tham chiếu `Terminal`, nên phải dò theo `tab.label` hoặc theo `viewColumn` của group | V11, V12 | Đồng ý chuyển phép thử GUI sang Phase 1 (xem thay đổi PLAN). Ghi rõ thuật toán trong §6.2: tìm `window.tabGroups.all` có tab `TabInputTerminal` với label thuộc map terminal của extension, rồi dùng `group.viewColumn`; không có thì `Beside`. Dùng `isTransient: true` |
| m8 | minor | `docs/spikes.md:465-482` | Script §4.4 còn mấy chỗ chưa an toàn hoặc chưa rõ: `agy login` không có `--no-browser` trong khi HOME đã đổi và D-Bus bị cắt, nên trình duyệt có thể mở profile mới hoặc không mở được; không tự kiểm `agy login --status` của login mặc định trước và sau; chỉ `env -u` vài biến, vẫn kế thừa `XDG_CACHE_HOME`, `XDG_STATE_HOME`, `XDG_RUNTIME_DIR`, `AGY_ADC_AUTH`, `GOOGLE_APPLICATION_CREDENTIALS`; không `agy server stop` trước khi `rm -rf` | Đọc script. V9, V10 | Thay bằng script ở mục 5: dùng `env -i` với allowlist, `login --no-browser`, kiểm login mặc định trước/sau, có biến thể keyring dùng một lần, có `server stop` |
| m9 | minor | `docs/spikes.md:409` | Nhận diện `not_eligible` đang dựa vào literal `not eligible for Antigravity`. Changelog 1.6.x cho biết thông báo từ chối giờ "display the server's message directly" và có thể nối thêm "Run /logout to sign in with another account.", tức là chuỗi có thể đổi theo phía server | `strings` agy, dòng "Improved account eligibility refusal messages …" | Parser: exit ≠ 0 và stderr khớp `/eligib\|not eligible/i` thì trả `not_eligible`; khớp `/sign in/i` thì trả `not_signed_in`; còn lại trả `error` kèm message đã lọc URL. Test với cả fixture hiện có và một biến thể không có tiền tố |
| n1 | nit | `docs/spikes.md:139` | Lệnh kiểm tra Keychain thiếu `-a "$USER"`. CLI tạo item với account là `process.env.USER \|\| username` | V14 | Ghi `security find-generic-password -s "$service" -a "$USER" -w` cho chiều đọc ở Phase 3 |
| n2 | nit | `docs/spikes.md:540` | Báo cáo ghi mtime thật của hai file credential. Không cần thiết, và lộ mốc thời gian login (mức nhạy cảm thấp) | Đọc file | Ghi "không đổi" là đủ |
| n3 | nit | `docs/spikes.md:100-102` | Lệnh curl dùng User-Agent mặc định của curl. Nguồn công khai cho biết thiếu `User-Agent: claude-code/<ver>` có thể gây lỗi khó hiểu. Kết quả 401 hiện tại không bị ảnh hưởng, nhưng nên ghi lại khi chụp 200 (M1) | Bài caleb.software | Ghi vào §3.1 sau khi đã xác minh bằng M1 |

## 4. Fixtures có dùng được cho unit test Phase 3–5 không?

Dùng được cho các case chính. Fixture parse được, dữ liệu đã redact, và giữ đúng envelope (`codex-ratelimits*.json` giữ envelope id 3, agy giữ envelope `status/command/data`). Ma trận case:

| Case | Claude | Codex | agy |
|---|---|---|---|
| ok | Chỉ có mẫu công khai (`claude-usage-public.json`). **Thiếu bản 200 thật (M1)** | `codex-ratelimits.json` (thật) | Mẫu công khai đã cắt (m2) |
| not_signed_in | Thiếu file credential, test bằng fs, không cần fixture | `codex-ratelimits-not-signed-in.json` (thật). **Thiếu** `account/read` có `account:null` (đang chỉ nằm trong spikes.md:362) | **Thiếu** file stderr `Please sign in to view account usage…` (đang chỉ nằm trong spikes.md:446) |
| token_expired / 401 | `claude-usage.json` (revoked) và `claude-usage-401.json` (invalid). Nên có thêm `credentials-expired-synthetic.json` (token giả, `expiresAt` đã qua) để test check cục bộ | Không xác định được: CLI tự refresh. Chưa thấy mẫu lỗi auth hết hạn | Chưa có mẫu |
| not_eligible | – | – | `agy-usage-not-eligible.txt` (thật). Nên thêm biến thể không có tiền tố (m9) |
| unavailable | Lỗi schema (synthetic) | Lỗi -32603 do mất mạng (đang chỉ có trong prose ở spikes.md:369). **Thiếu fixture** | Đăng nhập bằng API key: chưa có text |
| 429 | **Thiếu** body 429 | – | – |
| Thiếu `resetsAt` | **Thiếu** (`resets_at: null` trong window khác null) | **Thiếu** (`resetsAt: null`, `primary`/`secondary` null) | Mới có sentinel 1970. **Thiếu** bucket không có `reset_time` |
| Nhiều nhóm model | **Thiếu** `seven_day_opus`/`seven_day_sonnet` khác null, key lạ có `utilization`, dạng mảng `limits` | **Thiếu** `rateLimitsByLimitId` có ≥2 limitId | Có 2 group |
| Đơn vị và dạng số khác | ISO có 6 chữ số phần giây (có). **Thiếu** ISO không có phần lẻ | Giây (có) | **Thiếu** bucket chỉ có `remaining_amount`, bucket không có cả hai field, `disabled:true`, group không có bucket |
| Credits | `extra_usage` tắt (có). **Thiếu** `is_enabled:true` | `credits` rỗng (có). **Thiếu** `unlimited`/`balance`, `rateLimitReachedType` khác null | – |
| Identity | Output `auth status` có trong spikes.md nhưng chưa có fixture | **Thiếu** `account/read` ok (chatgpt) và `apiKey` | – |

Fixture tổng hợp phải dựa trên type sinh ra (Codex) hoặc changelog/struct tag (agy), đặt hậu tố `-synthetic`, và được liệt kê trong `test/fixtures/README.md`.

## 5. Nhánh A cho agy và bước kiểm chứng thủ công §4.4

**Quyết định tạm chọn A là hợp lý**, có bằng chứng:

- Mọi đường dẫn token và config đều tính theo `HOME` (spikes.md:448-450).
- Daemon `cli-server` cũng tách theo HOME (V9).
- Có `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` và `NewFileTokenStorageAt`. Chiều đọc với cờ này không chạm Secret Service (spikes.md:444).
- Home mới không thấy login hệ thống.

Hai điều kiện còn thiếu trước khi chốt A:

1. Chiều ghi khi **có D-Bus** (M2).
2. Quyết định về tác dụng phụ của việc đổi HOME (M3).

**Script §4.4 hiện tại** an toàn về nguyên tắc: home tạm, bị xoá khi `EXIT`, cắt D-Bus nên không ghi được vào keyring thật. Nhưng nó chưa đủ để chốt A (m8, M2). Đề xuất thay bằng script dưới đây. Người dùng tự chạy, chọn một account thử đủ điều kiện khác account mặc định. Cả hai biến thể chỉ in exit code hoặc true/false, không in danh tính.

```bash
(
  set -u
  umask 077
  root=$(mktemp -d /tmp/agy-check.XXXXXXXX) || exit 1
  agyb=$(command -v agy) || exit 1
  base_env() {  # $1 = home; allowlist, không kế thừa biến credential
    local d="$1"; shift
    env -i PATH="$PATH" TERM="${TERM:-xterm}" LANG="${LANG:-C.UTF-8}" \
      HOME="$d" XDG_CONFIG_HOME="$d/.config" XDG_DATA_HOME="$d/.local/share" \
      XDG_CACHE_HOME="$d/.cache" XDG_STATE_HOME="$d/.local/state" \
      AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 "$@"
  }
  cleanup() {
    for h in "$root"/a "$root"/b "$root"/k/home; do
      [ -d "$h" ] && base_env "$h" DBUS_SESSION_BUS_ADDRESS="unix:path=$root/no-bus" \
        "$agyb" --log-file /dev/null server stop >/dev/null 2>&1
    done
    rm -rf -- "$root"
  }
  trap cleanup EXIT
  mkdir -p "$root/a" "$root/b" "$root/k/home" "$root/k/run" && chmod 700 "$root/k/run"

  "$agyb" --log-file /dev/null login --status >/dev/null 2>&1; echo "Mặc định trước = $?"

  # Biến thể 1: không D-Bus (giống spike)
  noBus() { local d="$root/$1"; shift; base_env "$d" DBUS_SESSION_BUS_ADDRESS="unix:path=$d/no-bus" "$agyb" --log-file /dev/null "$@"; }
  noBus a login --status >/dev/null 2>&1; echo "1.A trước = $?"          # mong đợi 1
  noBus a login --no-browser || exit 1
  noBus a login --status >/dev/null 2>&1; echo "1.A sau = $?"            # mong đợi 0
  noBus a usage --json 2>/dev/null | jq -e '.status=="SUCCESS" and .command.name=="usage" and ([.command.data.groups[].buckets[]?]|length>0)'
  noBus b login --status >/dev/null 2>&1; echo "1.B rỗng = $?"           # mong đợi 1
  find "$root/a" -path '*antigravity-cli*' -name '*token*' -printf '1.token file: %P\n'

  # Biến thể 2: CÓ D-Bus, nhưng Secret Service là keyring dùng một lần (HOME + XDG_RUNTIME_DIR tạm)
  base_env "$root/k/home" XDG_RUNTIME_DIR="$root/k/run" AGYB="$agyb" dbus-run-session -- sh -c '
    printf throwaway | gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1; sleep 1
    kr="$HOME/.local/share/keyrings/login.keyring"; s0=$(stat -c "%s %Y" "$kr")
    "$AGYB" --log-file /dev/null login --no-browser || exit 1
    "$AGYB" --log-file /dev/null login --status >/dev/null 2>&1; echo "2.sau login = $?"   # mong đợi 0
    s1=$(stat -c "%s %Y" "$kr"); [ "$s0" = "$s1" ] && echo "2.keyring KHÔNG đổi (tốt)" || echo "2.keyring BỊ GHI (A không an toàn)"
    find "$HOME" -path "*antigravity-cli*" -name "*token*" -printf "2.token file: %P\n"
  '

  "$agyb" --log-file /dev/null login --status >/dev/null 2>&1; echo "Mặc định sau = $?"   # phải bằng "trước"
)
```

Tiêu chí chốt A:

- Biến thể 1 cho `1, 0, true, 1`, và token file nằm dưới `a/`.
- Biến thể 2 in `2.sau login = 0`, `2.keyring KHÔNG đổi`, và token file nằm dưới `k/home`.
- "Mặc định trước" bằng "Mặc định sau".
- Quota hiển thị khớp account đã chọn trên trình duyệt.

Nếu biến thể 2 báo keyring bị ghi thì **không** chọn A. Khi đó đánh giá B riêng, và chưa được đụng tới store thật.

Ghi chú an toàn:

- `--no-browser` in URL ra để người dùng tự dán vào trình duyệt quen dùng. Không gửi URL này cho ai.
- Keyring tạm dùng `XDG_RUNTIME_DIR` riêng, nên không kết nối vào gnome-keyring thật.
- Lệnh `login --status` mặc định chỉ đọc. Theo spike, CLI có gọi `Unlock` nhưng keyring vốn đã mở sẵn.

## 6. Đánh giá các mục "Đề xuất sửa PLAN" trong spikes.md (dòng 546-549)

| # | Đề xuất của spike | Đánh giá | Lý do |
|---|---|---|---|
| 1 | §2, §3.1–3.2: System default gỡ override kế thừa; thêm `CLAUDE_SECURESTORAGE_CONFIG_DIR`; phân biệt login cục bộ với credential dùng được; chờ mẫu 200 | **Đồng ý, mở rộng** | V17 xác nhận môi trường của VS Code có thể mang `CLAUDE_CONFIG_DIR`/`CODEX_HOME` của Orca. Danh sách biến cần mở rộng theo m4. Mẫu 200 phải là cổng chặn Phase 3 (M1) |
| 2 | §3.2, §8: NDJSON, `refreshToken:false`, quota cần mạng, có field ngoài bindings; sửa checklist về % của Codex; server ghi SQLite | **Đồng ý, bổ sung** | V1–V5 khớp. Checklist §8.2 hiện viết "Codex/agy trả 'còn lại'", sai với Codex. Bổ sung các điểm ở m6 |
| 3 | §3.3, §4: agy 1.6.1, JSON group/bucket, fraction khác amount, trường riêng cho số lượng, điều kiện chọn A/B, không suy "chưa dùng" từ việc thiếu reset | **Đồng ý, sửa lại** | V7, V8 khớp. `usedPercent` cần thành tuỳ chọn để hiển thị được bucket chỉ có amount. Thêm `disabled`. Điều kiện chọn A thay bằng tiêu chí ở mục 5, kèm quyết định M3 |
| 4 | §7, §12: Phase 0 chỉ kiểm type; chuyển thử GUI sang Phase 1; trước scaffold không chạy được pnpm hay commit | **Đồng ý** | Trước Phase 1 chưa có Extension Host để chạy. Cần ghi thành tiêu chí cụ thể của Phase 1 để không bị trôi mất (m7) |

## 7. Danh sách thay đổi cụ thể cho `docs/PLAN.md`

Người điều phối áp dụng. Phần trong ngoặc kép là nội dung mới, có thể chỉnh câu chữ.

1. **§2, dòng "Tài khoản System default" (L43)**, thêm vào cột lý do: "System default **gỡ** (`env: { VAR: null }`) các biến `CLAUDE_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR`, `CODEX_HOME` nếu VS Code kế thừa chúng (ví dụ khi mở từ Orca), để CLI dùng đúng `~/.claude` và `~/.codex`."
2. **§2, thêm dòng mới "Biến môi trường gỡ bỏ"**: "Account cô lập luôn gỡ các biến có thể thay login: Claude `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_PROFILE`, `ANTHROPIC_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR`; Codex `OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`, `CODEX_SQLITE_HOME`; agy `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `AGY_ADC_AUTH`, `GOOGLE_APPLICATION_CREDENTIALS`. Sidebar cảnh báo khi phát hiện các biến này trong môi trường của VS Code."
3. **§3.1 Claude**:
   - Phần Login: "`claude auth status` mặc định ra JSON (có `--text`), exit 1 khi chưa login nhưng vẫn in JSON. Lấy `email` và `planTier ?? subscriptionType`. Lệnh này ghi `.claude.json` và `backups/` nên không gọi mỗi lần poll."
   - Phần Keychain: "Service là `Claude Code-credentials` nếu không đặt override, ngược lại là `Claude Code-credentials-<sha256(NFC(path))[0:8]>`. `CLAUDE_SECURESTORAGE_CONFIG_DIR` ưu tiên hơn `CLAUDE_CONFIG_DIR`. Account là `$USER`: `security find-generic-password -s <service> -a "$USER" -w`. Chưa kiểm trên macOS thật."
   - Phần Credential: "`expiresAt` là epoch ms. Nếu `expiresAt < Date.now()` thì trả `token_expired` mà không gọi HTTP."
   - Phần Usage: "Response 401 (`OAuth access token has been revoked.` / `Invalid bearer token`) trả `token_expired`, không gọi lại cho tới khi file credential đổi mtime hoặc người dùng refresh tay. `utilization` thang 0–100 và là % đã dùng. `resets_at` là ISO 8601 có thể có phần lẻ giây, hoặc null. Parser duyệt mọi object có `utilization` và cả mảng `limits`. **Cổng Phase 3:** phải có `test/fixtures/claude-usage-200.json` chụp thật từ một login hợp lệ (đã redact) trước khi viết parser, đồng thời ghi lại header bắt buộc (`User-Agent`?)."
4. **§3.2 Codex**:
   - Đổi "đã thấy bản 0.179.0" thành "type sinh từ 0.179.0".
   - Thay bước 1–4 bằng: "Framing NDJSON (một JSON mỗi dòng, LF, không có Content-Length, không cần `jsonrpc`). `initialize {clientInfo:{name,title:null,version}, capabilities:null}`, rồi notification `initialized`, rồi `account/read {refreshToken:false}` (**bắt buộc false**: `true` sẽ kích hoạt refresh token). Nếu `account == null` thì trả `not_signed_in` và dừng. Tiếp theo `account/rateLimits/read {excludeResetCreditDetails:true}`. Bỏ qua mọi message không có `id` (server tự đẩy `configWarning`, `account/updated`, …). Lỗi -32600 'authentication required' trả `not_signed_in`. -32603 (mạng/backend) trả `error` và backoff. Child thoát trước khi trả lời thì reject ngay. Timeout cứng 15s và kill cả process group."
   - Thêm: "`usedPercent` là % đã dùng (int 0–100), giữ nguyên. `resetsAt` là epoch **giây** (×1000), có thể null. Ưu tiên `rateLimitsByLimitId`, fallback `rateLimits`, không cộng trùng. `CODEX_HOME` phải tồn tại trước khi spawn (nếu không, exit 1). App-server ghi SQLite và log vào home, kể cả với System default. Không bao giờ dùng `--startup-sign-out`. Field ngoài bindings (vd `workspaceRouting`) bị bỏ qua và không chuyển sang webview."
5. **§3.3 Antigravity**:
   - Đổi "đã thấy bản 1.5.28" thành "đã thấy bản 1.6.1".
   - Thay câu "Mỗi dòng = … **% remaining** … Dòng không có reset time = chưa dùng" bằng: "JSON `{status:"SUCCESS", command:{name:"usage", data:{groups:[{name, description?, buckets:[{id?, name, description?, window? ('weekly'\|'5h'), disabled?, remaining_fraction? (0..1), remaining_amount? (int), reset_time? (ISO)}]}]}}}`. `usedPercent = (1 - remaining_fraction) * 100`. Chỉ có `remaining_amount` thì hiển thị 'N còn lại', không suy ra %. Không có cả hai field thì hiển thị 'Không có dữ liệu'. Bỏ qua hoặc làm mờ bucket có `disabled`. `reset_time` thiếu, sai định dạng hoặc bằng `1970-01-01T00:00:00Z` thì coi là chưa biết giờ reset (không suy ra mức dùng, không kích hoạt refresh). Lỗi: exit ≠ 0, stderr khớp `/eligib\|not eligible/i` thì trả `not_eligible`; khớp `/sign in/i` thì trả `not_signed_in`; còn lại trả `error` (bỏ URL khỏi message)."
   - Nhánh A, thay bằng: "Env: `HOME`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_STATE_HOME` trỏ vào `<home>`, cộng `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`. Chỉ đặt cho **tiến trình agy** (`launchArgs = ['env', …, 'agy']`), không đặt cho shell. Tool con của agy vẫn thấy HOME giả: symlink theo `agentAccounts.antigravity.linkHomeEntries` (mặc định `.gitconfig`, `.config/git`; `.ssh` opt-in; không bao giờ link token). Shared CLI server tách theo HOME (`<home>/.gemini/antigravity-cli/daemon/`): khi xoá account thì chạy `agy server stop` trong env account trước. **Chỉ chốt A khi** script kiểm chứng (docs/reviews/phase-0.md §5) đạt cả hai biến thể, kể cả biến thể có D-Bus."
6. **§4 Mô hình dữ liệu**:
   - `UsageWindow`: đổi `usedPercent: number` thành `usedPercent?: number; // không có khi chỉ biết số lượng còn lại`, thêm `remainingAmount?: number;` và `disabled?: boolean;`.
   - Ghi chú `resetsAt`: "epoch ms. Thiếu hoặc sentinel thì để undefined."
   - `ProviderAdapter.env` đổi kiểu trả về thành `Record<string, string | null>` (`null` nghĩa là gỡ biến kế thừa).
7. **§5**: dòng `fixtures/` đổi thành "`claude-usage-200.json` (chờ M1), `claude-usage-public.json`, `claude-usage-401-revoked.json`, `claude-usage-401-invalid.json`, `codex-*.json`, `agy-usage-public.json`, `agy-usage-*.txt`, `*-synthetic.json`, `README.md` (nguồn, version, ngày lấy, phần đã redact hoặc cắt của từng file)."
8. **§6.2 Terminal**: thay câu "tìm group chứa terminal của extension" bằng: "tìm trong `window.tabGroups.all` (≥1.67) group có tab `TabInputTerminal` với `tab.label` thuộc map terminal của extension, rồi dùng `group.viewColumn`. Không thấy thì dùng `ViewColumn.Beside`. Đặt `isTransient: true`. Fallback `sendText` với argv đã quote khi `shellIntegration` là undefined."
9. **§7, bảng phase**:
   - Phase 0: tiêu chí thêm "(GUI chuyển sang Phase 1; Phase 0 miễn `pnpm` và commit, spikes và fixtures vào commit đầu tiên của Phase 1)".
   - Phase 1: thêm "`@types/vscode` ghim `~1.95.0` khớp `engines.vscode ^1.95.0`. Lệnh dev 'Open test terminal' xác nhận trong Extension Host: terminal mở ở group bên phải, lần mở thứ hai vào cùng group, reuse hoạt động, `env: {X:null}` gỡ được biến."
   - Phase 3: thêm "cổng: có `claude-usage-200.json` thật".
   - Phase 5: thêm "cổng: script kiểm chứng agy đạt cả hai biến thể. Nếu không đạt thì nhánh B".
10. **§8.2**: thay "% luôn là 'đã dùng' (Codex/agy trả 'còn lại'/khác chiều phải được quy đổi đúng)" bằng "% luôn là 'đã dùng': Claude `utilization` và Codex `usedPercent` giữ nguyên; agy lấy `(1 - remaining_fraction) * 100`; bucket chỉ có số lượng thì không bịa ra %."
11. **§8.1**: thêm "Env của từng account gỡ đúng danh sách biến ở §2. Không truyền `refreshToken:true` hay `--startup-sign-out` cho Codex."
12. **§9 Rủi ro**: thêm dòng "Đổi `HOME` cho agy làm mất cấu hình git/ssh/shell trong terminal agy → chỉ đặt env cho tiến trình agy, link có chọn lọc, ghi rõ trong UI và README."
13. **§12 Prompt cho Astra**: thêm "Phase 0 không chạy `pnpm` và không commit vì chưa scaffold."

## 8. Việc người dùng phải làm thủ công

1. **M1, chụp usage Claude 200** (trước Phase 3). Chọn một home Claude đang login hợp lệ (`$H`). Lệnh dưới chỉ đọc file credential và gửi GET; không refresh, không ghi gì vào `$H`. Output chỉ giữ cấu trúc và số:
   ```bash
   jq -er '.claudeAiOauth.accessToken | "Authorization: Bearer \(.)"' "$H/.credentials.json" |
   curl -q -sS --max-time 15 -H @- -H 'anthropic-beta: oauth-2025-04-20' \
     -H "User-Agent: claude-code/$(claude --version | cut -d' ' -f1)" \
     -w '%{stderr}HTTP %{http_code}\n' https://api.anthropic.com/api/oauth/usage |
   jq 'walk(if type=="object" then with_entries(select(.key|test("(^|_)(id|uuid|email|org)";"i")|not)) else . end)' \
     > test/fixtures/claude-usage-200.json
   ```
   Sau đó tự đọc lại file bằng mắt để chắc chắn không còn chuỗi định danh nào, rồi ghi nguồn vào `test/fixtures/README.md`. Nếu không chụp được 200 thì chủ dự án ghi vào PLAN là chấp nhận dùng mẫu công khai.
2. **M2 và M3, kiểm chứng nhánh A của agy** (trước Phase 5): chạy script ở mục 5 với một account thử đủ điều kiện, rồi báo lại chuỗi kết quả (chỉ exit code và true/false). Đồng thời quyết định chính sách `linkHomeEntries` (có link `.gitconfig`/`.ssh` hay không).
3. **macOS** (khi có máy): xác minh service Keychain với một account thử bằng `security find-generic-password -s "$service" -a "$USER" >/dev/null; echo $?`, không in mật khẩu.
4. **Đổi tên và bổ sung fixture** theo m1–m3 (Astra có thể làm, nhưng người dùng cần duyệt việc dùng nguyên văn JSON của bài forum).
