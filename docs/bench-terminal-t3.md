# T3 · Kiểm tra panel Agent Terminal

Linux x64, ngày 21-12-2026. Mỗi cửa sổ dùng HOME, user data và thư mục extension riêng trong /tmp. Chạy Xvfb với `--ozone-platform=x11`. Harness kiểm cửa sổ X11 qua xwininfo và rà ps cùng cwd, HOME, CODEX_HOME, CLAUDE_CONFIG_DIR khi kết thúc.

## C2 và C5

```bash
LINES=10000 REPEAT=1 LOADS=pair xvfb-run -a pnpm test:terminal-perf
```

Mỗi cặp chạy `yes | head -c 50M` hai lần ở DOM 98 × 49, scrollback 10.000, trong cùng instance VS Code. Lượt đầu tái lập mốc T0 với batch 64 Ki, pause 1 Mi, resume 512 Ki, không headless. Lượt sau gắn SessionManager, Panel và entry webview sản phẩm. Bash tương tác đã chạy CLI /bin/true và phát PS1 có OSC 0. Cả hai chờ ở read, đo từ Enter đến khi đủ byte và ACK. Kiểm mã thoát của pipeline. Thăm dò một phím mỗi 25 ms nếu mẫu trước đã có echo. Đo từ xterm onData đến callback write xử lý echo. Đếm riêng những echo nằm trong phần không cần vẽ và yêu cầu bằng 0. RSS tính bằng MiB chênh so với ngay trước tải, lấy mẫu mỗi 250 ms. Gọi GC renderer qua CDP sau 15 giây, không ép GC host.

### Các lượt thăm dò

Trên 1.95.0, khi bỏ gom dòng T2, mốc 33,6 s và sản phẩm 42,8 s, p95/max 93,9/178,4 ms. Thử chỉ bỏ tiền tố đã cuộn khỏi lịch sử với batch 64 Ki khi nghẽn, bắt được 118 và 96 echo cũng nằm trong phần bị bỏ ở hai lượt. Loại các lượt này khỏi đánh giá. Bản sau gửi sớm khi nhận echo, bảo vệ khối chứa phím và dùng tối đa 3 batch trong phần còn trống của cửa sổ 4 batch. Không tăng watermark. Khác biệt giữa các lượt chịu ảnh hưởng tải hệ thống.

### Kết quả theo cặp

Tổng hợp các lượt hoàn tất của phiên T3 trước khi bị ngắt. Mỗi dòng là một cặp, load average 1/5/15 phút ở đầu lượt sản phẩm. Lệnh trên tái lập một cặp mỗi bản. Hai lượt thăm dò mất echo kể trên và lượt chỉ có số T0 trước khi ngắt không tính vào bảng. Không chạy thêm cặp sau khi bổ sung kiểm tra lề và chuột khi đổi màn hình.

| VS Code | Load | T0 → sản phẩm (s) | Tỷ lệ | Mẫu | p95 / max (ms) | Byte = ACK | Backlog đỉnh |
|---|---|---|---:|---:|---|---:|---:|
| 1.95.0 | 12,3 / 11,5 / 9,2 | 34,5 → 30,4 | 0,881 | 590 | 66,0 / 117,0 | 78.643.792 | 149.758 |
| 1.95.0 | 13,4 / 12,1 / 10,2 | 38,1 → 29,9 | 0,785 | 595 | 59,2 / 110,8 | 78.643.797 | 148.944 |
| 1.95.0 | 10,2 / 11,3 / 10,1 | 32,1 → 27,6 | 0,859 | 574 | 56,7 / 99,5 | 78.643.776 | 146.821 |
| 1.151.1 | 14 / 12 / 9,6 | 37,1 → 30,8 | 0,829 | 632 | 69,7 / 125,3 | 78.643.834 | 148.958 |
| 1.151.1 | 11,8 / 11,7 / 9,7 | 29,5 → 27,2 | 0,923 | 620 | 54,6 / 107,9 | 78.643.822 | 149.180 |
| 1.151.1 | 10,3 / 11,5 / 9,8 | 29,5 → 27,0 | 0,916 | 626 | 58,0 / 106,1 | 78.643.828 | 147.752 |

