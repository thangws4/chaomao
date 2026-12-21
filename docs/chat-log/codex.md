# C3 · Codex · 2026-12-21

Nhánh `chat-c3`, Linux x64. Dùng bộ ghim của C1, không thêm dependency. Không sửa file chung.

## Thực hiện

- Dùng factory Codex với bundle ESM và `CODEX_PATH`. Giữ cơ chế yêu cầu `read-only` của Session trước prompt, kể cả khi load. Kiểm launcher npm cần Node trước khi dò phiên bản, thêm nhận diện shim Windows. Windows mới thử bằng fixture, chờ C6 kiểm trên hệ điều hành thật.
- Đọc gói từ `_auth/status_update` theo danh sách PlanType, chỉ lấy hai meter chính của pool codex từ `quota/status_update`. Chuẩn hóa thời gian về phút và epoch ms, giữ % đã dùng. Không suy ra hết quota từ credits. Giữ `usage_update` cho context, không thay bằng `_meta.quota.token_count` tích lũy. Sidebar và header dùng chung dữ liệu trực tiếp của C1 đến khi polling có kết quả mới.
- Phân loại lỗi ACP -32003, 429, codexErrorInfo và lỗi quota dạng chữ. Hiển thị thông báo an toàn, gợi ý đổi tài khoản. Cập nhật cùng một lỗi khi Codex thử lại trong lượt, tách các lượt khác nhau. Nhận trạng thái đóng, lưu trữ, lỗi hệ thống. Trạng thái active/idle và waitingOnApproval vẫn do prompt và request quyền thực tế quyết định.
- Giữ plan ACP, chuyển thêm `update_steps` theo toolCallId. Lọc hai dòng Account và Session trong phản hồi cục bộ một chunk của `/status` trên 2.16.1. Không gợi ý `/logout`. Hợp đồng C1 không có hook kiểm prompt đi, vì vậy lệnh gõ tay vẫn do CLI xử lý. Không thử lệnh đó.
- Test dùng fixture C0, agent stdio và integration riêng. Integration thay CLI giả của runner trong HOME tạm bằng app-server giả nói chuyện với bundle thật. Kiểm `turn/start` dùng readOnly, networkAccess false, on-request và user. Kiểm plan, quota đổi trên sidebar, xác nhận modal VS Code trước khi gửi đúng execpolicy amendment, lọc /status và chuyển terminal sau khi PID adapter đã thoát. Dù bật useDaemon, resume tài khoản cô lập vẫn có `--no-daemon`, đúng cwd và home.

## Smoke tại chỗ

Codex System default, CLI 0.179.0, codex-acp 2.16.1 chạy bằng Electron VS Code 1.95.0. Dùng launchSpec, childEnv và cwd tạm, bỏ CODEX_HOME và CLAUDE_CONFIG_DIR. Chọn gpt-5.6-luna theo C0. Hợp đồng chỉ cho chọn model, không đổi reasoning effort, không xác nhận được low. Không có bảng giá ACP để xác nhận thứ tự chi phí. Tổng 5/5 prompt, hai yêu cầu quyền đều trả reject_once, không tạo tệp. Không có refresh hay xung đột quan sát được khi chạy lần lượt. Không thử đồng thời trên cùng tài khoản.

Mtime auth.json trước và sau **từng hàng** là `2026-12-19T15:26:41.719Z`. Tuổi last_refresh tính bằng giờ, làm tròn ba chữ số.

| Phép thử | Trước | Sau | Kết quả |
|---|---:|---:|---|
| Bản thử ban đầu, new và 3 prompt | 32.672 | 32.675 | Trả lời đúng, có quota và context, reject hủy lượt, session/cancel hủy lượt tiếp theo |
| Load | 32.675 | 32.676 | Có lịch sử, chỉ đọc |
| Resume ACP | 32.676 | 32.676 | Chỉ đọc, không phát lại |
| List để tìm phiên theo cwd | 32.724 | 32.724 | Đóng adapter. Tên script tạm trùng module Python pty, dừng trước khi chạy TUI |
| List sau khi đổi tên script | 32.728 | 32.728 | Tìm lại phiên, đóng adapter |
| TUI trong PTY, không prompt | 32.728 | 32.729 | Thấy lại lịch sử của phiên ACP |
| Bỏ override env, new và 1 prompt | 32.759 | 32.761 | Adapter mở mode khác, host gọi set_mode trước idle, chỉ đọc, model đúng, stream, quota, context, list và 49 lệnh sau lọc |
| Bỏ override env, load và 1 prompt | 32.761 | 32.763 | Có lịch sử, chỉ đọc, nhận yêu cầu quyền và reject_once, tool không tạo tệp, cancelled |
| Bỏ override env, resume ACP | 32.763 | 32.765 | Chỉ đọc, không phát lại |
| Bản cuối, list | 32.798 | 32.799 | Tìm lại lịch sử trong cwd thử |
| Bản cuối, load không prompt | 32.799 | 32.800 | Ban đầu báo read-only, vẫn gửi set_mode, mở đúng lịch sử và idle |

Kiểm tên biến qua /proc của CLI con trong mỗi lần chạy. Không thấy biến bị cấm theo §4. Kiểm ps theo cwd và adapter sau từng lần, không còn con của smoke. Giữ nguyên hai tiến trình dùng chung 445863 và 445954. Không sao chép hay liên kết credential, không đăng nhập, đăng xuất hoặc yêu cầu refresh. CLI lưu lịch sử tại chỗ theo §4.

## Điều chỉnh và giới hạn

- Bản thử đặt thêm CODEX_CONFIG và INITIAL_AGENT_MODE để áp read-only ngay ở thread/start. Test cô lập env C1 yêu cầu vắng cả hai. Đã bỏ, giữ đường ACP duy nhất như hợp đồng và smoke lại. Chính sách được xác nhận trước prompt, không giả định mode khi vừa tạo thread.
- Integration bắt thêm ca quyền khôi phục. Khi thread trả readOnly, adapter 2.16.1 có thể giữ restoredPermissions và bỏ cả sandboxPolicy, approvalPolicy và approvalsReviewer khỏi turn/start. Chỉ set_mode khi tên mode khác là chưa đủ. Hook open giữ danh sách lựa chọn qua sink.header, bỏ trường modes khỏi kết quả mở trước khi Session đọc để buộc xác nhận lại. Bỏ qua current_mode_update trước khi open kết thúc. Cách này dựa vào thứ tự hook C1, khi gộp có thể thay bằng một cờ yêu cầu xác nhận mode trong LaunchSpec nếu đổi hợp đồng. Đã hết ngân sách prompt nên kiểm bản cuối bằng load thật không prompt và turn/start với CLI giả.
- Riêng smoke TUI System default dùng `codex --no-daemon resume <id>` để không tạo daemon trên home thật. Sản phẩm giữ `codex resume <id>` cho System default theo §6. Không cấp quyền thật để lấy diff. Các ca cho phép dùng agent hoặc CLI giả.
- Không đổi mô hình khôi phục. Host dùng session/load khi cần lịch sử. Kiểm session/resume trực tiếp bằng SDK trên kết nối mới. Không dùng nó để dựng lại UI trống.

## Kiểm tra cuối

- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. Vitest chạy 19 file, 155 test đạt, 1 bỏ qua theo nền tảng. Trong đó 11 test mới của C3 đều đạt.
- `xvfb-run -a pnpm test:integration` đạt trên VS Code 1.95.0 và stable 1.151.1, cả hai dùng `--ozone-platform=x11` và HOME tạm. Không cài vào VS Code thật.
