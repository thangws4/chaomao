# Chat ở thanh bên phải · Đặc tả D0

**Chọn Reader cho toàn bộ webview 300–480 px.** Tin người dùng có nền, câu trả lời chạy hết cột, mỗi bước có biểu tượng riêng. [Spine](reviews/tern-ref/spine.png) dành thêm một cột cho trục và avatar. [Console](reviews/tern-ref/console.png) dùng chữ đơn cách cả ở đoạn văn, dấu chấm thay biểu tượng và thanh nhập kiểu terminal. [Reader](reviews/tern-ref/work-open.png) giữ được chỗ cho đường dẫn dài và phân biệt được các bước khi lướt mắt. Chỉ dựng kiểu này, không thêm bộ chọn.

[PLAN-chat-ui §2–4](PLAN-chat-ui.md) quyết định phạm vi. [Hợp đồng hiện tại](chat-contracts.md) quyết định dữ liệu, quyền và vòng đời. [Mục lục 25 ảnh Tern thật](reviews/tern-ref/README.md) ghi thiết lập và kịch bản. Các kích thước ghi **D2** bên dưới là giá trị CSS đề xuất cho VS Code ở mức thu phóng 100%.

| Reader 320 px | Reader 480 px |
|---|---|
| ![Tern Reader rộng 320](reviews/tern-ref/reader-320.png) | ![Tern Reader rộng 480](reviews/tern-ref/reader-480.png) |

## 1. Đọc mẫu và chia vùng

Trong bản nguồn Tern, tính từ `app/tern-acpchat/src/`, `transcript.rs` và `transcript/{tools,plans,subagents,relays}.rs` cập nhật từng lượt. `view/mod.rs` dựng lại theo phiên bản từng mục. `view/transcript.rs` chia vùng main thành user, các đoạn assistant xen kẽ tool, plan, notice và chân lượt. Renderer của Tern gộp các khối công việc. `view/dock.rs`, `view/tray.rs`, `composer.rs` và `overlays/` quản lý phần nằm ngoài luồng cuộn. Đối chiếu chuỗi trong `../locales/messages.toml` và thao tác trong `docs/src/guide/{agents,blocks}.md` từ gốc Tern. Các khối trình duyệt, tệp và cửa sổ nổi thuộc ứng dụng Tern. Trong extension, mở nội dung ngoài chat bằng hành động host hiện có.

**Đo trên ảnh.** Ở 1400 px, cột trả lời Reader rộng khoảng 880 px, dock khoảng 736 px. Ở 320/480 px, lề nội dung mỗi bên khoảng 27 px, dock cách mép khoảng 22 px. Dòng tool cao khoảng 26 px, tin một dòng cao 41 px, chữ thân bài khoảng 14/21 px, mã 13 px, nút gửi tròn 32 px. Thẻ người dùng lệch phải. Nền sáng gần trắng, thẻ xám nhạt, hoạt động xanh ngọc hoặc hổ phách, thêm xanh lá, xóa đỏ. Ở 320 px lề 27 px chỉ để lại 266 px cho mã. D2 giảm lề, bỏ khoảng trống lớn dưới tên agent sau tin đầu tiên.

### Khung D2

Giữ thứ tự DOM và thứ tự Tab tự nhiên. `body` cao 100dvh, margin 0, grid một cột `minmax(0,1fr)`, bốn hàng `auto auto minmax(0,1fr) auto`. Đặt `box-sizing:border-box`, `min-width:0` cho các con flex/grid, `min-height:0` cho vùng cuộn. Không dùng tọa độ tuyệt đối để ghim thẻ quyền lên tin cuối.

| Vùng từ trên xuống | Bố trí và chuỗi |
|---|---|
| Phiên trò chuyện | Hàng cao 32 px. Dải tab tự cuộn ngang trong phần còn lại, nút `add` “Phiên mới” đứng riêng 28 px. Tab tối đa 180 px, logo 16, “{nhà cung cấp} · {nhãn}”, chấm 7 có tên trạng thái và `close` “Đóng phiên”. Tab chọn có gạch trên 2 px, luôn cuộn vào tầm nhìn. |
| Tài khoản | Hàng 30 px, `account` + nhãn cắt đuôi + `chevron-down` “Đổi tài khoản trong phiên mới”, badge gói nếu có, khoảng co giãn, `terminal` “Mở trong terminal”, `history` “Lịch sử phiên”. Nút chỉ có biểu tượng khi hẹp. Tôn trọng canResume và idle. Lịch sử là dialog rộng tối đa min(440px,94vw), cao tối đa 70vh, có tiêu đề, giờ, “Đang tải…”, “Chưa có phiên nào trong thư mục này.” và “Đóng”. |
| Hạn mức trong header | Một dòng 22 px nếu có dữ liệu. Mỗi cửa sổ “5 giờ ▬ 72%”, thanh 3 × 36–56 px, số tabular. Chỉ hiện số còn lại khi host gửi số còn lại thay cho %. Hiện đủ một cửa sổ dưới 360 px, hai nếu vừa ở cỡ lớn hơn, nút “+{n}” mở toàn bộ. Hover, focus hoặc chạm mở cùng bảng chi tiết có nhãn, đã dùng/còn lại, tắt, đếm ngược và giờ đặt lại. Dùng format hiện có, bỏ mốc hết hạn, cập nhật mỗi 30 giây. Thiếu số liệu dùng “Chưa có dữ liệu”, không suy ra 0%. |
| Tin nhắn | `main` cuộn dọc riêng, padding trên/dưới 12, hai bên 10 px dưới 360 px, 12 px từ 360 px. Với view rộng hơn, căn giữa cột tối đa 820 px. Nút “↓ Tin mới” nổi ngay trên mép dưới main. |
| Dock | Theo thứ tự trạng thái/hàng đợi, khay trợ lý phụ, thẻ cần phản hồi, khung nhập, cảnh báo. Bỏ vùng rỗng. Lề ngang 8/10 px theo cùng mốc, đáy 8. Khi thiếu chiều cao, co khay thành số lượng, giới hạn chiều cao ô nhập, cho nội dung thẻ cuộn riêng, giữ hàng nút trong tầm với. |

