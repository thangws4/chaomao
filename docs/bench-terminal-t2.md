# T2 · Hiệu năng panel nhiều tab

Linux x64, 21-12-2026. DOM 98 × 49, 10.000 dòng, Xvfb với `--ozone-platform=x11` và kiểm tra cửa sổ qua xwininfo. Mỗi ô có hai số là **trung vị / lớn nhất** của ba lượt, tính riêng từng chỉ số. Đối chiếu [C2, C5–C8](reviews/terminal-t0.md#3-hiệu-năng-đánh-giá-và-tiêu-chí-cho-t1) và [N1, N4](reviews/terminal-t1.md). Chạy lần lượt trên 1.95.0 và stable (1.151.1) với HOME tạm và Bash, không dùng đăng nhập thật.

```bash
LINES=10000 REPEAT=1 LOADS=yes,yes,yes xvfb-run -a pnpm test:terminal-perf
REPEAT=3 LOADS=hidden xvfb-run -a pnpm test:terminal-perf
```

## Phiên dài · N4

Cùng renderer, mỗi lượt tạo PTY, bộ đệm host và xterm mới, hủy terminal cũ trước lượt tiếp theo. **Đính chính theo review T2 #1**. Harness chạy không có prompt, bật gom dòng. Prompt OSC 0, marker và replay trong sản phẩm thường tắt nhánh này. Bảng này chỉ mô tả harness cũ. Harness đo tải riêng, không chạy thao tác QuickPick trong lúc đo. Mỗi lượt chạy `yes | head -c 50M`, đo echo và lấy RSS như [T1](bench-terminal-t1.md). Ép GC renderer qua CDP trước mỗi nền và lấy thêm một mẫu sau GC ngay sau mẫu 15 giây. Không ép GC host. Đỉnh lấy mẫu cách 250 ms. RSS gồm cả workbench và có thể thay đổi theo tải máy.

| Bản | Thời gian 3 lượt (s) | C2 giây | p95 echo (ms) | Max echo (ms) | Backlog (UTF-16) |
|---|---|---|---|---|---|
| 1.95.0 | 21,9 · 30,6 · 31,7 | 30,6 / 31,7 | 79,2 / 82,6 | 147,1 / 188,6 | 146.328 / 150.046 |
| 1.151.1 | 23,5 · 21,4 · 21,3 | 21,4 / 23,5 | 49,6 / 57,6 | 104,3 / 124,7 | 148.420 / 149.091 |

**C2 chưa đạt 20 giây ở cả hai bản.** Lượt thứ ba trên 1.95.0 còn vượt ngưỡng echo 80/150 ms. Cả sáu lượt thoát 0, đúng tổng byte và ACK, backlog dưới 163.840. Trước khi gom dòng lặp ở renderer, thời gian ba lượt trên 1.95.0 là 35,9 · 36,1 · 37,9 giây và stable là 30,5 · 32,6 · 36,9 giây. Không thể dùng chênh lệch giữa hai nhóm này để kết luận sản phẩm nhanh hơn. Review đo đường sản phẩm trên 1.95.0 được 34,2 / 35,5 / 35,4 giây. Không dùng kết quả này thay cho C1, C3 hay C4 của T1.

| Bản | Δ host đỉnh (MiB) | Δ host 15 s | Δ renderer đỉnh | Δ renderer 15 s | Δ renderer sau GC |
|---|---|---|---|---|---|
| 1.95.0 | 2,5 / 7,8 | −0,7 / 5,8 | 80,0 / 86,5 | 53,8 / 67,4 | 1,4 / 20,3 |
| 1.151.1 | 29,3 / 34,5 | −1,1 / 28,4 | 153,3 / 161,3 | 11,8 / 18,9 | 12,0 / 18,3 |

**C5 đạt theo trung vị.** Một lượt 1.95.0 vượt 60 MiB renderer sau 15 giây. Một lượt stable tăng 28,4 MiB host sau 15 giây, sát ngân sách 16 MiB cộng replay (khoảng 12,3 MiB). Đỉnh renderer stable 10.000 dòng của T1 đạt sát ngưỡng, có lượt vượt 250 MiB. Sáu lượt trên đều dưới ngưỡng đỉnh.

## Tab thật · N1 và C6–C8

Mỗi lượt mở cửa sổ mới. Dùng SessionManager, Panel và entry webview sản phẩm, cố định kích thước FitAddon trong bundle đo. Chọn tab qua nút của tab strip. Đo C6 từ một tab chưa có scrollback sau GC, tạo đủ năm PTY rồi ghi đầy cả năm và che panel bằng editor khác. Lấy chênh tổng RSS renderer chia năm khi ẩn 3,5 giây, 15 giây, rồi sau GC. C7 đo RSS host so với ngay trước khi ghi đồng thời 20 MiB mỗi PTY lúc ẩn. Kiểm tổng byte kể cả CR do TTY thêm, hiện lại và xem dấu cuối cùng ở cả năm tab.

C8 chạy Bash mô phỏng TUI trong cùng PTY. Đồng hồ bắt đầu từ ready của tài liệu mới và dừng khi host nhận resize sau callback write của snapshot và fit. Kiểm nội dung, alternate screen, chế độ chuột drag, phím ứng dụng và bracketed paste nhiều dòng trước và sau reload. Lịch sử shell vẫn nằm trong headless khi đang ở alternate screen. Ra khỏi alternate screen phải thấy lại đủ 10.000 dòng và dấu cuối.

| VS Code | C6 MiB/tab 3,5 s | C6 MiB/tab 15 s | C6 MiB/tab sau GC | C7 Δ host đỉnh MiB | C8 replay ms |
|---|---|---|---|---|---|
| 1.95.0 | 16,3 / 18,6 | 13,5 / 16,4 | 8,2 / 8,3 | 96,7 / 100,1 | 50,0 / 63,0 |
| 1.151.1 | 19,1 / 21,4 | 12,8 / 13,4 | 7,3 / 7,6 | 68,9 / 97,2 | 39,1 / 64,3 |

**C6–C8 đạt theo trung vị trên cả hai bản.** Stable có một mẫu C6 sau 3,5 giây vượt 20 MiB/tab. Sau 15 giây và sau GC cả sáu lượt đều dưới 20. Trước khi bỏ bốn xterm ẩn, [số đo sau GC với năm xterm](bench-terminal-t1.md#đo-lại-theo-n1-và-n4) là 20,9 và 20,3 MiB/tab. C7 không vượt ngân sách khoảng 129 MiB, 30/30 luồng giữ đủ byte và dấu cuối. C8 dưới 300 ms, giữ mode, paste và lịch sử khi về shell ở cả sáu lượt. Mốc C8 chỉ đo khôi phục TUI đang ở alternate screen. Việc nạp toàn bộ lịch sử khi trở về shell mất thêm thời gian, không nằm trong mốc này.
