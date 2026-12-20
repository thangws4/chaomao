# Review T0 · Spike terminal panel

Ngày 2026-12-20 · Reviewer: Claude Opus 5.5 · Đối tượng: commit `554bed7 docs(term-t0): spikes` (`docs/spikes-terminal.md`, ảnh `docs/reviews/terminal-t0/*.png`, `test/fixtures/claude-usage-200.json`, `test/fixtures/README.md`, thay đổi `docs/PLAN.md` và `docs/PLAN-terminal-ui.md`). Đối chiếu PLAN §8 và PLAN-terminal-ui §3.6.

## Kết luận

**Chưa đạt để bắt đầu T1.** Phần lớn kết luận kỹ thuật của spike tái lập được bằng prototype độc lập (node-pty trên 1.95.0 và stable, CSP cần `'unsafe-inline'` cho style, cơ chế chuyển phím, WebGL/DOM, M1). Tuy vậy:

- **Blocker:** smoke Codex của T0 để lại **hai tiến trình daemon Codex vẫn đang chạy** với `CODEX_HOME=~/.codex` thật, trái với khẳng định "không thấy tiến trình thử nghiệm còn sống". Đây cũng là lỗ hổng thiết kế cho tiêu chí "kill cây tiến trình, không mồ côi" của T1–T2.
- **Major:** env gốc của extension host rò vào PTY (`ELECTRON_RUN_AS_NODE`, `VSCODE_*`); flow control hiện tại cho p95 phản hồi 246 ms khi có luồng lớn; ring buffer thô làm mất trạng thái mode terminal khi dựng lại; focus không về xterm sau khi đóng Quick Input.
- `~/.claude/.claude.json` do T0 tạo **không ảnh hưởng** `claude` chạy mặc định hay thiết kế v1. Tuy vậy nó chứa bản sao định danh tài khoản và dùng chung thư mục backup với cấu hình thật. **Khuyến nghị người dùng tự xoá** file đó cùng backup 167 byte do T0 tạo (chi tiết ở mục 4).

| Mức | Số lượng |
|---|---:|
| blocker | 1 |
| major | 4 |
| minor | 5 |
| nit | 1 |

## 1. Xác minh lại bằng prototype riêng

Prototype của reviewer nằm trong `/tmp/t0rev` (đã xoá). Prototype gồm một script chạy bằng `ELECTRON_RUN_AS_NODE=1` của chính binary VS Code, và một extension tối thiểu (WebviewPanel + xterm 5.5.0 tải bằng `npm pack`). Extension chạy bằng `--extensionDevelopmentPath` trên `.vscode-test` 1.95.0 và 1.151.1, dưới `xvfb-run` với HOME và user-data-dir tạm. Phím được gửi bằng `xdotool`.