### Chữ, khoảng cách và tương tác D2

- Dùng `--vscode-font-family`, cỡ gốc trên html là `var(--vscode-font-size, 13px)` (ví dụ 13 px). Nội dung 1rem/1.55, 400. Tên khối 1rem/1.45, 600. Mô tả, trạng thái và thời gian 0.92rem/1.4, 400. Tên tệp, lệnh và mã dùng `--vscode-editor-font-family`, `--vscode-editor-font-size`/1.5. Cho phép tăng cỡ chữ, chiều cao nêu trong bảng là tối thiểu.
- Nhịp 4 px giữa icon và nhãn, 6–8 px trong một cụm, 12 px giữa các khối, 20 px trước yêu cầu mới. Đường phân cách 1 px chỉ ở ranh giới vùng, code, dialog, thẻ cần chú ý. Icon codicon 14–16 px, vùng bấm tối thiểu 24 × 24, nút chính 30–32. Bo chip 5, code 8, thẻ 10, dock 12 px.
- Mỗi nút icon có tên tiếng Việt và tooltip. Hiện công cụ ẩn khi hover **hoặc** `:focus-within`, luôn hiện trên thiết bị không hover. Chừa chỗ sẵn để dòng không nhảy. Focus bàn phím có outline 2 px, offset −2. Mục mở dùng `chevron-down`, đóng `chevron-right`, nút có `aria-expanded` và `aria-controls`. Tách nút mở nhóm, nút tổng và link tệp thành các phần tử ngang hàng.
- Giữ cuộn ở cuối khi cách đáy <24 px. Lúc đọc phía trên, giữ mục neo và khoảng cách đến mép trên qua patch, gộp/mở, thay đổi chiều cao dock và đổi tab. Giữ phân trang 300 item gốc, “Tin trước”, “Tin sau”, “Tin mới”. Tính ranh giới lượt trên danh sách đầy đủ trước khi cắt trang. Nhóm qua trang có nhãn tiếp nối và đường tới trang còn lại, không lặp chân lượt hay dựng toàn bộ lịch sử trong DOM.
- `aria-live="polite"` công bố câu trả lời khi kết thúc, không đọc từng chunk, từng giây hay lặp lịch sử. Chỉ lỗi mới dùng `role="alert"`. Tôn trọng reduced motion, thay spinner xoay bằng biểu tượng tĩnh và nhãn.

## 2. Màu Tern sang biến VS Code

Tên trong bảng ghép sau tiền tố `--vscode-`. Luôn lấy cả nền và chữ của cùng loại điều khiển. Dùng màu theme ngay khi VS Code thay theme. Dark Modern và Light Modern dùng cùng quy tắc, không cố định mã màu ảnh mẫu.

| Vai trò trong Tern | Hậu tố biến CSS D2 |
|---|---|
| Nền chính, chữ thường/đậm, chú thích | `sideBar-background`, `sideBar-foreground` dự phòng `foreground`, `descriptionForeground`. Tăng độ đậm bằng font-weight. |
| Tab, đường chia, viền mạnh | `editorGroupHeader-tabsBackground`, `tab-activeBackground`, `tab-activeForeground`, `tab-inactiveBackground`, `tab-inactiveForeground`, `tab-activeBorderTop` dự phòng `focusBorder`. Đường chia dùng `panel-border` hoặc `widget-border`. |
| Nền xám của tin người dùng, mã | Tin dùng `textBlockQuote-background`, dự phòng trộn 7% `foreground` với nền chính. Mã dùng `textCodeBlock-background`, `editor-foreground`, mã ngắn dùng `textPreformat-foreground`. |
| Xanh ngọc nhấn, liên kết, tiến trình | `textLink-foreground`, `textLink-activeForeground`, `progressBar-background` trên rãnh `scrollbarSlider-background`. Gạch chân link, giữ nhãn %. |
| Dock, chip, danh sách nổi | `input-background`, `input-foreground`, `input-placeholderForeground`, `input-border`. Chip dùng `badge-background` và `badge-foreground`. Danh sách dùng `editorWidget-background`, `editorWidget-foreground`, `widget-shadow` và cặp `list-activeSelectionBackground` / `list-activeSelectionForeground`. |
| Nút, hover, focus | `button-background` / `button-foreground`, `button-hoverBackground`, `button-secondaryBackground` / `button-secondaryForeground` và `button-secondaryHoverBackground` cho nút phụ, `toolbar-hoverBackground` cho icon, `list-hoverBackground` cho dòng, `focusBorder` cho focus, `disabledForeground` cho vô hiệu. |
| Xong, chờ, lỗi, thông tin | `testing-iconPassed`, `editorWarning-foreground`, `errorForeground`, `editorInfo-foreground`. Luôn kèm trạng thái bằng chữ hoặc icon khác hình có tên đọc được. |
| Thêm và xóa | Số dùng `gitDecoration-addedResourceForeground` và `gitDecoration-deletedResourceForeground`. Dòng dùng `diffEditor-insertedLineBackground` / `diffEditor-removedLineBackground`, đoạn đổi dùng `diffEditor-insertedTextBackground` / `diffEditor-removedTextBackground` trên `editor-background`. Chữ mã giữ `editor-foreground`. |

