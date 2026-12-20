# Kế hoạch v2: Terminal panel giống Claude Code extension

> **Đã thay thế (2026-12-21)** bởi `docs/PLAN-chat.md`: chủ dự án muốn khung chat, terminal panel bị gỡ ở Phase C1. Giữ file này làm lịch sử.

> Người thực hiện: **GPT-6.3 Astra** · Review: **Claude Opus 5.5** · Quy trình giống `docs/PLAN.md` §7–§8 (mỗi phase: check xanh → commit → review → sửa).
> Nền tảng: MVP v1 đã xong (sidebar tài khoản + usage + terminal native). File này **bổ sung** `docs/PLAN.md`; mọi quy tắc ở PLAN §2 (token, env, quote), §8 (checklist), §10 (quy ước) vẫn áp dụng.
> Chủ dự án đã chốt: **vẫn là terminal chạy TUI thật của CLI** (`claude`, `codex`, `agy`), KHÔNG phải chat UI. Giao diện: **panel webview bên phải** kiểu Claude Code extension, **tab nằm trong panel**.

## 1. Mục tiêu

```text
┌ Sidebar trái (v1, giữ) ┬──── Editor ────┬──────────── Panel "Agent Terminal" (ViewColumn.Beside) ────────────┐
│ Claude                 │                │ [● Claude·Công việc ×] [○ Codex·Dự án ×] [+]                      │ ← tab trong panel
│  Công việc ▶ ⟳ ⋯       │                │ ┌──────────────────────────────────────────────────────────────┐  │
│  5 giờ ███░ 72%        │                │ │ ✺ Công việc  Max   5g ███░ 72% · 2g13p   Tuần ████ 86% · 5n │  │ ← header tài khoản
│ Codex                  │                │ │                         [⇄ Đổi tài khoản] [↻] [⧉] [■]      │  │
│  Dự án ▶ ⟳ ⋯           │                │ └──────────────────────────────────────────────────────────────┘  │
│ Antigravity            │                │  ╭─ Claude Code ──────────────────────────╮                       │
│  System default        │                │  │ > sửa bug login                        │   ← xterm.js chạy     │
│                        │                │  ╰────────────────────────────────────────╯     TUI thật của CLI  │
│                        │                │ ~/Projects/app · đang chạy · claude 2.1.337        [Mở terminal VS Code] │ ← footer
└────────────────────────┴────────────────┴───────────────────────────────────────────────────────────────────┘
```

- Mở từ sidebar (▶), lệnh, hoặc phím tắt → panel duy nhất bên phải; mỗi phiên là **một tab trong panel**.
- Header cho tab đang chọn: tài khoản, plan, các cửa sổ usage + đếm ngược reset (dùng UsageService v1), đổi tài khoản (mở tab mới với tài khoản khác — tiến trình CLI không đổi account giữa chừng được), khởi động lại, mở bằng terminal native, dừng.
- Terminal là **PTY thật** + **xterm.js**: màu, chuột, phím tắt của TUI CLI hoạt động như terminal thường.

## 2. Quyết định kiến trúc (đã chốt)

