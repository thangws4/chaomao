# Nhật ký phiên bản

## 0.10.1

- Lịch sử phiên và Agent map hoạt động đúng khi bạn mở dự án qua một liên kết (symlink).
- Trên Windows, Agent map nhận ra file kết quả có đường dẫn ổ đĩa và không đọc file qua liên kết.

## 0.10.0

- Extension đổi tên từ Agent Accounts thành **Chaomao** và có logo mới: chim chào mào. Tài khoản, phiên chat và cài đặt giữ nguyên.

## 0.9.2

- Khi chọn tài khoản để giao việc, agent chính thấy rõ hạn mức nào là 5 giờ, hạn mức nào là tuần.
- Khi máy hết file descriptor, việc mở CLI báo lỗi thay vì làm hỏng tiến trình extension.

## 0.9.1

- Đánh dấu câu trả lời bằng nút bookmark cạnh nút sao chép. Nút bookmark trên thanh đầu, hoặc **⋯ → Bookmarks**, liệt kê các câu trả lời đã đánh dấu và đưa bạn tới đúng chỗ. Dấu còn nguyên sau khi tải lại cửa sổ.
- **⋯ → Maximize or restore chat** phóng to chat ra cả cửa sổ và thu lại.
- Menu của tài khoản ở thanh bên được thiết kế lại: gọn, nằm ngay dưới nút **⋯**, có nhóm và không đẩy nội dung thẻ.
- Menu và hộp thoại chọn tự đóng khi bấm ra chỗ khác. Hộp thoại đang có nội dung bạn sửa thì không.

## 0.9.0

- **Manage plugins** (trong **⋯** hoặc gõ `/plugins`): tìm, cài, bật tắt, cập nhật, gỡ plugin và quản lý marketplace cho tài khoản của hội thoại. Claude có thêm phạm vi cài, plugin có sẵn và tùy chọn của plugin. Codex và Antigravity có các thao tác mà CLI của chúng hỗ trợ. Sau khi thay đổi, bấm **Restart** để mở lại đúng phiên với plugin mới.
- Kế hoạch của Claude mở thành một tab trong editor. Bôi chọn một đoạn để bình luận rồi gửi lại từ thẻ **Accept this plan?**. Có thể chấp nhận và chuyển sang Auto ngay trên thẻ.
- Thẻ xin quyền được thiết kế lại: câu hỏi rõ ràng, lệnh nằm trong khối mã kèm mục đích, các lựa chọn xếp dọc. Ô cuối cùng từ chối yêu cầu và nói cho agent biết cần làm gì thay thế.
- Đổi model, effort và mode được cả khi agent đang trả lời.
- Bước chạy lệnh hiện mục đích, lệnh và kết quả rút gọn; **Open in editor** mở kết quả trong editor.
- Tab mang tên theo tin nhắn đầu tiên. Thanh đầu có tổng số dòng đã thay đổi trong hội thoại; bấm vào để xem từng tệp.
- Codex: plugin cài riêng cho một tài khoản không còn mất khi extension chép lại config.toml chung.
- Ô chọn trong **Agent map** và thẻ câu hỏi không còn bị kéo cao; viền focus ôm đúng ô và ô thẳng hàng với dòng chữ đầu.

## 0.8.0

- Kết quả của tác vụ có thể tự quay về agent chính. Bật **Send results back to the main agent** trong **Agent map**; agent chính nhận một tin gộp khi các tác vụ xong rồi làm tiếp. Mặc định tắt, tối đa 5 lượt tự động sau mỗi tin của bạn.
- **Send now** chèn tin vào lượt đang chạy để đổi hướng mà không phải dừng, bằng nút mũi tên hoặc **Alt+Enter**. Nút dừng và đổi yêu cầu trong **Agent map** cũng dùng cách này nên có tác dụng sớm hơn. Nếu CLI không nhận được ngay, tin vào hàng chờ.
- Khung chọn tài khoản ghi phần hạn mức còn lại hoặc giờ dùng lại được, tài khoản còn nhiều nhất đứng trước. Khi cửa sổ hạn mức đã dùng từ 85%, trên ô nhập có một dòng nhắc.
- Khi hết hạn mức, bấm **Continue then** để chat tự tiếp tục sau giờ làm mới. Cần giữ cửa sổ VS Code mở; gửi tin hoặc đổi tài khoản sẽ hủy lịch này.

## 0.7.8