| Claim của spike | Kết quả reviewer | Bằng chứng |
|---|---|---|
| 1.95.0 nạp từ `node_modules/node-pty` | **Đúng** | `require` thành công. `/proc/self/maps` ánh xạ `node_modules/node-pty/build/Release/pty.node`. Electron 32.2.1, Node 20.18.0. |
| Stable 1.151.1 không có `node_modules/node-pty`. `node_modules.asar.unpacked/node-pty` thiếu entry. `node_modules.asar/node-pty` nạp được | **Đúng** | `node_modules: MODULE_NOT_FOUND`, `node_modules.asar.unpacked: MODULE_NOT_FOUND`, dùng `node_modules.asar`. Kết quả giống nhau ở extension host thật và ở `ELECTRON_RUN_AS_NODE`. |
| "Require từ asar có chạy với `.node` native không?" | **JS nạp từ ASAR, còn native nạp từ `.asar.unpacked`** | Header ASAR (tự parse) đánh dấu `node-pty/build/Release/pty.node`, `package.json`, `lib/shared/conout.js`, `lib/worker/conoutSocketWorker.js` là `unpacked`. `lib/index.js`, `lib/utils.js` và `unixTerminal.js` nằm trong archive. Sau khi nạp, `/proc/self/maps` của extension host ánh xạ `node_modules.asar.unpacked/node-pty/build/Release/pty.node`, nghĩa là Electron chuyển hướng `dlopen` sang bản unpacked. `unixTerminal.js:33-34` (trong asar) có thay `node_modules.asar` thành `node_modules.asar.unpacked` cho `spawn-helper` macOS. |
| Bố cục stable trong `.vscode-test` khớp bản cài thật | **Đúng** | VS Code snap 1.151.1 của máy có cùng `node_modules.asar` (59.129.857 byte) và cùng cờ unpacked. Chỉ đọc metadata, không mở profile. |
| API `spawn/onData/resize/pause/resume/kill`, `kill` → `onExit {exitCode:0, signal:1}` | **Đúng** | `stty size` trả `24 80`, sau `resize(112,37)` trả `37 112`. Exit `{"exitCode":0,"signal":1}` trên cả hai bản. |
| CSP chỉ có `${cspSource}` cho style thì xterm mất màu | **Đúng** | Stable, CSP chặt: 4 vi phạm `style-src-elem`, 1 vi phạm `style-src-attr`. Chữ đỏ và truecolor đều thành `rgb(187, 190, 191)`. Với `'unsafe-inline'`: 0 vi phạm, `rgb(204, 0, 0)` và `rgb(10, 200, 30)`. Nguồn trong source map xterm 5.5.0: `DomRenderer.ts:137,157` (`createElement('style')`), `DomRendererRowFactory.ts:497` (`setAttribute('style', …)` cho màu 24-bit). xterm không gắn nonce. |
| WebGL2 có trên 1.95.0, không có trên stable trong Xvfb | **Đúng khi stable thật sự chạy trên X11** | `getContext('webgl2')`: 1.95.0 `true`, 1.151.1 `false` với `--ozone-platform=x11`. Khi stable tự chọn Wayland thì `true` (xem m2). |
| Phím: handler trả `false` và để event nổi lên thì VS Code nhận | **Đúng** | Ctrl+Alt+J gắn vào command thử thì command chạy đúng 1 lần. Ctrl+C cho PTY byte `3`. Ctrl+Shift+P không sinh byte PTY. Nguồn `pre/index.html:611-630`: listener `keydown` trên window của iframe chuyển `did-keydown` về workbench. Với Ctrl+C/V/X trên Electron, Ctrl+Z/Y/P/F/S thì gọi `preventDefault` rồi chuyển tiếp. |
| (Không có trong spike) focus sau khi đóng Quick Input | **Lỗi** | Sau Ctrl+Shift+P rồi Escape, textarea xterm `blur`. `keydown` Ctrl+C kế tiếp tới window của webview với `activeElement !== textarea` nên PTY không nhận byte. Kết quả giống nhau trên 1.95.0 và 1.151.1. `pre/index.html:1001-1015` chỉ gọi `contentWindow.focus()`, không trả focus cho phần tử bên trong. Xem M4. |
| M1 parser | **Đúng** | Bundle `usageParser.ts` rồi chạy trên fixture: `ok`, `five_hour` 26%/300 phút/`2026-12-20T18:40:00Z`, `seven_day` 78%/10080 phút/`2026-12-21T00:00:00Z`. |
| Không còn tiến trình thử nghiệm | **Sai** | Xem B1. |