Với `.vscode-high-contrast` và `.vscode-high-contrast-light`, bỏ bóng, nền pha và giảm opacity. Bổ sung viền 1 px `--vscode-contrastBorder` cho thẻ người dùng, khung nhập, mã, chip, nút và cửa sổ nổi. Focus/chọn dùng `--vscode-contrastActiveBorder` dự phòng `--vscode-focusBorder`. Nếu màu phụ khó đọc, dùng chữ chính, dấu +/−, hình trạng thái và viền thay phần màu bị mất. Kiểm tra độ tương phản chữ thường ≥4,5:1, viền điều khiển và focus ≥3:1 trên nền thực tế.

## 3. Tin nhắn và lượt trả lời

Các chuỗi trong ngoặc kép là nhãn D2. Dùng `l10n.t` qua [chatStrings](../src/chat/strings.ts), snapshot và `t` như [common.tsx](../webview/chat/common.tsx). Chuỗi lệnh và cấu hình thuộc `package.nls.json`. Cung cấp mẫu câu hoàn chỉnh có tham số cho thời gian và số bước. Giữ nguyên nội dung do người dùng, agent và model cung cấp sau lọc của host.

**Chào.** [Tern](reviews/tern-ref/welcome.png) căn giữa cụm tên/version và composer khi trống. `view/welcome.rs` có logo tùy chọn 52 × 52 và tip `lightbulb`. Agent tùy chỉnh trong ảnh chỉ có tên và phiên bản. D2 giữ ô nhập dưới đáy để không nhảy khi gửi. Căn giữa trong main, logo provider có sẵn 32 × 32, cách tên 8 px, tên 18/24 px 600, “CLI {phiên bản}” nếu biết, tiếp đến “Tài khoản · {nhãn}”. Sau 12 px hiện “Gõ @ để đính kèm tệp” và “Alt+K để thêm vùng chọn”, thêm “/ để xem lệnh” nếu có commands. Dùng “Đang kết nối…” khi starting. Ẩn cả cụm khi có tin hoặc lỗi.

**Bạn.** [Thẻ user](reviews/tern-ref/user-hover.png) có nền nhẹ, rộng fit-content tối đa 94% (100% ở dưới 360 px), margin trái auto, padding 8 × 12 px, bo 10 px và góc dưới phải 4 px. Đặt tên “Bạn” cho trình đọc màn hình. Văn bản `pre-wrap`, đường dẫn an toàn, chip tệp/ảnh xuống hàng sau nội dung. Bên dưới có hàng cao 24 px gồm `copy` “Sao chép tin nhắn”, `edit` “Sửa tin nhắn” và giờ HH:mm nếu có. Tern cho quay lại lượt cũ. D2 chép văn bản sang nháp để gửi thành lượt mới, giữ nguyên lịch sử. Nếu nháp có nội dung, hỏi “Thay nội dung bản nháp?” với “Giữ bản nháp” và “Thay văn bản”. Giữ chip hiện có, nhắc “Đính kèm lại tệp hoặc ảnh của tin cũ.” khi cần. Khóa sửa khi chờ submitted. Tin chỉ có đính kèm thì ẩn hai thao tác văn bản.

**Trợ lý.** Mỗi đoạn Markdown chiếm 100% cột, không viền, không lặp nhãn vai trò trực quan. Giữ tên truy cập “Trợ lý”. Các đoạn cách 8 px, tiêu đề 1.1–1.25rem/1.4 đậm 600, danh sách thụt 18 px, trích dẫn lề trái 2 px. Code ngắn đệm 1 × 4 px. Khối mã có hàng ngôn ngữ hoặc “Mã” cao 28 px, nút `copy` “Sao chép” và `insert` “Chèn vào trình soạn thảo” bên phải, thân đệm 10 px, tab-size 4. Ở 320 px dùng icon cho nút, cho bảng và mã cuộn ngang cục bộ, không làm rộng body. Giữ [Markdown an toàn](../webview/chat/markdown.tsx), tô sáng có giới hạn, không nhúng HTML hay tải ảnh từ xa. [Link](../webview/chat/links.ts) đi qua host kiểm tệp và hỏi trước khi mở HTTP(S).

**Chân lượt.** [Reader](reviews/tern-ref/reader.png) hiện Copy reply, thời lượng, giờ và có thể thêm tốc độ, số token, chi phí nếu agent cung cấp. D2 dùng một hàng 24 px sau đoạn cuối khi lượt kết thúc, chữ phụ, `copy` “Sao chép câu trả lời” · “{thời lượng}” · “{giờ}”. Copy nối các đoạn Markdown của trợ lý trong đúng lượt bằng hai xuống dòng, bỏ tool, suy nghĩ và thông báo. Chỉ hiện nút khi có nội dung, vô hiệu nếu vượt 100.000 ký tự, giải thích “Câu trả lời quá dài để sao chép một lần.” Dùng thông điệp copy hiện có. Câu xác nhận chung nên là “Đã sao chép.” vì host hiện ghi “Đã sao chép mã.” Không lấy số ngữ cảnh cả phiên làm số token của lượt.