| Vấn đề | Chọn | Lý do / loại bỏ |
|---|---|---|
| Hiển thị | `WebviewPanel` singleton ở `ViewColumn.Beside`, icon riêng, title "Agent Terminal"; tab do webview tự vẽ | Giống Claude Code extension; tab trong panel theo yêu cầu. |
| Terminal emulator | `@xterm/xterm` 5.x + addon `fit`, `web-links`, `unicode11`, `search`, `webgl` (fallback DOM renderer khi WebGL lỗi) | Chuẩn de-facto, chính VS Code dùng. |
| PTY | Nạp động bằng createRequire dưới vscode.env.appRoot, thử node_modules/node-pty rồi node_modules.asar/node-pty (Remote chỉ <server>/node_modules/node-pty). Kiểm spawn và trên lần spawn đầu kiểm onData/onExit/write/resize/pause/resume/kill, dọn handle lỗi | Electron đọc JS trong ASAR và nạp pty.node từ .asar.unpacked. Không bundle native |
| Khi không nạp được PTY | **Fallback tự động** về terminal native v1 (`TerminalManager`) + thông báo một lần có lý do | Không bao giờ để người dùng không mở được terminal. Không đóng gói node-pty riêng. |
| Tiến trình trong PTY | Shell mặc định của người dùng (theo `terminal.integrated.defaultProfile.<os>` nếu đọc được, nếu không `$SHELL`/`ComSpec`) ở chế độ login/interactive, rồi gõ lệnh launch đã quote (tái dùng quote v1) | Giữ PATH/nvm/rc như terminal thường; CLI thoát vẫn còn shell. |
| Env | Lọc process.env bỏ ELECTRON_RUN_AS_NODE, ELECTRON_NO_ATTACH_CONSOLE, VSCODE_*, CHROME_DESKTOP, GDK_BACKEND. Áp processEnv với adapter.env(account, "shell"), rồi TERM=xterm-256color và COLORTERM=truecolor | null xoá biến, System default gỡ cả hai home |
| Ẩn/hiện panel | retainContextWhenHidden: true. Ring buffer theo dòng bằng @xterm/headless + @xterm/addon-serialize phía host, cùng scrollback với UI | Replay cả mode khi reload. Ngoại lệ PLAN v1 §10 cho hai gói này, xterm và 5 addon ở trên |
| Khởi động lại VS Code | `WebviewPanelSerializer` khôi phục panel + danh sách tab ở trạng thái "đã kết thúc" kèm nút **Khởi động lại** (PTY không sống qua restart) | Trung thực, không giả lập phiên đã chết. |
| Luồng dữ liệu | Batch 16 ms hoặc 32 Ki đơn vị UTF-16. Tính cả phần chờ gửi, pause trên 128 Ki, resume dưới 32 Ki. ACK sau callback write, gộp mỗi 8 Ki hoặc mỗi frame | Ẩn vẫn ACK, reset backlog và resume khi reload/dispose, bỏ ACK cũ |
| Cài đặt mới | agentAccounts.terminal.location (panel mặc định hoặc native), terminal.scrollback (dòng, theo terminal.integrated.scrollback, tối đa 50.000), terminal.renderer (auto, webgl, dom) | auto thử WebGL sau open, về DOM nếu thiếu WebGL2, khởi tạo lỗi hoặc mất context |

## 3. Đặc tả

### 3.1 Tab strip
- Mỗi tab: icon provider, `Provider · label`, chấm trạng thái (đang chạy / đã thoát với mã / lỗi), nút ×; tooltip: cwd, thời gian bắt đầu.
- `+`: QuickPick tài khoản (provider đã cài CLI) → tab mới; middle-click đóng; `Ctrl+PageUp/PageDown` đổi tab khi focus trong panel; đóng tab đang chạy → hỏi xác nhận (setting tắt được) rồi kill cây tiến trình.
- Click ▶ ở sidebar: tài khoản đã có tab → focus tab đó (`reuseExisting` v1); Shift/“Mở terminal mới” → tab mới.

### 3.2 Header tài khoản (tab đang chọn)
- Icon, label, email mờ, badge plan; mỗi `UsageWindow` một mini bar + `%` + đếm ngược (dùng lại format v1, ngưỡng màu 80/100%); trạng thái không `ok` hiện chữ (Token hết hạn — chạy CLI để làm mới…).
- Nút: ⇄ Đổi tài khoản (QuickPick → tab mới cùng cwd), ↻ Khởi động lại phiên, ⧉ Mở bằng terminal native (cùng account/cwd), ■ Dừng (SIGINT rồi kill sau timeout). Thu gọn header được (nhớ trạng thái).
- Usage refresh khi tab được focus nếu dữ liệu cũ (tôn trọng backoff v1).