## 2. Findings

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| B1 | blocker | `docs/spikes-terminal.md:153`, `docs/PLAN-terminal-ui.md:67` | Smoke Codex 0.179.0 lúc 22:08:12 cài `~/.codex/packages/app-server-daemon/releases/0.179.0-…` và khởi động `codex app-server --listen unix:// … --managed-daemon` (PID 445863) và `codex app-server daemon pid-update-loop` (PID 445954). Hai tiến trình **vẫn sống** lúc review, PPID là `systemd --user`, cwd là `/tmp/t0.0cyha4GT/smoke (deleted)`, env có `CODEX_HOME=~/.codex`, `TERM=xterm-256color`, `COLORTERM=truecolor`, đúng env của smoke. `daemon-updater.stderr.log` ghi `installer_fetch … succeeded` lúc 22:13 (`trigger: scheduled`), tức daemon tự tải bản cập nhật qua mạng và giữ credential Codex thật. Spike lọc `ps` theo đường dẫn tạm, `.vscode-test` và Xvfb nên bỏ sót. Kill PTY không diệt được daemon vì nó đã tách khỏi cây tiến trình. `codex --help` có cờ `--no-daemon` ("Run without the shared background server, even if it is already running"). | (1) Sửa spike: ghi nhận hai tiến trình còn sót cùng nguồn gốc. (2) **Người dùng** quyết định dừng daemon, vd `CODEX_HOME=~/.codex codex app-server daemon stop`. Reviewer không dừng vì phiên Codex khác của người dùng (khởi động 22:22) có thể đang dùng daemon. (3) PLAN §3.5: chọn chính sách daemon cho Codex, xem P6. (4) Kiểm tra mồ côi ở T1–T2 phải tìm theo cwd và env (`CODEX_HOME`) của tab, không chỉ theo cây PID. |
| M1 | major | `docs/PLAN-terminal-ui.md:36`, `docs/spikes-terminal.md:135` | Env của extension host (đọc bằng prototype) có `ELECTRON_RUN_AS_NODE`, `VSCODE_IPC_HOOK`, `VSCODE_ESM_ENTRYPOINT`, `VSCODE_NLS_CONFIG`, `VSCODE_PID`, `VSCODE_CWD`, `VSCODE_CRASH_REPORTER_PROCESS_TYPE`, `VSCODE_HANDLES_UNCAUGHT_ERRORS`, `CHROME_DESKTOP`. Thêm `GDK_BACKEND` trên 1.95.0 và `VSCODE_NODE_COMPILE_CACHE_*` trên stable. v1 dùng `createTerminal` nên VS Code tự lọc. T1 gọi `node-pty.spawn` trực tiếp, nếu nền là `process.env` thì shell trong panel nhận `ELECTRON_RUN_AS_NODE=1`: mọi ứng dụng Electron chạy từ shell đó khởi động như Node. Smoke dùng env lọc tay nên không lộ lỗi này. | PLAN §2 hàng Env: nền là `process.env` **đã lọc** theo danh sách bỏ `ELECTRON_RUN_AS_NODE`, `ELECTRON_NO_ATTACH_CONSOLE`, `VSCODE_*` (trừ biến chủ đích thêm), `CHROME_DESKTOP`, `GDK_BACKEND`. Sau đó áp `processEnv(accountEnv(account,'shell'))` để `null` là xoá, rồi thêm `TERM`/`COLORTERM`. Unit test so khớp danh sách. |
| M2 | major | `docs/spikes-terminal.md:106-118`, `docs/PLAN-terminal-ui.md:39` | p95 phản hồi khi chạy `yes` là 245,9 ms, max 262,7 ms. Con số này xấp xỉ watermark/tốc độ tiêu thụ: 1 MiB ÷ (78,6 MB/17,567 s ≈ 4,47 MB/s) ≈ 235 ms. Với `cat`, 1 MiB ÷ ≈18 MB/s ≈ 58 ms (đo được p95 40,5 ms). Nghĩa là **watermark 1 MiB quyết định độ trễ phím** khi có output lớn. ptyHost của VS Code (`out/vs/platform/terminal/node/ptyHostMain.js`) dừng khi chưa ACK > 100.000 ký tự và chạy lại khi < 5.000. Spike không đo độ trễ khi rảnh, không đo RSS sau khi luồng kết thúc, mỗi tải chỉ chạy 1 lần, không có luồng UTF-8/SGR dày. | Hạ watermark và đưa tiêu chí đo được vào T1 (mục 3). Đơn vị đếm thống nhất ở hai phía (khuyến nghị UTF-16 code unit = `string.length` như VS Code). |
| M3 | major | `docs/PLAN-terminal-ui.md:37`, `docs/spikes-terminal.md:131` | Ring buffer byte thô (2 MB/tab) bị cắt đầu sẽ mất các chuỗi đặt mode ở đầu phiên: alt screen 1049, bracketed paste 2004, mouse 1000/1002/1006, DECCKM, ẩn con trỏ 25, và có thể cắt giữa escape hoặc ký tự UTF-8. Sau khi webview reload, xterm dựng lại màn hình nhưng **không gửi bracketed paste hay mouse cho TUI**, và phím mũi tên có thể sai mode. Spike chưa thử ring buffer hay reload (dòng 131). ptyHost VS Code giải bài này bằng `@xterm/headless` + `@xterm/addon-serialize` (import trong `ptyHostMain.js`). | PLAN §2: host giữ `@xterm/headless` mỗi tab và replay bằng `SerializeAddon` (có cả mode). Nếu giữ ring buffer thô thì phải theo dõi DECSET/DECRST và phát lại trước dữ liệu, đồng thời cắt tại ranh giới an toàn. T2 thêm test: reload webview khi CLI đang chạy, so `terminal.modes` trước và sau, paste nhiều dòng vẫn bọc `ESC[200~`. |
| M4 | major | `docs/spikes-terminal.md:86-89`, `docs/PLAN-terminal-ui.md:59` | Prototype: Ctrl+Shift+P → Escape thì textarea xterm `blur`, Ctrl+C kế tiếp tới webview với `activeElement !== textarea` và **không tới PTY**. Lỗi xảy ra trên cả hai bản. VS Code chỉ focus `contentWindow` (`pre/index.html:1001-1015`). Spike đánh dấu phím là Verified nhưng không kiểm tra gõ tiếp sau Quick Input. | Webview: `window.addEventListener('focus', () => term.focus())`, và focus lại khi đổi tab hoặc `onDidChangeViewState` active. T1/T3 thêm test: Ctrl+P → Esc → gõ ký tự → PTY nhận đúng 1 lần. |
| m1 | minor | `docs/spikes-terminal.md:44-50`, `docs/PLAN-terminal-ui.md:33` | Spike ghi "Electron đọc entry JS trong ASAR" nhưng không ghi rằng `pty.node` được `dlopen` từ `.asar.unpacked` (xem mục 1). `node_modules.asar.unpacked/node-pty` không phải đích `require` hợp lệ ở cả hai bản đã thử. | PLAN §2 hàng PTY ghi rõ thứ tự `node_modules/node-pty` → `node_modules.asar/node-pty` (JS trong ASAR, native do Electron chuyển sang `.asar.unpacked`). Bỏ `.asar.unpacked` khỏi chuỗi `require` hoặc ghi rõ là ứng viên vô hại. Remote (Node thuần, không đọc ASAR) chỉ dùng `<server>/node_modules/node-pty`. Dùng `createRequire`/require động để esbuild không bundle. |
| m2 | minor | `docs/spikes-terminal.md:30-35` | Máy dùng phiên Wayland (`XDG_SESSION_TYPE=wayland`). Stable 1.151.1 (Electron 43) tự chọn ozone Wayland **kể cả khi đã gỡ `WAYLAND_DISPLAY`**. Log có `'--ozone-platform=wayland' is not compatible with Vulkan`, cửa sổ mở trên desktop thật thay vì Xvfb, `xdotool` không thấy cửa sổ, WebGL2 cho `true`. Lệnh trong spike không có cờ nào ép X11, chỉ ghi "sau khi lọc env". Harness v1 (`test/integration/host.mjs:25-30`) whitelist env nên an toàn. | Thêm `--ozone-platform=x11` vào lệnh spike và launch args của harness T1. Ghi trong PLAN §8 rằng phép đo trên stable phải xác nhận X11 (vd log không có `ozone/platform/wayland`). |
| m3 | minor | `docs/PLAN.md:226`, `test/unit/claude.test.ts:33-36` | M1 được tuyên bố đã đóng nhưng fixture 200 thật chưa có trong vitest. `claude.test.ts` chỉ dùng `claude-usage-public` và mẫu synthetic, còn `claude-usage-200` chỉ xuất hiện ở test script chụp (ghi vào thư mục tạm). | Commit đầu T1 thêm case vitest cho `claude-usage-200.json`, assert đúng hai cửa sổ như lệnh ở `spikes-terminal.md:159-175`. |
| m4 | minor | `docs/spikes-terminal.md:151` | Spike quyết định "Giữ nguyên" `~/.claude/.claude.json`. File này chứa bản sao `oauthAccount` (cùng account/org với cấu hình thật) cùng `userID`/`machineID` mới. Claude ghi backup cấu hình vào `~/.claude/backups/` chung với backup của `~/.claude.json` thật, cùng mẫu tên `.claude.json.backup.<ts>`. T0 tạo thêm một backup 167 byte (22:07:54). | Khuyến nghị người dùng xoá (mục 4). Sửa câu trong spike. |
| m5 | minor | `test/fixtures/claude-usage-200.json:63-84,108-135`, `docs/spikes-terminal.md:177-183` | Ở account này mọi cửa sổ theo model (`seven_day_opus`, `seven_day_sonnet`, `seven_day_oauth_apps`, `seven_day_cowork`, `seven_day_omelette`) là `null`. Thông tin duy nhất theo model nằm trong `seven_day_breakdown.rows` (4 dòng, `percent`/`percent_of_limit`) và `limits[]` (`percent`, `severity`, `is_active`), nhưng parser chỉ nhận `utilization`. Thử bỏ `five_hour`/`seven_day` và giữ `limits[].percent` dạng số thì parser trả `unavailable`. Script chụp che cả các chuỗi enum (`kind`, `group`, `severity`, `key`, `display_name`) nên fixture không đủ để thiết kế nhánh `limits`. | Không chặn M1. Ghi rủi ro vào PLAN §3.1. Lần chụp sau giữ các chuỗi enum theo allowlist (`[a-z_]{1,32}`), chỉ che tên hiển thị. Khi có mẫu thì thêm nhánh dự phòng đọc `limits[]` lúc không thấy `utilization`. |
| n1 | nit | `test/fixtures/README.md:7` | README ghi "giữ … boolean và null", nhưng `extra_usage.user_disabled` bị che thành `"<redacted>"` vì tên khoá khớp `/user/` trong `scripts/capture-claude-usage.mjs:27`. `utilization_precise` (số) cũng bị che. | Ghi chính xác: boolean dưới khoá trông như định danh cũng bị che. |