- Câu hỏi của Claude và Codex hiện thành thẻ để bạn chọn hoặc gõ câu trả lời. Trước đây Codex nhận câu trả lời rỗng, còn công cụ hỏi của Claude bị tắt. Biểu mẫu hỏi thông tin bí mật vẫn bị từ chối.
- Tin **Send later** không còn mất. Tin đang chờ hiện nội dung, sửa lại được, và quay về ô nhập khi lượt bị dừng, lỗi hoặc hết hạn mức.
- Yêu cầu quyền hiện cả khi Claude tự làm tiếp sau lệnh nền hoặc khi subagent chạy nền cần duyệt. Trước đây các yêu cầu này bị từ chối ngầm.
- Thẻ xin quyền sửa tệp hiện luôn phần thay đổi.
- Dấu **Limit reached** dùng chung cho mọi phiên của tài khoản và tự hết khi hạn mức làm mới.
- Biểu tượng chat có số khi agent chờ bạn hoặc có kết quả chưa xem. VS Code hiện thông báo khi khung chat đang ẩn hoặc bạn đang ở tab khác. Tắt bằng `agentAccounts.chat.notifications`.

## 0.7.7

- Agent chính tự chọn tài khoản, model và effort cho từng tác vụ nó đề xuất, dựa trên độ khó và hạn mức còn lại. Việc chỉ đọc giao cho Codex tự chạy ngay, tối đa 4 việc cùng lúc. Việc có thể sửa tệp chờ bạn xem lại và bấm **Run**.
- Agent chính cũng biết các tài khoản Codex trên máy khi tự chạy `codex` trong terminal, nên không còn luôn dùng tài khoản mặc định.
- Tác vụ không chạy nếu tài khoản không có model đã chọn, thay vì âm thầm dùng model khác.
- Phần đầu cửa sổ của mỗi agent gọn lại: model và effort một dòng; tài khoản, thời gian và token ở dòng dưới.

## 0.7.6

- **Agent map** hiện tổng quan mọi agent của phiên thành các thẻ nối với agent chính. Mỗi thẻ ghi model, effort, tài khoản, thời gian chạy và việc đang làm. Các phiên Codex chạy song song trong cùng một lệnh có thẻ riêng.
- Bấm một thẻ để mở cửa sổ nhỏ xem tiến trình của agent đó, dừng, hoặc gửi yêu cầu thay đổi. Yêu cầu bị từ chối giữ lại nội dung đã nhập.
- Bảng trong câu trả lời không còn gãy chữ khi cột hẹp; bảng rộng cuộn ngang. Đường dẫn dài xuống dòng sau dấu `/` và nền mã không bị lệch.
- Tác vụ có quyền ghi chỉ bắt đầu khi lệnh nền của các phiên khác đã xong, để hai agent không cùng sửa tệp.
- Mở một mục trong **Session history** đưa tới đúng đoạn cũ hoặc đúng nhánh sau khi đổi tài khoản.
- Tin nhắn đang chờ không tự gửi khi lượt do Claude tự chạy bị lỗi.
- Nhiều tab cùng mở không còn dựng lại toàn bộ lịch sử mỗi khi một tab có nội dung mới.
- Các nút dừng, thẻ agent và dòng lịch sử có viền rõ ở theme High Contrast.

## 0.7.5

- Agent Chat báo đang chạy cả khi Claude tự làm tiếp sau khi lệnh nền kết thúc. Trước đây phiên hiện như đã xong. Nút dừng và **Send later** dùng được trong lúc này.
- Lệnh Claude chạy nền, ví dụ gọi Codex CLI, hiện ngay trên ô nhập với tên việc và thời gian đã chạy. Dấu chấm trên tab cũng báo đang chạy cho tới khi việc nền xong.
- **Agent map** vẽ cây các lệnh nền, subagent và tác vụ của phiên. Bấm một dòng để xem lệnh đã giao và output đang ra, dừng, hoặc nhập yêu cầu thay đổi. Với lệnh nền, Claude dừng rồi chạy tiếp theo yêu cầu mới.
- Trong lúc trả lời, cuối hội thoại có ba chấm chuyển động và tiêu đề **Working…**, **Thinking…** có hiệu ứng sáng. Thiết lập giảm chuyển động tắt các hiệu ứng này.
- Khi 20 giây không nhận được gì và không có bước nào đang chạy, dòng trạng thái ghi **Waiting for Claude · no response yet** (hoặc tên agent tương ứng).
- **Thought** của Claude hiện bản tóm tắt suy nghĩ. Nếu bạn đã tắt suy nghĩ trong Claude Code, cài đặt đó vẫn giữ nguyên.
- Nút **Send later** thành nút tròn cùng cỡ với nút dừng, hiện tên khi rê chuột.
- **Session history** gom phiên theo ngày, mỗi phiên một dòng với giờ rút gọn, có ô tìm theo tên và đánh dấu phiên đang mở.