### Gộp theo dữ liệu, không theo số lần render

1. Với mỗi tab, lượt bắt đầu ở `user` và kết thúc trước `user` tiếp theo. Đoạn đầu lịch sử thiếu user vẫn hiển thị theo thứ tự. Chỉ lượt cuối mới có thể đang chạy khi status là running, permission hoặc stopping. Dùng [applyPatch](../src/chat/protocol.ts) thay toàn item theo id. Cập nhật lại một tool hay plan giữ nguyên vị trí và không tăng số bước.
2. Mỗi dãy liên tiếp `thinking | tool` có tool tạo một nhóm. Mỗi item là một bước, kể cả một thought đã gộp nhiều chunk. Thought đứng riêng dùng trực tiếp hàng suy nghĩ. Plan, lời trợ lý, subagent, quyết định quyền, notice, auth, lỗi và user ngắt dãy. Không kéo công việc qua một đoạn trả lời. Ví dụ `user → thought → read → search → edit → execute → assistant` cho một nhóm 5 bước. Trong [mẫu C5](reviews/chat-c5/dark.png), plan và câu trả lời xen giữa tách các nhóm, giữ đúng trình tự.
3. Khóa mở/đóng theo tab + id đầu dãy + loại khối, từng tool/thought có khóa riêng. Khi đang làm, mở nhóm mặc định, hiện “Đang làm · {n} bước”, `loading` và thời gian nếu biết. Khi đã chuyển sang lời đáp và các tool đã kết thúc, hoặc lượt đã dừng, thu còn một hàng “Đã làm trong 12 giây · 5 bước”, tổng thay đổi và chỉ báo lỗi nếu có. Giữ lựa chọn mở/đóng thủ công qua patch và đổi tab. Nếu người dùng đóng khi đang chạy thì vẫn cập nhật tiêu đề. Dọn trạng thái khi đóng tab.
4. [Tern khi gộp](reviews/tern-ref/reader.png) vẫn để vài dòng cuối và gom bước cũ vào biểu tượng + số. [Mở nhóm](reviews/tern-ref/work-open.png) tách các dòng. D2 theo §3 của kế hoạch, đóng thật sự chỉ còn tiêu đề, cao tối thiểu 28 px. Khi hẹp dùng “12 giây · 5 bước”, giữ câu đầy đủ trong tên truy cập. Khi mở, thụt 8 px, kẻ dọc 1 px bên trái, giữ từng thân tool đóng cho tới khi chọn. Lỗi có nhãn “{n} thất bại” ngay cả khi gộp, ưu tiên hơn đồng hồ.
5. Đo thời lượng quan sát được bằng đồng hồ đơn điệu lúc nhận patch trực tiếp, từ lúc thấy bước đầu đến bước cuối kết thúc, không cộng chồng tool song song. Với thought dùng khoảng streaming, với tool dùng pending/in_progress đến completed/failed, với lượt dùng user mới lúc chạy đến khi kết thúc. Chỉ cập nhật hiển thị mỗi giây. Nếu ngừng mà tool chưa báo xong, dừng đồng hồ, ghi “Chưa có kết quả”. Dưới 1 giây bỏ phần thời lượng, từ 60 giây dùng “1 phút 05 giây”. Lúc nạp snapshot, phát lại lịch sử, thiếu đầu/cuối hoặc chỉ nhận một patch đã xong, bỏ giờ và thời lượng không biết, dùng “Đã làm · {n} bước” và “Suy nghĩ”. Không tạo mốc giờ giả từ lúc khởi tạo giao diện.

**Suy nghĩ.** Tern dùng `omp.thinking.live` mở khi stream, `omp.thinking` đóng sau đó. Xem [đang chạy](reviews/tern-ref/thinking-live.png), [đóng](reviews/tern-ref/thought-folded.png), [mở](reviews/tern-ref/thought-open.png). D2 mặc định gộp cả lúc stream theo PLAN-chat. Hàng 26 px, `lightbulb`, “Đang suy nghĩ…” hoặc “Suy nghĩ 5 giây”. Mở cho thấy các đoạn văn bản nhận được, chữ phụ nghiêng, thụt 16 px, cách đoạn 4 px. Chỉ hiển thị thought do host chuyển. Không tự mở khi nội dung nối thêm.

## 4. Dòng công cụ, sửa tệp và kế hoạch

`view/tools/mod.rs` chọn renderer theo loại, gắn đích, trạng thái, tuổi hoặc thời lượng và phần xem trước. Tern có thể nhóm nhiều lần đọc liên tiếp, tự mở checklist và lệnh đang chạy, hiện lỗi cùng mã thoát. D2 dùng một hàng cho mỗi item tool của host. Bố trí grid `16px auto minmax(0,1fr) auto auto`, gap 4 px, cao 26 px, lần lượt icon, động từ, đích, số thay đổi, trạng thái. Thời lượng nằm cạnh trạng thái khi đủ rộng hoặc trong chi tiết. Dưới 360 px ẩn chữ trạng thái thành công, giữ dấu kiểm, tên truy cập và trạng thái lỗi.

