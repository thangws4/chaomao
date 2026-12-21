# D2 · Reader trong Secondary Side Bar

Ảnh chụp trực tiếp phần thân view của VS Code 1.106.0 trên Linux, mức thu phóng 100%. Test kéo vạch chia của workbench và kiểm tra `innerWidth` trước khi chụp. Mỗi cột ứng với một theme và chiều rộng thực của webview.

| Trạng thái | Dark Modern 320 | Dark Modern 480 | Light Modern 320 | Light Modern 480 | High Contrast 320 | High Contrast 480 |
|---|---|---|---|---|---|---|
| Chào | [320](dark-320-welcome.png) | [480](dark-480-welcome.png) | [320](light-320-welcome.png) | [480](light-480-welcome.png) | [320](contrast-320-welcome.png) | [480](contrast-480-welcome.png) |
| Lượt đã xong | [320](dark-320-reader.png) | [480](dark-480-reader.png) | [320](light-320-reader.png) | [480](light-480-reader.png) | [320](contrast-320-reader.png) | [480](contrast-480-reader.png) |
| Đang làm và diff | [320](dark-320-work.png) | [480](dark-480-work.png) | [320](light-320-work.png) | [480](light-480-work.png) | [320](contrast-320-work.png) | [480](contrast-480-work.png) |
| Cây tệp | [320](dark-320-tree.png) | [480](dark-480-tree.png) | [320](light-320-tree.png) | [480](light-480-tree.png) | [320](contrast-320-tree.png) | [480](contrast-480-tree.png) |
| Quyền | [320](dark-320-permission.png) | [480](dark-480-permission.png) | [320](light-320-permission.png) | [480](light-480-permission.png) | [320](contrast-320-permission.png) | [480](contrast-480-permission.png) |
| Gợi ý lệnh | [320](dark-320-composer.png) | [480](dark-480-composer.png) | [320](light-320-composer.png) | [480](light-480-composer.png) | [320](contrast-320-composer.png) | [480](contrast-480-composer.png) |
| Thông báo và lỗi | [320](dark-320-error.png) | [480](dark-480-error.png) | [320](light-320-error.png) | [480](light-480-error.png) | [320](contrast-320-error.png) | [480](contrast-480-error.png) |

## Đối chiếu với Tern

| Khối | Ảnh Tern | D2 | Lựa chọn giao diện |
|---|---|---|---|
| Phiên, tài khoản, hạn mức | [Reader 480](../tern-ref/reader-480.png) | [480](light-480-reader.png) | Giữ tab và nút thêm riêng. Hàng dưới có gói và thanh 3 px. Hover hoặc focus để đọc số liệu và thời điểm đặt lại. |
| Chào | [Welcome](../tern-ref/welcome.png) | [320](dark-320-welcome.png) | Tên và logo ở giữa, kèm tài khoản và phím tắt. Dock giữ vị trí dưới cùng. Host chưa cung cấp phiên bản CLI. |
| Tin người dùng | [Hover](../tern-ref/user-hover.png) | [480](light-480-reader.png) | Nền nhẹ, lệch phải. Ảnh dùng focus bàn phím để hiện nút. Sửa đưa văn bản về nháp, giữ lịch sử. |
| Trả lời, mã, chân lượt | [320](../tern-ref/reader-320.png) · [480](../tern-ref/reader-480.png) | [320](light-320-reader.png) · [480](dark-480-reader.png) | Lề 10–12 px để dành chỗ cho mã. Có thêm Chèn. Chỉ tính thời lượng khi quan sát được đầu và cuối. |
| Công việc | [Mở](../tern-ref/work-open.png) · [Gộp](../tern-ref/reader.png) | [Mở](dark-480-work.png) · [Gộp](light-480-reader.png) | Gộp hết các bước liền nhau thành một dòng. Tách plan và trợ lý phụ theo vị trí trong luồng ACP. |
| Suy nghĩ | [Đóng](../tern-ref/thought-folded.png) · [Mở](../tern-ref/thought-open.png) | [Đóng](light-480-permission.png) · [Mở](light-320-work.png) | Mặc định đóng kể cả khi đang nhận thêm văn bản. |
| Cây và diff | [Cây](../tern-ref/files-tree.png) · [Inline](../tern-ref/diff-inline.png) · [320](../tern-ref/diff-320.png) | [Cây](light-480-tree.png) · [320](dark-320-work.png) | Tính tổng theo lần sửa. Mã xuống dòng trong một cột. Mở diff dùng trình so sánh của VS Code. |
| Kế hoạch và trợ lý phụ | [Plan](../tern-ref/plan.png) · [Subagent](../tern-ref/subagent.png) | [480](light-480-work.png) | Checklist chỉ đọc, khay dẫn tới nhiệm vụ. Hợp đồng chỉ cấp tên, nhiệm vụ và trạng thái. |
| Quyền và câu hỏi | [Quyền](../tern-ref/permission-320.png) · [Câu hỏi](../tern-ref/question.png) | [320](contrast-320-permission.png) | Bốn nút xuống hàng, giữ thứ tự gốc và phím 1–4. Câu hỏi dạng quyền dùng cùng thẻ. Markdown trả lời bằng nháp. |
| Ô nhập | [Gợi ý tệp](../tern-ref/composer-320.png) | [Gợi ý lệnh](light-320-composer.png) · [Chip](dark-320-permission.png) | Danh sách @ và / mở phía trên dock. Dùng đường dẫn tương đối ./ vì cwd ở host. Luôn giữ cảnh báo CLI. |
| Lỗi | [Error](../tern-ref/error.png) | [480](dark-480-error.png) | Thêm thao tác đổi tài khoản, chỉ hiển thị nội dung lỗi đã lọc. |

## Chụp lại

Chạy `VSCODE_VERSION=1.106.0 xvfb-run -a pnpm test:visual --chat --review`. Ảnh quyền lấy từ kịch bản ACP giả `ui-long`. Các trạng thái khác phát lại dữ liệu agent giả trong tab tạm qua CDP, bổ sung bước tìm kiếm, chạy lệnh, trợ lý phụ và lỗi mô phỏng. Hạn mức là dữ liệu minh họa. Thời gian trên ảnh đo lúc phát lại. Test khôi phục tab ban đầu rồi từ chối yêu cầu và kiểm tra cả hai bản diff trong editor. Không chạy CLI thật.