## 0.7.4

- Trình bày lại phần phản hồi của Agent Chat theo Tern Reader. Tiêu đề **Worked** nằm ngay dưới tin nhắn, biểu tượng nét mảnh, đoạn văn, bảng và khối mã thẳng cùng một lề. Nội dung phụ dịu hơn câu trả lời ở cả theme sáng.
- Bước đã xong không còn dấu kiểm. Bước lỗi đổi biểu tượng, hiện thời lượng và vẫn được đếm ở tiêu đề. Thời lượng của các bước khác hiện khi rê chuột, focus hoặc mở chi tiết.
- **Thought** thu còn một dòng tóm lược. Nhóm dài gom các bước cũ thành một dòng, bấm để xem đủ.
- **Copy response** và **Insert into editor** hiện khi rê chuột hoặc focus, luôn hiện trên thiết bị cảm ứng và theme High Contrast.

## 0.7.3

- Agent Chat hiển thị biểu đồ Gantt của Mermaid ngay trong câu trả lời, kể cả mốc phát hành và công việc phụ thuộc nhau. Vẫn có thể xem và sao chép mã nguồn khi biểu đồ lỗi hoặc vượt giới hạn xem trước.
- Thu gọn khoảng cách giữa các đoạn cùng lượt, thanh công cụ của khối mã và nút **Copy response**. Các dòng trong **Worked** giữ thẳng cột trạng thái, thời lượng và nút mở chi tiết ngay cả khi tên lệnh dài hoặc bước bị lỗi.

## 0.7.2

- Khôi phục tab Agent Chat khi mở lại VS Code. Tab chưa gửi tin mở lại ở trạng thái trống thay vì nạp mã phiên mà CLI chưa lưu. Nếu CLI xác nhận không còn phiên cũ, Agent Chat mở phiên mới trong cùng tab; lịch sử còn tồn tại vẫn được nạp bình thường.

## 0.7.1

- Hội thoại chính mới của Claude và Codex trong workspace tin cậy dùng **Auto** khi CLI hỗ trợ và xác nhận. CLI có thể tự duyệt thao tác theo quy tắc của mình. Phiên đang mở, lịch sử, đoạn đổi tài khoản, subagent và Antigravity giữ nguyên cách xử lý quyền.

- Menu **Model** dùng màu của theme VS Code. Nút **Model** hiện mức **Effort** đã xác nhận; thanh chỉnh vẫn nằm trong menu.
- Giữ ô nhập ở đáy và nút **Latest** trong vùng hội thoại khi tin mới tới lúc đang xem tin cũ.
- Màn hình chào hiển thị trạng thái kết nối và ẩn khi có tin nhắn. Bộ chọn tài khoản nằm ở thanh đầu.
- Hai menu thao tác của Accounts và Agent Chat dùng màu menu của VS Code và giữ viền focus khi dùng bàn phím.
- Agent Chat dùng Geist và Ioskeley Mono Term đóng gói sẵn. Hiệu ứng xuất hiện của màn hình chào và câu trả lời tuân theo tùy chọn giảm chuyển động.
- Làm gọn câu trả lời kiểu Tern Reader: nhóm công việc không đóng khung từng dòng, suy nghĩ có phần xem trước và bảng Markdown dùng đường phân cách nhẹ.

## 0.7.0

- Xem ảnh và sơ đồ Mermaid ngay trong câu trả lời; bấm ảnh để phóng to hoặc mở mã Mermaid gốc khi cần.
- Sắp xếp lại sidebar Accounts để dễ đọc tên tài khoản, hạn mức và giờ reset.
- Thanh **Effort** chỉ hiện khi mở menu **Model**, không chiếm chỗ trong ô nhập.

## 0.6.9

- Thay popup **Effort** bằng thanh chọn trực tiếp kiểu Tern ngay trong ô nhập. Thanh hiển thị mức đã được CLI xác nhận cùng tên mô hình.

## 0.6.8

- Bỏ nút gợi ý tệp đang mở khỏi thanh nhập Agent Chat. Vẫn có thể đính kèm tệp qua `@` và đưa đoạn mã đang chọn vào nháp bằng Alt+K.
- Làm gọn thanh tab và thanh tài khoản của Agent Chat. Sidebar hiển thị từng tài khoản theo thẻ, tách rõ hạn mức, giờ reset và các nút thao tác.

## 0.6.7

