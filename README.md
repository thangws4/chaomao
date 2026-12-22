# Chaomao

Tên lấy từ chim chào mào (tiếng Anh: *red-whiskered bulbul*). Trước bản 0.10.0, extension này tên là Agent Accounts. Mã extension, tên file VSIX, các cài đặt `agentAccounts.*` và thư mục `~/.agent-accounts` vẫn giữ tên cũ để không mất dữ liệu của bạn.

Theo dõi hạn mức Claude Code, Codex và Antigravity trong cùng một thanh bên của VS Code. Bấm tên tài khoản để mở **Agent Chat** trong **Secondary Side Bar** bên phải. Một cuộc hội thoại có thể dùng nhiều tài khoản CLI qua Agent Client Protocol (ACP). Bạn chọn tài khoản cho từng trợ lý phụ. Nút ▶ mở giao diện gốc của CLI trong terminal VS Code.

> **Chỉ dùng cá nhân. Không phát hành lên Marketplace hoặc phân phối lại công khai.** VSIX chứa cả hai adapter ACP. Tệp `dist/agents/claude.mjs` chứa mã Claude Agent SDK của Anthropic, “All rights reserved”. Xem `ThirdPartyNotices.txt` trong gói để biết điều khoản từng thành phần.

## Cài đặt

1. Dùng VS Code từ **1.106.0**. Mở một thư mục bạn tin cậy. Trong **Restricted Mode**, hai thanh bên chỉ hiện thông báo về độ tin cậy. Extension không chạy CLI hoặc nạp phiên. Chat cũng cần một thư mục làm việc khi bạn mở cửa sổ trống.
2. Cài những CLI cần dùng theo hướng dẫn [Claude Code](https://code.claude.com/docs/en/setup), [Codex](https://developers.openai.com/codex/cli/) hoặc [Antigravity](https://antigravity.google/docs/cli/). Kiểm tra lệnh tương ứng có trong PATH của VS Code. Sau khi đổi PATH, có thể cần khởi động lại VS Code.
3. Trong Extensions, chọn **⋯ → Install from VSIX…** rồi chọn `agent-accounts-0.10.0.vsix`. Khi nâng cấp từ 0.3.0, extension tự đóng các tab editor “Agent Chat” cũ lúc kích hoạt.
4. Chọn biểu tượng **Chaomao** ở thanh hoạt động bên trái. Bấm **+**, chọn nhà cung cấp và nhập tên dễ nhận biết. Tránh dùng email hay bí mật làm tên vì tên xuất hiện trên tab và được lưu vào cấu hình tài khoản.

Luồng đổi tài khoản và giao việc của bản 0.6.0 được kiểm thử với ACP giả trên Linux x64. **Chưa kiểm chứng Windows, macOS, Remote SSH, WSL hoặc Dev Container.** Trong môi trường Remote, extension và CLI cần nằm trên máy chạy workspace.

## Mở chat hoặc terminal

Bấm **💬** bên cạnh tài khoản để mở Agent Chat ở thanh bên phải. Nếu thanh này đang ẩn, nhấn **Ctrl+Alt+B** rồi chọn **Agent Chat**. Bạn cũng có thể nhấn **F1** và chọn **Chaomao → Mở trò chuyện**.

| Thao tác | Kết quả |
|---|---|
| Ctrl+Alt+B | Bật/tắt Secondary Side Bar. Ẩn thanh bên vẫn giữ các phiên đang chạy. |
| Bấm tên tài khoản | Mở phiên mới trong Agent Chat theo mặc định. |
| Ctrl+Esc (macOS dùng Cmd+Esc) từ trình soạn thảo, danh sách tài khoản hoặc ô nhập chat, hay nút trên thanh tiêu đề trình soạn thảo | Chọn tài khoản rồi mở theo `agentAccounts.defaultOpenMode`. Giá trị `terminal` đổi cả ba cách mở, gồm bấm tên tài khoản. |
| 💬 hoặc **Chaomao → Open Chat** | Luôn mở chat. |
| ▶ hoặc **Chaomao → Open Terminal** | Luôn mở terminal. Giữ Shift khi bấm ▶ hoặc tên tài khoản để tạo terminal mới. |
| Alt+K khi đang chọn mã | Thêm văn bản vào nháp của tab chat hiện tại. Nếu chưa có tab, chọn tài khoản trước. Bạn kiểm tra rồi gửi. |

## Agent Chat

### Đổi tài khoản trong một hội thoại

Bấm **+** để mở cuộc hội thoại riêng. Để tiếp tục trong cùng tab, bấm tên tài khoản trên thanh đầu hoặc gõ `/agent`, rồi tìm theo nhãn. Khi CLI xác nhận hết hạn mức, bấm **Switch account** ngay cạnh lỗi. Hãy dừng hoặc đợi lượt đang chạy và yêu cầu chờ kết thúc trước. Lỗi 429 tạm thời và số liệu cập nhật nền không kích hoạt chuyển tài khoản.

Khi mở thành công, tài khoản mới bắt đầu phiên riêng trong cùng thư mục. Tab giữ lịch sử từng đoạn và nháp. Nếu mở thất bại, bạn vẫn ở đoạn trước. Extension không tự đổi tài khoản hoặc gửi lại lượt lỗi. Bấm **Sửa tin nhắn** để đưa yêu cầu trước vào nháp. Kiểm tra cả tệp và ảnh đang đính kèm trước khi gửi.

**Chọn ngữ cảnh chuyển giao** cho phép nhập mô tả, đường dẫn hoặc chọn trích đoạn tin nhắn và câu trả lời. Xem lại nội dung, xóa thông tin riêng tư rồi bấm **Xác nhận** hoặc **Bỏ qua**. Phần đã xác nhận chỉ đi cùng lượt bạn gửi tiếp theo đến đúng phiên đó. Đổi đích sẽ bỏ phần chưa gửi. CLI mới không tự nhận lịch sử, suy nghĩ, kết quả công cụ, tệp, ảnh hay quyền của phiên trước.

Gói, hạn mức và thời gian đặt lại nằm ở thanh bên trái. **Ngữ cảnh** cạnh ô nhập đo lượng token trong phiên. Chọn mô hình và chế độ quyền ở hàng dưới ô nhập.

### Giao việc cho trợ lý phụ

1. Mở **Trợ lý phụ** để xem việc agent chính đề xuất hoặc chọn **Tạo việc thủ công**. Công cụ đề xuất chỉ kết nối nếu adapter có MCP qua ACP và đã hỏi danh sách công cụ. Phiên thiếu hỗ trợ, kể cả agy chỉ quảng bá HTTP, dùng thao tác thủ công. Các thẻ **Do CLI quản lý** chỉ để theo dõi.
2. Agent chính tự chọn tài khoản, model và effort cho từng việc. Để chọn được, nó nhận tên tài khoản bạn đặt, mức sử dụng, danh sách model và thư mục Codex của các tài khoản; không nhận thông tin đăng nhập. Việc giao cho tài khoản Codex chỉ được đọc nên tự chạy ngay và dùng hạn mức của tài khoản đó. Nếu tài khoản hết hạn mức, cần đăng nhập lại, hoặc đã có 4 việc chạy, việc đó chờ bạn. Với các việc đang chờ, sửa tên, nhiệm vụ hoặc các lựa chọn đó nếu cần rồi bấm **Chạy**, hoặc **Từ chối**. Mỗi việc dùng một phiên mới với môi trường của tài khoản đã chọn. Phiên mới chỉ nhận mô tả nhiệm vụ. Tối đa 8 đề xuất chờ mỗi tab và 4 việc đồng thời trong cửa sổ.
3. Để phân tích chỉ đọc, chọn Codex. Trợ lý này không được cấp thêm quyền. Với Claude và Antigravity, bạn phải xác nhận việc có thể sửa tệp theo quyền CLI. Để tránh ghi chồng, Agent Chat chỉ chạy một việc có khả năng ghi trong cửa sổ, đợi các lượt chính kết thúc trước và chặn gửi lượt chính khi việc đó đang chạy. Các trợ lý chỉ đọc có thể chạy song song. Quy tắc này không quản lý tiến trình ngoài Agent Chat.
4. Bấm thẻ của việc trong **Agent map** để xem tiến trình, rồi bấm **Open subagent conversation** để xem kết quả và yêu cầu quyền, hoặc **Stop** để hủy riêng. **Đưa kết quả vào nháp chính** mở bản xem trước câu trả lời. Sửa và xác nhận trước khi gửi kèm lượt tiếp theo. Để kết quả tự quay về agent chính, bật **Send results back to the main agent**. Khi đó câu trả lời của tác vụ được gửi tới nhà cung cấp của agent chính, dùng hạn mức của tài khoản đó, tối đa 5 lượt tự động sau mỗi tin của bạn.

Đóng tab dừng cả các việc con của tab. Xóa tài khoản chỉ dừng và bỏ các đoạn hoặc nhánh của tài khoản đó. Khi mất phiên chính, chọn tài khoản để tiếp tục. Sau khi tải lại, dùng **Nạp lịch sử đoạn này** hoặc mở nhánh để yêu cầu CLI nạp lại phần cũ nếu có. Việc dở dang hiện **Đã ngắt**, không chạy lại.

<!-- screenshots -->
Ảnh tham khảo của bản 0.4.0 với agent giả và hạn mức mô phỏng.

| Đang làm, Dark Modern 320 px | Trả lời, Light Modern 480 px |
|---|---|
| ![Các bước đang chạy, diff và trợ lý phụ](docs/reviews/chat-d3/dark-320-work.png) | ![Tin nhắn, công việc thu gọn và khối mã](docs/reviews/chat-d3/light-480-reader.png) |

[Thẻ quyền trong High Contrast](docs/reviews/chat-d3/contrast-320-permission.png) · [Xem cả 42 ảnh và đối chiếu với Tern](docs/reviews/chat-d3/README.md)
<!-- /screenshots -->

### Lệnh trong chat

Khi mở phiên, tên agent và ô nhập nằm giữa khung chat. Sau tin đầu tiên, ô nhập chuyển xuống đáy. Gõ `/` ở đầu ô nhập hoặc bấm nút **/** để xem lệnh. Khi đang có nháp, nút này mở danh sách và giữ nội dung. Dùng ↑/↓ để chọn, Tab để điền khi đang gõ lệnh và Esc để đóng. Enter chọn mục đang tô sáng. Khi đã gõ đủ tên lệnh, dùng phím gửi theo cài đặt.

| Lệnh nội bộ | Thao tác |
|---|---|
| `/help` | Xem lệnh và phím tắt |
| `/model`, `/mode` | Tìm và chọn mô hình hoặc chế độ quyền được phép trong phiên |
| `/sessions` | Mở lịch sử phiên |
| `/plugins` | Quản lý plugin của tài khoản |
| `/new` | Tạo phiên cùng tài khoản và thư mục |
| `/agent` | Đổi tài khoản chính trong cùng tab |

Lệnh nội bộ không gửi tin nhắn hay dùng hạn mức prompt. Nhóm **Từ phiên ACP** chỉ hiện khi agent thông báo có lệnh, chẳng hạn `/status`. Chọn một lệnh ACP để điền vào nháp rồi kiểm tra và gửi như tin nhắn. Nếu hai nhóm trùng tên, lệnh không đối số chạy trong Agent Chat. Khi có đối số, ví dụ `/help tools`, chat gửi nguyên văn nếu phiên đã quảng bá `/help`. Lệnh không hỗ trợ sẽ hiện cảnh báo và giữ nháp. Bạn có thể tự mở terminal để thử lệnh gốc. Đường dẫn như `/tmp/src/file.ts` và dấu `/` giữa câu vẫn là văn bản.

### Soạn và gửi

- Bấm nút `@` hoặc gõ `@` rồi nhập một phần đường dẫn, chẳng hạn `@src/auth`, để chọn tệp đính kèm. Tìm kiếm bỏ qua `node_modules` và các mẫu loại trừ bật trong `files.exclude` và `search.exclude`. Bấm **×** để bỏ tệp đã đính kèm.
- Dán ảnh PNG, JPEG hoặc WebP khi phiên hỗ trợ ảnh. Tổng ảnh tối đa **5 MiB** và tối đa 16 mục đính kèm gồm cả tệp và ảnh mỗi lượt. Kiểm tra nội dung trước khi gửi cho nhà cung cấp.
- **Enter** gửi, **Shift+Enter** xuống dòng. Tắt `chat.enterToSend` để gửi bằng Ctrl+Enter hoặc Cmd+Enter. Mỗi tab có nháp riêng. Khi đang nhận câu trả lời, dùng **Gửi sau** để xếp một yêu cầu. Yêu cầu này chỉ gửi sau khi lượt trước hoàn tất bình thường. **Dừng** hủy lượt đang chạy và trả yêu cầu chờ về ô nhập. Với Claude và Codex, **Send now** (mũi tên, hoặc **Alt+Enter**) chèn tin vào lượt đang chạy; CLI đọc tin ở bước kế tiếp.
- Khi Claude hoặc Codex hỏi, trả lời trên thẻ **Question** rồi bấm **Answer**, hoặc **Skip** để agent tự quyết. Không nhập mật khẩu hay khóa vào thẻ này.
- Khi hết hạn mức, chọn **Switch account** hoặc **Continue then** để chat tự tiếp tục sau giờ làm mới. Giữ cửa sổ VS Code mở.
- Khi khung chat bị che, VS Code báo lúc agent cần bạn trả lời hoặc đã xong. Tắt bằng `agentAccounts.chat.notifications`.
- Lệnh Claude chạy nền hiện trên ô nhập cho tới khi xong. Bấm vào đó, hoặc bấm **Subagents**, để mở **Agent map**. Mỗi thẻ ghi model, effort, tài khoản và việc đang làm. Bấm một thẻ để xem tiến trình, dừng, hoặc nhập thay đổi. Cả hai thao tác gửi một tin nhắn cho Claude để Claude dừng hoặc chạy lại việc đó, nên có tính vào hạn mức. Nếu Claude đang trả lời, tin nhắn được xếp chờ. Với Codex chạy từ Claude, extension đọc model, effort và tiến trình từ nhật ký phiên của Codex trên máy này; tài khoản là **System default** trừ khi lệnh đặt `CODEX_HOME`.
- Rê chuột lên tin đã gửi để sao chép hoặc sửa trong nháp. Khi sửa, hãy đính kèm lại tệp hoặc ảnh cần gửi. Rê chuột hoặc focus vào câu trả lời để thấy **Copy response** dưới đoạn cuối, dùng để sao chép toàn bộ Markdown của lượt; **Copy** trong khối mã chỉ sao chép khối đó.
- Ảnh PNG, JPEG, WebP và GIF do agent gửi hiện trong câu trả lời hoặc chi tiết công cụ. Bấm ảnh để xem lớn. Với ảnh Markdown nằm trong thư mục làm việc, bấm **Preview image**. Ảnh từ URL ngoài không tự tải.
- Khối `mermaid` hiện thành ảnh tĩnh sau khi nhận xong đoạn trả lời. Các loại hỗ trợ gồm `graph`, `flowchart`, `sequenceDiagram`, `xychart`, `xychart-beta` và `gantt`. Bấm **Show Mermaid source** để xem và sao chép mã gốc. Với Gantt, biểu đồ dùng `excludes`, quá 100 công việc, dài hơn khoảng 5 năm hoặc có quá nhiều vạch thời gian chỉ hiện mã nguồn.
- Khi thu gọn, nhóm công việc hiện tối đa sáu bước cuối; dòng suy nghĩ có đoạn xem trước ngắn nếu CLI cung cấp. Bấm dòng tổng số bước để mở toàn bộ nhóm. Di chuột lên số dòng thêm và xóa để xem cây tệp. Chọn tệp để tới phần thay đổi. Mở từng bước để xem kết quả, bấm vị trí để tới dòng mã hoặc **Mở diff** nếu CLI gửi thay đổi. Khối mã có nút sao chép và chèn vào vùng chọn trong trình soạn thảo. Với phiên dài, dùng **Tin trước**, **Tin sau** hoặc **Tin mới** để di chuyển.

### Quyền và chế độ

Khi phiên rảnh, bấm tên mô hình hoặc gõ `/model` để tìm theo tên hoặc mã. **Recent** chỉ hiện mô hình đã dùng của nhà cung cấp hiện tại mà phiên vẫn hỗ trợ. Nếu CLI hỗ trợ **Effort**, nút **Model** hiển thị mức đã xác nhận. Mở menu **Model** để đổi bằng cách bấm, kéo hoặc dùng phím mũi tên trên thanh chọn.

| CLI | Chế độ quyền trong cuộc hội thoại chính |
|---|---|
| Claude | **Auto** khi được hỗ trợ, **Manual**, **Plan**, **Accept edits** |
| Codex | **Auto** khi được hỗ trợ, **Read-only**, **Workspace access** |
| Antigravity | **Manual** (mặc định), **Plan**, **Accept edits** |

Trong workspace tin cậy, hội thoại chính mới (kể cả `/new`) mặc định dùng **Auto** nếu CLI công bố và xác nhận chế độ này cho mô hình hiện tại. **Auto có thể tự duyệt thao tác theo quy tắc của CLI.** Nếu Auto không khả dụng hoặc bị từ chối, Agent Chat yêu cầu Claude xác nhận **Manual** hoặc Codex xác nhận **Read-only** trước khi nhận tin nhắn. Nếu xác nhận thất bại, phiên dừng.

Tùy chọn khởi động này không áp dụng cho phiên đang mở, lịch sử được nạp lại, đoạn tạo khi đổi tài khoản, subagent hoặc terminal. Antigravity vẫn khởi động ở **Manual**.

Bấm chế độ cạnh ô nhập, gõ `/mode`, hoặc nhấn **Shift+Tab** từ ô nhập khi phiên có nhiều chế độ. Bộ chọn mô tả từng chế độ do CLI cung cấp; **Kế hoạch** riêng của Codex không phải một mức quyền. Khi chuyển sang chế độ tự duyệt hoặc ghi tệp từ bộ chọn, bạn cần xác nhận riêng trong VS Code. Không có **Bỏ qua quyền / Full access**. Subagent phân tích bằng Codex vẫn **Chỉ đọc**. Nếu CLI tự đổi chế độ ngoài lựa chọn đã xác nhận, extension ngắt phiên.

Khi thẻ yêu cầu quyền hiện trên ô nhập, đọc kỹ thao tác rồi chọn một dòng hoặc nhấn số của dòng đó. Dòng cuối cùng từ chối yêu cầu và gửi cho agent chỉ dẫn bạn nhập. Xử lý từng thẻ theo thứ tự. Với Codex, từ chối có thể hủy cả lượt. **Luôn cho phép** cần xác nhận riêng và có thể thay đổi quy tắc cho các phiên sau. CLI tự chạy công cụ theo cấu hình, sandbox và quyền hệ điều hành. Thay đổi ngoài trình soạn thảo có thể không hoàn tác được trong VS Code.

Khi Claude lập xong kế hoạch, kế hoạch mở trong một tab editor. Bôi chọn một đoạn, nhập bình luận rồi bấm **Add comment**; gửi các bình luận từ thẻ trong chat. Lựa chọn **Yes, and use auto mode** chuyển phiên sang Auto mà không hỏi thêm.

Có thể đổi model, effort và mode khi agent đang trả lời. Claude áp dụng ngay cho các bước kế tiếp; CLI khác có thể áp dụng từ lượt sau.

### Plugin

Bấm **⋯ → Manage plugins**. Danh sách thuộc về tài khoản của hội thoại; các tài khoản Claude dùng chung cấu hình thì dùng chung plugin. Plugin có thể chạy mã trên máy bạn, nên chỉ cài từ nguồn bạn tin cậy. Extension gọi `claude plugin`, `codex plugin` hoặc `agy plugin`, và không tự cài gì. Nếu marketplace cần chạy một lệnh riêng để tải plugin, VS Code hiện nguyên lệnh đó để bạn xác nhận. Giá trị bí mật của plugin được nhập trong ô của VS Code và không đi qua webview. Phiên đang mở chỉ nhận thay đổi sau khi bấm **Restart**.

### Tiếp tục phiên

Bấm **⋯ → Session history** khi tab rảnh để chọn cuộc trò chuyện cùng tài khoản và thư mục. Nếu CLI không trả danh sách, danh sách chỉ hiện các phiên đang mở có mã phiên. Khi tải lại cửa sổ, Agent Chat nạp lịch sử của các tab còn khớp tài khoản và thư mục. Tab chưa gửi tin được mở lại ở trạng thái trống. Nếu CLI xác nhận không còn phiên cũ, Agent Chat mở phiên mới trong cùng tab, không tự gửi lại yêu cầu. Hãy lưu riêng phần nháp quan trọng trước khi tải lại.

Khi Agent Chat đang hiện và phiên rảnh, bấm **⋯ → Open in terminal** hoặc chọn **Chaomao → Open Chat in Terminal** trong Command Palette. Extension đóng đoạn đang chọn, giữ tab nếu còn đoạn khác hoặc trợ lý phụ, đợi adapter thoát rồi mở lại phiên Claude hoặc Codex trong terminal mới cùng tài khoản và thư mục. Codex cô lập luôn dùng `--no-daemon` khi tiếp tục phiên. Nút này bị khóa với agy do chưa xác minh được việc mở đúng lịch sử trong terminal. Chat agy chỉ hỗ trợ **System default**, kể cả khi bật thử nghiệm cô lập cho terminal (M2).

## Dùng thanh bên

- Chấm cạnh 💬 cho biết có ít nhất một tab của tài khoản đang trả lời hoặc chờ quyền. Chấm ở dòng bên dưới là trạng thái cập nhật hạn mức.
- Hạn mức tài khoản nằm ở thanh bên trái, không lặp trong khung chat. Hạn mức do ACP gửi cập nhật trực tiếp tại đây. Khi bật cập nhật nền, extension hẹn đọc lại hạn mức **30 giây sau lượt cuối** của mỗi tài khoản, gộp mọi tab. Nếu đã bắt đầu đọc sau lượt đó thì không đọc thêm lần nữa. Khi mất focus hoặc đang chờ sau lỗi, lịch chung đợi đến khi được phép cập nhật.
- Mỗi nhóm có thể thu gọn. Chọn **Thủ công** để đổi thứ tự trong nhóm bằng **⋯ → Đưa lên / Đưa xuống** hoặc Alt+↑/↓ khi đang chọn tài khoản. **Gần cạn nhất** ưu tiên phần trăm đã dùng cao nhất trong các hạn mức đang bật.
- Số cạnh biểu tượng terminal đếm các phiên còn chạy. Mỗi thanh biểu thị **phần trăm đã dùng**, cảnh báo từ 80% và báo cạn ở 100%. Sau dấu · là giờ địa phương, kèm ngày và tháng nếu khác hôm nay. Đếm ngược cập nhật mỗi 30 giây và dùng ngày, giờ khi còn từ 24 giờ. Khi chỉ có số lượng còn lại, giao diện hiển thị con số đó.
- Bấm ⟳ ở dòng tài khoản để cập nhật riêng, hoặc ở đầu danh sách để kiểm tra lại CLI và cập nhật tất cả. Khi lỗi, số liệu cũ có thể được giữ lại. Làm mới thủ công bỏ qua thời gian chờ khi gặp lỗi.
- Thanh trạng thái hiển thị hạn mức gần cạn nhất của tài khoản trong terminal đang chọn. Nếu thiếu dữ liệu, extension chọn trên toàn bộ danh sách. Bấm vào đó để mở thanh bên.
- **⋯** còn có đổi tên, đăng nhập lại, mở thư mục home riêng và xóa. Chỉ xóa khỏi danh sách sẽ giữ nguyên home. Nếu chọn xóa cả home riêng, dữ liệu đăng nhập và lịch sử trong đó có thể mất vĩnh viễn. Extension đóng các phiên chat và terminal liên quan trước khi xóa. Không có tùy chọn xóa home của **System default**.

Muốn đổi phím mở terminal, tìm `agentAccounts.openTerminal` trong Keyboard Shortcuts.

Trên Windows, nếu đối số có `%` hoặc `!`, hãy dùng PowerShell thay cho cmd. Với shim .cmd/.bat của lệnh nền, cần đường dẫn không chứa hai ký tự này. PowerShell cũ có thể làm sai đối số rỗng, chứa nháy kép hoặc có khoảng trắng và kết thúc bằng dấu gạch chéo ngược. Extension từ chối các đối số đó.

Nếu Windows không cho tạo symlink, file cấu hình chia sẻ của Claude chỉ được sao chép lần đầu. Các thay đổi tiếp theo ở file nguồn sẽ không tự đồng bộ.

Sau khi đăng nhập, extension kiểm tra hạn mức một lần khi cửa sổ VS Code có focus, kể cả khi tắt cập nhật nền. Nếu đang trong thời gian chờ sau lỗi, lượt kiểm tra sẽ đợi hết hạn chờ. Khi terminal thiếu Shell Integration, hãy chuyển sang terminal khác hoặc đóng tab sau khi đăng nhập xong. Khi đã có dữ liệu, thanh bên giữ nguyên nội dung trong lúc kiểm tra và hiện tuổi dữ liệu theo phút, giờ hoặc ngày nếu quá một chu kỳ cập nhật.

## Dữ liệu và quyền truy cập

Agent Chat lưu khóa tab và đoạn ngẫu nhiên, tab đang chọn, tên và trạng thái việc con, mã phiên ACP, thư mục làm việc và dấu vân tay của tài khoản (hàm băm của nhà cung cấp, mã cục bộ và home) trong `workspaceState` để khôi phục khi tải lại cửa sổ. Khi bạn đóng một tab bằng **×** hoặc xóa tài khoản, extension dừng phiên và xóa bản ghi tương ứng. Không lưu transcript, mô tả nhiệm vụ hay nháp vào các bản ghi này. Bookmark chỉ lưu mã băm của câu trả lời. Tránh đưa bí mật vào tên việc. CLI có thể lưu lịch sử riêng trong home tài khoản và chạy công cụ với quyền của bạn. Đóng tab không xóa lịch sử của CLI.

Extension lưu tên, nhà cung cấp, mã cục bộ, đường dẫn home riêng, thứ tự và gói dịch vụ cùng bộ nhớ đệm hạn mức trong `globalState`. Email chỉ ở bộ nhớ phiên, được gửi tới thanh bên để hiển thị. **Extension không lưu token** vào metadata, bộ nhớ đệm, log hoặc webview. CLI quản lý credential trong home hay kho bảo mật của chính nó. Trên POSIX, thư mục riêng dùng quyền `0700`. Gỡ extension không xóa home tài khoản.

**System default** dùng phiên mặc định trên máy chạy extension. Các biến như `CLAUDE_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR` và `CODEX_HOME` kế thừa từ Orca được gỡ trước khi gọi CLI. Thanh bên chỉ cảnh báo tên biến. Khi mở terminal để đăng nhập lại với System default, CLI có thể đổi phiên mặc định.

Extension không tự yêu cầu làm mới OAuth. Claude dùng API hạn mức chưa công khai. Nếu nhận HTTP 401, extension chờ credential thay đổi hoặc bạn làm mới thủ công. Với HTTP 429, thời gian chờ tăng từ 1 đến 30 phút, Retry-After có thể kéo dài đến 6 giờ. Có thể tắt cập nhật nền theo từng nhà cung cấp. Các CLI có thể tự lưu trạng thái khi được chạy.

## Codex

- Chọn **Codex** để tạo home riêng. Hoàn tất `codex login` trong terminal. Chọn **Codex · System default** để dùng phiên mặc định. Hạn mức cần tài khoản ChatGPT. Các kiểu đăng nhập khác có thể hiện “Không khả dụng”.
- Các tab cùng tài khoản cô lập dùng chung `CODEX_HOME` của tài khoản đó và nhận bản sao `~/.codex/config.toml` nếu có. Bản sao có thể thay thế chỉnh sửa riêng. Kiểm tra cấu hình nguồn trước khi chia sẻ, nhất là các thiết lập MCP và thông tin nhạy cảm.
- Mặc định, tài khoản cô lập chạy với `--no-daemon` trong terminal tích hợp. Bật `agentAccounts.codex.useDaemon` để cho phép daemon dùng chung. **System default** giữ hành vi mặc định của CLI.
- Đã thử với Codex CLI 0.179.0. Bản cài qua npm cần `node` trong PATH của VS Code. Extension chạy `codex app-server` với `refreshToken: false`. Chính app-server có thể ghi SQLite, log và làm mới phiên khi đọc quota. Nếu muốn tránh gọi nền cùng lúc với CLI, tắt `agentAccounts.codex.usagePolling`. Nút làm mới thủ công vẫn gọi app-server.

## Claude Code

Chat cần Claude Code từ 2.1.327. Adapter gọi `claude auth status --json` khi kết nối và đầu mỗi lượt, có thể ghi cấu hình và bản sao lưu ngay khi mở tab. Chọn **Claude · System default** để đọc phiên mặc định. Chọn **Claude** để tạo home riêng và chạy `claude auth login` trong terminal. `agentAccounts.claude.shareConfig` mặc định bật, chia sẻ settings.json, CLAUDE.md, agents, commands, skills và plugins nếu có. Các liên kết dùng chung nên chỉnh sửa có thể ảnh hưởng cấu hình gốc. Extension không làm mới OAuth. Khi phiên hết hạn, mở CLI để xử lý rồi bấm **Làm mới**.

Parser đã được kiểm tra với mẫu HTTP 200 thật đã lọc dữ liệu riêng (M1). Bộ kiểm thử dùng fixture cục bộ, không cần gọi lại API.

## Antigravity và kiểm chứng M2

Chọn **Antigravity · System default** để dùng phiên agy hiện tại trên máy chạy extension. Shell và agy giữ HOME hiện tại. Hạn mức cần agy từ 1.5.22 trở lên. Nếu tài khoản chưa đủ điều kiện, sidebar báo **Không đủ điều kiện**. agy không cung cấp email hay gói qua lệnh kiểm tra đăng nhập. Chế độ Gemini API key không hỗ trợ xem hạn mức.

**Tài khoản cô lập đang tắt mặc định.** Chưa kiểm chứng agy có ghi đè phiên trong keyring khi đăng nhập bằng HOME riêng hay không. Đừng bật thử nghiệm nếu chưa kiểm tra thành công cả hai trường hợp dưới đây. Windows hiện chỉ hỗ trợ System default.

### Kiểm tra trên Linux

1. Dùng terminal tương tác trên máy có agy, Bash, jq, dbus-run-session, gnome-keyring-daemon và busctl. Chuẩn bị tài khoản thử đủ điều kiện khác tài khoản mặc định. Ghi nhớ phiên mặc định để kiểm tra lại sau khi chạy.
2. Trong thư mục dự án hoặc thư mục extension, chạy `bash scripts/verify-agy-isolation.sh`. Cần Secret Service đang chạy, sha256sum và timeout. Script so sánh dấu vân tay tệp và danh sách item trước/sau, không đọc secret qua D-Bus và không chạy agy với HOME thật. Danh sách item không phát hiện được mọi thay đổi nội dung tại chỗ, nên vẫn cần đối chiếu phiên mặc định. Hai lượt đăng nhập dùng HOME tạm và `--no-browser`. Tự mở URL trong trình duyệt quen dùng và chọn cùng tài khoản thử ở cả hai lượt. Không ghi log terminal, không chia sẻ URL hay mã xác minh.
3. Lượt không có D-Bus cần trạng thái 1 trước login, 0 sau login, đọc được quota và home thứ hai vẫn trả 1. Lượt có D-Bus phải dùng keyring dùng một lần, trạng thái chuyển từ 1 sang 0, đọc được quota và keyring không đổi. Cả hai lượt cần tệp phiên dưới `.gemini/antigravity-cli` của home thử. Script dừng server thử và xóa thư mục tạm khi thoát.
4. Đối chiếu các số quota với tài khoản đã chọn trong trình duyệt. Kiểm tra trạng thái và danh tính mặc định trước và sau đều giống nhau. Nếu có lỗi hoặc không chắc chắn, giữ setting tắt. Chỉ sau khi đạt M2 mới bật `agentAccounts.antigravity.isolatedAccounts` trong cài đặt máy rồi chọn **Antigravity** để thêm tài khoản riêng.

### HOME và cấu hình dùng chung

Chỉ agy và công cụ con nhận HOME, XDG riêng và `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`. Shell vẫn đọc cấu hình cũ. Cấu hình agy, MCP, Git và SSH trong công cụ con có thể khác phiên mặc định. `agentAccounts.antigravity.linkHomeEntries` mặc định liên kết `.gitconfig` và `.config/git`. Chỉ thêm `.ssh` nếu chấp nhận cho công cụ con truy cập **toàn bộ thư mục SSH**. Chỉnh sửa qua liên kết ảnh hưởng tệp gốc. Thay đổi danh sách có hiệu lực khi tạo terminal mới. Tắt thử nghiệm không tự đóng terminal đang chạy. Khi xóa tài khoản riêng, extension dừng server agy trong HOME đó trước khi xóa.

## Cài đặt trong VS Code

Tìm `agentAccounts` trong Settings. Các khóa bên dưới đều có tiền tố `agentAccounts.`.

| Khóa | Mặc định | Tác dụng |
|---|---|---|
| `defaultOpenMode` | `chat` | Mở `chat` hoặc `terminal` khi bấm tên, Ctrl/Cmd+Esc hoặc nút trên thanh tiêu đề trình soạn thảo. |
| `homeRoot` | `~/.agent-accounts` | Home mới nằm dưới thư mục nhà cung cấp theo mã cục bộ. Tải lại cửa sổ sau khi đổi. Tài khoản cũ vẫn giữ đường dẫn ban đầu. |
| `chat.enterToSend` | `true` | Gửi bằng Enter. Khi tắt dùng Ctrl+Enter hoặc Cmd+Enter. |
| `chat.logTraffic` | `false` | Ghi chiều và tên thao tác ACP, bỏ nội dung và mã định danh. |
| `terminal.reuseExisting` | `true` | Chọn lại tab CLI đã mở. |
| `usage.refreshIntervalMinutes` | `10` | Số phút giữa các lần cập nhật khi cửa sổ có focus, tối thiểu 3. |
| `claude.usagePolling` | `true` | Cập nhật nền Claude. |
| `codex.useDaemon` | `false` | Cho phép dùng daemon khi chạy Codex với tài khoản riêng. |
| `codex.usagePolling` | `true` | Cập nhật nền Codex. |
| `antigravity.usagePolling` | `true` | Cập nhật nền agy. |
| `claude.shareConfig` | `true` | Chia sẻ các mục cấu hình cho phép khi tạo tab. Tắt tùy chọn không tự gỡ liên kết Claude đã tạo. |
| `antigravity.isolatedAccounts` | `false` | Bật nhánh thử nghiệm sau khi kiểm chứng M2. |
| `antigravity.linkHomeEntries` | `[".gitconfig", ".config/git"]` | Danh sách chia sẻ. Có thể thêm `.ssh`. |

## Phát triển và đóng gói

Dùng Node.js 26 và pnpm. Từ thư mục gốc, chạy các lệnh sau.

```sh
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm package
```

`pnpm package` tạo VSIX dùng cá nhân ở thư mục gốc. Bản hướng dẫn trong VSIX bỏ phần ảnh minh họa của kho mã. Giữ `"private": true` trong manifest. Khi đổi phiên bản phụ thuộc, đối chiếu mã trong bundle với `ThirdPartyNotices.txt` trước khi đóng gói lại.

Các lệnh sau chạy trên Linux với Xvfb, Bash và CLI giả trong HOME tạm. Bộ kiểm thử mở VS Code thật với cổng DevTools cục bộ tạm thời. Chỉ chạy trên máy phát triển đáng tin cậy.

```sh
xvfb-run -a pnpm test:integration
xvfb-run -a pnpm test:visual
VSCODE_VERSION=1.106.0 xvfb-run -a pnpm test:visual --reader
xvfb-run -a pnpm test:vsix
```

Kiểm tra chuyển tài khoản bằng `pnpm build && xvfb-run -a node test/integration/routing.mjs`. Kịch bản mặc định dùng VS Code 1.106.0, bản sao extension với ACP giả và HOME tạm. Đặt `ROUTING_CAPTURE` để chọn nơi lưu ảnh. Dùng `VSCODE_VERSION=1.106.0 xvfb-run -a pnpm test:vsix --routing` để kiểm tra nhanh gói trong cửa sổ riêng.

Bộ integration đầy đủ chạy trên 1.106.0 và stable. Dùng `VSCODE_VERSION` để chọn một bản. Mỗi lượt có thư mục dữ liệu và extension riêng, chạy trên X11. Lệnh chụp ảnh dùng Noto Sans Mono và dữ liệu mô phỏng, lưu riêng từng bản trong `out/screenshots/`. Thêm `--reader` để chụp màn hình chào, câu trả lời, menu lệnh và bộ chọn mô hình ở 320 và 480 px. `--chat` chạy bộ ảnh kiểm tra mở rộng. Lệnh cuối cài VSIX vừa đóng gói, kiểm tra phiên bản, mở terminal, kiểm tra chat với agent giả và dọn tiến trình.

### Kiểm tra thủ công trước khi dùng bản nội bộ

- Trong VS Code thử nghiệm với thư mục dữ liệu, extension và home riêng, thêm lần lượt **Claude** và **Codex** bằng tài khoản thử. Hoàn tất đăng nhập trong trình duyệt rồi quay lại VS Code. Kiểm tra email, gói, hai hạn mức 5 giờ và tuần, thời điểm reset và tab terminal bên phải. Thử cả khi tắt cập nhật nền. Chỉ ghi kết quả đạt hay lỗi, không chia sẻ thông tin tài khoản.
- Trên macOS, kiểm tra quyền đọc Keychain của phiên thử. Trên Windows, kiểm tra mở và đóng terminal bằng cmd và PowerShell, xóa home thử trong lúc đọc quota và chia sẻ cấu hình khi thiếu quyền tạo symlink.
- Trong Remote SSH hoặc WSL, kiểm tra CLI chạy ở máy workspace và **Mở thư mục home** trỏ đúng thư mục trên máy đó. Các kiểm tra này độc lập với M1 và M2.
