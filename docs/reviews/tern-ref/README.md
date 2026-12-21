# Mẫu chat ACP của Tern 1.0.0

Ảnh chụp trực tiếp cửa sổ Tern Linux `02e75c1` trên Xvfb 1400 × 900, Vulkan llvmpipe, giao diện sáng, tiếng Anh. Ảnh có hậu tố 320 và 480 lấy đúng vùng cửa sổ sau khi đổi kích thước bằng X11, cao 900 px. Giữ nguyên ảnh, kể cả những chỗ nhãn bị cắt. Xem [quyết định cho webview](../../design-tern.md).

| Ảnh | Cần quan sát |
|---|---|
| [welcome](welcome.png) | Tên và phiên bản agent ở giữa, ô nhập ngay dưới, model Small và mode Manual. |
| [thinking-live](thinking-live.png) | Dòng Thinking…, thời gian và nội dung đang đến. |
| [running](running.png) | Working, các bước, lệnh đang chạy, kế hoạch hiện tại, khay Review, ngữ cảnh 38% và nút Dừng. |
| [thought-folded](thought-folded.png) | Nhóm đang mở, dòng Thought for 4s còn đóng. |
| [plan](plan.png) | Todo 2/3 mở, hai mục gạch ngang và một mục đang làm. |
| [thought-open](thought-open.png) | Hai đoạn suy nghĩ, chữ nghiêng dưới đầu mục. |
| [subagent](subagent.png) | Chọn Review trên khay để xem hội thoại con chỉ đọc, có Task và Back. |
| [roster](roster.png) | Danh sách mở bằng `/agents`, chi tiết nhiệm vụ bên phải. |
| [reader](reader.png) | Lượt xong, Worked for… thu gọn còn các dòng xem trước, Markdown, mã và chân lượt khi rê chuột. |
| [user-hover](user-hover.png) | Sao chép, sửa và giờ gửi ngay dưới tin người dùng. |
| [work-open](work-open.png) | Reader mở nhóm, thấy riêng Todo, Thought, Read, Grep, Edit, Task và Bash. |
| [files-tree](files-tree.png) | Rê trên +2 −1 mở cây tệp với tổng từng tệp. |
| [diff-inline](diff-inline.png) | Mở Edit tại chỗ, có số dòng, dấu, màu dòng và màu đoạn đổi. |
| [diff-review](diff-review.png) | Nhấn tổng thay đổi để xem Recorded changes một cột kèm cây tệp. |
| [diff-split](diff-split.png) | Cùng bản ghi, Before và After cạnh nhau. |
| [spine](spine.png) | Cùng lượt như work-open, cột trái dành cho đường nối, avatar và biểu tượng. |
| [console](console.png) | Cùng lượt, chữ đơn cách, dấu nhắc và thanh nhập kiểu terminal. |
| [permission](permission.png) | Quyền chạy lệnh, ba lựa chọn sát ô nhập và thông báo ở góc trên. |
| [question](question.png) | Biểu mẫu chọn một định dạng do `elicitation/create` yêu cầu. |
| [error](error.png) | Request failed, mã lỗi và diễn giải sau khi từ chối lệnh và hủy biểu mẫu. |
| [reader-480](reader-480.png) | Lặp lại kịch bản ở 480 px, tin người dùng vừa một dòng. |
| [reader-320](reader-320.png) | Cùng lượt ở 320 px, tin và mã xuống dòng. |
| [diff-320](diff-320.png) | Số dòng giữ nguyên khi mã dài xuống dòng. |
| [composer-320](composer-320.png) | Nháp và kết quả gợi ý tệp bằng `@tim`. |
| [permission-320](permission-320.png) | Nút Allow once bị cắt ở mép phải. Webview cần cho nút xuống hàng. |

## Cách thu

1. Dùng môi trường rỗng, đặt HOME, các thư mục XDG, TMPDIR, TERN_CONFIG_DIR và TERN_DAEMON_SOCKET trong thư mục tạm riêng. Đặt `LIBGL_ALWAYS_SOFTWARE=1`, dùng `xvfb-run` màn hình 24 bit. Bỏ qua đăng nhập và từ chối quản lý omp.
2. Trong Settings › Agents › Custom agents, thêm `demochat`, tên `Demo ACP`, command tuyệt đối trỏ tới trình chạy Node cục bộ. Tệp `settings.json` ghi mảng `agents.custom` với các trường `id, name, command, args, env`. Chọn công cụ riêng của agent. Bật Fold work và Fold thinking, giữ Thought lines ở 1. Khi mở lần đầu, Reader và Fold work đã bật, Fold thinking đang tắt.
3. Dùng bản sao tạm của [agent giả](../../../test/fakes/acpAgent.mjs) và cơ chế [nạp kịch bản](../../chat-contracts.md). Bỏ kiểm tra bắt buộc capabilities rỗng cho client Tern, dùng thông tin khởi tạo Demo ACP 1.0.0, bỏ phát các thông báo thử auth, thêm mode vào configOptions và chỉ nhận prompt sau khi chọn Manual. Mở bằng `tern new tab --cwd "$PROJECT" -- "$TERN" acp demochat --mode default` rồi `tern focus` theo khối vừa tạo.
4. Kịch bản tạm dựa trên ví dụ đồng hồ của [ui-long](../../../test/fakes/scenarios/ui/conversation.mjs). Phát plan, hai đoạn thought, Read/Grep/Edit, diff của `src/timer.ts`, usage, `subagent_spawned`, tin con, Bash, rồi kết thúc tool và trợ lý phụ, cập nhật plan và trả lời bằng Markdown. Tạm dừng trước khi kết thúc để mở từng khối nên các đồng hồ trong ảnh bao gồm thời gian chờ chụp. Lượt sau yêu cầu quyền chạy lệnh (chọn Reject), hỏi định dạng (chọn Cancel) và báo lỗi giả. Mọi kết quả lệnh, sửa mã, kiểm thử và hoạt động của Review đều do kịch bản mô phỏng. Tệp rỗng trong thư mục thử phục vụ gợi ý @.
5. Chuyển kiểu bằng các lệnh Chat style trong palette. Dùng xdotool thao tác và ffmpeg x11grab ghi PNG. Dừng cửa sổ, `tern daemon stop`, kết thúc Xvfb và xóa môi trường tạm. Không cần CLI nhà cung cấp, tài khoản hay adapter tải qua npm. Ảnh biểu mẫu và hội thoại con minh họa tính năng của Tern, xem giới hạn dữ liệu D2 trong đặc tả.