### 3.3 Vùng terminal
- Theme lấy từ biến `--vscode-terminal-*` (background, foreground, cursor, selection, 16 màu ANSI) và cập nhật khi đổi theme; font/size/lineHeight/cursorStyle từ `terminal.integrated.*` (host gửi, cập nhật khi config đổi).
- Copy/paste: `Ctrl+Shift+C/V` (Linux/Windows), `Cmd+C/V` (macOS), chuột phải menu Copy/Paste/Select All/Clear; paste nhiều dòng dùng bracketed paste của xterm.
- Link: URL → `openExternal` (qua host); `path:line[:col]` tương đối với cwd hoặc tuyệt đối trong workspace → mở file tại dòng trong editor bên trái.
- Tìm kiếm `Ctrl/Cmd+F` (addon search). Kéo thả file từ Explorer → chèn path đã quote.
- Giữ sự kiện nổi lên VS Code, trả focus cho xterm khi window nhận focus, panel active hoặc đổi tab. Kiểm tra Ctrl+C, phím tuỳ chỉnh, clipboard qua VS Code và Ctrl+Shift+V chỉ dán một lần với bracketed paste.
- Phím: xterm nhận mọi phím trừ danh sách chuyển cho VS Code (`Ctrl/Cmd+P`, `Ctrl/Cmd+Shift+P`, `Ctrl/Cmd+B`, `Ctrl/Cmd+\``, phím tắt mở/đóng panel của extension) qua `attachCustomKeyEventHandler`; danh sách cấu hình được.
- Lệnh "Gửi vùng chọn sang Agent Terminal" (`Alt+K`): chèn `@<path>#L<a>-<b>` (Claude) hoặc path + dòng (provider khác) vào tab đang chọn, không tự Enter.
- Accessibility: `screenReaderMode` theo `editor.accessibilitySupport`; tab strip/header điều hướng bằng bàn phím, `aria-label`.

### 3.4 Footer
cwd (rút gọn), trạng thái tiến trình, phiên bản CLI, nút "Mở terminal VS Code".

### 3.5 Vòng đời & tài nguyên
- Codex 0.179 tự tạo daemon tách phiên. Mặc định thêm `--no-daemon` khi launch tài khoản cô lập, kể cả fallback native. Cho phép bật lại qua `agentAccounts.codex.useDaemon`. Kiểm ps theo cây PID, cwd và CODEX_HOME/CLAUDE_CONFIG_DIR kể cả managed-daemon. Không dừng daemon dùng chung của người dùng.
- Đóng panel → hỏi nếu còn tab đang chạy; đồng ý → kill toàn bộ. Deactivate → kill cây tiến trình mọi PTY. Không tiến trình mồ côi (kiểm `ps` như v1).
- Xoá account (v1 §6.6) → đóng các tab của account trước.
- Sau khi tiến trình CLI kết thúc trong tab → refresh usage account đó (debounce, tôn trọng backoff).

### 3.6 Bảo mật (bổ sung checklist PLAN §8)
- CSP: `default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'`. DomRenderer.ts:137,157 và DomRendererRowFactory.ts:497 tạo style động và thuộc tính màu 24-bit. Chỉ thêm font-src từ cspSource nếu dùng codicon. `localResourceRoots` chỉ `dist/webview` + `media`.
- Webview không nhận env/token/path ngoài cwd hiển thị; message input từ webview chỉ được ghi vào PTY của tab tồn tại; validate kích thước resize (cols/rows trong giới hạn hợp lý).
- Link mở qua host; file link chỉ trong workspace hoặc cwd của tab.

## 4. Các phase