- Căn giữa tên agent và nút chọn tài khoản ở màn hình chào; làm gọn hàng **Effort** để thấy rõ mức đang dùng trong menu **Mode**.

## 0.6.6

- Giao diện, lệnh và thông báo của Agent Accounts dùng tiếng Anh nhất quán; giữ nguyên nội dung nhập và phản hồi của nhà cung cấp.
- **Copy response** xuất hiện ngay dưới đoạn trả lời cuối, chép toàn bộ Markdown của lượt mà không kèm nhật ký công cụ hay thông báo.

## 0.6.5

- Bộ chọn chế độ cạnh ô nhập có biểu tượng, mô tả, dấu chọn và lối vào Effort; mở bằng nút chế độ, `/mode` hoặc Shift+Tab. Chế độ có quyền rộng hơn vẫn cần xác nhận.
- Câu trả lời theo Tern Reader: Markdown toàn chiều rộng, khoảng cách rõ hơn giữa nhóm công việc và câu trả lời, khối mã gọn và thao tác sao chép ở chân lượt.

## 0.6.4

- Bộ chọn mô hình và Effort theo giao diện OMP: tìm mô hình theo tên hoặc mã, xem nhóm **Gần đây** theo nhà cung cấp, dùng phím mũi tên và Enter để chọn.
- Bỏ nút chế độ quyền khỏi ô nhập; vẫn xem và đổi quyền bằng `/mode` hoặc menu `/`.

## 0.6.3

- Khi model Claude mới không hỗ trợ **Tự duyệt**, chỉ hiển thị thông báo chuyển về **Hỏi trước**, không hiện cảnh báo mâu thuẫn nói sẽ dùng **Tự nhận sửa**.

## 0.6.2

- Đổi model Claude khi đang **Tự duyệt** không còn ngắt phiên nếu model đích không hỗ trợ chế độ đó. Agent Chat giữ hội thoại và nháp, chuyển sang **Hỏi trước** và báo lý do. Nếu model mới hỗ trợ **Tự duyệt**, chế độ không đổi.

## 0.6.1

- Thêm bộ chọn **Effort** cho Claude, Codex và Antigravity khi CLI cung cấp mức suy luận cho mô hình hiện tại.
- Mở thêm các chế độ quyền của phiên chính khi CLI hỗ trợ. Các chế độ tự duyệt hoặc ghi tệp cần xác nhận riêng; không bật Full access hoặc Bỏ qua quyền. Subagent đọc của Codex vẫn chỉ đọc.

## 0.6.0 · 2026-12-21

- Đổi tài khoản chính giữa các lượt, kể cả khi CLI xác nhận hết hạn mức. Giữ tab, thư mục, nháp và lịch sử từng đoạn. Chỉ chuyển phần ngữ cảnh đã xem và xác nhận khi gửi lượt tiếp theo.
- Trợ lý phụ nhận việc qua đề xuất MCP của phiên chính hoặc thao tác tạo thủ công. Bạn sửa nhiệm vụ, chọn tài khoản cho từng việc rồi duyệt chạy. Có hội thoại, quyền và nút dừng riêng. Kết quả chỉ về nháp chính khi bạn chọn.
- Khôi phục tab cũ từ 0.5.0, nạp lại lịch sử từng đoạn theo yêu cầu và không tự chạy lại việc con.
- Bản dùng cá nhân, yêu cầu VS Code từ 1.106.0.

- Bỏ phần hạn mức và gói tài khoản trùng lặp ở thanh chat. Các số liệu vẫn cập nhật ở danh sách tài khoản bên trái.

## 0.5.0 · 2026-12-21

- Agent Chat đặt tên agent và ô nhập ở giữa khi mở phiên. Sau tin đầu, ô nhập xuống đáy. Thanh tab gọn hơn, nhóm công việc thu gọn vẫn hiện ba bước cuối và số bước còn lại.
- Nút **/** và gợi ý đầu dòng kết hợp lệnh nội bộ với lệnh do phiên ACP cung cấp. Dùng `/help`, `/model`, `/mode`, `/sessions`, `/new`, `/agent` ngay cả khi agent chưa công bố lệnh. Có thể tìm trong bộ chọn mô hình và chế độ.
- Khi trùng tên, lệnh không đối số chạy nội bộ. Lệnh có đối số được gửi qua ACP nếu phiên hỗ trợ. Chat giữ nháp và gợi ý terminal khi không hỗ trợ lệnh.
- **Chỉ dùng cá nhân.** Không phát hành lên Marketplace hoặc phân phối lại công khai.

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
