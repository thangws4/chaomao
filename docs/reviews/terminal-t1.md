# Review T1 · Core PTY + panel

Ngày 2026-12-20 · Reviewer: Claude Opus 5.5 · Đối tượng: `git diff 8dfea43..e06d19f`, gồm `31f1f10` (sửa review T0) và `e06d19f` (Phase T1), kèm `docs/bench-terminal-t1.md`. Đối chiếu PLAN-terminal-ui §2, §3.5, §3.6, checklist PLAN §8 và tiêu chí C1–C9 của [review T0](terminal-t0.md#3-hiệu-năng-đánh-giá-và-tiêu-chí-cho-t1).

## Kết luận

**Đạt, có thể sang T2.** Mọi mục của review T0 đã được sửa và kiểm lại bằng phép thử của reviewer. Các lệnh kiểm tra đều xanh trên 1.95.0 và 1.151.1. Codex 0.179.0 thật chạy được trong panel ở cả hai bản, env sạch, không sinh daemon, thoát VS Code không để lại tiến trình nào. Trên stable còn kiểm thêm: resize khớp TTY, Ctrl+Shift+P rồi Esc trả lại focus, reload webview vẫn replay đúng nội dung. Không có blocker.

Có một **major** cần xử lý ở T2: C6 vượt 20 MiB/tab trên **cả hai** bản. Số 15 giây của stable trong bench không tái lập được. Ba minor:

- `killPty` bỏ sót tiến trình daemon kiểu double fork (N2).
- `killPty` dùng SIGKILL ngay, không có thời gian ân hạn cho CLI và làm mất lịch sử shell (N3).
- C5 đỉnh renderer trên stable 10.000 dòng và C2 khi chạy nhiều lượt nối tiếp đều sát hoặc vượt ngưỡng (N4).

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 1 (cổng T2) |
| minor | 3 |
| nit | 2 |

## 1. Xác minh sửa lỗi T0

| # T0 | Trạng thái | Bằng chứng của reviewer |
|---|---|---|
| B1 daemon Codex | **Đã sửa ở code.** 2 daemon cũ vẫn chờ chủ máy quyết định | `CodexAdapter.launchArgs` thêm `--no-daemon` cho tài khoản cô lập (`src/providers/codex/adapter.ts:32-34`). Native v1 cũng nhận cờ này (`test/unit/accountCommands.test.ts:70`). Smoke Codex 0.179.0 thật trong panel trên cả 1.151.1 và 1.95.0: argv là `codex --no-daemon`, không sinh tiến trình `app-server` mới. Sau khi thoát VS Code, quét `/proc` theo cwd, HOME/CODEX_HOME tạm và `AGENT_ACCOUNTS_PTY` không còn tiến trình nào. `processTree.sharedServer` loại trừ managed-daemon dùng chung. PID 445863 và 445954 của T0 vẫn sống, đúng như PLAN ghi để chủ máy tự quyết. |
| M1 env rò | **Đã sửa** | Đọc `/proc/<shell>/environ` của bash trong panel (chỉ lấy tên biến): 23 biến, **0** biến `VSCODE_*`, `ELECTRON_*`, `CHROME_DESKTOP`, `GDK_BACKEND`, `CLAUDE_CONFIG_DIR`, `OPENAI_API_KEY` trên cả 1.151.1 và 1.95.0. `TERM=xterm-256color`, còn `CODEX_HOME` trỏ đúng home tài khoản tạm. Unit test `terminalPanel.test.ts:65-79` liệt kê đủ các biến bị bỏ. |
| M2 độ trễ khi `yes` | **Đã sửa** | Watermark 128 Ki/32 Ki đơn vị UTF-16, batch 16 ms/32 Ki, ACK gộp 8 Ki. Đo lại C2: p95 28,1–46,8 ms, max 61,7–100,9 ms (T0: 245,9/262,7). Backlog đỉnh ≤ 150.627 < 163.840. |
| M3 replay mất mode | **Đã sửa** | Host giữ `@xterm/headless` + SerializeAddon, tự bù `?25l` và `?1006h` (`replay.ts:23-30,94-96`). Unit test giữ alt screen, 2004, 1h, 1002, 1006 và màu 24-bit qua biên batch. C8 (bench) giữ mode và bracketed paste nhiều dòng. Smoke "Developer: Reload Webviews" giữ nguyên nội dung shell. Giới hạn còn lại xem mục T2. |
| M4 focus sau Quick Input | **Đã sửa** | Thêm `window` focus → `term.focus()` và `focus` khi panel active (`webview/terminal.ts:61-67`, `panel.ts:29-31`). Integration: Ctrl+P → Esc → `a` ba lần, PTY nhận đúng một ký tự mỗi lần, đạt trên cả hai bản. Smoke stable: Ctrl+Shift+P → Esc → `document.activeElement` là textarea xterm và `document.hasFocus()`. |
| m1 thứ tự nạp node-pty | Đã sửa | `ptyHost.ts:53` chỉ thử `node_modules`, rồi `node_modules.asar`. Remote chỉ thử `node_modules`. Unit test bố cục 1.95.0, stable và trường hợp không có gì. |
| m2 Wayland | Đã sửa | `host.mjs:200` thêm `--ozone-platform=x11`. Bench kiểm cửa sổ bằng `xwininfo`. Không có cửa sổ nào lên desktop thật trong suốt review. |
| m3 fixture 200 | Đã sửa | `claude.test.ts:32-38` assert đúng hai cửa sổ. |
| m4 tệp `.claude.json` | Đã sửa tài liệu | `spikes-terminal.md:151` không còn ghi "giữ nguyên". Hai tệp vẫn để chủ máy xoá. |
| m5 rủi ro `limits` | Đã sửa | PLAN.md §3.1 thêm rủi ro schema. |
| n1 README fixture | Đã sửa | `test/fixtures/README.md:7`. |

## 2. Findings mới

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| N1 | major (cổng T2) | `docs/bench-terminal-t1.md:48-53`, `webview/screen.ts:22-27` | Reviewer chạy `LOADS=hidden`: C6 đo được **+22,6/+21,8 MiB/tab** trên 1.95.0 và **+33,0/+32,2 MiB/tab** trên 1.151.1 (mốc 3,5 s/15 s). Ngưỡng là 20. Bench của Astra ghi stable sau 15 s là −4,5. Kết quả đó không tái lập được, nên C6 **không đạt trên cả hai bản**, không riêng 1.95.0. T0 đo ≈15,7 MiB/tab với cùng 10.000 dòng. RSS lấy mẫu không ép GC nên không phân biệt được bộ nhớ thật sự bị giữ với rác chưa thu. | Trước T2: đo lại sau `HeapProfiler.collectGarbage` qua CDP để tách phần bị giữ khỏi rác. Thiết kế tab T2 nên chỉ giữ xterm cho tab đang hiện và vài tab gần nhất. Tab ẩn thì dispose và dựng lại từ snapshot headless phía host (C8 đo được 134–225 ms, còn dư so với 300 ms). Nếu không, hạ scrollback mặc định về 1.000 như VS Code và ghi rõ chi phí cho mỗi 10.000 dòng. |
| N2 | minor | `src/terminalPanel/processTree.ts:28-40` | Marker `AGENT_ACCOUNTS_PTY` chỉ được tìm ở **session leader** (`sid === id`). Daemon double fork (`setsid sh -c 'cmd & exit'`) để lại tiến trình con có `sid` là leader đã chết và PPID là subreaper, nên bị bỏ sót. Reviewer chạy `killPty` thật với node-pty của VS Code 1.95.0: `nohup` (cùng sid), `setsid -f` (leader) và subshell `( … & )` đều bị kill, còn `sleep 303` từ double fork **vẫn sống** dù environ vẫn chứa marker. PLAN §3.5 yêu cầu "không tiến trình mồ côi". | Trên Linux, đọc environ của mọi tiến trình cùng uid chưa nằm trong cây (ít nhất là các tiến trình có sid không còn leader sống hoặc PPID không thuộc cây). Giữ ngoại lệ `sharedServer`. Thêm case double fork vào integration (`host.mjs` đã có `detached-pid`). |
| N3 | minor | `src/terminalPanel/processTree.ts:57-62` | Mọi tiến trình con và shell bị `SIGKILL` ngay, không có thời gian ân hạn. Kiểm bằng bash `-i` có `HISTFILE` tạm: qua `killPty` thì lịch sử **không được lưu**, còn gửi `SIGHUP` (hành vi của terminal VS Code) thì có lưu. CLI (Claude, Codex) cũng không có cơ hội ghi nốt transcript hoặc state rồi thoát sạch. | Gửi `SIGHUP` cho shell (`pty.kill()` mặc định) và `SIGTERM` cho các tiến trình con. Chờ tối đa 1–2 s (Session đã có timeout 2 s), quét lại, rồi mới `SIGKILL` phần còn sót. Lúc deactivate có thể dùng thời gian ân hạn ngắn hơn. |
| N4 | minor | `docs/bench-terminal-t1.md:42` | C5 đỉnh renderer trên 1.151.1 với 10.000 dòng là **+259,7 MiB** ở lượt của reviewer, vượt ngưỡng 250. Lượt 287,5 của Astra cũng vượt. Như vậy 2 trong 4 lượt đã biết vượt, chỉ trung vị là đạt. Chạy `LOADS=yes,yes,yes` trong cùng một renderer (xterm tạo lại mỗi lượt, giống đổi tab ở T2): trên 1.95.0 C2 mất 19,0 → 20,7 → 20,7 s, vượt mức 20,2 s (T0 +15%) ở lượt 2–3. Không tái hiện 23 s, nhưng có xu hướng chậm dần khoảng 9%. Stable 17,1–18,0 s vẫn đạt. Renderer 15 s sau lượt 3 trên stable là +127 MiB so với nền của chính lượt đó. Nền giảm dần qua các lượt (581 → 439 → 411), nên đây là rác chưa thu chứ không phải rò. | Bench T2 báo cả max lẫn trung vị, thêm kịch bản phiên dài: ≥ 3 lần flood và tạo/hủy tab trong một renderer. Ép GC trước khi lấy nền RSS. Ghi rõ C5 stable 10.000 dòng là "đạt sát ngưỡng". |
| N5 | nit | `webview/screen.ts:31-40` | Khi không có WebGL2 (stable trong Xvfb X11, cả khi có lẫn không có `--disable-gpu`), `WebGL2RenderingContext` vẫn tồn tại nên vẫn gọi `new WebglAddon()`. Addon ném lỗi sau khi đã chèn `canvas.xterm-link-layer` 300 × 150 vào `.xterm-screen`, và `dispose()` không gỡ canvas đó. DOM thực tế là `DIV.xterm-rows … CANVAS.xterm-link-layer[300x150 block]`. Hiển thị vẫn đúng, nhưng mỗi tab mang theo một canvas thừa. | Thử `document.createElement('canvas').getContext('webgl2')` trước khi tạo addon, hoặc gỡ `.xterm-link-layer` trong `catch`. |
| N6 | nit | `src/terminalPanel/sessionManager.ts:121-123` | Lệnh gõ vào shell là `'codex' '--no-daemon'; printf '\033]633;D\007'`. Phần `printf` hiện trên màn hình, nằm trong scrollback và vào lịch sử shell (khi N3 được sửa). Bấm ↑ sẽ ra cả chuỗi này. | Thêm khoảng trắng đầu lệnh (Ubuntu mặc định `HISTCONTROL=ignoreboth`), hoặc ở T2 phát hiện CLI kết thúc qua cây tiến trình hay shell integration. |

Các điểm đã kiểm và **không** có lỗi:

- **Nạp node-pty.** `createRequire` dưới `appRoot`, kiểm đủ 7 hàm và PID. Handle sai API bị kill trước khi fallback. Chỉ cảnh báo một lần và không lộ chi tiết lỗi.
- **Shell và quote.** Dùng `-l -i` cho posix/fish và tái dùng `quoteArgv` của v1. Shell `unknown` fallback sang native.
- **Env.** Mỗi lần spawn dựng lại từ `process.env`. Đổi tài khoản không trộn env: integration chuyển từ cô lập sang System default, CLI giả kiểm `CODEX_HOME` rỗng.
- **Flow.** ACK tab cũ bị loại theo `tab`. Sau restore, đếm `sent` về 0. Dữ liệu gửi khi chưa có tab không làm treo backlog, vì `attach` cũng reset.
- **CSP.** Chuỗi đúng P7: `default-src 'none'; style-src … 'unsafe-inline'; script-src 'nonce-…'`. Không có `font-src` thừa. Integration và smoke ghi nhận 0 vi phạm, 0 lỗi console.
- **Validate message.** `cols` nằm trong 2–512, `rows` trong 1–256, input ≤ 65.536 và phải đúng tab hiện tại.
- **Serializer.** Chỉ lưu sha256 của id tài khoản qua `setState`, không lưu output, lệnh hay đường dẫn.
- **Setting `terminal.location`.** Giá trị `native` bỏ qua panel (integration).
- **Sidebar ▶.** Mở panel (integration `play`), và số terminal trên sidebar có tính cả phiên panel.
- **Đóng panel.** Có hỏi xác nhận. Huỷ thì dựng lại panel và replay. Deactivate kill PTY: smoke thoát VS Code khi Codex đang chạy không để lại tiến trình và không treo vì modal.

## 3. Kết quả lệnh

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Xanh. Vitest 13 file, 124 pass, 1 skip (skip theo nền tảng). `dist/extension.cjs` 246,7 kB, `dist/webview/terminal.js` 397,4 kB. |
| `xvfb-run -a pnpm test:integration` | `PASS 1.95.0` và `PASS 1.151.1` (activate · add · CLI recovery · openTerminal · reuse · Shift · panel · Ctrl+P/Esc · echo · stty · cleanup · env · remove · simulated login · quota), mất 66 s. |
| Bench `REPEAT=1`, mỗi bản: thường (1.000 và 10.000 dòng), `LOADS=hidden`, `LOADS=yes,yes,yes` 10.000 dòng | Xem bảng dưới. Log stable có lỗi `agentHost … Could not list installed MCP servers` của chính VS Code 1.151.1, không liên quan extension. |

**C1–C5** (một lượt, DOM 98 × 49; độ trễ tính bằng ms, dạng p95 / max):

| Bản | Dòng | C1 rảnh | C2 s | C2 echo | C2 backlog | C3 MiB/s | C3 p95 | C5 đỉnh host / renderer | C5 sau 15 s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1.95.0 | 1.000 | 2,8 / 6,8 | 14,8 | 32,3 / 74,9 | 146.071 | 16,6 | 12,4 | +5,4 / +48,0 | +2,4 / −28,3 |
| 1.95.0 | 10.000 | 2,8 / 6,3 | 18,6 | 40,8 / 70,3 | 145.375 | 14,5 | 22,1 | +6,4 / +89,4 | +3,5 / −50,3 |
| 1.151.1 | 1.000 | 2,2 / 4,6 | 13,6 | 28,1 / 69,2 | 148.197 | 16,8 | 37,2 | +0,0 / +235,2 | −51,9 / −26,4 |
| 1.151.1 | 10.000 | 2,0 / 9,6 | 18,3 | 38,5 / 83,4 | 144.438 | 17,3 | 31,7 | +7,1 / **+259,7** | −50,9 / −78,6 |

C4: 4/4 cặp ảnh khớp với bản không flow control, không có U+FFFD, ACK đủ 8.672.442 đơn vị. C9: integration (Ctrl+P) đạt ở cả hai bản, smoke Ctrl+Shift+P đạt trên stable.

**C6–C8** (`LOADS=hidden`, 5 PTY, 10.000 dòng):

| Bản | C6 MiB/tab 3,5 s / 15 s | C7 Δ host đỉnh | C8 replay |
|---|---:|---:|---:|
| 1.95.0 | **+22,6 / +21,8** | +91,5 MiB | 174,6 ms |
| 1.151.1 | **+33,0 / +32,2** | +54,8 MiB | 134,3 ms |

C7 nằm dưới ngân sách ≈129 MiB, gồm 5 × (watermark + ≈12 MiB replay) + 64.

**Phiên dài** (`LOADS=yes,yes,yes`, 10.000 dòng, cùng renderer):

| Bản | Thời gian lượt 1/2/3 (s) | p95 (ms) | max (ms) | Renderer 15 s sau (MiB, so với nền của lượt) |
|---|---|---|---|---|
| 1.95.0 | 19,0 / 20,7 / 20,7 | 42,2 / 46,8 / 46,6 | 61,7 / 100,9 / 68,9 | +25,8 / +1,5 / +44,0 |
| 1.151.1 | 17,1 / 18,0 / 17,8 | 36,8 / 42,2 / 41,9 | 64,4 / 81,0 / 68,2 | −145,4 / −11,8 / +127,2 |

**Đánh giá C1–C9.**

- C1–C4 đạt.
- C5 đạt theo trung vị nhưng sát ngưỡng đỉnh trên stable 10.000 dòng (N4).
- C6 không đạt trên cả hai bản (N1).
- C7 và C8 đạt.
- C9 đạt.

## 4. Smoke TUI thật

Harness riêng trong `/tmp` (đã xoá): seed một tài khoản Codex cô lập vào bản sao extension, HOME tạm. `CODEX_HOME` = home tài khoản, chứa bản sao `~/.codex/auth.json` (chỉ đọc, mode 600). Trước khi chạy đã kiểm hạn access token, chỉ in số giờ còn lại. Profile mặc định là `/bin/bash -l -i`. Dùng `xvfb-run` với `--ozone-platform=x11`. Không gửi prompt.

| Bước | 1.151.1 | 1.95.0 |
|---|---|---|
| Mở từ lệnh `agentAccounts.openTerminal` | TUI Codex 0.179.0 hiện đầy đủ ([ảnh 61 × 38](terminal-t1/codex-1.151.1-61x38.png)) | Hiện đầy đủ ([ảnh](terminal-t1/codex-1.95.0.png)) |
| Resize (đổi viewport qua CDP) | xterm 38 → 49 dòng, `stty -F <tty> size` từ `38 61` thành `49 78`, sau đó trở về `38 61` ([ảnh 78 × 49](terminal-t1/codex-1.151.1-78x49.png)) | TTY `37 52` khớp panel |
| Ctrl+Shift+P → Esc | Focus về textarea xterm | Không đo (integration Ctrl+P đạt) |
| Ctrl+C hai lần | Codex thoát, shell còn sống, `echo` chạy được | — |
| Developer: Reload Webviews | Replay còn dòng đánh dấu | — |
| Chạy lại `codex --no-daemon` rồi thoát VS Code | 0 tiến trình còn lại | 0 tiến trình còn lại |
| Env shell, daemon | 0 biến rò, không có `app-server` mới | 0 biến rò, không có `app-server` mới |

Ảnh không có email hay định danh. Chỉ có phiên bản CLI, tên model và thư mục `~`. `~/.codex/auth.json` thật giữ nguyên kích thước và mtime (4.156 B, 2026-12-19 22:26:41). Bản sao tạm cũng không đổi mtime, tức không có lần refresh token nào. Harness 1.95.0 không bắt được execution context của iframe để chạy hết các bước, nên chỉ ghi được ảnh, env và kết quả dọn tiến trình. Đây là giới hạn của harness, không phải lỗi sản phẩm.

## 5. Danh sách cho T2

1. **Protocol** (`src/terminalPanel/protocol.ts`):
   - `valid(message, active?)` chỉ nhận đúng một tab. Với nhiều tab, ACK của tab ẩn sẽ bị loại, backlog không giảm và PTY bị pause vĩnh viễn. Cần đổi thành tập id tab đang mở.
   - `HostMessage.ended` và `ClientMessage.restart` chưa có `tab`.
   - Cần thêm `tabs` (id, provider, label, trạng thái, mã thoát, cwd rút gọn, thời điểm bắt đầu), `select`, `close`, `new`, `header` (usage), `footer`.
2. **Định danh tab.** `Session.tab` đang được tạo mới mỗi lần `attach` và đóng vai trò epoch. T2 cần tách id tab ổn định khỏi `epoch`. ACK và input kiểm cả hai.
3. **SessionManager.**
   - `session?`, `last`, `ready` → `Map<tabId, Session>` + `active`.
   - `owns()` → đếm số tab cho sidebar.
   - `reuseExisting` → focus tab của tài khoản.
   - `launch` không thay phiên nữa mà mở tab mới.
   - `closed()` hỏi theo số tab đang chạy.
   - `close(id)` đóng mọi tab của tài khoản.
   - Header cần `UsageService`: hiện chỉ có callback `refresh`.
4. **Webview** (`webview/terminal.ts`):
   - Bỏ `active` đơn và `root.replaceChildren()`, chuyển sang container cho từng tab. Chỉ tab đang hiện được gửi `resize`. Khi đổi tab thì fit, resize, rồi focus.
   - Tab ẩn vẫn ACK.
   - Áp N1 (dispose tab ẩn, replay từ host).
   - Custom key handler phải xử lý Ctrl+PageUp/PageDown.
5. **Footer và trạng thái CLI.** Hiện chỉ phát hiện CLI kết thúc qua OSC 633;D. Cần thêm trạng thái "đang chạy" và phiên bản CLI (từ `detectCli`).
6. **Serializer.** Lưu mảng tham chiếu băm và chỉ số tab active. Khôi phục mọi tab ở trạng thái "đã kết thúc".
7. **Vòng đời.**
   - Sửa N2 và N3.
   - Thêm `Session.interrupt()` cho nút ■ (SIGINT rồi kill sau timeout).
   - Đóng nhiều tab song song.
   - Xoá account phải đóng hết tab trước.
8. **Replay.** SerializeAddon 0.13 không phát lại DECSTBM, DECSCUSR (kiểu con trỏ), `?12`, `?1005`/`?1015`. Soft reset `CSI ! p` không reset `cursorHidden` đang theo dõi. Nếu C8 thử với TUI thật thì theo dõi thêm các mode này như đã làm với `?25`/`?1006`.
9. **Bench.**
   - Thay `benchHidden.ts` (5 xterm giả lập) bằng tab thật.
   - Ép GC trước khi lấy RSS.
   - Thêm kịch bản phiên dài (N4).
   - Báo cả max lẫn trung vị.
10. **Panel HTML.** Thêm vùng header và footer. Nếu dùng codicon thì thêm `font-src ${cspSource}`, ngoài ra không nới CSP.

## 6. An toàn

- Không login/logout, không gửi prompt. Không đặt `CLAUDE_CONFIG_DIR`, không chạy `claude`. Không cài extension vào profile thật. Mọi lần chạy VS Code đều dùng HOME và user-data tạm, Xvfb và `--ozone-platform=x11`.
- Credential thật không đổi. Không tạo daemon Codex nào. Hai daemon T0 (445863, 445954) không bị đụng tới.
- Đã xoá mọi thư mục tạm của reviewer (`/tmp/t1rev*`). Không còn tiến trình có cwd hoặc HOME tạm, hay có `AGENT_ACCOUNTS_PTY`.
- Ghi chú cho chủ máy: `/tmp/agent-host-QPcKec` và `/tmp/agent-host-vOuUY0` (15 MB và 45 MB, tạo lúc 22:46–22:47, trước review) là HOME tạm còn sót từ lượt chạy harness của Astra. Reviewer không xoá.