| Phase | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| T0. Spike | (1) Nạp node-pty của VS Code từ `appRoot` trên 1.95.0 và stable (Linux, xvfb + test-electron), ghi đường dẫn thật, API (`spawn`, `onData`, `resize`, `pause/resume`, `kill`), hành vi Remote (ghi lý thuyết nếu không thử được); (2) xterm.js 5 trong webview với CSP nonce — cần `unsafe-inline` cho style không, WebGL có chạy dưới xvfb không; (3) phím chuyển cho VS Code từ webview; (4) đo throughput (`yes \| head -c 50M`, `cat` file lớn) với batching + flow control; (5) bộ nhớ `retainContextWhenHidden`; (6) chạy `claude`/`codex` TUI thật trong PTY prototype (không gửi prompt, chỉ mở rồi thoát) xem render/resize đúng. Kèm: chạy test parser Claude v1 với `test/fixtures/claude-usage-200.json` (fixture thật mới, đóng cổng M1), ghi lệch nếu có | `docs/spikes-terminal.md` với bảng Verified/Unverified/Contradicts, đề xuất sửa plan |
| T1. Core PTY + panel | `src/terminalPanel/{ptyHost.ts (nạp node-pty + fallback), session.ts, sessionManager.ts, panel.ts, serializer.ts, protocol.ts}`; webview xterm 1 tab; batching + flow control + ring buffer | Unit test batching/flow control/ring buffer/nạp node-pty fallback; integration: mở panel bên phải, gõ `echo` nhận output, resize, kill không mồ côi. Kiểm env, fixture Claude 200, X11 bắt buộc, [C1–C5 và C9](reviews/terminal-t0.md#3-hiệu-năng-đánh-giá-và-tiêu-chí-cho-t1) trên cả hai phiên bản, DOM 98 × 49, 1.000 và 10.000 dòng, trung vị 3 lần |
| T2. Tabs + header + footer | §3.1, §3.2, §3.4, khôi phục sau reload/restart, đổi tài khoản, fallback native, setting `terminal.location`, sidebar ▶ mở tab | Integration: nhiều tab, đổi tab, đóng tab kill tiến trình, reload webview giữ màn hình, mode và bracketed paste, C6–C8 theo review T0 |
| T3. Hoàn thiện terminal | §3.3 đầy đủ (theme/font sync, copy/paste, link URL + file:line, search, kéo thả, phím chuyển, Alt+K, a11y), §3.5 | Ảnh 3 theme (Dark+, Light+, High Contrast) với CLI giả lập in màu/khung kiểu TUI trong `docs/reviews/terminal-t3/`; 0 lỗi CSP |
| T4. Đóng gói | README/CHANGELOG, VSIX (ghi dung lượng), integration 1.95.0 + stable, cài VSIX vào VS Code sạch, README ghi cách fallback | `pnpm package` không cảnh báo |

## 5. Ngoài phạm vi
Chat UI có cấu trúc (bỏ — chủ dự án không cần), chia đôi màn hình trong panel, lưu/khôi phục phiên CLI qua restart (resume), tự chuyển tài khoản khi chạm giới hạn.

## 6. Rủi ro
| Rủi ro | Giảm thiểu |
|---|---|
| node-pty nội bộ VS Code đổi vị trí/API | Dò nhiều vị trí, kiểm API khi nạp, fallback native + thông báo; test integration trên 1.95.0 và stable |
| Phím tắt VS Code bị xterm nuốt | Danh sách chuyển tiếp cấu hình được |
| Output lớn làm lag | Batching, flow control, WebGL renderer |
| CLI tự tạo daemon tách phiên | Cờ no-daemon và kiểm cwd/env |
| Wayland vượt Xvfb | Ép --ozone-platform=x11 và xác minh X11 |
| Bộ nhớ khi giữ nhiều tab | Ring buffer giới hạn, `scrollback` xterm theo setting |

## 7. Nhật ký thay đổi
- 2026-12-20: Thay thế `docs/PLAN-chat.md` (hiểu sai yêu cầu — chủ dự án muốn giao diện cho terminal, không phải chat). Fixture `claude-usage-200.json` thu được trong lúc chạy C0 bị huỷ được giữ để đóng cổng M1.
- 2026-12-20 · [T0](spikes-terminal.md) đóng M1. Hai đường dẫn §2 không đủ trên stable 1.151.1. Prototype thử thêm `node_modules.asar/node-pty` sau `node_modules.asar.unpacked/node-pty` và nạp thành công. Xterm 5.5.0 cần style inline ở cả thẻ và thuộc tính, script vẫn chỉ nonce. Spike dùng ngưỡng đọc lại 512 KiB dưới watermark 1 MiB. Chỉ cài dependency trong thư mục tạm. Smoke chạy trực tiếp CLI với home tường minh theo yêu cầu T0, tách khỏi phép thử Bash. Claude dừng ở chọn theme. Xem đề xuất cho T1–T3 cuối báo cáo, chưa thay đổi code sản phẩm.
- 2026-12-20 · [Review T0](reviews/terminal-t0.md) P1–P10. Chốt đường nạp PTY, lọc env, ngưỡng UTF-16, replay theo dòng, focus, daemon, CSP và tiêu chí đo T1/T2. Bổ sung kiểm thử fixture, ghi rủi ro limits và sửa kết luận smoke. Hai daemon và hai tệp Claude từ T0 để chủ máy quyết định vì có thể liên quan phiên đang dùng. Không chụp lại dữ liệu thật.
- 2026-12-20 · T1. Giữ một phiên, xác nhận trước khi thay tài khoản hoặc mở phiên mới. Lệnh đăng nhập vẫn dùng terminal native v1. VS Code báo đóng qua `onDidDispose` sau khi đã bỏ webview, nên giữ PTY trong lúc hỏi, dựng lại panel và replay nếu hủy. Khi VS Code khởi động lại chỉ khôi phục tham chiếu băm của tài khoản để hiện trạng thái kết thúc và nút khởi động lại. Không lưu output hoặc lệnh launch vào state.
- T1 tách thêm `flow.ts`, `replay.ts`, `processTree.ts` và `webview/screen.ts`. Gửi sớm echo nhỏ sau input, tính ACK bằng UTF-16, chuyển batch qua IPC bằng ArrayBuffer UTF-8. Để tránh phân tích hai lần hàng triệu dòng ngắn, host giữ tạm tối đa 1 Mi ký tự ASCII, chỉ loại đoạn đã bị cuộn ra khỏi cả màn hình và scrollback. Đưa phần còn lại vào headless trước control, resize hoặc serialize. Webview vẫn nhận toàn bộ luồng. Thêm bộ hẹn giờ ACK khi ẩn. Kết quả và cách đo ở [benchmark T1](bench-terminal-t1.md). C6–C8 được đo thử với nhiều phiên trong harness, vẫn cần xác minh lại với tab thật ở T2.
- 2026-12-20 · [Review T1](reviews/terminal-t1.md). N1 đo lại vẫn vượt C6 sau GC trên cả hai bản. Tách luồng ACK khỏi PTY khi mất webview, hủy replay cũ và tiếp tục ghi headless. T2 chỉ dựng xterm cho tab đang chọn, giữ nguyên scrollback. N2–N3 quét marker kể cả double fork trên Linux, TERM cho con, HUP cho shell POSIX, chờ tối đa một giây rồi quét lại và KILL. Windows vẫn dùng taskkill /T. N4 thêm GC renderer vào harness, báo phiên dài cùng benchmark T2. N5 gỡ canvas khi lỗi WebGL. N6 thêm khoảng trắng trước lệnh để shell có ignorespace bỏ qua lịch sử, lệnh vẫn hiện trên màn hình.
- 2026-12-21 · T2 §2, §3.1–2, §3.4–5. Chỉ tab đang chọn có xterm trong webview. Khi đổi tab, host bỏ ACK đang chờ của lần gắn cũ và vẫn điều tiết luồng cho headless của từng tab. ID tab giữ nguyên qua đổi tab và reload webview, mỗi lần gắn có epoch riêng. Tab mở nhanh trước lần fit đầu khởi chạy ở 80 × 24 nếu đã chuyển sang tab khác. Snapshot đi qua ArrayBuffer. Khi TUI ở alternate screen và shell có hơn 1.000 dòng cuộn, phát lại hai màn hình cùng mode trước, giữ lịch sử shell đầy đủ ở host và nạp lại khi về normal buffer.
- T2 · Dùng Preact và UsageBar v1 cho header. Nút ⇄ lọc tài khoản hiện tại. Nút ■ gửi SIGINT đến nhóm foreground POSIX, dùng Ctrl+C khi thiếu job control hoặc trên Windows. Sau 1,5 giây nếu CLI chưa thoát thì dọn cây theo N3. Khi CLI thoát bình thường vẫn dùng được shell. Xác nhận đóng hoặc khởi động lại khi còn shell qua `agentAccounts.terminal.confirmClose` (mặc định bật). Xóa tài khoản dùng xác nhận sẵn có. Làm mới khi focus hoặc CLI kết thúc theo polling, debounce và backoff của v1.
- T2 · Khi PTY kết thúc chỉ giữ màn hình cuối trong RAM đến khi đóng tab. Serializer lưu danh sách tham chiếu băm và vị trí đang chọn, đọc được state T1. Sau restart dùng lại cwd mặc định theo workspace hiện tại vì không lưu đường dẫn. Không phục hồi PID, thời điểm bắt đầu hay version của phiên cũ. Trạng thái thu gọn lưu riêng trong globalState.
- T2 · N4 thử gom thêm tối đa 5 ms ở renderer khi có nhiều dòng ngắn. Chỉ rút bớt dòng CRLF ASCII lặp liên tiếp đã cuộn khỏi toàn bộ buffer trong cùng lần ghi, khi parser ở trạng thái đã biết, đang ở cuối normal buffer và không có selection. Giữ dòng khác biệt và echo. Không đổi batch hoặc watermark phía host, vẫn ACK số đơn vị gốc sau callback xterm. Xem [phép đo T2](bench-terminal-t2.md).
- T2 · N4 còn rủi ro ở C2 khi chạy ba lượt liên tiếp. Sau khi giảm số dòng lặp phải phân tích, trung vị vẫn vượt 20 giây trên cả hai bản. Giữ ngưỡng và công bố số thực tế vì tăng watermark hay bỏ dữ liệu chưa cuộn khỏi màn hình có thể làm trễ input hoặc mất nội dung. C5 đánh giá theo trung vị, có lượt vượt ngân sách sau 15 giây.
- 2026-12-21 · Review T2 #1–5. Bỏ gom dòng và timer 5 ms, đính chính số liệu T2. Đo lại C2 theo cặp ở T3. Bash chạy CLI trong điều kiện if để lấy được mã khi SIGINT mà vẫn giữ shell. Sidebar đếm và ưu tiên phiên sống, tái dùng vị trí tab chết, xác nhận riêng khi khởi động lại. Tab co và ẩn thanh cuộn.
- 2026-12-21 · T3 §2, §3.3, §3.5. Theo review T2 §6, lệnh khởi động đi trong argv của shell để không hiện marker và không vào lịch sử. POSIX chạy shell tương tác với profile đã chọn, đợi Enter trống sau lần fit đầu, bắt INT, khôi phục TTY và màn hình thường rồi exec lại shell cùng profile. File rc có thể chạy hai lần. Fish dùng -C, PowerShell dùng -NoExit, cmd dùng /K. Không thay đổi launch native. Thêm cảnh báo dừng tiến trình nền vào README theo mục 11, chưa làm đóng gói T4.
- T3 · Cập nhật đồng thời scrollback headless và xterm. DECSCUSR, DECSTBM, blink, chế độ chuột và soft reset được theo dõi qua parser. Xterm 5.5 bỏ qua UTF-8 mouse (1005) và urxvt (1015) cả khi chạy trực tiếp. Replay giữ chuỗi lệnh, không mô phỏng giao thức mà thư viện không hỗ trợ.
- T3 · CtrlCmd là Ctrl trên Linux/Windows và Cmd trên macOS. Mặc định chuyển P, Shift+P, B, dấu huyền, Escape và W với CtrlCmd cho workbench. F6 chuyển focus giữa terminal và thanh tab. Alt+K dùng đường dẫn tương đối trong cwd, tuyệt đối bên ngoài, với hậu tố :a-b ngoài Claude. Từ chối khi CLI đã thoát để tránh gửi văn bản vào shell. Chỉ mở URL HTTP(S). File link kiểm tra đường dẫn và đích realpath. Thả file dùng resources, URI list hoặc đường dẫn mà Electron cung cấp. Khi hệ điều hành chỉ cho webview tên file, mở hộp chọn file để lấy đường dẫn đầy đủ.
- T3 · Theo [review T2 §4](reviews/terminal-t2.md), C2 so với mốc T0 cùng instance, tối đa 1,15 lần. C5 báo trước và sau GC renderer, xét sau GC. Khi ít nhất 32 Ki đang chờ ACK, host có thể nhận đến 96 Ki cho khung kế tiếp, vẫn flush ở 16 ms hoặc khi vượt watermark 128 Ki, resume dưới 32 Ki. Khi ASCII CRLF đã thay thế toàn bộ màn hình và lịch sử trong cùng lần ghi, host chỉ ra tiền tố có thể bỏ qua. Vẫn truyền cả batch, không nén dòng lặp, không đặt timer renderer mới, ACK sau callback xterm. Không dùng gợi ý khi đang chọn, cuộn lên, đọc màn hình, ở alt screen hoặc có lề riêng. Flush sớm khi gặp echo một phím và bảo vệ khối chứa echo. Xem [benchmark và smoke T3](bench-terminal-t3.md).
- T3 · Đã kiểm lại C4 và C6–C8 một lượt mỗi bản sau khi sửa replay. Xóa lề của alternate screen khi xterm rời màn hình đó, xử lý chế độ chuột SGR và SGR-pixels theo thứ tự tham số. Giữ kết quả C2/C5, ảnh và smoke Codex đã hoàn tất trong phiên T3 trước khi bị ngắt. [Báo cáo T3](bench-terminal-t3.md) ghi cả các lượt thăm dò bị loại và ngưỡng 20 giây cũ.
- 2026-12-21 · [Review T3](reviews/terminal-t3.md) #1–4. Không có Windows để thử ConPTY nên Command Prompt chuyển sang terminal native kèm thông báo. Unit test kiểm tra lệnh cmd khi thiếu Shell Integration. Tab đang chọn có chữ đậm và viền dưới 2 px vì viền trên bị che khi chụp. Đồng bộ cả `terminal.integrated.minimumContrastRatio`. Chụp lại ba theme bằng Noto Sans Mono có sẵn. Smoke SIGINT với CLI giả phát hiện fish bỏ lệnh ghi mã thoát sau dấu chấm phẩy. Tách thành hai đối số `-C`, kiểm lại trên fish 4.2.1 và zsh 5.9 đều trả 130 và giữ shell.
- Review T3 #5–8. Mở link bằng Ctrl+nhấp (Cmd trên macOS), nhận chữ, số và dấu huyền theo vị trí phím. Khi kích thước hoặc lịch sử phía webview tăng quá giới hạn host dùng để tính tiền tố đã cuộn, ghi đủ batch. Lọc dấu phân cách bracketed paste, ESC và C1 trong dữ liệu dán từ clipboard trước khi xterm bọc lại.
- 2026-12-21 · T4. Bản 0.2.0, `pnpm package` tạo `agent-accounts-0.2.0.vsix` gồm 24 tệp, 298.091 byte (291,1 KiB), không cảnh báo. Đối chiếu các bundle trong ZIP với `dist`. README nguồn dùng ba ảnh T3. Bản nội bộ chưa có URL kho công khai nên bỏ khối ảnh khỏi README trong VSIX, không mang theo ảnh review, benchmark, harness hay fixture. Giữ `terminal.scrollback` tính bằng dòng theo §2, không thêm `scrollbackBytes`. Không đo lại benchmark tải lớn. Kiểm riêng khi tăng chiều cao và scrollback trong lúc còn batch cũ.
- T4 · Trên Linux/X11, kéo tệp có khoảng trắng từ Explorer bằng chuột qua xdotool trong workspace tạm. Không giữ Shift thì workbench nhận thao tác thả. Giữ Shift đến khi đã thả chuột trên 1.95.0 thì PTY nhận đúng đường dẫn được quote. Trên stable 1.151.1, chuột vào đúng iframe nhưng tài liệu terminal không nhận dragover/drop. Test tạo sự kiện thả trong webview qua được cả hai bản. Ghi cách dùng Alt+K trong README. Windows, macOS và Remote vẫn chưa có máy thử.
- T4 · Smoke CLI thật trên stable 1.151.1 trong hai tab, qua SessionManager, Bash, PTY và xterm của dự án. Thư mục làm việc, HOME và cấu hình CLI đều tạm. Dùng symlink credential Claude mặc định với đích gắn chỉ đọc và bản sao auth.json mặc định của Codex quyền 0400, gắn chỉ đọc. Codex dùng `--no-daemon` và ép alternate screen. Claude thoát 1 nếu chặn mạng, thử lại với mạng dừng ở màn hình chọn theme. Cả hai vẽ ở 75 × 40, thu còn 53 × 40, đổi tab và tải lại webview. Codex giữ alternate screen. Nút ■ trả 130 và còn shell sau 2,4 giây. Đóng cả hai tab. Không gửi prompt, không xác nhận onboarding. Mtime credential gốc và bản sao không đổi, không thấy dấu hiệu refresh OAuth. Kiểm tra tiến trình theo cwd và biến home bằng ps và procfs không thấy tiến trình sót hoặc managed-daemon mới.
- T4 · Typecheck, lint, unit (146 đạt, 1 bỏ qua theo nền tảng) và build đều đạt. Cả mã nguồn và bản cài VSIX 0.2.0 đều qua integration trên 1.95.0 và stable 1.151.1 với Xvfb, `--ozone-platform=x11` và thư mục dữ liệu, extension, HOME riêng từng lượt. Kiểm đường dẫn bản cài, phiên bản, README và danh sách tệp. Mở panel bên phải, tạo nhiều tab, gõ `echo ROUND-TRIP`, nhận dòng đầu ra riêng và kiểm tra kích thước bằng `stty size`.
- 2026-12-21 · [Review T4](reviews/terminal-t4.md) #1. Phím chuyển tiếp ưu tiên ký tự gõ ra sau khi đổi về chữ thường nếu là a–z, 0–9 hoặc dấu huyền. Với ký tự khác, dùng vị trí phím US nếu có. Kiểm danh sách mặc định từ manifest trên US, AZERTY, Dvorak và Cyrillic. Trước khi sửa, bốn ca AZERTY và Dvorak thất bại.
- Review T4 #2. Bắt sự kiện dán trước xterm và dùng chung bộ lọc ESC, C1 và dấu phân cách với clipboard của host. Test phát sự kiện `paste` vào textarea và đọc byte từ PTY đã tái hiện lỗi trên 1.95.0. Kiểm thêm trên X11 bằng `xclip` và `xdotool` với tọa độ theo cửa sổ VS Code. Trên cả 1.95.0 và 1.151.1, nhấp chuột giữa với PRIMARY chứa `a\e[201~\nb\x9b200~` cho đúng 15 byte `\e[200~a\rb\e[201~` ở CLI giả. Khi kiểm liên kết tệp, test chờ cả vị trí con trỏ sau khi editor được kích hoạt vì lần chạy đầu trên stable chưa thấy đúng vị trí lúc mở tệp.
- Review T4 · Giữ 0.2.0. Typecheck, lint, unit (153 đạt, 1 bỏ qua trên Linux) và build đều đạt. Đóng gói lại không cảnh báo, 24 tệp, 298.475 byte (291,48 KiB). Mã nguồn và VSIX đều qua integration trên 1.95.0 và 1.151.1 dưới Xvfb với `--ozone-platform=x11`. Không còn tiến trình trong thư mục tạm theo cwd hoặc biến home và không có managed-daemon mới. Không chạy lại benchmark hoặc CLI thật.
