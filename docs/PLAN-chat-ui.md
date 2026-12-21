# PLAN v4: Chat cố định bên phải + giao diện theo Tern

Đã hoàn thành triển khai D3 cho 0.4.0, chờ review D3. Kế thừa `docs/PLAN-chat.md` (v3, 0.3.0) và `docs/chat-contracts.md`. Giao thức ACP, adapter, provider, usage và quy tắc smoke giữ nguyên; v4 chỉ đổi **nơi hiển thị** và **giao diện** của khung chat.

## 1. Mục tiêu
1. Khung chat **luôn nằm ở Secondary Side Bar bên phải**, giống Claude Code / Copilot Chat: có biểu tượng riêng trên thanh bên phải, đóng/mở bằng `Ctrl+Alt+B`, không còn là tab editor.
2. Giao diện chat **đẹp và gọn như chat ACP của Tern** (`/tmp/tern-src/app/tern-acpchat`, tài liệu `docs/src/guide/agents.md`), dùng màu theme VS Code.
3. Sidebar tài khoản bên trái giữ nguyên chức năng.

Ngoài phạm vi: thêm provider, đổi giao thức, đổi cách lưu tài khoản, chế độ chat nhiều kiểu (Reader/Spine/Console) cấu hình được (chỉ làm **một** kiểu mặc định chọn ở D0).

## 2. Quyết định kỹ thuật
- **Vị trí:** `contributes.viewsContainers.secondarySidebar` (ổn định từ VS Code 1.106) chứa view `type: "webview"` id `agentAccounts.chatView`. `engines.vscode` lên `^1.106.0`, `@types/vscode` `~1.106.0`; integration chạy `1.106.0` + `stable` thay cho `1.95.0` + `stable`.
- **Cutover sạch:** gỡ `WebviewPanel` của chat, `registerWebviewPanelSerializer`, `ViewColumn.Beside`. Không giữ chế độ "mở chat trong editor".
- **Vòng đời:** `registerWebviewViewProvider(..., { webviewOptions: { retainContextWhenHidden: true } })`. Phiên ACP sống ở host, không phụ thuộc webview: ẩn/hiện view hay kéo view sang chỗ khác không làm mất phiên; khi webview được resolve lại, host gửi lại toàn bộ trạng thái tab. Khôi phục sau Reload Window dùng trạng thái đã lưu (`workspaceState`), không còn serializer của panel.
- **Mở chat:** nút 💬, bấm tên tài khoản, `Ctrl/Cmd+Esc`, `Alt+K`, nút trên tiêu đề editor đều mở/focus view (`agentAccounts.chatView.focus`) rồi mở tab của tài khoản. Tab vẫn nằm trong webview như 0.3.0.
- **Bề ngang hẹp:** view phải dùng tốt từ 300 px; header, tab và ô nhập không tràn ngang.

## 3. Hướng thiết kế (chốt chi tiết ở D0)
Theo Tern:
- Không viền hộp cho mỗi tin; trợ lý chiếm toàn bề ngang, chữ thường; tin người dùng là khối nền nhạt có Copy/Sửa khi hover.
- Công việc của agent **gộp một dòng** "Đã làm trong 12 giây · 5 bước" mở ra thành mỗi bước một dòng (biểu tượng, tên tool, đích, trạng thái); suy nghĩ thành dòng "Suy nghĩ 5 giây".
- Sửa file: số `+N −M` cạnh dòng tool; diff inline gọn, nút Mở diff.
- Thẻ quyền và câu hỏi nằm **ngay trên ô nhập**, không chìm trong hội thoại.
- Ô nhập là "dock" dưới cùng: khung bo tròn nhẹ, chip tệp đính kèm, hàng nhỏ chứa mode, model, ngữ cảnh %, nút Gửi/Dừng.
- Màn hình chào khi tab trống: logo/tên provider, phiên bản CLI, tài khoản, gợi ý phím tắt.
- Chân lượt: thời gian, Copy câu trả lời.
- Usage hiển thị gọn ở header (một dòng, thanh mảnh), chi tiết khi hover.

## 4. Phase
| Phase | Nội dung | Phụ thuộc | Chạy |
|---|---|---|---|
| D0 | Chụp mẫu Tern + đặc tả thiết kế `docs/design-tern.md` | — | song song D1 |
| D1 | Chuyển chat sang Secondary Side Bar (host, manifest, khôi phục, test) | — | song song D0 |
| D2 | Làm lại giao diện webview chat theo `docs/design-tern.md` | D0, D1 gộp | sau |
| D3 | Sửa review, chụp ảnh 3 theme ở bề ngang 320/480 px, đóng gói 0.4.0 | D2 | sau |

Opus 5.5 review sau D1, D2 (kèm D0) và D3.

