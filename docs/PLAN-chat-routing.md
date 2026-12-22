# Một cuộc hội thoại, nhiều tài khoản

Phạm vi: Agent Chat ở thanh bên phải; sidebar tài khoản bên trái vẫn là nơi duy nhất hiển thị gói, usage và thời gian reset. Tài khoản khả dụng là các tài khoản CLI đã được cấu hình trên host hiện tại. Không đổi cơ chế xác thực, trust hay giới hạn cô lập Antigravity.

## Trải nghiệm đã chốt

- **Đầu cuộc hội thoại:** tên cuộc hội thoại, nút `Tài khoản chính ▾` (logo provider, nhãn tài khoản, trạng thái ngắn nếu lỗi/hết hạn mức), nút `Trợ lý phụ (n)`, menu `⋯` cho phiên mới, lịch sử và terminal. Ở 320 px, nút trợ lý phụ và menu giữ icon có nhãn bàn phím. Account picker nhóm theo provider, tìm theo nhãn, có trạng thái `Đang dùng`, `Hết hạn mức`, `Cần đăng nhập`. Không vẽ lại đồng hồ reset hoặc thanh usage trong chat.
- **Một tab = một cuộc hội thoại**, không phải một tài khoản. Tài khoản chính quyết định các lượt tiếp theo; đổi tài khoản không tạo tab mới hoặc xóa lịch sử. Dòng chuyển giao trong lịch sử cho biết lượt sau do tài khoản nào xử lý. Các tab vẫn dùng để tách những công việc độc lập.
- **Hết hạn mức:** chỉ khi CLI trả lỗi quota đã phân loại, hiện `Đổi tài khoản` cạnh lỗi. Không coi 429 tạm thời hoặc số liệu polling cũ là đã hết quota. Mở bộ chọn tài khoản, không tự đổi và không tự gửi lại lượt lỗi. Có thể giữ hoặc chép yêu cầu cũ vào nháp để người dùng sửa/gửi lại. Hết một tài khoản không dừng các trợ lý phụ đang dùng tài khoản khác.
- **Trợ lý phụ:** agent chính có thể đề xuất việc con; người dùng xem nhiệm vụ, chọn tài khoản riêng cho từng việc, rồi duyệt chạy. Cho phép sửa mô tả hoặc từ chối. Mỗi thẻ có tên việc, provider/tài khoản, trạng thái, hủy và mở hội thoại con. Các thẻ do CLI tự tạo vẫn chỉ để quan sát, đánh dấu `Do CLI quản lý`; không cung cấp kênh đổi tài khoản cho chúng.

## R1 — Tách cuộc hội thoại khỏi phiên CLI

Hiện tại `ChatView` lưu `{ account, session }` trên mỗi tab và `ChatTabs` khôi phục theo dấu vân tay tài khoản + cwd + sessionId. Tách hai lớp:

- `Conversation`: id nội bộ, cwd, nháp và model hiển thị của các đoạn theo thứ tự. Mỗi đoạn có nguồn (provider + owner), khóa phiên riêng và phạm vi item. Dùng id theo đoạn để hai ACP session có mục `0` không ghi đè nhau, kể cả khi nhận patch muộn. Webview không nhận ID phiên ACP, credential hay đường dẫn home.
- `Session`: giữ adapter, quyền, hàng đợi và môi trường riêng như hiện tại. Khi đổi tài khoản, mở phiên mới hoặc nạp lại đoạn đã tồn tại **chỉ khi** owner, provider và cwd đều khớp. Không thử `session/load` của tài khoản A trên B. Hoãn đổi khi đang nhận câu trả lời, đang chờ quyền hoặc có yêu cầu vào hàng đợi; cho phép người dùng dừng trước. Nếu mở phiên mới thất bại, giữ cuộc hội thoại, nháp và trạng thái đoạn cũ; không tự chạy lại việc.
- **Lịch sử thấy được không đồng nghĩa với ngữ cảnh mà CLI mới biết.** Mặc định không gửi nội dung đoạn cũ sang tài khoản khác. Cung cấp `Chọn ngữ cảnh chuyển giao`: người dùng chọn/xem trước và sửa mô tả công việc, các trích đoạn cần thiết hoặc đường dẫn; phần họ xác nhận chỉ đi kèm lượt tiếp theo của tài khoản đích. Không gửi tự động thinking, output công cụ, ảnh, tệp đính kèm, quyền hay token. Bỏ chuyển giao nếu người dùng không muốn. Không phát lại bất kỳ tool call nào.
- Nâng schema lưu tab: bản cũ được đọc thành cuộc hội thoại một đoạn; lưu bằng cơ chế của VS Code, ưu tiên chỉ giữ tham chiếu phiên theo owner và siêu dữ liệu, không sao chép transcript đầy đủ sang kho mới. Nạp lịch sử theo đoạn khi cần; phần không nạp được có thông báo và không chặn sử dụng đoạn đang chọn. Khi xóa tài khoản, đóng đoạn đang chạy của nó và không khởi động lại; giữ các đoạn thuộc tài khoản còn hợp lệ. `Mở trong terminal` chỉ mở đúng đoạn đang chọn.