**C2 đạt theo [review T2 §4](reviews/terminal-t2.md#4-đánh-giá-c2-phiên-dài)**. Trung vị tỷ lệ là 0,859 và 0,916. Cả sáu cặp dưới 1,15, p95 dưới 80 ms, max dưới 150 ms, backlog dưới 163.840 đơn vị UTF-16. Mã thoát 0, đủ 75 MiB sau chuyển LF thành CRLF cộng 2 byte Enter và một byte mỗi mẫu. Không có echo nào nằm trong phần bỏ qua. Ngưỡng 20 s cũ vẫn bị vượt ở cả hai bản.

C5 tính theo cùng thứ tự, mỗi ô là Δ RSS tính bằng MiB. Số âm phản ánh bộ nhớ được thu hồi so với nền.

| VS Code | Host đỉnh / 15 s | Renderer đỉnh / 15 s / sau GC |
|---|---|---|
| 1.95.0 | 19,6 / 17,9 | 80,5 / 50,1 / −0,4 |
| 1.95.0 | 21,8 / 20,6 | 88,2 / 40,0 / −11,6 |
| 1.95.0 | 20,4 / 18,6 | 87,5 / 36,3 / −11,9 |
| 1.151.1 | 15,2 / −56,4 | 175,7 / 123,6 / 0,7 |
| 1.151.1 | 0,1 / −65,6 | 171,7 / 5,2 / 2,9 |
| 1.151.1 | 15,8 / 5,3 | 163,7 / 0,2 / 0,1 |

**C5 đạt**. Một lượt stable vượt 60 MiB trước GC, còn 0,7 MiB sau GC. Đỉnh renderer dưới 250 MiB. Host dưới ngưỡng 64 MiB lúc đỉnh và 16 MiB sau 15 giây cộng khoảng 12,3 MiB replay theo T1.

## C4 và C6–C8

```bash
LINES=10000 REPEAT=1 LOADS=unicode xvfb-run -a pnpm test:terminal-perf
LINES=10000 REPEAT=1 LOADS=hidden xvfb-run -a pnpm test:terminal-perf
```

| VS Code | C4 có / không điều tiết (s) | C6 MiB/tab 3,5 s / 15 s / sau GC | C7 Δ host đỉnh MiB | C8 replay ms |
|---|---|---|---:|---:|
| 1.95.0 | 6,6 / 5,7 | 14,7 / 13,6 / 8,4 | 96,4 | 81,2 |
| 1.151.1 | 5,1 / 3,8 | 19,5 / 13,9 / 7,7 | 79,3 | 98,2 |

C4 khớp ảnh vùng terminal với bản đối chứng trên từng bản VS Code, 10.564.602 byte và 8.672.442 đơn vị UTF-16 được ACK, không có ký tự thay thế hay bỏ tiền tố ở luồng màu. Unit test riêng so nội dung từng dòng và vị trí con trỏ khi bỏ tiền tố ASCII với các dòng khác nhau. C6–C8 theo [cách đo T2](bench-terminal-t2.md). Cả năm PTY đủ byte và còn dấu cuối sau tải. Reload giữ alternate screen, vị trí con trỏ, kiểu bar không nhấp nháy, chuột drag, phím ứng dụng và bracketed paste. Trở lại shell còn đủ 10.000 dòng.

## C8 và Codex thật

Smoke riêng trên stable 1.151.1 bằng SessionManager, Panel, entry webview và Bash trong thư mục trống. Chỉ harness tạm sao chép auth.json của đăng nhập mặc định vào CODEX_HOME tạm với mode 0400. Unset CLAUDE_CONFIG_DIR, không dùng cấu hình Orca. Chạy CLI chính thức với `--no-daemon -c 'tui.alternate_screen="always"'`. Không gửi prompt, không lưu ảnh hay nội dung PTY thật.

- TUI Codex mở ở 97 × 33, thu còn 74 × 33, chuyển sang tab khác rồi quay lại. Vẫn ở alternate screen, giữ bracketed paste, con trỏ block và độ dài nội dung hiển thị 717 ký tự sau resize và sau chuyển về.
- Reload ở alternate screen, ready đến resize đầu tiên **58 ms**. Sau reload vẫn nhận diện được Codex, ở alternate screen 97 × 33 và bật bracketed paste.
- Lần đầu bấm ■ thấy shell còn sống nhưng vẫn ở alternate screen. Sau khi thêm khôi phục TTY, chạy lại toàn bộ. ■ trả về normal screen với shell sống qua 2,4 s. Đóng tab còn đúng một tab đối chứng rồi dispose. Không có tiến trình sót, không phát sinh managed-daemon. Bản sao và bản gốc auth.json không đổi ở cả hai lượt. Không có dấu hiệu refresh OAuth.

## Ảnh và CSP

```bash
pnpm build
xvfb-run -a -s '-screen 0 1800x1050x24' node test/integration/screenshots.mjs --terminal
WEBGL=1 xvfb-run -a -s '-screen 0 1800x1050x24' node test/integration/screenshots.mjs --terminal
```

Chụp lại sau review T3 trên 1.95.0, Noto Sans Mono có sẵn cho cả editor và terminal, terminal 15 px, lineHeight 1,15. Ảnh cũ dùng DejaVu Sans Mono thiếu glyph tiếng Việt, nên kết luận ban đầu về dấu chưa đúng. Ba ảnh lưu trong repo dùng DOM. Harness kiểm màu viền dưới của tab đang chọn và đo tương phản chữ vàng trên nền trắng Light+ ở DOM (ít nhất 4,5:1). Dữ liệu sử dụng và CLI mô phỏng chỉ nạp vào bản sao extension trong HOME tạm. Không dùng email. Đã kiểm tra dấu tiếng Việt, ký hiệu ✻ và khung trên DOM và WebGL. Log CDP Log/Runtime của các webview, mỗi ô ghi số vi phạm CSP và lỗi webview.

| Theme | DOM | WebGL |
|---|---:|---:|
| [Dark+](reviews/terminal-t3/dark.png) | 0 / 0 | 0 / 0 |
| [Light+](reviews/terminal-t3/light.png) | 0 / 0 | 0 / 0 |
| [High Contrast](reviews/terminal-t3/contrast.png) | 0 / 0 | 0 / 0 |