| toolKind | Codicon | Nhãn và đích |
|---|---|---|
| read, edit | `book`, `edit` | “Đọc”, “Sửa” + tệp và dòng hoặc tên tệp trong diff |
| delete, move | `trash`, `go-to-file` | “Xóa”, “Di chuyển” + tệp |
| search, execute | `search`, `terminal` | “Tìm”, “Chạy” + từ khóa hoặc lệnh có trong tiêu đề |
| fetch, think | `globe`, `lightbulb` | “Tải”, “Phân tích” + tiêu đề |
| switch_mode, other | `settings-gear`, `tools` | “Đổi chế độ”, “Công cụ” hoặc tên do agent gửi |

- Ưu tiên tiêu đề có nghĩa, tránh “Đọc Đọc …”. Chỉ bổ sung đường dẫn nếu chưa có trong tiêu đề. Đích chữ đơn cách, ellipsis giữa đường dẫn để giữ tên tệp, đầy đủ khi focus hoặc mở. Không suy lệnh từ output. Trạng thái `circle-outline` “Đang chờ”, `loading` “Đang chạy”, `check` “Hoàn tất”, `error` “Thất bại”. Tool thất bại có thể thuộc lượt thành công.
- Mở thân nếu có chi tiết. Liệt kê vị trí dưới dạng link `tệp:dòng`, output thuần `pre-wrap`, đệm 8 px, tối đa min(240px,32vh) rồi cuộn, giữ giới hạn host 20 KiB. Nếu thiếu output và vị trí, chỉ mở để đọc tiêu đề bị cắt. Không cho chạy lại lệnh khi bấm.
- [Cây tệp](reviews/tern-ref/files-tree.png) mở khi hover/focus tổng `+N −M`. Tính trên diffs hiện có trong nhóm, cộng theo từng path qua các lần sửa, ghi “Tổng theo các lần sửa” vì có thể sửa cùng dòng nhiều lần. Dựng cây từ path tương đối, `folder-opened` / `file`, thụt 12 px mỗi cấp, giới hạn 3 cấp rồi gộp đường dẫn. Popup tối đa min(320px,100vw − 24px) × 36vh, cho chuyển chuột hoặc Tab vào trong. Click tổng ghim cây, Esc đóng và trả focus. Chọn tệp mở đúng hàng, nhiều lần sửa thì liệt kê theo thứ tự bước. Cập nhật theo id và index, bỏ tham chiếu hết hiệu lực.
- [Diff ngay trong dòng](reviews/tern-ref/diff-inline.png) mở dưới Edit. Mỗi tệp có path, +/−, `diff` “Mở diff”. Một cột, số dòng rộng theo số chữ số, dấu +/− rộng 14 px, nội dung wrap như [mẫu 320](reviews/tern-ref/diff-320.png), giữ dấu và số ở dòng đầu khi xuống hàng. Hai dòng ngữ cảnh trước/sau, tối đa 10 dòng xem trước, ghi “Còn thay đổi · Mở diff” khi bị cắt. [Tern xem lại](reviews/tern-ref/diff-review.png) giữ bản ghi lúc mở, `[` / `]` đổi tệp, [chia đôi](reviews/tern-ref/diff-split.png) có cột “Trước” và “Sau”. D2 giao chế độ đầy đủ cho `openDiff(id,index)` → `vscode.diff` trên tài liệu ảo. Không ép hai cột vào sidebar.
- **Giới hạn bắt buộc cho diff nội tuyến.** [model.ts](../src/chat/model.ts) giữ oldText/newText ở host. [patch.ts](../src/chat/patch.ts) chỉ gửi path, added, removed, diffId. D2 cần bổ sung trường tùy chọn cho các dòng xem trước đã lọc, ví dụ `preview?: { lines: { kind: 'context'|'add'|'remove', line: number, text: string }[], truncated: boolean }` cho từng diff. Tận dụng kết quả diffLines hiện có, số dòng cũ cho xóa, mới cho thêm và ngữ cảnh. Lọc bí mật trên nội dung tích lũy trước khi cắt, giới hạn thêm 4 KiB mỗi bản xem, chỉ gửi cho path đã qua kiểm tra. Không chuyển cả hai bản, không đọc tệp trên đĩa để dựng lại. Ghi nhật ký theo quy định khi D2 thay hợp đồng. Nếu không có preview thì vẫn hiện tóm tắt và Mở diff.
- **Kế hoạch.** [Todo 2/3](reviews/tern-ref/plan.png) từ `view/tools/todo.rs`. D2 đặt `checklist` “Kế hoạch · 2/3” độc lập ở vị trí đầu tiên của plan, thay danh sách tại chỗ. Mở mặc định khi còn việc, đóng khi xong trừ khi người dùng đã chọn. Mục chờ vòng rỗng, đang làm chấm nhấn và chữ 600, đã xong dấu kiểm và gạch ngang, ưu tiên cao có “Ưu tiên cao” trong tên truy cập. Hàng cao tối thiểu 24 px, nội dung dài xuống dòng. Không tạo checkbox chỉnh được. Có thể dùng mục đang làm làm nhãn hoạt động trên dock.

## 5. Dock và các yêu cầu cần phản hồi

### Hoạt động, trợ lý phụ và danh sách

