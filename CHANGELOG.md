# Nhật ký phiên bản

## 0.1.0 · 2026-12-20

- Quản lý nhiều tài khoản Claude Code, Codex và phiên mặc định Antigravity trong sidebar.
- Hiển thị hạn mức đã dùng, số lượt còn lại, giờ reset và dữ liệu cũ. Thanh trạng thái ưu tiên terminal đang chọn.
- Sau đăng nhập, kiểm tra hạn mức một lần khi quay lại VS Code, kể cả khi tắt cập nhật nền. Vẫn áp dụng thời gian chờ sau lỗi.
- Hiện thêm ngày nếu reset khác ngày hôm nay. Đếm ngược dài dùng ngày và giờ. Tuổi dữ liệu dùng phút, giờ hoặc ngày.
- Giữ nguyên nội dung dòng khi cập nhật nền, bỏ cảnh báo thiếu CLI khi phát hiện lại và xếp Claude trước Codex.
- Mở CLI trong terminal trình soạn thảo, tái sử dụng tab hoặc tạo tab mới theo tài khoản.
- Hỗ trợ bàn phím, sắp xếp theo hạn mức và giao diện tương phản cao.
- Cô lập agy trên POSIX là tính năng thử nghiệm, mặc định tắt. Mẫu Claude HTTP 200 trên máy thật và phép thử đăng nhập agy với keyring tạm vẫn chờ xác minh.