Redaction của fixture **đủ an toàn**. Chuỗi chỉ còn mốc ISO (`resets_at`, `as_of` có micro giây, `window_started_at`) và `<redacted>`. Không có email, uuid hay id. Các khoá lạ (`tangelo`, `iguana_necktie`, `nimbus_quill`, …) đều `null` và là tên tính năng chung, không định danh người dùng.

## 3. Hiệu năng: đánh giá và tiêu chí cho T1

**Đánh giá số đo T0.**
- `yes | head -c 50M` mất 17,57 s (2,85 MiB/s nguồn, ≈1,5 triệu dòng/s). Đây là tải cực đoan, nghẽn ở parser và renderer xterm do quá nhiều LF, không phải ở IPC (trung bình ~55 KB/batch, khoảng 19 batch đang bay). **Chấp nhận được về thông lượng.**
- Phản hồi phím p95 245,9 ms là **không chấp nhận được**. Ngưỡng cảm nhận "gõ trễ" là khoảng 100 ms, và độ trễ này do watermark 1 MiB tạo ra (M2).
- RSS renderer 925 MiB là **tổng hai renderer** (workbench + webview), nền 628 MiB, nên phần tăng thực là +297 MiB (yes) và +198 MiB (cat). Chủ yếu là rác chuỗi và bản sao `postMessage`. Chấp nhận như đỉnh tạm thời, nhưng chưa có số sau khi luồng dừng.
- `retainContextWhenHidden` +78 MiB cho 5 tab × 10.000 dòng, tức ≈15,7 MiB/tab. Con số khớp ước lượng buffer xterm (10.049 dòng × 98 cột × 12 byte ≈ 11,8 MB) cộng DOM. **Chấp nhận được.**