- [Khi chạy](reviews/tern-ref/running.png), Tern có bộ đếm, thời gian, tên bước, lệnh nền, khay agent và vạch ngữ cảnh. D2 dành một hàng cao 24 px cho `loading`, thời gian quan sát được và mục plan hiện hành hoặc “Đang trả lời”. Khi có hàng đợi, hiện “Có một yêu cầu chờ gửi”. Không suy số tiến trình từ output.
- [Khay Tern](reviews/tern-ref/subagent.png) ưu tiên lỗi, đang chạy/chờ, xong rồi hủy. Thẻ có tên, số tool, thời lượng, việc đang làm và model khi có. Khi tất cả xong/hủy, thu thành chấm. Chọn thẻ mở hội thoại con chỉ đọc, Task đưa đến lệnh khởi tạo, Back/Esc trở về nháp. [Danh sách /agents](reviews/tern-ref/roster.png) xếp con ngay sau cha, chi tiết bên phải, Enter xem, X dừng nếu được hỗ trợ.
- D2 dùng `organization` “Trợ lý phụ · {tên}” trong lượt, nhiệm vụ trên dòng kế, trạng thái ở cuối. Khay trên dock hiện một thẻ đang hoạt động cao tối thiểu 44 px và nút “Trợ lý phụ ({n})”. Khi tất cả xong, giữ nút có chấm và số. Mở danh sách một cột, mỗi hàng tên, trạng thái, nhiệm vụ, “Đến nhiệm vụ” đưa về đúng item, kể cả trang cũ. Esc đóng, giữ nháp và trả focus. Chỉ có `name, task, state` nên bỏ số tool, model, quan hệ cha con, transcript con và nút dừng riêng.
- Nhãn theo mã pending / running / idle / requires_action / completed / failed / cancelled / disconnected / unknown lần lượt là “Đang chờ”, “Đang chạy”, “Đang rảnh”, “Cần thao tác”, “Hoàn tất”, “Thất bại”, “Đã hủy”, “Mất kết nối”, “Chưa rõ trạng thái”. Trạng thái mới thay thẻ cũ theo id. Không kết luận trợ lý phụ kết thúc chỉ vì lượt cha xong.

### Quyền, câu hỏi và lỗi

**Quyền.** [Tern](reviews/tern-ref/permission.png) hiển thị tiêu đề, lệnh hoặc diff, dải nút dưới đường kẻ và thu composer. `overlays/permission.rs` xếp từ chối trước, mặc định cuối, Enter chọn mặc định và Esc từ chối hoặc hủy. [Ở 320 px](reviews/tern-ref/permission-320.png) nút cuối bị cắt. D2 giữ quy tắc quyền đã kiểm thử của dự án.

1. Tìm yêu cầu chưa giải quyết đầu tiên trên **toàn tab hiện hành**, tách khỏi main, đặt ngay trên ô nhập với khoảng cách 6 px. Thu khay và gợi ý, giữ nháp cùng nút Dừng. Thẻ nền widget, viền cảnh báo 1 px, bo 10 px. Hàng `shield` “Yêu cầu quyền” và “Còn {n} yêu cầu chờ”. Thân đệm 10 px, tiêu đề nguyên văn đã lọc, wrap mọi chuỗi, cuộn riêng sau 25vh. Hợp đồng chỉ có title và các lựa chọn, không dựng lệnh hoặc diff bằng cách dò tool gần nhất.
2. Hàng nút tách khỏi vùng nội dung cuộn, cách 6 px, cao mỗi nút ít nhất 30 px. Grid hai cột `minmax(0,1fr)` khi vừa, một cột nếu nhãn dài hoặc tăng cỡ chữ. Không cắt chữ hay mất nút cuối. Khi view rất thấp, cho toàn vùng dock cuộn tới mọi điều khiển, giữ nút quyết định gần mép dưới. Thứ tự và chỉ số gốc, phím 1–4 tương ứng “Cho phép”, “Luôn cho phép”, “Từ chối”, “Luôn từ chối” **khi agent gửi đúng thứ tự đó**. Nếu trùng kind, nối thêm tên lựa chọn. Chỉ allow_once dùng nền chính.
3. Focus vào nhóm `tabindex="-1"` đúng một lần khi yêu cầu lên đầu hoặc khi chuyển đến tab đang chờ. Số chỉ có hiệu lực bên trong nhóm, bỏ qua IME, phím giữ và phím bổ trợ. Enter/Space chỉ kích hoạt nút đang focus. Không tự chọn khi nhận Enter từ ô nhập. Gửi `permission(tab,id,option)` cho thẻ còn hiệu lực. Host vẫn xác nhận riêng quyền lâu dài. Giữ cảnh báo “CLI có thể ghi nhớ quyền này trong phiên hiện tại hoặc cho các phiên sau.” và khi readOnly “Từ chối có thể hủy lượt này.”
4. Agent rút, người dùng chọn hoặc hủy thì theo patch host, đóng đúng thẻ và hiện thẻ kế. Với thẻ đã xử lý chỉ ghi một dòng `shield` “{tiêu đề} · {quyết định}” hoặc “Đã hủy” tại vị trí cũ. Trả focus về nháp khi hết hàng đợi nếu focus còn ở thẻ. Không nhảy trang hoặc kéo người đọc xuống. Giữ chỉ báo “Chờ quyền” trên tab khác.