## R2 — Điều phối trợ lý phụ bằng host

- Dùng một kênh đề xuất độc lập với subagent gốc của CLI. Ưu tiên công cụ MCP cục bộ **chỉ tạo đề xuất** nếu adapter hỗ trợ `mcpServers` trên `session/new`/`session/load`. Thử khả năng trên cả ba provider bằng fake ACP trước. Công cụ không được khởi chạy, cấp quyền, chọn tài khoản hoặc ghi tệp; chỉ nhận tên/nhiệm vụ/đích đã validate, đưa ra thẻ chờ. Adapter không hỗ trợ công cụ vẫn có nút tạo việc thủ công; báo rõ khả năng theo phiên, không coi sự kiện `subagent_update` là sự kiện điều phối. Không phân tích output ANSI hoặc suy ra đề xuất từ văn bản agent tự do.
- Sau khi người dùng nhấn **Chạy** trên đề xuất, host kiểm lại trust/cwd, tài khoản đang sẵn có, trạng thái đề xuất, nội dung nhiệm vụ đã duyệt và chống bấm hai lần. Tạo `Session` ACP riêng bằng `launchSpec(account)` cho mỗi việc đã duyệt. Không sao chép env/quyền giữa phiên. Cùng thư mục có thể chạy đọc/phân tích song song; phân công ghi sửa trên vùng chồng nhau phải cảnh báo và không chạy đồng thời. Chặn lặp vô hạn: phiên con không có công cụ đề xuất tiếp. Có giới hạn số việc chờ và số việc chạy cùng lúc.
- Lời đáp của trợ lý phụ lưu trong nhánh của cuộc hội thoại. Người dùng có thể xem riêng hoặc chọn **Đưa kết quả vào nháp chính**; không tự chuyển toàn bộ bản ghi hay tự gọi lượt mới. Nếu cần gửi tiếp sang khác tài khoản/provider, người dùng xem trước phần nội dung sẽ chuyển. Quyền luôn hiển thị với đúng tên việc và tài khoản; không dùng lựa chọn của phiên chính để duyệt cho phiên con.
- Đóng cuộc hội thoại, thu hồi Workspace Trust hoặc xóa tài khoản phải dừng đúng các phiên liên quan. Hủy một trợ lý phụ không hủy các việc khác. Sau reload không tự khởi chạy lại nhiệm vụ đã duyệt nhưng chưa kết thúc; chỉ mở lại kết quả hoặc cho phép người dùng giao lại rõ ràng.

## Cổng nghiệm thu

| Vòng | Kiểm thử bằng agent giả trên VS Code |
|---|---|
| Thanh chat | Không lặp quota ở chat; số liệu ACP vẫn cập nhật ở sidebar trái; terminal/lịch sử và header 320/480 px hoạt động. |
| R1 | A báo hết quota → chọn B cùng provider hoặc khác provider → vẫn một cuộc hội thoại và hai đoạn; context chỉ được gửi khi xác nhận. A có quyền/chunk đến muộn không làm thay đổi B; không tự phát lại prompt. Reload/đổi hoặc xóa tài khoản giữ đúng phần hợp lệ. |
| R2 | Hai đề xuất, hai tài khoản, hai adapter/env riêng. Từ chối không mở tiến trình; duyệt hai lần chỉ chạy một lần. Thẻ quyền/hủy đúng việc. Một account hết quota không ảnh hưởng các việc khác; không rò handoff, không chạy lại sau reload, không điều phối trong Restricted Mode. |

Thay đổi này không yêu cầu dùng provider thật để thử hoặc cài ngay vào VS Code người dùng. Sau khi R1/R2 đóng gói, cần review riêng về vòng đời phiên, dữ liệu chuyển giữa tài khoản và quyền trước khi cập nhật bản cài.
