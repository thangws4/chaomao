# T0 · Terminal panel trong VS Code

Ngày 2026-12-20 · Linux x64, Core i5-1135G7, RAM 15 GiB, Xvfb. Phạm vi theo [PLAN terminal §4](PLAN-terminal-ui.md#4-các-phase). Chỉ chạy extension thử nghiệm ngoài repo. Chưa có review riêng cho terminal ở đầu T0. [Review v1 gần nhất](reviews/phase-6-7.md) đã đóng các finding về code.

| Mục | Kết quả | Bằng chứng chính |
|---|---|---|
| 1. PTY cục bộ | Verified | Cả hai extension host nạp được module, chạy Bash, đổi kích thước và nhận sự kiện thoát. |
| 1. Hai đường dẫn trong PLAN §2 | Contradicts | Stable 1.151.1 cần thêm `node_modules.asar/node-pty`. |
| 1. Remote SSH / WSL | Unverified | Chưa chạy VS Code Server. |
| 2. CSP và xterm 5 | Verified | Script chỉ cần nonce. DOM cần CSS inline cho cả thẻ và thuộc tính. |
| 2. WebGL và DOM | Verified | WebGL2 chạy trên 1.95.0, không tạo được context trên 1.151.1 ở cùng Xvfb. DOM hoạt động trên cả hai. |
| 3. Phím khi xterm có focus | Verified | Để sự kiện nổi lên tới VS Code. Chặn nổi làm mất lệnh thử. |
| 4. Thông lượng và phản hồi | Verified | Đo từ PTY đến callback của xterm, kể cả khi dừng đọc vì backlog. |
| 5. Ẩn và hiện panel | Verified | Cả 5 tab giữ 10.000 dòng sau khi hiện lại. |
| 6. TUI thật | Verified | Claude hiển thị chọn theme, Codex hiển thị màn hình chính. Cả hai vẽ lại và thoát bằng phím điều khiển. |
| 6. Claude sau onboarding | Unverified | Dừng ở màn hình đầu tiên, không chọn theme hay đăng nhập. |
| [M1](#m1) | Verified | Parser v1 trả `ok` và hai cửa sổ từ HTTP 200 thật đã lọc. |

## Môi trường thử

Dùng hai bản do `@vscode/test-electron` tải vào `.vscode-test`. Mỗi lần chạy có HOME, dữ liệu người dùng, thư mục extension và X display riêng. Chỉ PTY smoke CLI nhận HOME thật. Không cài VSIX. Dưới đây là các lệnh chính, với `P` là thư mục prototype tạm, `H` là HOME tạm và `V` là phiên bản. Đã xóa prototype sau thử nghiệm. Lệnh tái lập dưới đây bổ sung cờ X11 sau review m2.

```bash
# Từ repo, tạo bundle trình duyệt trong P sau khi cài các gói ở P.
pnpm --dir "$P" add @xterm/xterm@5.5.0 @xterm/addon-fit@0.10.0 \
  @xterm/addon-search@0.15.0 @xterm/addon-unicode11@0.8.0 \
  @xterm/addon-web-links@0.11.0 @xterm/addon-webgl@0.18.0
pnpm exec esbuild "$P/ui.js" --bundle --outfile="$P/web/b.js"
cp "$P/node_modules/@xterm/xterm/css/xterm.css" "$P/web/"
# V = 1.95.0 hoặc 1.151.1. Trích phần khởi chạy sau khi lọc env.
HOME="$H" xvfb-run -a -s '-screen 0 1800x1000x24' \
  ".vscode-test/vscode-linux-x64-$V/code" --ozone-platform=x11 --no-sandbox --skip-welcome \
  --skip-release-notes --disable-updates --disable-telemetry --password-store=basic \
  --remote-debugging-port=0 --user-data-dir="$H/data" --extensions-dir="$H/extensions" \
  --extensionDevelopmentPath="$P"
```

Prototype mở tài liệu bên trái và một `WebviewPanel` bên phải bằng `ViewColumn.Beside`. Chỉ bật script trong webview, giới hạn `localResourceRoots` ở thư mục `web` chứa CSS và bundle. Dùng DevTools Protocol để kiểm tra Quick Input và chụp màn hình. Không lưu nội dung luồng PTY vào log.

## 1. Nạp node-pty từ extension host

`vscode.env.appRoot` là đường dẫn tuyệt đối tới `<repo>/.vscode-test/vscode-linux-x64-<V>/resources/app`. Đã thử `require(path.join(appRoot, dir, 'node-pty'))` theo thứ tự sau, dừng khi nạp được module có hàm `spawn`. Bảng ghi kết quả `require.resolve` tương đối với appRoot.

| Thứ tự và thư mục | 1.95.0 | Stable 1.151.1 |
|---|---|---|
| 1. `node_modules` | `node_modules/node-pty/lib/index.js` · 1.1.0-beta22 | `MODULE_NOT_FOUND` |
| 2. `node_modules.asar.unpacked` | Đã dừng | `MODULE_NOT_FOUND` |
| 3. `node_modules.asar` | Đã dừng | `node_modules.asar/node-pty/lib/index.js` · 1.2.0-beta.19 |

Đối chiếu bằng `find .vscode-test -path '*/node-pty/*' -name pty.node`. Trên 1.95.0, binary là `node_modules/node-pty/build/Release/pty.node`. Trên stable, `node_modules.asar.unpacked/node-pty/build/Release/pty.node` và `package.json` có trên đĩa nhưng thiếu `lib/index.js`. Electron đọc entry JS trong ASAR và dlopen pty.node từ .asar.unpacked. Kiểm tra riêng sự tồn tại của manifest hoặc binary sẽ cho kết luận sai.

Trên mỗi bản, gọi `spawn('/bin/bash', ['--norc', '--noprofile', '-i'], {cols:80, rows:24, cwd, env, name:'xterm-256color'})` với cwd tạm. Kiểm tra `typeof` của `onData`, `onExit`, `write`, `resize`, `pause`, `resume`, `kill` đều là `function`, rồi gọi thật.

1. Ghi `stty size\r`, nhận `24 80` qua `onData`.
2. Gọi `resize(112, 37)`, chờ 150 ms, `pause()`, ghi lại cùng lệnh. Trong 350 ms chưa nhận kích thước mới. Sau `resume()` nhận `37 112`.
3. `kill()` dẫn đến `onExit` với `exitCode=0, signal=1` trên cả hai. `ps -p 437901,438476 -o pid,ppid,stat,comm` không còn hai shell. Phép thử này chưa chứng minh kill cả cây khi có tiến trình cháu tách phiên.

**Remote SSH / WSL — Unverified.** Với `extensionKind: workspace`, dự kiến extension host chạy bằng Node ở máy đích. Lấy appRoot của host đó, thử trước `<server-root>/node_modules/node-pty` dưới bản server tương ứng, rồi cùng chuỗi dò trên. Không ghép đường dẫn desktop với home remote. Chưa xác minh bố cục server, ABI hoặc khả năng đọc ASAR của Node remote. Lỗi nạp, sai API hoặc spawn thất bại cần được xử lý bằng fallback native của v1.

## 2. xterm, CSP và renderer

Nạp Fit, Search, WebLinks với callback vô hiệu hóa mở URL, Unicode11 (`allowProposedApi: true`, chọn version 11) và thử WebglAddon sau `open()`. Fit trả số cột và dòng, Search tìm được `Probe`. Không thử mở link thật. Theo dõi `securitypolicyviolation` trong webview và màu DOM của `\x1b[31mProbe\x1b[0m`.

| Chính sách trên stable | Quan sát |
|---|---|
| CSS từ `webview.cspSource` và nonce cho style của prototype | 4 sự kiện `style-src-elem`, chữ đỏ thành màu mặc định `rgb(212, 212, 212)`. DOM renderer tạo thẻ style riêng cho theme và kích thước, không có nonce của prototype. |
| Cho phép style inline nhưng thêm `style-src-attr 'none'` | Claude mất màu. Đếm 71 vi phạm thuộc tính trước resize và 463 lũy kế sau resize. |
| Cho phép style inline, không nới quyền script | Chữ đỏ `rgb(204, 0, 0)`, không ghi nhận vi phạm trong phép thử màu và hai TUI. |

CSP đã chạy được với xterm 5.5.0 nguyên bản, trong đó nonce ngẫu nhiên mới cho mỗi tài liệu và chỉ gắn trên script được phép chạy.

```text
default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'
```

Không dùng `--disable-gpu` hay ép SwiftShader. Trong Xvfb, `canvas.getContext('webgl2')` và canvas của addon đều có trên 1.95.0. Sau `dispose()` addon, DOM hiển thị được chữ ghi tiếp. Trên 1.151.1, không tạo được WebGL2, thử nạp addon rồi tiếp tục ghi được vào `.xterm-rows`. Đây là kết quả của hai bản trong môi trường này. Chưa thử mất context đột ngột trên GPU thật.

## 3. Phím khi xterm đang nhận input

Dùng `xdotool key --clearmodifiers` với từng tổ hợp trên cả hai bản, kiểm tra `document.activeElement === terminal.textarea`. Trong `attachCustomKeyEventHandler`, trả `false` cho phím dành cho VS Code và để sự kiện nổi lên cửa sổ. Webview của VS Code có listener chuyển `keydown` và `keyup` về workbench. Không cần tự gửi tên command từ webview.

| Phím | Kết quả trên cả hai bản |
|---|---|
| Ctrl+C, handler trả `true` | `onData` nhận byte 3. |
| Ctrl+B, handler trả `false` | Gán phím cho command thử. Khi gọi thêm `stopPropagation()` không thấy command. Khi bỏ lời gọi đó, command chạy đúng một lần. |
| Ctrl+P, Ctrl+Shift+P | Quick Input hiện sau từng phím, kiểm tra chiều cao widget qua DevTools rồi đóng bằng Escape. |
| Ctrl+Backquote | Một terminal native xuất hiện. |

Không thấy byte PTY từ các tổ hợp chuyển tiếp. Chưa thử Cmd trên macOS hoặc mọi xung đột keybinding tùy chỉnh. T3 cần kiểm tra riêng điều kiện `when` của lệnh extension vì focus ở webview khác với `terminalFocus`.

## 4. Thông lượng và độ trễ

Stable 1.151.1, DOM 98 × 49, scrollback 10.000, mỗi tải chạy một lần trong cửa sổ mới. Dùng Bash không nạp profile hoặc rc. Tạo file trước khi đo, không tính thời gian tạo file.

```bash
yes 'abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXY0 0123456789 data test xterm' | head -c 20M > data
bash --noprofile --norc -c 'read -r go; yes | head -c 50M'
bash --noprofile --norc -c 'read -r go; cat data'
```

- Bắt đầu khi host gửi Enter qua PTY để qua lệnh `read`. Kết thúc khi nhận `onExit` và hết byte chờ ACK, kiểm tra mỗi 25 ms. Cả hai exit 0.
- Gom mỗi 16 ms hoặc khi đạt 65.536 byte. Tính backlog từ lúc nhận `onData`, gồm cả phần chưa gửi. Trừ số byte khi webview báo callback `terminal.write(data, callback)`. Dừng đọc khi vượt 1.048.576 byte và đọc lại dưới 524.288 byte. Một chunk có thể vượt ngưỡng. Dữ liệu đo toàn ASCII, mỗi ký tự là một byte.
- Cứ 25 ms nếu không còn mẫu đang chờ, webview gọi `terminal.input('Z', true)`. Chữ Z không có trong hai nguồn. Đo bằng `performance.now()` từ khi phát input qua `onData` đến callback của batch chứa Z do TTY echo lại. Đây là độ trễ vòng qua host và PTY đến lúc xterm xử lý xong, chưa tính bàn phím vật lý, lần vẽ tiếp theo hay thời gian CLI xử lý phím. Phân vị lấy theo hạng làm tròn lên.
- Lấy RSS mỗi 250 ms và ở hai đầu phép đo. Host dùng `process.memoryUsage().rss`, renderer cộng RSS của hai tiến trình `--type=renderer` cùng user-data-dir từ `ps -eo pid,rss,args`. Số cao nhất quan sát được có thể bỏ lỡ đỉnh giữa hai mẫu. RSS gồm bộ nhớ dùng chung và workbench.

| Tải | Thời gian | MiB nguồn/s | Byte qua PTY | Batch ACK | Lần pause | Backlog cao nhất (byte) |
|---|---:|---:|---:|---:|---:|---:|
| yes, 50 MiB | 17,567 s | 2,85 | 78.643.296 | 1.431 | 70 | 1.058.902 |
| cat, 20 MiB | 1,177 s | 16,99 | 21.230.454 | 324 | 14 | 1.053.129 |

| Tải | Số mẫu echo | p50 / p95 / max (ms) | RSS host đầu → cao nhất (MiB) | RSS renderer đầu → cao nhất (MiB) |
|---|---:|---:|---:|---:|
| yes | 94 | 174,6 / 245,9 / 262,7 | 224,9 → 302,6 | 628,4 → 925,1 |
| cat | 25 | 28,7 / 40,5 / 99,4 | 225,7 → 275,6 | 622,6 → 820,4 |

TTY đổi LF thành CRLF. Đối chiếu số byte cho **yes** được 52.428.800 + 26.214.400 LF + 2 byte Enter + 94 echo. Với **cat** là 20.971.520 + 258.907 LF + 2 + 25. Cả hai khớp tổng nhận. Đầu vào rất nhiều dòng ngắn tạo tải khác hẳn file văn bản. Lần thăm dò 63 × 39, thử echo mỗi 100 ms, chạy nối tiếp cùng phiên cho 14,068 s và p95 186,8 ms với yes, 1,006 s và 73,3 ms với cat. Không tách được ảnh hưởng của từng biến từ hai lượt này.

**Kết luận.** Watermark giới hạn dữ liệu chờ ACK, không giới hạn RSS hay bảo đảm phản hồi trong 16 ms. T1 nên đo cả trường hợp luồng nhiều dòng ngắn, tránh chờ một ACK cho mỗi chunk trước khi gửi chunk kế tiếp và tính byte UTF-8 khi chuyển sang TUI thật.

## 5. Bộ nhớ khi ẩn panel

Stable, DOM, `retainContextWhenHidden: true`. Mỗi tab có một Terminal 98 × 49. Ghi `('A'.repeat(78) + '\r\n').repeat(10100)` cho mỗi tab, đợi callback, chỉ hiện tab đầu. Mở tài liệu khác cùng nhóm để che panel, xác nhận `panel.visible === false`, rồi gọi `reveal`. Cách lấy RSS như mục 4.

| Thời điểm | Host (MiB) | Hai renderer (MiB) | Chênh renderer so với ban đầu |
|---|---:|---:|---:|
| 1 tab trống | 225,0 | 616,6 | — |
| 5 tab đầy, sau 2 s | 225,2 | 738,0 | +121,4 |
| Panel ẩn 3,5 s | 225,4 | 694,9 | +78,3 |
| Hiện lại 2 s | 225,4 | 700,4 | +83,8 |

Trước và sau khi ẩn, `buffer.active.baseY` bằng 10.000 trên cả 5 tab. Khi hiện lại, dòng đầu mỗi buffer vẫn có 78 ký tự. Đây là chênh RSS của toàn bộ renderer so với một tab trống, gồm cả 4 terminal bổ sung. Chưa có ring buffer host, PTY sống hay WebGL ở phép đo này. Chưa đo ẩn dài hạn, webview reload hay trường hợp PTY tiếp tục ghi khi ẩn.

## 6. Smoke TUI thật

Chạy trực tiếp từng executable bằng `node-pty.spawn` trong thư mục tạm trống trên stable, không qua shell khởi động của người dùng. Môi trường PTY chỉ gồm HOME thật, PATH, SHELL, LANG, TERM, COLORTERM và hai biến home CLI đặt tường minh. Lệnh lịch sử T0 dưới đây đã để lại dữ liệu và daemon. Không chạy lại. Khi smoke, unset CLAUDE_CONFIG_DIR và dùng CODEX_HOME tạm có bản sao auth.json chỉ đọc cùng --no-daemon.

```bash
export CLAUDE_CONFIG_DIR="$HOME/.claude" CODEX_HOME="$HOME/.codex"
export TERM=xterm-256color COLORTERM=truecolor
claude
codex
```

Dùng Fit sau khi thu vùng chứa terminal, gửi kích thước mới tới `pty.resize`. Chụp bằng `Page.captureScreenshot` trong Xvfb. Bộ lọc của prototype ẩn dòng khớp mẫu nhạy cảm trước khi chụp. Đã kiểm tra thủ công cả bốn ảnh.

| CLI | Ban đầu | Sau resize | Quan sát |
|---|---|---|---|
| Claude Code 2.1.353 | [98 × 49](reviews/terminal-t0/claude-98x49.png) | [72 × 39](reviews/terminal-t0/claude-72x39.png) | Màn hình chọn theme có hình khối, chữ màu và diff. Khung diff co lại, tiêu đề đầu cuộn khỏi viewport. Hai Ctrl+C, exit 1, signal 0. |
| Codex 0.179.0 | [98 × 49](reviews/terminal-t0/codex-98x49.png) | [72 × 39](reviews/terminal-t0/codex-72x39.png) | Hiện hướng dẫn, menu Recap và ô nhập. Thanh chọn, phân cách và footer co theo chiều rộng. Thoát bằng chuỗi phím điều khiển, dừng gửi ngay khi nhận exit 0, signal 0. |

**Lưu ý về Claude.** Lần đầu CLI báo thiếu `~/.claude/.claude.json` khi đặt `CLAUDE_CONFIG_DIR=$HOME/.claude`. Sau smoke, CLI đã tạo file cấu hình ở đó. Theo [review m4](reviews/terminal-t0.md), chủ máy nên tự xem xét xoá file này và backup 167 byte `~/.claude/backups/.claude.json.backup.1797779274843`. Không dùng cách đặt biến này để tái lập. Tên theme tùy chỉnh trên ảnh là lựa chọn hiển thị của CLI. Không dùng profile dưới `~/.config/orca`. Không xác nhận onboarding, không gửi prompt, không login/logout, không tắt kiểm tra quyền. Chỉ kiểm tra TUI ban đầu của Claude.

Mtime và kích thước của `~/.claude/.credentials.json`, `~/.claude.json` và `~/.codex/auth.json` không đổi trước và sau. Không thấy dấu hiệu CLI ghi lại token. Prototype không đọc credential hoặc gọi OAuth. Đối chiếu PID bằng `ps -p` sau các lần chạy và kiểm tra `ps -eo pid,ppid,stat,comm,args` theo đường dẫn tạm, `.vscode-test` và Xvfb đã bỏ sót hai daemon Codex 0.179.0 (PID 445863 managed-daemon và 445954 pid-update-loop) tách sang systemd, cwd smoke đã bị xoá, CODEX_HOME thật. Review B1 xác nhận cả hai còn sống. Không tự dừng vì có thể đang phục vụ phiên khác. Phải kiểm thêm cwd và env từng PID.

## M1

[Fixture 200 thật](../test/fixtures/claude-usage-200.json) thu ngày 2026-12-20. Đã duyệt cả tên khóa và giá trị lồng nhau. Mọi chuỗi là thời gian ISO hoặc `<redacted>`. Hai số duy nhất là `utilization`. Các giá trị còn lại ngoài cấu trúc object/mảng là boolean và null. Không cần gọi lại API. Có thể chạy lại kiểm tra parser từ repo như sau.

```bash
D=$(mktemp -d)
pnpm exec esbuild src/providers/claude/usageParser.ts --bundle --platform=node --outfile="$D/parser.cjs"
node - "$D/parser.cjs" <<'JS'
const { parseUsage } = require(process.argv[2])
const fixture = require('./test/fixtures/claude-usage-200.json')
const { status, windows } = parseUsage('', fixture)
const assert = require('node:assert/strict')
assert.equal(status, 'ok')
assert.deepEqual(windows.map(w => [w.key, w.usedPercent, w.windowMinutes, w.resetsAt]), [
  ['five_hour', 26, 300, 1797792000000],
  ['seven_day', 78, 10080, 1797811200000]
])
JS
rm "$D/parser.cjs"
rmdir "$D"
```

**M1 đóng.** Hai cửa sổ 5 giờ và 7 ngày lần lượt dùng 26% và 78%. Không có khóa lạ nào được nhận thêm làm cửa sổ. Parser duyệt các object nhưng chỉ nhận `utilization` dạng số hữu hạn không âm.

- `utilization_precise`, các trường tiền và `locked_reason` không tham gia tính hai cửa sổ.
- Hai phần tử `limits` có `percent` đã che, thiếu `utilization`. Không tạo bản sao của hai mốc reset. `extra_usage.utilization` là null.
- `meter`, `spend`, `seven_day_breakdown.rows`, `member_dashboard_available` và các khóa null như `seven_day_opus`, `seven_day_cowork`, `tangelo`, `iguana_necktie` không sinh cửa sổ.

Không thấy lỗi parser cần sửa từ mẫu này. Chưa đủ căn cứ để đổi cách đọc `limits[].percent` hay kết luận về credits bật.

## Đề xuất sửa PLAN-terminal-ui

1. **§2, §6 và T1** · Thêm đường dẫn ASAR thứ ba như mục 1. Kiểm tra bằng nạp thật và spawn, kiểm tra API trên handle, dọn handle lỗi trước khi fallback. Thêm ca stable có manifest trong unpacked nhưng entry chỉ ở ASAR.
2. **§2 và §3.6** · Ghi rõ ngoại lệ dependency đối với PLAN v1 §10 cho xterm và năm addon được bundle. Chỉ nới style ở webview terminal, giữ nonce cho script. Dùng DOM khi WebGL không khả dụng, bắt cả lỗi khởi tạo lẫn mất context.
3. **§3.3** · Giữ sự kiện nổi cho phím chuyển tiếp. Thử cả lệnh tùy chỉnh và Ctrl+C gửi về PTY để phát hiện gửi trùng hoặc nuốt phím.
4. **§2 và T1–T2** · Xác định rõ ACK sau callback, ngưỡng đọc lại, đơn vị byte và cách xử lý ACK khi panel bị ẩn hoặc reload. Đo riêng bộ nhớ scrollback và ring buffer. Thử lại với 5 PTY đang ghi trước khi quyết định giảm số dòng.
5. **§2, §3.5** · Giữ việc gỡ biến home kế thừa cho System default theo v1. Không suy ra rằng đặt tường minh thư mục mặc định luôn tương đương với bỏ biến. T1 cần kiểm thử riêng shell có tiến trình con khi đóng tab.