**Câu hỏi.** [Tern](reviews/tern-ref/question.png) dùng `overlays/ask.rs` cho form, radio, checkbox và ô nhập, dấu bắt buộc, lỗi dưới trường, che trường bí mật, “Từ chối”, “Hủy”, “Gửi câu trả lời”. `overlays/plan.rs` có bảng duyệt kế hoạch riêng. Nếu câu hỏi đến dưới dạng yêu cầu quyền hợp lệ, D2 dùng cùng vị trí và chính các lựa chọn host cấp. Câu hỏi dạng Markdown vẫn ở luồng, trả lời bằng ô nhập. Client hiện không hỗ trợ RPC elicitation hay duyệt kế hoạch Cursor. Không tạo form có nút gửi khi chưa có đường trả lời. Một plan cập nhật tiến độ không đòi duyệt.

**Lỗi và thông báo.** [Request failed](reviews/tern-ref/error.png) có icon, tiêu đề, mã và mô tả. D2 dùng `error` “Yêu cầu thất bại”, nội dung đã lọc xuống dòng, nút “Đổi tài khoản trong phiên mới”. Chỉ hiện mã nếu có sẵn, không tự thử lại. Thông báo thường là `info` + văn bản, cách trên dưới 6 px. Giữ “Đã ngắt” hoặc cảnh báo nếu host gửi. Khi auth, dùng “Cần đăng nhập. Sau khi đăng nhập, hãy mở phiên mới.” và “Đăng nhập trong terminal” theo thao tác người dùng. Không sao chép cửa sổ thông báo toàn cục, luồng xác thực hoặc trình xem lưu lượng của Tern.

### Ô nhập

- Khung đệm 8 px, viền input 1 px, bo 12 px, focus-within dùng focusBorder. Đặt chip trước textarea, sau đó hàng điều khiển. Textarea không viền riêng, hai dòng tối thiểu khi đủ chỗ, cao tối đa 40vh rồi cuộn, “Nhập yêu cầu…”. Nhãn “Đang kết nối”, “Sẵn sàng”, “Đang trả lời”, “Chờ quyền”, “Đang dừng”, “Lỗi” theo tab, không lặp trạng thái đang chạy ở hai hàng.
- Hàng điều khiển ở 480 px gồm `mention` “Đính kèm tệp”, “/” nếu có lệnh, “Chế độ”, “Mô hình”, “Ngữ cảnh 38%”, nút chính bên phải. 300–359 px đưa @, / và ngữ cảnh lên hàng phụ cao 24 px. Hàng cuối dùng `minmax(0,1fr) minmax(0,1fr) 32px` cho mode, model và gửi/dừng, gap 4 px. Nếu thiếu chỗ ở cỡ chữ lớn cũng dùng hai hàng. Co nhãn bằng ellipsis, tooltip đủ tên. “Hỏi trước”, “Kế hoạch”, “Chỉ đọc” lấy từ các mode hợp lệ. Chỉ cho đổi mode/model khi idle và host có lựa chọn. Thiếu trường thì bỏ ô đó.
- Ngữ cảnh dùng `used / size` khi size dương, tooltip “Đã dùng {used} / {size} token”. Chỉ biết used thì ghi “{used} token”. Tern báo chú ý từ 60%, mức cao từ 85% trong `view/dock.rs`. D2 có thể đổi màu vạch 2 px theo hai mốc kèm tên mức, tách biệt với hạn mức tài khoản ở header.
- Chip tự xuống hàng, cao 24 px, `file` với đường dẫn và khoảng dòng hoặc `file-media` “Ảnh {n} · {định dạng}”, `close` “Bỏ đính kèm”. Chip editor viền nét đứt, dấu + để thêm. [Gợi ý @](reviews/tern-ref/composer-320.png) và / dùng listbox phía trên khung, tối đa 32vh, giữ dòng chọn trong tầm nhìn. Có “Đang tải…” và “Không tìm thấy kết quả.” Giữ giới hạn 16 tệp/ảnh, 5 MiB ảnh PNG/JPEG/WebP khi được hỗ trợ, 100.000 ký tự và thông báo lỗi hiện có.
- `send` “Gửi” khi idle và nháp hợp lệ, `debug-stop` “Dừng” khi chạy hoặc chờ quyền, khóa khi đang dừng. Hiện “Gửi sau” riêng khi đang chạy, có nháp và chưa có lượt chờ. Không thay nút Dừng bằng Gửi sau. Giữ đúng một lượt chờ mỗi tab. Chỉ xóa phần đã gửi sau submitted.accepted, giữ phần thêm từ Alt+K và giữ nháp khi bị từ chối. Dưới khung giữ `info` “CLI có thể chạy lệnh và sửa tệp ngoài trình soạn thảo. VS Code không thể hoàn tác các thay đổi đó.”

## 6. Phím và ưu tiên

