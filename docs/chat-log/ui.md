# C5 · Giao diện chat · 2026-12-21

Áp dụng [PLAN-chat §6](../PLAN-chat.md) và [hợp đồng C1](../chat-contracts.md). Chỉ thay tệp thuộc nhánh ui. Không thêm dependency. Người gộp kiểm thông báo giấy phép của markdown-it, các gói phụ thuộc được bundle và highlight.js ở C6.

## Kết quả

- Tab theo tài khoản kèm trạng thái, quota và đếm ngược theo v1, mode, model, lịch sử và chuyển sang terminal theo khả năng của phiên. Nút đổi tài khoản mở phiên mới cùng thư mục.
- Markdown dùng token của markdown-it với HTML tắt. Preact dựng các phần tử cho phép, không tải ảnh trong phản hồi. Chỉ dùng màu và phông của VS Code, codicons và biểu tượng provider v1. Khối mã có highlight, sao chép và chèn vào vùng chọn. Thẻ công cụ có vị trí, kết quả và số dòng thêm, xóa. VS Code mở diff gốc từ hai tài liệu ảo.
- Kế hoạch, suy nghĩ thu gọn, trợ lý phụ, đăng nhập, lỗi và thông báo. Đưa focus vào yêu cầu quyền đầu tiên, phím 1–4 theo thứ tự gốc. Host xác nhận riêng lựa chọn luôn cho phép. Codex có cảnh báo từ chối có thể hủy lượt.
- Nháp và tệp riêng cho từng tab. Tìm tệp theo @ có giới hạn và cache, gợi ý lệnh /, dán ảnh theo capability, chip tệp hoặc vùng chọn cần bấm để đính kèm. Alt+K đưa văn bản vào nháp. Giữ một lượt chờ, không gửi steering. Chỉ xóa phần nháp host đã nhận. Thêm hai message riêng UI là copy và submitted.
- Mỗi trang tối đa 300 mục. Cố định điểm cuối trang khi cuộn lên, cho phép quay lại cuối. Vùng aria-live chỉ nhận tin trợ lý hoàn chỉnh. C1 đã sửa các finding chung của [review C1](../reviews/chat-c1.md) trước khi tách nhánh. C5 giữ kiểm thử m3 khi gửi đồng thời với đổi tab. Khi xem ảnh lần đầu phát hiện màu code bị chìm ở High Contrast, đã sửa và chụp lại.

## Phạm vi và kiểm tra

- Chọn phân trang theo đề bài C5 thay cho ảo hóa liên tục ở §5. Giới hạn highlight ở 50.000 ký tự mỗi khối để tránh khóa luồng giao diện, vẫn hiển thị mã dài dạng văn bản. Sao chép và chèn tối đa 100.000 ký tự mỗi thao tác. Sidebar, defaultOpenMode và refresh sau lượt thuộc C6 theo §8 và bảng quyền sửa.
- Chỉ dùng agent giả stdio, HOME và workspace tạm, Xvfb và --ozone-platform=x11. Không smoke, chạy CLI hay adapter thật, truy cập credential, đăng nhập hoặc refresh OAuth. Giữ nguyên runner chung. Do host.mjs mặc định khởi động hai adapter thật trước suite, các lần chạy C5 dùng NODE_OPTIONS với hook Node tạm bỏ duy nhất lời gọi checkBundles trong bộ nhớ. Kết quả dưới đây không kiểm chứng initialize hai adapter. Lệnh mặc định không có hook vẫn chạy bước đó.
- pnpm typecheck, pnpm lint, pnpm test và pnpm build đều đạt. Vitest có 149 test đạt và 1 bỏ qua theo nền tảng.
- Chụp bằng xvfb-run -a node test/integration/screenshots.mjs --chat sau build trên 1.95.0. [Dark+](../reviews/chat-c5/dark.png), [Light+](../reviews/chat-c5/light.png), [High Contrast](../reviews/chat-c5/contrast.png) đều có phiên dài, tool, diff và quyền. CDP ghi nhận 0 lỗi CSP và 0 lỗi webview. Các cửa sổ quota và tên gói trên ảnh là dữ liệu tổng hợp do test gửi qua patch vì agent giả agy không có quota tài khoản. Mở trong terminal bị vô hiệu hóa theo canResume của agy.
- xvfb-run -a pnpm test:integration đạt trên VS Code 1.95.0 và stable 1.151.1 với phạm vi agent giả nêu trên. Đã kiểm tra hai bản diff, cột mở diff, undo sau chèn, cấu hình Enter, lệnh và tệp, ảnh, hàng đợi gửi, rút quyền theo ID, reload và dọn tiến trình. Kiểm tra ps sau cùng không còn tiến trình thử nghiệm hay adapter của C5.