**Tham số đề xuất cho T1.**

| Tham số | Giá trị đề xuất | Lý do |
|---|---|---|
| Gom batch | gửi khi đủ 16 ms **hoặc** 32 KiB, tuỳ cái nào tới trước | Batch nhỏ hơn để watermark thấp vẫn có nhiều batch đang bay. |
| Watermark | dừng PTY khi chưa ACK > 128 Ki đơn vị, chạy lại khi < 32 Ki | ≈30 ms backlog ở 4,5 MB/s. Cùng bậc với VS Code (100.000/5.000). |
| Đơn vị | UTF-16 code unit (`string.length`) ở cả host lẫn webview | Không phải đổi byte UTF-8 hai phía. Giống VS Code. |
| ACK | webview cộng dồn độ dài đã `write` xong (callback) và gửi ACK mỗi ≥ 8 Ki hoặc mỗi frame. Khi webview reload hoặc dispose thì host reset bộ đếm và chạy lại PTY | Không chờ một ACK cho mỗi batch, không treo PTY khi webview mất. |
| Scrollback xterm | mặc định theo `terminal.integrated.scrollback` (VS Code mặc định 1000), kẹp ≤ 50.000. Đổi `agentAccounts.terminal.scrollbackBytes` thành `agentAccounts.terminal.scrollback` (dòng) | Đơn vị "bytes" không khớp xterm. 10.000 dòng ≈ 12–16 MiB/tab. |
| Replay | `@xterm/headless` + serialize phía host, scrollback bằng UI. Nếu vẫn dùng ring thô thì ≤ 1 MiB/tab kèm theo dõi mode | M3. |
| Renderer | `auto` = thử WebGL sau `open()`. Fallback DOM khi constructor lỗi, khi không có `webgl2`, hoặc khi `onContextLoss`. Tiêu chí đo trên **DOM** | Stable trong Xvfb không có WebGL, nên DOM là trường hợp xấu nhất và là thứ CI đo được. WebGL chỉ đo tay một lần trên GPU thật, không chặn phát hành. |

