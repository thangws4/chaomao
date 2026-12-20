# Review T3 · Hoàn thiện terminal

Ngày 2026-12-21 · Reviewer: Claude Opus 5.5 · Đối tượng: `git diff bcf85df..76fdcb0`, gồm `b6d416c` (sửa review T2) và `76fdcb0` (Phase T3), kèm `docs/bench-terminal-t3.md` và ba ảnh trong `docs/reviews/terminal-t3/`. Đối chiếu PLAN-terminal-ui §3.3, §3.5, §3.6, checklist PLAN §8 và [danh sách T3 của review T2](terminal-t2.md#6-danh-sách-cho-t3).

## Kết luận

**Đạt có điều kiện trên Linux, có thể sang T4.** Không có blocker.

- Major #1 của T2 đã đóng. C2 giờ đo qua đường sản phẩm (SessionManager, Panel, entry webview thật, bash tương tác có PS1 phát OSC 0). Ngưỡng là tỷ lệ so với mốc T0 chạy trong cùng instance, có ghi load average, và phần gom dòng ở renderer đã bị gỡ. Reviewer chạy lại một cặp mỗi bản: tỷ lệ **0,869** (1.95.0) và **0,853** (1.151.1), p95 echo 57,7 và 49,3 ms, không echo nào rơi vào phần bỏ qua.
- Minor #2 của T2 đã sửa. Reviewer tái hiện bằng PTY thật với CLI không bắt INT (`sleep 30`) trên bash và dash: gửi SIGINT vào nhóm foreground thì marker vẫn ra `633;D;130`, shell còn sống và chạy lệnh tiếp được. Dòng lệnh nội bộ không còn hiện và không vào lịch sử.
- Ba nit T2 và cả 11 mục "cho T3" đều đã làm. Mục 10 (smoke Codex thật) chỉ có số của Astra, reviewer không chạy lại vì quy tắc an toàn.
- §3.3 đủ tính năng: theme và font đồng bộ, copy/paste, menu chuột phải, bracketed paste, link URL qua host, `path:line[:col]`, tìm kiếm, kéo thả, phím chuyển cấu hình được, Alt+K, a11y. Chặn path traversal, symlink ra ngoài, `file://` và `javascript:` đúng. CSP không đổi (script chỉ nonce), 0 vi phạm.
- Typecheck, lint, unit, build và integration xanh trên 1.95.0 và 1.151.1.

Còn một **major chỉ ảnh hưởng Windows**: launcher cho profile `cmd` không chạy được CLI vì node-pty escape dấu nháy theo kiểu MSVCRT mà `cmd /K` không hiểu (#1). Có hai **minor** về độ tương phản: tab đang chọn không phân biệt được trong High Contrast (#2), và chưa áp `minimumContrastRatio` nên chữ vàng trên Light+ chỉ đạt 2,1:1 (#3). Ngoài ra có năm nit.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 1 (#1, Windows + profile cmd) |
| minor | 2 |
| nit | 5 |

## 1. Xác minh sửa lỗi T2

### Findings T2

| # T2 | Trạng thái | Bằng chứng của reviewer |
|---|---|---|
| #1 major · C2 đo sai nhánh | **Đã sửa** | `webview/compact.ts` bị xoá. `writer` không còn cờ `plain` hay timer 5 ms (`webview/screen.ts:54-85`). `benchPair.ts` chạy qua `SessionManager.open` → launcher → bash `-l -i` với `PS1='\e]0;Bench\a$ '`, đúng entry `webview/terminal.ts` (FitAddon cố định 98 × 49). Mốc T0 (batch 64 Ki, pause 1 Mi / resume 512 Ki, không headless) chạy ngay trước trong cùng instance. Mỗi dòng kết quả có `loadavg()`. Tiêu chí: tỷ lệ ≤ 1,15, p95 ≤ 80 ms, max ≤ 150 ms. Bảng T2 cũ đã được đính chính (`docs/bench-terminal-t2.md:12,19`). Số đo lại ở mục 3. |
| #1 · đề xuất "bỏ khung ở host" | **Đã làm theo biến thể** | Host không bỏ snapshot mà gửi kèm `skip`. Đó là tiền tố ASCII CRLF chắc chắn bị cuộn khỏi cả màn hình lẫn scrollback (`src/terminalPanel/replay.ts:87-99`, `flow.ts:78`). Renderer chỉ dùng `skip` khi không có selection, không bật screen reader, đang ở normal buffer và đang ở đáy (`webview/terminal.ts:145-147`). ACK vẫn tính đủ đơn vị. Unit test so từng dòng và vị trí con trỏ giữa có và không có `skip`. Lượt đo của reviewer: bỏ qua 29,6 M / 78,6 M đơn vị trên 1.95.0, `supersededEcho = 0`. Xem thêm nit #7. |
| #2 minor · ■ giết shell sau SIGINT | **Đã sửa** (POSIX) | Lệnh khởi chạy giờ nằm trong argv: `bash -l -i -c 'read -r _aa_ready; …; trap ':' INT; <cli>; _aa_exit=$?; stty …; <reset>; printf marker; exec bash -l -i'` (`src/terminalPanel/launcher.ts:12-20`). Reviewer chạy đúng argv do `launcher()` sinh trong PTY Python, HOME tạm với `.bashrc` của `/etc/skel`, CLI là `sleep 30`. Khi `kill -INT -<tpgid>`: marker `130`, shell trạng thái `Ss+`, `echo HELLO_$((40+2))` ra `HELLO_42`. Khi gõ `\x03` thì kết quả giống hệt. Với dash: marker `130`, shell sống. Integration `signal-stop` (CLI `trap - INT; exec sleep 90`) PASS cả hai bản. Fish, PowerShell và cmd chưa được kiểm (mục 5). |
| #3 nit · đếm và reuse tab chết | **Đã sửa** | `count()` chỉ đếm tab có `session` (`sessionManager.ts:86`). Khi reuse, ưu tiên tab sống. Nếu chỉ còn tab chết thì thay tại chỗ (`sessionManager.ts:278-287`). |
| #4 nit · hộp thoại khởi động lại | **Đã sửa** | Có thông điệp và nút "Khởi động lại" riêng (`sessionManager.ts:240-247`). |
| #5 nit · tab strip tràn | **Đã sửa** | Tab co trong khoảng 84–240 px, `scrollbar-width:none`, nhãn có ellipsis (`webview/terminal.css:11-15`). Ảnh T3 có ba tab không bị cắt ở bề rộng khoảng 630 px. |

### Danh sách "cho T3" của review T2

| # | Mục | Trạng thái | Ghi chú của reviewer |
|---|---|---|---|
| 1 | Sửa #2, integration CLI không trap INT | Đã làm | Như trên. |
| 2 | C2 qua sản phẩm, mốc cùng phiên, gỡ gom dòng, ghi load | Đã làm | Như trên. Reviewer chạy lại một cặp mỗi bản. |
| 3 | C5 xét sau GC | Đã làm | `benchPair` báo đỉnh, sau 15 s và sau GC renderer. |
| 4 | Ẩn dòng lệnh nội bộ, giữ N6 | Đã làm | PTY của reviewer không thấy `printf` hay `_aa_` trong luồng hiển thị. `HISTFILE` chỉ chứa lệnh người dùng gõ. Integration `search-copy` assert không có `printf` trên màn hình. Đánh đổi đã ghi trong PLAN: rc chạy hai lần, `SHLVL` tăng 1. |
| 5 | Replay DECSCUSR, DECSTBM, `?12`, `?1005/?1015`, `CSI ! p` | Đã làm | `replay.ts:38-81` (các handler CSI/ESC). Lề theo từng buffer, xoá khi rời alt screen, khi resize, RIS và DECSTR. Mã hoá chuột SGR và SGR-pixels xử lý theo thứ tự. Bốn unit test mới và C8 tab thật có `\e[5 q\e[?12l\e[2;30r`. 1005/1015 chỉ được phát lại nguyên chuỗi vì xterm 5.5 bỏ qua cả hai, đúng như PLAN ghi. |
| 6 | §3.3 đầy đủ | Đã làm | Xem mục 2 và 4. |
| 7 | A11y tab strip | Đã làm | `role=tablist/tab/tabpanel`, roving `tabIndex`, ←/→/Home/End, `aria-controls`, `aria-labelledby`, chấm trạng thái dùng `role="img"` kèm `aria-label` (`webview/terminalBar.tsx:24-45`). F6 chuyển giữa terminal và tab. Integration dùng phím thật `F6 Home` và kiểm focus. |
| 8 | Nit #3–#5 | Đã làm | Như trên. |
| 9 | Ảnh 3 theme, font thật cho tiếng Việt | Có ảnh, **font chưa đạt** | Xem nit #4 và mục 6. |
| 10 | Smoke TUI Codex thật | Astra đã làm (stable) | Reviewer không chạy lại vì không được dùng credential thật. Báo cáo không lưu nội dung PTY. Cần chủ dự án chạy lại với Claude thật ở T4 (mục 7). |
| 11 | README cảnh báo tiến trình nền | Đã làm | `README.md:14`. |

## 2. Findings mới

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| 1 | **major** (Windows, profile Command Prompt) | `src/terminalPanel/launcher.ts:24` | Lệnh cmd được truyền dưới dạng phần tử argv: `['/V:ON', '/K', '"claude" … & echo …']`. Theo `argsToCommandLine` của node-pty trong VS Code (`node-pty/lib/windowsPtyAgent.js:258-298`), phần tử có khoảng trắng sẽ được bọc trong `"…"` và mỗi `"` bên trong thành `\"`. Ra command line `cmd.exe /V:ON /K "\"claude\" & echo …"`. `cmd /K` có nhiều hơn hai dấu nháy nên chỉ bỏ dấu nháy đầu và cuối, không coi `\` là ký tự escape. Kết quả là cmd chạy `\"claude\"`, báo "không nhận ra lệnh", rồi in marker với errorlevel ≠ 0. Ở T2 lệnh được gõ vào shell nên không gặp lỗi này. `quoteArgv(…, 'cmd')` luôn bọc từng đối số bằng `"`, nên **mọi** lần chạy tab với profile cmd đều hỏng. Reviewer không có máy Windows, kết luận này suy ra từ mã nguồn node-pty đi kèm VS Code 1.95. PowerShell thì không gặp vì `CommandLineToArgvW` hiểu `\"`. | Trên Windows, truyền `args` dạng **chuỗi** (node-pty dùng nguyên văn), ví dụ `'/V:ON /S /K "' + cli + ' & echo …"'`. `/S` chỉ bỏ cặp nháy ngoài cùng. Thêm unit test cho chuỗi sinh ra, và smoke trên Windows với cmd, PowerShell 5.1 và 7 ở T4. |
| 2 | minor (a11y, High Contrast) | `webview/terminal.css:13` | Trong [ảnh HC](terminal-t3/contrast.png), tab "Claude · Công việc" đang chọn trông giống hệt hai tab còn lại. Nền đều `#000`, chữ đều trắng, mọi tab có viền `contrastBorder`. Lấy mẫu pixel ở x = 1280–1430, y = 64–100: không có pixel `focusBorder` (`#F38518`) nào. Vạch `box-shadow: inset 0 2px var(--vscode-focusBorder)` không hiện ở cả Dark+ lẫn HC. Trên Dark+, tab đang chọn chỉ khác tab khác ở nền (`#1E1E1E` so với `#252526`). Quy tắc CSS này có từ T2, nhưng T3 là phase phải chốt ảnh HC. | Dùng `border-top` / `outline: 1px solid var(--vscode-tab-activeBorderTop, var(--vscode-contrastActiveBorder, var(--vscode-focusBorder)))` cho tab đang chọn. Badge plan và các nút header trong HC cũng nên có viền `contrastBorder`. Assert trong `terminalCapture.mjs` rằng tab đang chọn có màu viền khác với tab thường. |
| 3 | minor (độ tương phản) | `webview/screen.ts:26-34`, `src/terminalPanel/config.ts:11-21` | Panel không đọc `terminal.integrated.minimumContrastRatio` (VS Code mặc định 4,5, xterm mặc định 1). Trong [ảnh Light+](terminal-t3/light.png), chữ đậm màu vàng (`#B5BA00`) của "Agent Terminal" và "Demo · offline" trên nền trắng chỉ đạt **2,1:1** theo công thức WCAG. Terminal tích hợp của VS Code sẽ tự đẩy lên tối thiểu 4,5:1. TUI thật như Claude hay Codex dùng nhiều màu vàng và xám mờ, nên trên Light+ khó đọc hơn terminal thường. | Thêm `minimumContrastRatio` vào `Preferences`, lấy từ `terminal.integrated.minimumContrastRatio` và cập nhật khi config đổi. Cân nhắc cả `drawBoldTextInBrightColors`, `fontWeight` và `letterSpacing` để khớp terminal VS Code. |
| 4 | nit (bằng chứng) | `test/integration/host.mjs:124`, `docs/bench-terminal-t3.md:75` | Báo cáo ghi "Đã kiểm tra dấu tiếng Việt … trên DOM và WebGL", nhưng cả ba ảnh đều vỡ dấu: "thử", "Kiểm", "Đếm", "Xử lý cửa sổ" có dấu móc hoặc sắc lệch sang ô bên cạnh. Monaco ở cột trái cũng vỡ ("để mở", "đổi"). Nguyên nhân: harness ép `DejaVu Sans Mono`, font này thiếu ể/ử/ế/ổ (`fc-list ':charset=1ec3'` không có DejaVu Sans Mono). Đây không phải lỗi của xterm hay extension. | Chụp lại bằng font có đủ glyph tiếng Việt (ví dụ Noto Sans Mono, hoặc để trống để dùng font mặc định của editor), hoặc sửa câu trong báo cáo. Ảnh dùng cho README ở T4 không nên vỡ dấu. |
| 5 | nit (UX) | `webview/controls.ts:56-58` | URL, OSC 8 và `path:line` mở ngay khi **click trái không cần phím bổ trợ**. Terminal VS Code yêu cầu Ctrl/Cmd+click. Click để focus terminal mà trúng một đường dẫn trong output của Claude sẽ mở file ở cột trái, hoặc hiện hộp thoại mở trang ngoài. | Chỉ kích hoạt khi `event.ctrlKey` (Linux/Windows) hoặc `event.metaKey` (macOS), giống `editor.multiCursorModifier` mặc định. Hover nên có tooltip "Ctrl+click để mở". |
| 6 | nit (phím) | `src/terminalPanel/links.ts:28-33` | `passthrough` so khớp theo `event.key`. Tổ hợp có Shift ra ký tự khác (`ctrl+shift+\`` cho `key = "~"`, `ctrl+shift+5` cho `"%"`), Option trên macOS ra ký tự đặc biệt, bàn phím không phải US cũng vậy. Các binding này người dùng nhập vào nhưng không bao giờ khớp, và không có cảnh báo. Danh sách mặc định không bị ảnh hưởng. | So theo `event.code` (`Backquote`, `Digit5`, `KeyP`), chuẩn hoá tên phím như keybinding của VS Code. Ghi cú pháp vào mô tả setting. |
| 7 | nit (hiển thị khi flood) | `src/terminalPanel/flow.ts:78`, `src/terminalPanel/replay.ts:89`, `webview/terminal.ts:145-147` | `skip` được tính theo `rows + scrollback` **của headless host**. Webview resize xterm trước rồi mới gửi `resize`, và host áp kích thước mới qua hàng đợi parser. Nếu panel cao thêm d hàng (hoặc scrollback tăng) trong lúc flood, các batch đang bay vẫn mang `skip` cũ. Reviewer tái hiện bằng headless: host 8 hàng, renderer 14 hàng, scrollback 64. Bốn dòng cũ nhất của scrollback renderer bị giữ nội dung cũ (`"OLD"` thay vì `"L2923"`…), tức d − 2 dòng sai. Chỉ ảnh hưởng mấy dòng đầu scrollback và lần gắn lại sẽ tự sửa. | Gửi kèm `limit` (rows + scrollback dùng để tính) cùng `skip`. Webview chỉ áp `skip` khi `term.rows + scrollback + 1 <= limit`. |
| 8 | nit (hardening paste) | `webview/terminal.ts:121-123`, `src/terminalPanel/sessionManager.ts:221-226` | Clipboard đi nguyên văn vào `term.paste()`. xterm 5.5 chỉ bọc `\e[200~…\e[201~` mà không lọc chuỗi `\e[201~` có sẵn trong nội dung (`Clipboard.ts:21-26`). Nội dung dán chứa `\e[201~` kèm lệnh sẽ thoát khỏi bracketed paste. Terminal VS Code dùng cùng xterm nên cũng như vậy. Nhưng T3 tự đọc clipboard ở host, nên lọc ở đây rất rẻ. | Khi gửi `paste`, bỏ `\x1b[200~`, `\x1b[201~` (hoặc mọi ESC/C1) khỏi `data`, giống kitty, foot và iTerm2. |

**Các điểm đã kiểm và không thấy lỗi.**

- **Link file (§3.3, §3.6).** Reviewer chạy `resolveLink` thật với cwd = `ws/sub` và workspace = `ws`:
  - Được chấp nhận và đúng dòng/cột: `a.ts:2` → (1,0); `a.ts:2:3` → (1,2); `../top.ts:1` (trong workspace); đường dẫn tuyệt đối trong cwd; `"it's $x.ts":1`.
  - Bị từ chối: `../../etc/passwd:1`, `/etc/passwd:1`, `sub/../../../etc/passwd:1`, symlink `pw → /etc/passwd`, `etcdir → /etc` (`etcdir/passwd:1`), thư mục `etcdir:1`, `file:///etc/passwd:1`, `a.ts:2:3:4`.
  - File không tồn tại thì ném ENOENT và host báo "Đường dẫn không hợp lệ…".
  - Integration click thật vào `sample.txt:3:4`: mở ở `ViewColumn.One`, con trỏ (2,3).
- **URL.** `externalUrl` chỉ nhận `http(s)` có hostname, không có userinfo, không có ký tự điều khiển. Bị từ chối: `javascript:`, `file:`, `vscode:`, `command:`. `linkHandler` thay hành vi `window.open` mặc định cho OSC 8. Host mở bằng `env.openExternal`, nên VS Code vẫn hỏi về trusted domain.
- **Kéo thả.** `quoteDrop` với posix, fish, PowerShell và cmd: `'`, `$HOME`, khoảng trắng, backtick, `;`, unicode và `\` cuối đều được quote đúng từng shell. Newline và tab bị từ chối bằng thông báo thay vì gửi vào PTY. cmd từ chối `%` và `!`. Đường dẫn tương đối bị từ chối. Integration thả `file://…/drop%20file` thì PTY nhận đúng `'…/drop file'`.
- **Copy/paste.** Ctrl+Shift+C/V trên Linux/Windows, Cmd+C/V trên macOS, đều chặn mặc định của Chromium. Paste đi qua `env.clipboard` của host rồi `term.paste()`, nên có bracketed paste. Integration kiểm đúng 15 byte `\e[200~x\ry\e[201~`, tức chỉ dán một lần. Menu chuột phải có Copy, Paste, Select All, Clear, `role=menu/menuitem`, điều hướng ↑/↓ và Esc. Tab đã kết thúc tắt Paste.
- **Theme và font.** `MutationObserver` theo dõi `style` của html và `class` của body. Integration đổi sang Light+ thì màu ANSI đổi, đổi `fontSize` thành 16 thì xterm đổi và fit lại. `cursorStyle` do TUI đặt không bị ghi đè khi sửa setting khác.
- **Phím.** Ctrl+P, Ctrl+Esc và phím tuỳ chỉnh `ctrl+shift+j` (thêm lúc đang chạy) đi tới workbench đúng một lần. Ctrl+C vẫn tới PTY (`CTRL_C_OK`). Ctrl+W mặc định đóng panel, giống quyết định của VS Code cho terminal trong editor ([vscode#128422](https://github.com/microsoft/vscode/issues/128422)), và tắt được qua setting.
- **Alt+K.** Chèn `@path#La-b` cho Claude, `path:a-b` cho provider khác, không có Enter. Khi chọn đến cột 0 của dòng cuối thì bỏ dòng đó. Từ chối khi CLI đã thoát. Integration nhận đúng `sample.txt:2-3`.
- **A11y.** `screenReaderMode` theo `editor.accessibilitySupport` (bao gồm `auto` qua class `vscode-using-screen-reader`). Ô tìm kiếm có `role=search` và kết quả `role=status`. Mọi nút header đều có `aria-label`.
- **Tìm kiếm.** Ctrl/Cmd+F, Enter và Shift+Enter, báo "Không tìm thấy". Integration tìm `NEEDLE` rồi copy ra clipboard.
- **Bảo mật (§3.6).** `panel.ts` không đổi, CSP vẫn là `default-src 'none'; style-src … 'unsafe-inline'; script-src 'nonce-…'`. Các phần tử mới đều dựng bằng `textContent`. Message `copy`, `link`, `drop`, `paste`, `clear` chỉ hợp lệ khi đúng `{tab, epoch}` và có giới hạn kích thước. Tab chỉ đọc chỉ nhận `link` và `copy`. Integration và ảnh đều có 0 vi phạm CSP.
- **Vòng đời (§3.5).** Sau mỗi lượt integration, bench và smoke PTY không còn tiến trình sót. Không có `/tmp/agent-host-*`. Không phát sinh daemon Codex mới.

## 3. Kết quả lệnh và bench

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Xanh. Vitest 15 file, 145 pass, 1 skip (theo nền tảng). `dist/extension.cjs` 262,6 kB, `dist/webview/terminal.js` 434,3 kB, `terminal.css` 8,3 kB. |
| `xvfb-run -a pnpm test:integration` (env đã gỡ `CLAUDE_CONFIG_DIR`/`CODEX_HOME`) | `PASS 1.95.0` và `PASS 1.151.1` (activate · add · CLI recovery · openTerminal · reuse · Shift · panel tabs · reload · switch · Ctrl+P · Ctrl+Shift+J · Ctrl+Esc · search · clipboard · theme · link · Alt+K · Ctrl+C · drop · echo · stty · cleanup · env · remove · simulated login · quota), 138 s. |
| `LINES=10000 REPEAT=1 LOADS=pair xvfb-run -a pnpm test:terminal-perf` | Bảng dưới, 176 s cho cả hai bản. Log stable có lỗi `agentHost … Could not list installed MCP servers` của chính VS Code 1.151.1, không liên quan extension. |

**C2 theo cặp** (một lượt mỗi bản, DOM 98 × 49, scrollback 10.000):

| VS Code | Load 1/5/15 | T0 → sản phẩm (s) | Tỷ lệ | Mẫu echo | p95 / max (ms) | Byte = ACK | Backlog đỉnh | Bỏ qua (đơn vị) | Echo bị bỏ |
|---|---|---|---:|---:|---|---:|---:|---:|---:|
| 1.95.0 | 8,4 / 6,1 / 6,9 | 30,9 → 26,8 | **0,869** | 577 | 57,7 / 93,2 | 78.643.779 | 147.001 | 29.609.628 | 0 |
| 1.151.1 | 8,2 / 6,6 / 7,0 | 26,9 → 23,0 | **0,853** | 592 | 49,3 / 100,7 | 78.643.794 | 146.080 | 28.961.823 | 0 |

Khớp với khoảng 0,785–0,923 trong `bench-terminal-t3.md`.

- **C2 đạt** theo tiêu chí tương đối: ≤ 1,15, p95 < 80 ms, max < 150 ms, backlog < 163.840.
- Mốc T0 có p95 echo 373–399 ms (watermark 1 MiB), nên sản phẩm vừa nhanh hơn vừa nhạy hơn mốc.
- Ngưỡng tuyệt đối 20 s cũ vẫn bị vượt. Reviewer đồng ý bỏ ngưỡng đó vì lý do đã nêu ở review T2 §4.
- Hạn chế nhỏ về phương pháp: mốc luôn chạy trước sản phẩm, nên nếu có hiệu ứng thứ tự (warm-up, GC) thì nó luôn nghiêng về một phía. Có thể đảo thứ tự ở lượt chẵn khi `REPEAT > 1`.

**C5** (Δ MiB so với nền của lượt):

| VS Code | Host đỉnh / 15 s | Renderer đỉnh / 15 s / sau GC |
|---|---|---|
| 1.95.0 | 19,6 / 18,2 | 83,7 / 33,9 / −11,7 |
| 1.151.1 | 26,0 / −39,3 | 174,4 / 2,4 / 0,3 |

**C5 đạt.** Renderer đỉnh dưới 250 MiB, sau GC gần 0. Host đỉnh dưới 64 MiB.

Reviewer không chạy lại C4 và C6–C8 (`LOADS=unicode|hidden`) vì máy đang tải cao. Số của Astra nằm trong ngưỡng, và unit/integration replay xanh.

## 4. Theme, font, copy/paste, link và a11y theo §3.3

| Yêu cầu §3.3 | Trạng thái |
|---|---|
| Theme từ `--vscode-terminal-*` (nền, chữ, con trỏ, selection, 16 màu ANSI), cập nhật khi đổi theme | Đạt. Thiếu `minimumContrastRatio` (#3). |
| Font, cỡ chữ, lineHeight, cursorStyle, blink, scrollback từ `terminal.integrated.*`, cập nhật khi config đổi | Đạt (`config.ts`, `extension.ts:266`). |
| Copy/paste theo OS, menu chuột phải, bracketed paste | Đạt. Hardening ở #8. |
| URL qua `openExternal`, `path:line[:col]` mở ở editor bên trái, chỉ trong cwd hoặc workspace | Đạt. UX click ở #5. |
| Tìm kiếm Ctrl/Cmd+F | Đạt. |
| Kéo thả chèn path đã quote | Đạt với drop tổng hợp. Chưa kiểm kéo thật từ Explorer (mục 7). |
| Giữ focus, phím chuyển cấu hình được | Đạt. Hạn chế ở #6. |
| Alt+K | Đạt. |
| `screenReaderMode`, bàn phím tab strip và header, `aria-label` | Đạt. Lỗi độ tương phản HC ở #2. |

## 5. Rủi ro chưa kiểm được

- **Fish, PowerShell, cmd sau SIGINT.** Launcher chỉ có `trap ':' INT` và reset TTY cho POSIX. Với `fish -C`, `pwsh -Command` và `cmd /K`, Ctrl+C hoặc ■ có thể bỏ phần còn lại của lệnh khởi chạy, nên không có marker. Khi đó timer 1,5 s sẽ giết cả shell, đúng như lỗi #2 cũ. [INFERENCE] Máy review không có fish hay Windows. Cần smoke ở T4.
- **Ctrl+C trên Windows.** `interruptPty` gửi `\x03`. Chưa có số đo với ConPTY.
- **macOS.** Cmd+C/V, Cmd+W, Option+phím và `navigator.platform` (đã deprecated nhưng Electron vẫn trả về) chưa chạy trên máy thật.

## 6. Ảnh 3 theme

- [Dark+](terminal-t3/dark.png)
- [Light+](terminal-t3/light.png)
- [High Contrast](terminal-t3/contrast.png)

**Bố cục so với Claude Code extension.**

- **Khớp với ý đồ §1.**
  - Panel "Agent Terminal" ở cột Beside, editor ở giữa, sidebar v1 bên trái.
  - Tab strip có icon provider, `Provider · label`, chấm trạng thái, × và +.
  - Header có tên tài khoản, badge plan, hai cửa sổ usage cùng một hàng (%, reset, thanh màu) và các nút ⇄ ↻ ⧉ ■ căn phải.
  - Vùng TUI chiếm phần lớn chiều cao. Footer mỏng gồm cwd, trạng thái, phiên bản và liên kết "Mở terminal VS Code".
  - Dòng lệnh nội bộ không còn, nên phần đầu tab giống Claude Code (chỉ có TUI).
  - Màu lấy từ theme, ba theme đều nhất quán.
- **Khác hoặc chưa tốt.**
  1. Tab đang chọn khó nhận ra trên Dark+ và không nhận ra trên HC (#2).
  2. Chữ vàng của TUI trên Light+ có tương phản thấp (#3). Chấm xanh "đang chạy" trên nền trắng cũng mờ.
  3. Font chụp ảnh thiếu glyph tiếng Việt nên dấu bị tách ở cả xterm và Monaco (#4). Chưa đánh giá được khả năng vẽ tiếng Việt của xterm với font đầy đủ, nhưng xterm dùng cùng bộ dựng chữ của Chromium như Monaco, nên kỳ vọng sẽ khớp Monaco.
  4. Header chưa hiện email vì dữ liệu giả không có email (đã ghi ở T2). Bố cục khi có email dài vẫn chưa được chụp.
  5. Ô tìm kiếm định vị cố định ở `top: 38px`, nên đè lên header khi mở. Nhỏ, có thể đặt theo vùng `#terminal`.

## 7. Danh sách cho T4 (đóng gói) và mức sẵn sàng 0.2.0

**Phải làm trước khi phát hành 0.2.0:**

1. Sửa #1 (cmd trên Windows). Smoke Windows với PowerShell 5.1, PowerShell 7 và cmd: mở tab, Ctrl+C, ■ (shell có còn không, marker), đóng tab, `taskkill /T` không sót tiến trình. Nếu không có máy Windows, ít nhất cho profile cmd fallback sang terminal native kèm thông báo, và ghi vào README.
2. Sửa #2 và #3 (độ tương phản HC và Light), chụp lại ba ảnh bằng font có đủ glyph tiếng Việt (#4).
3. README và CHANGELOG 0.2.0, bằng ngôn ngữ người dùng:
   - Panel Agent Terminal và tab.
   - Phím: Ctrl/Cmd+F, Ctrl+Shift+C/V hoặc Cmd+C/V, F6, Ctrl+PageUp/Down, Alt+K, Ctrl+Esc, danh sách `passthroughKeys` và cú pháp `ctrlcmd+…`.
   - Mở link (và phím bổ trợ nếu sửa #5).
   - Kéo thả. Kiểm bằng thao tác kéo thật từ Explorer xem VS Code có bắt giữ Shift để thả vào webview hay không.
   - File rc chạy hai lần.
   - Fallback native và lý do.
   - Các setting mới: `location`, `renderer`, `scrollback`, `confirmClose`, `reuseExisting`, `passthroughKeys`.
4. Tăng `version` thành 0.2.0. Chạy `pnpm package` không có cảnh báo, ghi dung lượng VSIX. `.vscodeignore` đang dùng allowlist nên ảnh trong `docs/` (448 KB) sẽ không bị đóng gói. Chạy `pnpm test:vsix` hoặc integration trên VSIX đã cài, cho 1.95.0 và stable.
5. Chủ dự án tự smoke với Claude Code thật và Codex thật (reviewer không được dùng credential): mở, đổi tab, reload ở alt screen, ■, đóng tab, rồi kiểm `ps`. Không gửi prompt.
6. Smoke fish và zsh: ■ phải giữ shell, marker phải đúng.

**Nên làm** (không chặn phát hành): các nit #5–#8, đảo thứ tự mốc/sản phẩm trong bench, ThirdPartyNotices cho xterm và addon (MIT), ghi hành vi Remote (SSH/WSL): node-pty nạp từ `<server>/node_modules`, chưa có smoke.

**Đánh giá sẵn sàng 0.2.0.**

- **Linux (bash, dash) đã sẵn sàng về tính năng.** Mọi tiêu chí T1–T3 đo được đều đạt, integration xanh trên hai bản VS Code, không có tiến trình sót, CSP chặt.
- **Chưa nên phát hành 0.2.0 ngay.** Cần đóng #1 (hoặc fallback cmd), #2–#3 và hoàn tất T4 (README, CHANGELOG, VSIX, smoke CLI thật).
- Windows và macOS hiện vẫn ở mức "chưa kiểm chứng". Nên ghi rõ điều này trong CHANGELOG nếu phát hành trước khi có smoke trên các nền tảng đó.

## 8. An toàn

- Không login/logout, không gửi prompt, không chạy `claude` hay `codex` thật, không đọc hay sửa credential. Integration và bench chạy với `env -u CLAUDE_CONFIG_DIR -u CODEX_HOME`. Harness tạo HOME, user-data và extensions tạm, dùng Xvfb với `--ozone-platform=x11`. Không cài extension vào profile thật.
- Smoke PTY của reviewer dùng HOME tạm (`/tmp/t3rev/home`, chỉ có `.bashrc` và `.profile` của `/etc/skel`) và `HISTFILE` tạm, CLI giả lập là `sleep 30`.
- Không có daemon Codex mới. Hai daemon 445863 và 445954 có từ trước vẫn còn và không bị đụng tới. Đã xoá `/tmp/t3rev*` và không còn `/tmp/agent-host-*`.