| Phạm vi | D2 |
|---|---|
| VS Code | Ctrl+Alt+B bật/tắt thanh phụ, Ctrl/Cmd+Esc mở chat theo kế hoạch, Alt+K thêm vùng chọn vào nháp. |
| Tab phiên | ←/→ chuyển, Home/End đến đầu/cuối, Delete đóng tab đang focus. |
| Trong nháp | Enter gửi theo enterToSend. Ctrl/Cmd+Enter gửi, Shift+Enter xuống dòng. Khi tắt enterToSend, Enter xuống dòng. Khi đang chạy, thao tác gửi xếp hàng nếu hợp lệ. Không gửi khi đang ghép dấu hoặc phím lặp. |
| Danh sách @ và / | ↑/↓ chọn, Tab hoặc Enter nhận, Esc đóng trước khi xử lý phím khác. Enter khi trùng hoàn toàn lệnh / theo cài đặt gửi. @ chưa có kết quả thì chặn Enter chọn nhầm. |
| Nhóm, tool, popup | Tab/Shift+Tab di chuyển, Enter/Space bật nút, Esc đóng lớp trên cùng và trả focus. Với thẻ quyền áp dụng §5, Dừng qua nút riêng. |

Tern còn có Ctrl+Enter/Ctrl+Q gửi sau, Esc dừng, Alt+M chọn mode, Alt+P chọn model, Shift+Tab/Alt+T đổi mức suy nghĩ, Ctrl+O mở output, Ctrl+T hiện danh sách việc, Ctrl+R lịch sử, Ctrl+Shift+Z về đầu câu trả lời và `?` xem phím. Đây là tham chiếu từ `overlays/help.rs` và guide/agents. Giữ phím hệ thống, phím soạn thảo và điều hướng focus của VS Code.

## 7. Khác biệt so với UI 0.3.0 hiện tại

Đối chiếu [Dark](reviews/chat-c5/dark.png), [Light](reviews/chat-c5/light.png), [High Contrast](reviews/chat-c5/contrast.png), [CSS](../webview/chat.css), [header](../webview/chat/header.tsx), [timeline](../webview/chat/timeline.tsx), [composer](../webview/chat/composer.tsx) và [state](../webview/chat/state.ts).

| Khối | 0.3.0 | Mục tiêu |
|---|---|---|
| Vị trí và tab | WebviewPanel, tab nội bộ, nhãn tới 210 px | D1 đưa sang Secondary Side Bar. D2 giữ tab, thu nhãn, ghim nút +. |
| Header | Tài khoản, gói, mode, model, terminal và lịch sử chung hàng có wrap | Hàng tài khoản và hai nút icon. Mode/model tập trung ở dock. |
| Hạn mức | Thanh 6 px, đếm ngược trên từng cửa sổ, cuộn ngang | Một hàng thanh 3 px, có bảng chi tiết khi hover/focus. |
| Chào | Biểu tượng hội thoại, tiêu đề và gợi ý chung | Logo, provider, phiên bản nếu biết, nhãn tài khoản và phím. |
| Bạn | Hộp rộng, viền trái và nhãn Bạn | Nền nhẹ lệch phải, thao tác sao chép/sửa nháp. |
| Trợ lý và mã | Lặp nhãn Trợ lý, thanh code có nút chữ dài | Văn bản toàn cột, thu nút code khi hẹp. |
| Suy nghĩ | Một details, không thời gian | Hàng có trạng thái, thời lượng khi đo được, mở độc lập. |
| Công việc | Mỗi tool có khung và summary riêng | Gộp dãy, một dòng khi đóng, một hàng mỗi bước khi mở. |
| Sửa tệp | Path, +/−, Mở diff dưới tool | Số cạnh tool và nhóm, cây tệp, xem trước nếu host cấp, giữ diff gốc. |
| Kế hoạch | Checklist luôn mở trong hộp | Đếm tiến độ, gộp được, đưa việc đang làm lên dock. |
| Trợ lý phụ | Thẻ trong luồng, trạng thái sát phải | Hàng nhiệm vụ, khay và danh sách truy cập nhanh. |
| Quyền và câu hỏi | Thẻ chờ nằm trong trang tin, tự cuộn tới thẻ | Một thẻ trên ô nhập, hiện số chờ, lịch sử ghi kết quả. |
| Lỗi và notice | Văn bản và icon, đổi tài khoản | Tiêu đề lỗi và hành động rõ, notice một dòng có thể wrap. |
| Chân lượt | Chỉ sao chép được khối code qua nút | Thời lượng nếu biết, sao chép cả câu trả lời. |
| Ô nhập | Mode lặp ở header và footer, nhiều nhãn chung hàng | Dock gọn hai hàng khi hẹp, giữ chip, gợi ý, hàng đợi, ngữ cảnh và cảnh báo. |

### Kiểm tra D2

Dùng 300 px để thử giới hạn và chụp 320/480 px trong ba theme. Thử tên dài, nhiều tab, thiếu model, usage chỉ có số còn lại, code và path dài. Mở một nhóm trong lúc tool cập nhật, cuộn lên rồi nhận quyền ngoài trang 300 item. Kiểm tra rút yêu cầu giữa hàng đợi, focus khi đổi tab, sửa tin khi có nháp, và mở đúng diff sau khi tool thay nội dung. Khi ẩn/hiện, không mất nháp hay gửi lại. Sau reload, lịch sử không sinh thời lượng giả.

D0 chỉ đặc tả. Hợp đồng hiện tại chưa mang phiên bản CLI, timestamp hoặc nội dung diff. Ẩn thông tin phụ thiếu dữ liệu. Chỉ ghi phiên bản khi có nguồn CLI đáng tin cậy, không dùng phiên bản adapter thay thế. Phần xem trước diff ở §4 cần phối hợp host. Mọi thay đổi hợp đồng khi triển khai phải ghi vào nhật ký theo kế hoạch.