**Tiêu chí đo được (T1, ghi kết quả vào review T1).** Điều kiện chung: stable và 1.95.0, `xvfb-run` với `--ozone-platform=x11`, DOM renderer, 98 × 49, scrollback 1.000 và 10.000. Mỗi tải chạy 3 lần và báo trung vị. Đo độ trễ như T0 (từ `onData` tới callback `write` chứa echo).

| # | Tình huống | Ngưỡng đạt |
|---|---|---|
| C1 | Phản hồi khi rảnh (≥ 200 mẫu, không có output nền) | p95 ≤ 15 ms, max ≤ 40 ms |
| C2 | `yes \| head -c 50M` | echo p95 ≤ 80 ms, max ≤ 150 ms. Tổng thời gian ≤ 20 s (không chậm hơn T0 quá 15%). Backlog cao nhất ≤ watermark + 1 batch. Exit 0 và khớp tổng số byte |
| C3 | `cat` 20 MiB dòng ~80 ký tự | ≥ 14 MiB/s, echo p95 ≤ 40 ms |
| C4 | 10 MiB có SGR 24-bit, CJK, emoji, cắt ngẫu nhiên ở ranh giới batch | Không có U+FFFD. Tổng đơn vị ACK bằng tổng đơn vị gửi. Ảnh so khớp bản chạy không có flow control |
| C5 | RSS khi chạy C2 | Renderer: đỉnh ≤ nền + 250 MiB, và **15 s sau khi xong** ≤ nền + 60 MiB. Host: đỉnh ≤ nền + 64 MiB + ngân sách replay, sau 15 s ≤ nền + 16 MiB + ngân sách replay |
| C6 | Panel ẩn, 5 tab đầy scrollback 10.000 | Renderer ≤ 20 MiB/tab so với 1 tab trống |
| C7 | Panel ẩn, 5 PTY cùng ghi 20 MiB | Host RSS ≤ nền + 5 × (watermark + ngân sách replay) + 64 MiB. Hiện lại thì dòng đánh dấu cuối có mặt ở cả 5 tab, không mất dữ liệu |
| C8 | Reload webview khi TUI đang chạy | Replay ≤ 300 ms. `terminal.modes` (bracketedPaste, mouseTracking, applicationCursorKeys) và trạng thái alt screen trùng trước reload |
| C9 | Ctrl+P → Esc → gõ `a` | PTY nhận đúng `a` một lần (M4) |

## 4. `~/.claude/.claude.json` do T0 tạo

Chỉ đọc metadata và tên khoá, không in giá trị.

| File | Tồn tại | Kích thước | mtime | Ghi chú |
|---|---|---:|---|---|
| `~/.claude/.claude.json` | có, mode 600 | 1.493 B | 22:08:40 (birth cùng giờ, trong cửa sổ T0, sau `e76d8b0` lúc 22:04) | Khoá top-level: `firstStartTime firstStartVersion machineID seenNotifications hasResetAutoModeOptInForDefaultOffer migrationVersion userID cachedChromeExtensionInstalled oauthAccount cachedArtifactRoster`. `oauthAccount` cùng account/org với cấu hình thật (so sánh boolean) và có email, tên, uuid. `userID` và `machineID` **khác** cấu hình thật. Không có `projects`. |
| `~/.claude/backups/.claude.json.backup.1797779274843` | có | 167 B | 22:07:54 | Khoá `firstStartTime firstStartVersion machineID`, là backup của file trên do T0 tạo. |
| `~/.claude.json` (cấu hình thật) | có | ~221 KB | thay đổi 21:54 và 22:22 | Do phiên `claude` tương tác của người dùng (khởi động 21:53, không đặt `CLAUDE_CONFIG_DIR`) ghi, không phải T0. Không phải file credential. |
| `~/.claude/.config.json` | không | — | — | — |

