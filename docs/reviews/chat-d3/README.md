# D3 · Agent Chat 0.4.0 trong Secondary Side Bar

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

| Tern 1.0.0 | Agent Chat 0.4.0 | Nhận xét |
|---|---|---|
| [Reader 480](../tern-ref/reader-480.png) | [Light Modern 480](light-480-reader.png) | Tin người dùng lệch phải, câu trả lời chiếm cả cột. Các dòng kế hoạch, công việc và trợ lý phụ cách nhau 2 px. Biểu tượng sao chép, thời lượng và giờ kết thúc nằm ở chân lượt. |
| [Chào](../tern-ref/welcome.png) | [Dark Modern 320](dark-320-welcome.png) | Cụm chào có logo, tên nhà cung cấp, tài khoản và gợi ý phím. Ô nhập luôn ở đáy. Host chưa cấp phiên bản CLI. |
| [Tab và dock](../tern-ref/reader-320.png) | [320](light-320-welcome.png) · [480](light-480-welcome.png) | Logo thay cho phần chữ lặp tên nhà cung cấp. Ba tab co theo chiều rộng. Hạn mức ở đầu phiên, ngữ cảnh cạnh ô nhập. Model và mode nằm cùng hàng ở cả hai cỡ. |
| [Di chuột lên tin](../tern-ref/user-hover.png) | [320](dark-320-reader.png) | Rê chuột hiện Sao chép, Sửa và giờ gửi. Sửa đưa văn bản về nháp, giữ nguyên lịch sử. |
| [Mở nhóm](../tern-ref/work-open.png) · [Suy nghĩ](../tern-ref/thought-open.png) | [480](light-480-work.png) | Các bước liên tiếp gộp thành một dòng khi xong. Mở nhóm để xem từng bước và mở riêng suy nghĩ. |
| [Kế hoạch](../tern-ref/plan.png) · [Trợ lý phụ](../tern-ref/subagent.png) | [320](dark-320-work.png) | Trợ lý phụ có một dòng trong luồng và một thẻ trong khay. Bấm thẻ để xem danh sách nhiệm vụ. ACP chỉ cung cấp tên, nhiệm vụ và trạng thái. |
| [Cây tệp](../tern-ref/files-tree.png) · [Diff](../tern-ref/diff-inline.png) · [Diff hẹp](../tern-ref/diff-320.png) | [Cây](light-480-tree.png) · [Diff hẹp](light-320-work.png) | Rê chuột lên tổng thay đổi để mở cây. Nền thêm và xóa pha 45% từ màu diff của theme. Mã xuống dòng theo cột. Mở diff dẫn tới trình so sánh của VS Code. |
| [Quyền](../tern-ref/permission-320.png) · [Câu hỏi](../tern-ref/question.png) | [High Contrast 320](contrast-320-permission.png) | Thẻ quyền ở trên ô nhập, bốn nút giữ thứ tự phím 1–4. Câu hỏi dạng văn bản được trả lời trong ô nhập. |
| [Gợi ý tệp](../tern-ref/composer-320.png) | [Gợi ý lệnh](light-320-composer.png) · [Chip](dark-320-permission.png) | Danh sách @ và / mở phía trên dock. Ký hiệu ./ chỉ thư mục phiên. Cảnh báo CLI gọn một dòng. |
| [Lỗi](../tern-ref/error.png) | [480](dark-480-error.png) | Thêm thao tác đổi tài khoản, chỉ hiển thị nội dung lỗi đã lọc. |

So với [D2](../chat-d2/README.md), xem trực tiếp [khay cũ](../chat-d2/dark-320-work.png) và [khay mới](dark-320-work.png), [diff cũ](../chat-d2/light-480-work.png) và [diff mới](light-480-work.png), [High Contrast cũ](../chat-d2/contrast-480-reader.png) và [High Contrast mới](contrast-480-reader.png).

## Chụp lại

Chạy `VSCODE_VERSION=1.106.0 xvfb-run -a pnpm test:visual --chat --review`. Kịch bản ACP giả `ui-long` tạo ảnh quyền. Các trạng thái khác phát lại dữ liệu giả trong tab tạm qua CDP, có thêm bước tìm kiếm, chạy lệnh, trợ lý phụ và lỗi mô phỏng. Hạn mức là dữ liệu minh họa. Thời gian đo lúc phát lại.

Test dùng chuột để hiện thao tác trên tin người dùng và cây tệp. Chỉ ảnh gợi ý lệnh chủ động đặt con trỏ trong ô nhập. Trước khi chụp, test kiểm tra focus, chiều rộng và tràn ngang. Cuối lượt, test khôi phục tab ban đầu, từ chối yêu cầu rồi kiểm tra hai bản diff trong editor. Không chạy CLI thật.

## Kiểm tra hồi quy

- Trên VS Code 1.106.0 và 1.151.1, test bấm chuột vào textarea, kiểm tra focus rồi gửi Ctrl+Esc. Sau khi đóng bộ chọn tài khoản, test trở lại textarea, bấm F1 và chạy “Mở phiên chat trong terminal”. CLI Codex giả xác nhận đúng phiên và thư mục sau khi adapter đã dừng.
- Khi thử cuộn tự động, test đếm số lần đọc nội dung 296 tin cũ qua getter. Sau lần dựng ban đầu, hai lần nối nội dung và hơn một giây chờ đồng hồ không đọc lại tin cũ. Cả cây tệp và bảng hạn mức đều giữ trạng thái mở khi cuộn theo phản hồi.
- Kiểm tra nâng cấp riêng trên cả hai bản bằng hai lần khởi động với cùng dữ liệu VS Code tạm. Lần đầu, driver tạo hai webview editor cùng tên “Agent Chat” và đăng ký serializer. Lần sau, driver chỉ giữ serializer của tab đối chứng. Khi kích hoạt mã giải nén từ VSIX 0.4.0, số tab có viewType kết thúc bằng `agentAccounts.chat` giảm từ 1 xuống 0. Tab đối chứng vẫn mở.
