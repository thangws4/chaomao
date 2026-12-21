# C4 · Antigravity · 2026-12-21

## Phạm vi

- Chat chỉ chạy `agy acp` cho System default. Factory chặn cả env cô lập khi chủ máy đã bật thử nghiệm terminal v1. Không thêm cờ thư mục, quyền tự động hay thao tác đăng nhập. Cổng M2 vẫn mở.
- Dùng vòng đời C1 cho new/load, list, mode default/plan, chọn model từ configOptions, quyền và cancel. Theo §6.5, giữ một prompt đang chạy và một lượt chờ. agy có thể kết thúc prompt cũ ngay khi nhận prompt chồng. Chỉ gửi lượt chờ sau end_turn và bỏ khi hủy hoặc lỗi. Không quảng bá thêm capability.
- Nhận tên gói đã lọc từ tier khi new/load. Context lấy từ usage_update. Hạn mức tài khoản lấy qua `agy usage --json` của v1. Gộp các lượt của mọi tab System default trong 30 giây. Kiểm trust, focus, cài đặt polling và trạng thái lần đọc trước. Lần đọc v1 mới thay lịch đã hẹn. Khi lỗi hoặc timeout, chờ v1 tự retry theo backoff.
- Nhớ toolCallId khi tên update_steps đến trước rawInput. Dùng các bước hợp lệ gần nhất cho plan, giữ nhãn thất bại và bỏ qua. Với invoke_subagent, chỉ hiển thị khởi chạy thành công và vai trò. Với subagent_update, cập nhật tại chỗ theo phiên con. Không đọc transcript, DB hoặc prompt riêng của trợ lý con. Chưa thấy subagent thật trong smoke.
- Lỗi -32000, yêu cầu đăng nhập dạng văn bản và trạng thái unauthenticated dẫn tới item auth. Phân biệt eligibility, kể cả trong error.data.message và notice. Bỏ nội dung riêng và URL xác minh. Kiểm bằng fixture C0 agy-main, agy-file, agy-perm, agy-load, mẫu lỗi usage v1 và kịch bản tổng hợp trong `test/fakes/scenarios/agy/turns.mjs`.
- Không thêm dependency. Không sửa file chung, fixture C0 hoặc nhật ký PLAN-chat.

## Smoke System default trên Linux

Dùng cwd tạm trống, HOME thật, bỏ CLAUDE_CONFIG_DIR và CODEX_HOME, env sản phẩm. Hai lần xem help trước smoke không làm đổi các mốc bên dưới. Chạy Session và factory đã bundle trên runtime Node của VS Code 1.95.0 với X11, thêm cờ tắt telemetry và chuyển log CLI sang /dev/null như C0. Kiểm tên biến trong /proc của cả ba tiến trình ACP, không thấy override bị cấm. Các CLI chạy lần lượt. Chọn Gemini Hydrogen và thought_level low được quảng bá, không có bảng giá trong ACP.

| Lần thử | Kết quả | Mtime keyring chung trước → sau (UTC) |
|---|---|---|
| New, prompt 1–2 | Mode default, có plan, tier và context. Trả đúng câu ngắn. Lượt yêu cầu hỏi quyền cho printf chưa kết thúc sau 45 giây, harness đóng phiên. Không có lỗi auth. | 20/12 22:48:13.163 → 21/12 00:05:13.220 |
| New và list, 0 prompt | Tìm lại đúng một phiên trước trong cwd tạm. | 21/12 00:05:13.220 → giữ nguyên |
| Load, prompt 3–4 | Phát lại hai câu người dùng và câu trả lời đầu. Cancel sau khoảng 450 ms trả cancelled. Từ chối yêu cầu tạo tệp bằng reject_once, tool failed, lượt end_turn. Cwd vẫn trống. | 21/12 00:05:13.220 → giữ nguyên |
| Usage sau khi đóng ACP | Adapter v1 trả ok với một cửa sổ. | 21/12 00:05:13.220 → giữ nguyên |
| TUI qua PTY, 0 prompt | Help có --conversation và alias --resume. Thử --conversation bằng ID ACP tại cùng cwd sau khi đóng ACP. Phát hiện chuỗi yêu cầu đăng nhập trước khi xác nhận lịch sử. Dừng smoke, báo chủ dự án, không thử lại. | 21/12 00:05:13.220 → giữ nguyên |

Tổng cộng 4/5 prompt, không cấp quyền. Mtime credential-user-scope giữ nguyên 08/12 17:01:29.979 UTC trong mọi lần thử. Không có file antigravity-oauth-token ở thư mục agy mặc định trước và sau. Keyring dùng chung đổi mtime một lần. Chỉ kiểm metadata nên không xác định được CLI có refresh token hay không. Không đọc nội dung keyring, sao chép credential, tự refresh, login hay logout. Đã kiểm ps, không còn agy hoặc tiến trình của cwd tạm, đã dọn thư mục tạm. Không lưu traffic thật.

## Khác biệt và lưu ý khi gộp

- Giữ ẩn nút chuyển terminal theo canResume. Phiên agy có metadata Antigravity nhận thông báo chưa xác minh được mở đúng phiên. Chưa thể kết luận về login TUI từ phép thử này.
- C4 dùng hook turn và lệnh refresh theo tài khoản để đi qua UsageService. Factory không nhận account hoặc lifetime, nên dùng WeakMap theo đối tượng env của adapter để nối lịch dùng chung mà không đưa mã tài khoản vào biến môi trường. Timer thuộc tài khoản, unref và hủy khi xóa tài khoản hoặc bắt đầu đọc usage. C6 nên chuyển lịch này vào UsageService khi có hook kết thúc lượt chung, tránh chạy hai lịch. Khi mất focus ở thời điểm hẹn, bỏ lượt cập nhật và để v1 tiếp tục polling.
- Hợp đồng classify chỉ nhận auth hoặc quota. Với lỗi RPC eligibility, host còn thêm thông báo lỗi chung sau thông báo cụ thể của agy, có thể kèm gợi ý thử lại. Có thể bổ sung cách trả lỗi đã lọc ở host khi gộp. Với notice, chỉ hiện lỗi cụ thể.

## Kiểm tra cuối

- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. 20 file test, 155 ca đạt, bỏ qua một ca shell chỉ chạy trên Windows.
- `xvfb-run -a pnpm test:integration` đạt trên VS Code 1.95.0 và stable 1.151.1 với `--ozone-platform=x11`. Tab riêng C4 hiển thị plan, subagent, lỗi eligibility và hành động đăng nhập qua CLI giả. Đóng tab trước khi kiểm reload hai tab ban đầu.