**Ảnh hưởng tới `claude` mặc định.** Không có. Chuỗi trong binary Claude 2.1.353 mô tả quy tắc chọn file như sau: dùng `.config.json` trong thư mục nếu có và không rỗng; nếu không thì dùng `.claude.json` **trong thư mục đó khi `CLAUDE_CONFIG_DIR` trỏ tới**; nếu không có biến thì dùng file **cạnh** thư mục, tức `~/.claude.json`. Không tiến trình `claude` nào đang chạy với `CLAUDE_CONFIG_DIR=~/.claude` (kiểm `/proc/*/environ`, chỉ so sánh).

**Hệ quả với thiết kế v1.**
- System default gỡ `CLAUDE_CONFIG_DIR` (`src/core/env.ts:20-22`) nên đọc `~/.claude.json`, không bị ảnh hưởng. `localEmail` của System default cũng đọc `~/.claude.json`.
- Account cô lập dùng home riêng và có `.claude.json` riêng. `shareConfig` không bao giờ link `.claude.json` (PLAN §3.1), nên cũng không ảnh hưởng.
- Bằng chứng thêm cho đề xuất 5 của Astra: đặt tường minh `CLAUDE_CONFIG_DIR=$HOME/.claude` **không** tương đương bỏ biến. CLI coi là máy mới (màn onboarding trong ảnh T0), tạo `userID`/`machineID` mới, lấy lại profile. Trên macOS, tên mục Keychain còn có hậu tố hash (PLAN §3.1).

**Khuyến nghị.** Người dùng nên tự xoá `~/.claude/.claude.json` và `~/.claude/backups/.claude.json.backup.1797779274843`. Cả hai chỉ do T0 tạo và không tiến trình nào đọc chúng. File đầu giữ bản sao PII thừa. Nếu lần sau ai đó lại đặt `CLAUDE_CONFIG_DIR=~/.claude`, CLI sẽ dùng cấu hình gần rỗng này, còn gợi ý "khôi phục từ backup" của CLI có thể trỏ nhầm sang backup của `~/.claude.json` thật vì hai bên dùng chung `~/.claude/backups/`. Reviewer **không** xoá.

## 5. Đề xuất sửa PLAN của Astra

| # | Đề xuất | Ý kiến |
|---|---|---|
| 1 | Thêm đường dẫn ASAR, kiểm tra nạp thật + spawn + API, dọn handle lỗi trước fallback | **Đồng ý**, thêm chi tiết ở m1 (native nạp từ unpacked; thứ tự; remote chỉ `node_modules`). |
| 2 | Ngoại lệ dependency cho xterm + addon, chỉ nới style, DOM khi WebGL lỗi | **Đồng ý.** Danh sách ngoại lệ thêm `@xterm/headless`, `@xterm/addon-serialize` (M3). Nếu header dùng codicon thì thêm `font-src ${cspSource}`. Giữ `default-src 'none'`. |
| 3 | Giữ event nổi cho phím chuyển tiếp, thử phím tuỳ chỉnh và Ctrl+C | **Đồng ý**, thêm trả focus (M4). Copy/paste phải đi qua đường VS Code: `pre/index.html` gọi `preventDefault` cho Ctrl+C/V/X trên Electron rồi chuyển lệnh clipboard. T3 phải test Ctrl+Shift+V chỉ dán **một lần** và có bracketed paste. |
| 4 | Xác định ACK, ngưỡng, đơn vị, ACK khi ẩn/reload, đo riêng bộ nhớ, thử 5 PTY | **Đồng ý về hướng**, nhưng phải có số cụ thể (mục 3, M2). |
| 5 | Giữ gỡ biến cho System default, test shell có tiến trình con khi đóng tab | **Đồng ý**, có thêm bằng chứng ở mục 4. Phần "tiến trình con" phải bao gồm daemon tách phiên (B1). |