### D0 — mẫu Tern
- Chạy Tern (`/tmp/tern-bin/tern/tern`) dưới `xvfb-run` với HOME/XDG tạm; đăng ký **agent giả ACP của dự án** (`test/fakes`) làm custom agent để có hội thoại đủ loại (tin nhắn, suy nghĩ, tool, sửa file, plan, quyền) **không tốn quota**. Chụp ảnh từng trạng thái vào `docs/reviews/tern-ref/`.
- Nếu Tern không chạy được dưới xvfb: ghi lý do và rút thiết kế từ mã `/tmp/tern-src/app/tern-acpchat/src/view/**`, `transcript/**`, `overlays/**` và tài liệu.
- Viết `docs/design-tern.md`: bố cục, khoảng cách, cỡ chữ, ánh xạ màu Tern → biến `--vscode-*`, từng khối (user, trợ lý, suy nghĩ, nhóm công việc, tool, sửa file, plan, quyền, lỗi, chào, dock, chân lượt), trạng thái hover/focus, hành vi gộp/mở, kiểu mặc định chọn (Reader/Spine/Console) và lý do.

### D1 — Secondary Side Bar
- Manifest: container + view, icon `media/chat.svg`, engine 1.106, `@types/vscode`.
- Host: `src/chat/panel.ts` thành provider của WebviewView (đổi tên file nếu cần), gỡ `serializer.ts` hoặc chuyển phần lưu trạng thái sang `workspaceState`.
- Mọi lối vào mở chat như §2. Đóng view không dừng phiên; xoá tài khoản vẫn đóng tab và dừng tiến trình.
- Test: integration mở chat → view nằm ở secondary sidebar, gửi lượt bằng agent giả, ẩn/hiện view giữ phiên, Reload Window khôi phục tab, Restricted Mode vẫn chặn.

### D2 — giao diện
- Chỉ sửa `webview/chat/**`, `webview/chat.css`, `webview/chat.tsx`, chuỗi giao diện; không đổi giao thức host ↔ webview trừ khi bắt buộc (ghi nhật ký).
- Chụp ảnh so sánh với `docs/reviews/tern-ref/` ở Dark Modern, Light Modern, High Contrast; bề ngang 320 và 480 px.

## 5. Nhật ký thay đổi
- 2026-12-21 · D1. Đổi hỗ trợ Restricted Mode từ tắt toàn bộ extension sang `limited` để hai view hiện thông báo tin cậy. Chỉ khởi tạo kho tài khoản, dịch vụ và CLI sau khi có trust. `workspaceState` lưu thêm tab đang chọn. Khi nâng cấp từ 0.3.0, tab đang chọn trước đây chỉ có trong trạng thái editor nên dùng tab hợp lệ đầu tiên. Lệnh `chat.resume` focus view rồi chuyển phiên hiện tại sang terminal theo hợp đồng 0.3.0. Ảnh kiểm thử của 1.106.0 và stable lưu riêng theo bản trong `out/screenshots/` để giữ nguyên ảnh review cũ.
- 2026-12-21 · D2. Bổ sung trường tùy chọn `tool.diffs[].preview` theo [hợp đồng](chat-contracts.md#dữ-liệu-và-webview), giới hạn 10 dòng và 4 KiB mỗi tệp. Giữ nguyên chiều webview → host. Không truyền cwd hoặc phiên bản adapter, dùng `./` cho thư mục phiên và chỉ hiện giờ quan sát được trực tiếp. Gộp usage vào hàng tài khoản theo yêu cầu D2, chuyển dock sang hai hàng đến 430 px để chừa chỗ cho model và mode. Mã xuống dòng ở cỡ hẹp như Reader. Thẻ câu hỏi dùng lựa chọn quyền hiện có, câu hỏi văn bản trả lời bằng nháp. [Ảnh và đối chiếu](reviews/chat-d2/README.md).
- 2026-12-21 · Sửa [review D1](reviews/chat-d1.md) và [review D2](reviews/chat-d2.md). Hai webview gửi thêm `focus(focused)` đã kiểm kiểu vì VS Code không phản ánh focus trong iframe qua `focusedView`. Lệnh resume theo trạng thái hiển thị của Agent Chat. Khi ẩn, webview giữ ngữ cảnh tiếp tục nhận patch. Lúc kích hoạt, đóng tab editor chat cũ. Theo review, tab chỉ ghi tên tài khoản, tên nhà cung cấp vẫn có trong tooltip và nhãn trợ năng. Khay giữ một thẻ trợ lý phụ có thể bấm để xem danh sách. Thu gọn cảnh báo CLI thành một dòng, giữ nội dung đầy đủ khi rê chuột. Siết lọc và giới hạn mỗi dòng preview theo [hợp đồng](chat-contracts.md#dữ-liệu-và-webview). Không đổi ACP.
- 2026-12-21 · D3. Đóng gói 0.4.0 cho VS Code từ 1.106.0. [Bộ 42 ảnh mới và đối chiếu với Tern](reviews/chat-d3/README.md) dùng agent giả trên VS Code 1.106.0. Giữ bộ D2 làm đối chứng. Không bỏ qua finding minor nào.
