# Nhật ký phiên bản

## 0.4.0 · 2026-12-21

- Agent Chat nằm cố định trong Secondary Side Bar bên phải. Dùng Ctrl+Alt+B để ẩn hoặc hiện thanh bên mà vẫn giữ phiên. Khi tải lại cửa sổ, Agent Chat khôi phục các tab và tab đang chọn.
- Yêu cầu VS Code từ 1.106.0. Trong Restricted Mode, hai thanh bên chỉ hiện thông báo về độ tin cậy.
- Khi kích hoạt, extension tự đóng các tab editor “Agent Chat” còn sót từ 0.3.0. Nếu vẫn thấy tab trống trước khi extension kích hoạt, bạn có thể đóng tab đó.
- Làm lại giao diện theo kiểu Reader của Tern. Tin của bạn có nút sao chép và sửa. Các bước công việc gộp thành một dòng, có cây tệp, diff nội tuyến và chân lượt. Thẻ quyền nằm trên ô nhập, cạnh khay trợ lý phụ. Chọn model và chế độ ở dưới ô nhập.
- Dùng Ctrl+Esc (Cmd+Esc trên macOS) ngay khi đang nhập chat. Khi Agent Chat hiện, dùng **Agent Accounts → Mở phiên chat trong terminal** trong Command Palette để tiếp tục phiên Claude hoặc Codex đang rảnh.
- Giữ bảng hạn mức và cây tệp mở khi tự cuộn. Chỉ cập nhật các hàng thay đổi trong lúc nhận phản hồi. Che thêm mẫu bí mật và bỏ phần xem trước của tệp nhạy cảm.
- **Chỉ dùng cá nhân.** VSIX chứa Claude Agent SDK. Không phát hành lên Marketplace hoặc phân phối lại công khai.

## 0.3.0 · 2026-12-21

- Thêm Agent Chat qua ACP cho Claude Code, Codex và Antigravity. Mỗi phiên có tab, gói, hạn mức, mô hình, chế độ quyền và chỉ báo ngữ cảnh. Chat cần thư mục tin cậy.
- Bấm tên tài khoản, Ctrl+Esc (Cmd+Esc trên macOS) hoặc nút trên tiêu đề trình soạn thảo để mở theo `agentAccounts.defaultOpenMode`, mặc định là `chat`. Nút 💬 mở chat, ▶ mở terminal. Chấm cạnh 💬 báo tài khoản đang trả lời hoặc chờ quyền.
- Hỗ trợ Markdown, tô màu mã, chèn mã, xem kết quả công cụ và diff, duyệt quyền, xếp một lượt chờ và dừng. Dùng `@` để đính kèm tệp, `/` để chọn lệnh, Alt+K để thêm vùng chọn vào nháp và dán ảnh khi CLI hỗ trợ.
- Nạp lại lịch sử khi khôi phục tab. Claude và Codex có thể tiếp tục phiên trong terminal. Chat agy chỉ hỗ trợ System default trong khi chờ kiểm chứng M2.
- Đồng bộ hạn mức từ ACP và gộp các lượt đọc nền theo tài khoản sau 30 giây, giữ thời gian chờ khi lỗi.
- Chỉ dùng cá nhân do VSIX chứa Claude Agent SDK. Đã kiểm thử trên Linux, chưa kiểm chứng Windows, macOS hoặc Remote.
- Gỡ Agent Terminal và năm cài đặt trong `agentAccounts.terminal` gồm `location`, `renderer`, `scrollback`, `passthroughKeys` và `confirmClose`. Nút ▶ mở terminal VS Code và vẫn dùng `terminal.reuseExisting`.
- Nếu VS Code khôi phục tab Agent Terminal trống sau khi nâng cấp, hãy đóng tab cũ.

## 0.2.0 · 2026-12-21

- Mở Agent Terminal ở cột bên phải theo mặc định. Mỗi tab chạy CLI thật, có hạn mức, đổi tài khoản, khởi động lại, dừng và mở terminal VS Code.
- Thêm tìm kiếm, sao chép, dán, mở liên kết, kéo tệp, phím chuyển tiếp và Alt+K để chèn đường dẫn kèm số dòng. Đồng bộ theme, font và độ tương phản.
- Sửa lỗi chuyển nhầm Ctrl+Z trên AZERTY và Ctrl+L, Ctrl+X trên Dvorak cho VS Code. Các tổ hợp này giờ tới CLI theo mặc định.
- Khi dán bằng chuột giữa trên Linux, panel lọc cả chuỗi điều khiển có thể kết thúc chế độ dán nhiều dòng sớm.
- Giữ màn hình khi chuyển tab và tải lại webview. Sau khi khởi động lại VS Code, có thể mở lại các tab đã kết thúc. Đóng tab sẽ dừng cả tiến trình nền của phiên.
- Chuyển sang terminal tích hợp khi dùng cmd.exe hoặc nếu không tạo được PTY. Có thể chọn chế độ này làm mặc định bằng `agentAccounts.terminal.location`.
- Tắt daemon Codex theo mặc định cho tài khoản cô lập. Đã xác minh parser hạn mức Claude với mẫu HTTP 200 đã lọc.
- Đã kiểm thử trên Linux. Chưa kiểm chứng Windows, macOS và môi trường Remote.

## 0.1.0 · 2026-12-20

- Quản lý nhiều tài khoản Claude Code, Codex và phiên mặc định Antigravity trong sidebar.
- Hiển thị hạn mức đã dùng, số lượt còn lại, giờ reset và dữ liệu cũ. Thanh trạng thái ưu tiên terminal đang chọn.
- Sau đăng nhập, kiểm tra hạn mức một lần khi quay lại VS Code, kể cả khi tắt cập nhật nền. Vẫn áp dụng thời gian chờ sau lỗi.
- Hiện thêm ngày nếu reset khác ngày hôm nay. Đếm ngược dài dùng ngày và giờ. Tuổi dữ liệu dùng phút, giờ hoặc ngày.
- Giữ nguyên nội dung dòng khi cập nhật nền, bỏ cảnh báo thiếu CLI khi phát hiện lại và xếp Claude trước Codex.
- Mở CLI trong terminal trình soạn thảo, tái sử dụng tab hoặc tạo tab mới theo tài khoản.
- Hỗ trợ bàn phím, sắp xếp theo hạn mức và giao diện tương phản cao.
- Cô lập agy trên POSIX là tính năng thử nghiệm, mặc định tắt. Mẫu Claude HTTP 200 trên máy thật và phép thử đăng nhập agy với keyring tạm vẫn chờ xác minh.