## 6. Thay đổi PLAN cụ thể cho T1

- **P1 · PLAN-terminal-ui §2 hàng PTY:** "Thử `node_modules/node-pty` rồi `node_modules.asar/node-pty` dưới `vscode.env.appRoot`. Ở đường thứ hai, JS nằm trong ASAR, còn `pty.node` được Electron nạp từ `node_modules.asar.unpacked`. Remote chỉ dùng `<server>/node_modules/node-pty`. Kiểm `spawn/onData/onExit/write/resize/pause/resume/kill`, spawn thử một lần, lỗi thì fallback native." Unit test cả 3 bố cục (1.95.0, stable, không có gì).
- **P2 · §2 hàng Env:** lọc env nền như M1, rồi áp `processEnv(accountEnv(...))`, rồi thêm `TERM`/`COLORTERM`. Unit test liệt kê biến bị bỏ.
- **P3 · §2 hàng Luồng dữ liệu:** thay bằng tham số ở mục 3 (16 ms/32 KiB, 128 Ki/32 Ki, UTF-16, ACK gộp, reset khi reload hoặc dispose).
- **P4 · §2 hàng Ẩn/hiện và Cài đặt mới:** replay bằng `@xterm/headless` + serialize. Đổi `scrollbackBytes` thành `scrollback` (dòng, mặc định theo `terminal.integrated.scrollback`, kẹp ≤ 50.000). Ghi ngoại lệ PLAN v1 §10 cho xterm, 5 addon, headless, serialize.
- **P5 · §3.3 Phím:** thêm "trả focus cho xterm khi window của webview nhận focus hoặc panel active". Copy/paste theo luồng VS Code đã nêu.
- **P6 · §3.5 Vòng đời:** Codex 0.179 tự khởi động daemon app-server tách khỏi cây tiến trình. Đề xuất mặc định launch `codex --no-daemon` trong tab panel (và trong fallback native) cho account cô lập, có setting cho phép dùng daemon. Kiểm tra mồ côi tìm theo cwd và `CODEX_HOME` của tab. Ghi vào PLAN.md §3.2 rằng terminal native v1 cũng có hiện tượng này với CLI thật.
- **P7 · §3.6 CSP:** ghi đúng chuỗi `default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'` (+ `font-src ${cspSource}` nếu cần), kèm lý do `DomRenderer.ts:137,157` và `DomRendererRowFactory.ts:497`.
- **P8 · §4 hàng T1:** thêm tiêu chí C1–C5 và C9 ở mục 3, test env (P2), test M1 bằng fixture 200 (m3), harness `--ozone-platform=x11` (m2). T2 nhận C6–C8.
- **P9 · §6 Rủi ro:** thêm "CLI tự sinh daemon/tiến trình tách phiên" và "harness Linux Wayland mở cửa sổ ngoài Xvfb".
- **P10 · `docs/spikes-terminal.md`:** sửa dòng 151 (không giữ file) và dòng 153 (ghi nhận daemon còn sót).

## 7. An toàn: credential và tiến trình

- `~/.claude/.credentials.json` (695 B, mtime 21:52:53) và `~/.codex/auth.json` (4.156 B, mtime 2026-12-19 22:26:41) không đổi trong suốt review. Cả hai mtime đều trước khi T0 bắt đầu (`e76d8b0` 22:04), nên khớp khẳng định của spike về credential. `~/.claude.json` đổi lúc 22:22 do phiên `claude` của người dùng.
- Tiến trình: còn 2 daemon Codex của T0 (B1). Không còn tiến trình VS Code, Xvfb hay prototype nào của T0 hoặc của reviewer.
- **Tác động của chính reviewer, ghi để minh bạch:**
  - Ba lần chạy stable đầu tiên, trước khi thêm `--ozone-platform=x11`, đã mở cửa sổ VS Code (HOME và profile tạm) trên desktop Wayland thật khoảng 10 s mỗi lần rồi tự thoát.
  - Một lần chạy `codex --help` với home mặc định để đọc cờ `--no-daemon` đã tạo thư mục shim tạm `~/.codex/tmp/arg0-linux/codex-arg0…`. Đây là thư mục tạm của Codex, không phải credential.
  - Không chạy `claude`, không gọi API, không đăng nhập hay đăng xuất. `/tmp/t0rev` đã xoá.
