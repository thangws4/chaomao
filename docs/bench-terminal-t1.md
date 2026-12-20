# T1 · Đo PTY và webview trên Linux

Ngày 20-12-2026. Ngưỡng theo [review T0 §3](reviews/terminal-t0.md#3-hiệu-năng-đánh-giá-và-tiêu-chí-cho-t1). Kết quả là trung vị của từng chỉ số qua ba lượt. Phân vị của mỗi lượt lấy theo hạng làm tròn lên. Giá trị max trong bảng là trung vị của ba cực đại.

## Tái lập

```bash
for v in 1.95.0 1.151.1; do
  VSCODE_VERSION=$v xvfb-run -a pnpm test:terminal-perf
  VSCODE_VERSION=$v LOADS=hidden xvfb-run -a pnpm test:terminal-perf
done
xvfb-run -a pnpm test:integration
```

Có thể chọn `LINES=10000` hoặc `LINES=1000` và `REPEAT=1` để chạy một lượt. Mỗi lượt có HOME và cửa sổ VS Code riêng. Harness ép X11 bằng `--ozone-platform=x11`, kiểm tra cửa sổ bằng `xwininfo`, tắt giới hạn timer và độ ưu tiên của cửa sổ nền trong phép đo. Dùng DOM 98 × 49, cùng PtyHost, OutputFlow, Replay, screen và writer của sản phẩm. Integration kiểm tra riêng đường đi từ sidebar đến panel thật. CLI tài khoản trong integration là chương trình giả lập. Không dùng credential thật.

- **C1–C3** đo từ `onData` của xterm đến callback `write` chứa ký tự Z do TTY echo. Thử mỗi 25 ms khi không còn mẫu đang chờ. C2 chạy `yes | head -c 50M`. C3 đọc file 20 MiB gồm các dòng 80 chữ a và LF. Đo thời gian từ Enter đến khi Bash thoát và backlog bằng 0. Bash chờ ở lệnh read sau tải để tránh đóng slave khi kernel còn byte chưa đọc. Harness gửi EOF sau khi nhận đủ output và echo, kiểm mã thoát, số byte, số echo và ACK. C2 có 78.643.200 byte sau chuyển LF sang CRLF, thêm 2 byte Enter và một byte cho mỗi echo.
- **C4** đọc 10 MiB gồm SGR 24-bit, chữ CJK, emoji và tiếng Việt. Chia ngẫu nhiên từng chunk PTY trước khi gom batch. Kiểm U+FFFD ở host và webview, đối chiếu tổng ACK và ảnh PNG vùng xterm với cùng tải bỏ pause/resume. Chỉ so ảnh trong bộ nhớ.
- **C5** lấy RSS host qua Node và tổng RSS các renderer của profile tạm qua procfs, mỗi 250 ms, cuối tải và sau 15 giây. Số âm là RSS giảm so với nền, có thể do workbench thu hồi bộ nhớ. Số đỉnh có thể bỏ lỡ biến động giữa các lần lấy mẫu. Ngân sách replay ước tính 12 byte mỗi ô cho 98 × (49 + scrollback), cộng tối đa 1 Mi ký tự ASCII chờ phân tích. Không tính ngân sách này vào ngưỡng renderer.
- **C9** dùng xdotool qua X11. Sau mỗi Ctrl+P và Esc, kiểm tra textarea nhận lại focus, gõ a rồi Enter và yêu cầu CLI giả lập xác nhận đúng một ký tự. Lặp ba lần trong mỗi phiên kiểm tra.

## C1–C5 và C9 · T1

Các cặp số độ trễ là p95 / max, tính bằng ms. Backlog gồm cả phần chờ gửi, đo bằng số đơn vị UTF-16.

| VS Code | Dòng | C1 mẫu | C1 rảnh | C2 yes | C2 giây | C2 backlog đỉnh | C3 MiB/s | C3 p95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1.95.0 | 1.000 | 201 | 2,8 / 4,5 | 36,2 / 57,0 | 16,0 | 145.180 | 16,6 | 18,6 |
| 1.95.0 | 10.000 | 202 | 3,0 / 8,8 | 41,9 / 59,5 | 17,3 | 147.073 | 18,5 | 17,5 |
| 1.151.1 | 1.000 | 201 | 2,1 / 6,0 | 30,1 / 69,1 | 13,9 | 142.668 | 21,3 | 21,4 |
| 1.151.1 | 10.000 | 202 | 2,3 / 5,3 | 41,3 / 60,9 | 17,1 | 146.305 | 17,7 | 21,6 |

C2 thoát 0, đủ byte và ACK ở cả 12 lượt, không vượt 163.840 đơn vị. C4 khớp 12/12 cặp ảnh, không có U+FFFD. Mỗi lượt nhận 10.564.602 byte và ACK đủ 8.672.442 đơn vị UTF-16. C9 đạt trên cả hai bản.

| VS Code | Dòng | C5 Δ đỉnh host / renderer (MiB) | C5 Δ sau 15 s host / renderer (MiB) |
|---|---:|---:|---:|
| 1.95.0 | 1.000 | +4,8 / +46,5 | +1,9 / −25,4 |
| 1.95.0 | 10.000 | +5,4 / +59,5 | +2,3 / −4,3 |
| 1.151.1 | 1.000 | +26,4 / +223,9 | −52,8 / −70,8 |
| 1.151.1 | 10.000 | +7,8 / +236,5 | −51,7 / −35,4 |

C1–C5 đạt theo trung vị. Một lượt 1.151.1 với 10.000 dòng tăng 287,5 MiB renderer lúc đỉnh. Khi thăm dò ban đầu bằng cách liên tục hủy và tạo xterm trong một renderer, C2 ở 10.000 dòng trên 1.95.0 mất 23,0 giây theo trung vị. Trong lúc chạy đồng thời nhiều tải, C2 và C3 trên stable cũng có lượt vượt ngưỡng. Bảng dùng cửa sổ mới cho từng lượt như spike và chạy tuần tự. Cần theo dõi thêm ở phiên dài khi triển khai nhiều tab.

## C6–C8 · Đo trước cho T2

Dùng năm terminal trong cùng một webview thử nghiệm, mỗi terminal một PTY và 10.000 dòng scrollback. Kết quả này chưa kiểm tra tab strip sản phẩm. Đo C6 so với một terminal trống cả ở 3,5 giây theo spike lẫn sau 15 giây theo C5. C7 đo mức tăng RSS host so với ngay trước khi bắt đầu ghi đồng thời. C8 dùng Bash phát các mode của TUI, giữ PTY sống khi nạp lại webview. Đồng hồ bắt đầu khi tài liệu mới báo sẵn sàng và dừng sau ACK của snapshot.

| VS Code | C6 Δ renderer MiB/tab sau 3,5 s / 15 s | C7 Δ host đỉnh MiB | C8 replay ms |
|---|---:|---:|---:|
| 1.95.0 | +31,0 / +30,3 | +88,7 | 224,5 |
| 1.151.1 | +33,3 / −4,5 | +47,4 | 156,6 |

C6 vượt 20 MiB/tab ở mốc 3,5 giây trên cả hai bản và vẫn vượt sau 15 giây trên 1.95.0. C7 đủ byte và dấu cuối ở cả năm phiên sau khi hiện lại, đỉnh dưới ngân sách. C8 giữ alt screen, mouse drag, phím ứng dụng và bracketed paste nhiều dòng. Một lượt 1.95.0 mất 341 ms, vượt 300 ms dù trung vị đạt. Phép đo thử nhiều phiên có lúc chạy cùng phép đo đơn. Cần đo lại độc lập khi có tab thật ở T2.

### Đo lại theo N1 và N4

C5 stable 10.000 dòng **đạt sát ngưỡng theo trung vị**, từng lượt có thể vượt ngưỡng. Không dùng số −4,5 MiB/tab ở trên để kết luận C6 đạt. Trước khi chuyển sang tab T2, chạy lại `REPEAT=1 LOADS=hidden xvfb-run -a pnpm test:terminal-perf` với năm xterm. Dùng CDP HeapProfiler.collectGarbage trên workbench và các iframe trước khi lấy nền và sau mẫu 15 giây. Không ép GC host. RSS sau GC vẫn gồm bộ nhớ ngoài JS và vùng chưa trả lại OS.

| Bản | 3,5 s | 15 s | Sau GC (MiB/tab) |
|---|---:|---:|---:|
| 1.95.0 | 29,1 | 26,7 | 20,9 |
| 1.151.1 | 34,0 | 28,0 | 20,3 |

Cả hai vượt 20. Chạy phiên dài bằng `REPEAT=1 LOADS=yes,yes,yes LINES=10000 xvfb-run -a pnpm test:terminal-perf` để hủy và tạo lại terminal sau từng lượt trong cùng renderer. Ghi cả đỉnh và số sau GC. Xem kết quả cùng phép đo tab thật ở T2.
