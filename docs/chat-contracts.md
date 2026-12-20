# Hợp đồng chat từ C1

[PLAN-chat](PLAN-chat.md) quy định phạm vi từng phase. [Spike C0](spikes-chat.md) ghi phép đo và những gì chưa được kiểm chứng. Tệp TypeScript được dẫn dưới đây là định nghĩa chuẩn cho các nhánh C2–C5.

## Mở phiên

`agentAccounts.openChat` nhận mã tài khoản cục bộ tùy chọn. Nếu thiếu, host mở QuickPick. Cần workspace tin cậy. Một panel Agent Chat chứa nhiều tab độc lập, mỗi tab sở hữu một `Session`, một `ChatHost` và một tiến trình ACP. Nút ▶ và `agentAccounts.openTerminal` dùng TerminalManager.

[agents.ts](../src/chat/agents.ts) là nơi duy nhất đăng ký `Record<ProviderId, Agent>`. `launchSpec(root, account, adapter, signal)` kiểm tra provider và cổng cô lập v1, tìm CLI tuyệt đối, chuẩn bị home và gọi factory với env cho process. Nếu thiếu CLI, hàm trả undefined và phiên báo lỗi. Giá trị null trong env xóa biến kế thừa. Không ghép lệnh shell, không chuyển nhãn tài khoản vào argv.

| ProviderId | Factory | Entry và biến | Mode C1 |
|---|---|---|---|
| claude | [claude.ts](../src/chat/agents/claude.ts) | dist/agents/claude.mjs, CLAUDE_CODE_EXECUTABLE | default, tắt allowDangerouslySkipPermissions |
| codex | [codex.ts](../src/chat/agents/codex.ts) | dist/agents/codex.mjs, CODEX_PATH | read-only |
| antigravity | [antigravity.ts](../src/chat/agents/antigravity.ts) | agy acp, giữ cổng M2 | default |

Factory `(cli, bundle, env) => LaunchSpec` trả `file, args, env, mode` và tùy chọn `meta, observe`. Hai bundle chạy bằng process.execPath với ELECTRON_RUN_AS_NODE=1. `meta` chuyển vào _meta của new/load. Mỗi lần gọi factory có thể đóng gói state riêng trong `observe(event)`. Sự kiện host đồng bộ gồm initialize và open với result, update với SessionUpdate, notification với method và params chưa kiểm kiểu của phương thức bổ sung, turn với PromptResponse. Tách dữ liệu hiển thị theo whitelist tại provider. Không lưu payload auth hoặc ghi raw RPC vào log. Đọc configOptions dù thiếu models. Cửa sổ quota và kích thước context có ý nghĩa khác nhau.

[acpClient.ts](../src/chat/acpClient.ts) dùng SDK v1 2.15.0 qua /unstable, Web Streams và NDJSON. [session.ts](../src/chat/session.ts) quản lý initialize → new hoặc load → đặt mode nếu cần → idle → prompt. Khi nhận quyền, giữ request đến khi người dùng chọn hoặc hủy. Trả optionId gốc theo chỉ số đã kiểm tra. Cancel là notification, đợi prompt kết thúc. Lượt cancelled có thể do từ chối quyền. end_turn vẫn có thể chứa tool thất bại. Chỉ phiên có lượt đang hoạt động mới được gọi fs hoặc terminal. Đóng phiên giải quyết mọi quyền đang treo, ngắt kết nối, dọn tiến trình và terminal.

[host.ts](../src/chat/host.ts) kiểm cwd, đường dẫn và đích liên kết qua [safePath.ts](../src/core/safePath.ts). Host hỏi riêng trước khi ghi bằng WorkspaceEdit hoặc chạy argv. Giới hạn đọc 5 MiB, đầu ra terminal giữ tối đa 20 KiB cuối, 16 terminal chưa release mỗi phiên. Theo [review C0](reviews/chat-c0.md), ba CLI đã ghim tự xử lý công cụ. Các giới hạn và undo của host chỉ áp dụng cho RPC gửi đến host. Một lệnh đã được người dùng cho phép chạy với quyền hệ điều hành của họ. Việc kiểm tra đường dẫn đầu vào không cách ly những tệp mà chương trình tự mở. Khi smoke thật luôn từ chối chạy lệnh và ghi file.

## Dữ liệu và webview

- [model.ts](../src/chat/model.ts) định nghĩa ChatItem và Transcript. id là chuỗi chỉ số trong mảng của một tab, giữ nguyên suốt phiên. Các loại gồm user, assistant, thinking, tool, plan, permission, subagent, error và notice. C1 dùng text thuần. Gộp chunk liên tiếp cùng loại và messageId, kết thúc streaming khi đổi nội dung hoặc kết thúc lượt. Tool dùng toolCallId phía host để cập nhật đúng vị trí và giữ trường thiếu, output giới hạn 20 KiB. Plan thay danh sách của lượt hiện tại.
- [patch.ts](../src/chat/patch.ts) lọc nội dung tích lũy trước khi gửi. Không chuyển env, rawInput, rawOutput dạng object, metadata ACP, khóa tài khoản hoặc sessionId sang giao diện. Chỉ chuyển vị trí tương đối trong cwd. Bất kỳ thao tác mở tệp nào cũng phải kiểm tra lại trên host. Log tùy chọn chỉ gồm chiều và tên RPC đã kiểm tra.
- [protocol.ts](../src/chat/protocol.ts) là nguồn kiểu chung. Sau ready, snapshot thay toàn bộ state và cung cấp strings. Mỗi patch mang danh sách tabs, active và patches theo tab. Mỗi phần tử trong items thay toàn bộ item tại chỉ số id bằng applyPatch. PatchQueue gộp thay đổi trong 33 ms. Mảng items rỗng không xóa lịch sử. Xóa cache khi tab biến mất. Trạng thái gồm starting, idle, running, permission, stopping, failed.
- Giao diện gửi ready hoặc new không kèm dữ liệu, select/close/cancel kèm tab, prompt kèm tab và text, permission kèm tab, id của card và option là chỉ số từ 0, link kèm tab và value dạng file:line[:column]. validate từ chối trường thừa. Host kiểm tab còn mở, tab hiện tại, trạng thái lượt và thứ tự yêu cầu quyền. optionId và resolved trên webview là chuỗi chỉ số cục bộ, -1 chỉ hủy. Dùng kind để hiển thị quyết định.
- [serializer.ts](../src/chat/serializer.ts) chỉ nhận danh sách khóa tab ngẫu nhiên và active từ setState. workspaceState giữ liên kết với fingerprint tài khoản, cwd và sessionId ACP. Chỉ khôi phục khi tài khoản và thư mục còn khớp. session/load phát lại lịch sử. Reload riêng webview chỉ cần snapshot từ host.

## Chạy kiểm thử và thêm fixture

Chạy `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, sau đó `xvfb-run -a pnpm test:integration` cho 1.95.0 và stable. Đặt VSCODE_VERSION khi cần chạy riêng. Bộ integration tạo HOME, workspace và CLI giả, dùng X11, kiểm initialize của hai bundle với home trống, mở chat bằng agy giả, thao tác qua CDP và reload cửa sổ. Không cần tài khoản thật.

[acpAgent.mjs](../test/fakes/acpAgent.mjs) là chương trình stdio chỉ trong test. Trong unit test tạo Session với ChatHost ở cwd tạm, gọi start với Promise của LaunchSpec gồm process.execPath, args là đường dẫn tuyệt đối tới file giả, env rỗng trong HOME tạm và mode default. Xem [chat.test.ts](../test/unit/chat.test.ts). Đợi idle, gọi prompt và luôn await dispose trong finally.

| Prompt hoặc RPC | Kịch bản |
|---|---|
| permission | Thought và plan tổng hợp, hai chunk Codex, tool và quyền agy. Chọn reject_once để nhận failed hoặc hủy khi đang chờ. |
| wait | Chờ session/cancel sau thought. |
| error | Lỗi quota có chi tiết riêng, UI chỉ hiển thị thông báo an toàn. |
| read | Request fs/read_text_file có id số 0. Chuẩn bị sample.txt với dòng hai là second. Trả liên kết tới dòng đó. |
| Text khác | Phát thought, plan và hai chunk “blue boat”. |
| session/load | Kiểm ID giả và phát lại user cùng assistant từ agy-load. |

Đặt fixture theo [quy ước C0](../test/fixtures/README.md#chat-acp--2026-12-21), một kết nối mỗi JSONL, giữ direction và message, phân biệt ID theo bên gửi và kiểu số/chuỗi. Lọc trong bộ nhớ trước khi ghi, chuẩn hóa đường dẫn và định danh kể cả khi bị tách giữa các chunk. Bỏ credential, email, mã tài khoản, mã tổ chức, stderr và dữ liệu riêng. Ghi nguồn, phiên bản, ngày, tách phần tổng hợp khỏi bản thu thật. Không đưa agent giả hoặc fixture vào VSIX.

## Quyền sửa khi chạy song song

| Nhánh | Tệp riêng |
|---|---|
| C2 Claude | src/chat/agents/claude.ts, src/chat/agents/claude/**, test/unit/chatClaude*.test.ts, test/fixtures/chat/claude-* |
| C3 Codex | src/chat/agents/codex.ts, src/chat/agents/codex/**, test/unit/chatCodex*.test.ts, test/fixtures/chat/codex-* |
| C4 agy | src/chat/agents/antigravity.ts, src/chat/agents/antigravity/**, test/unit/chatAgy*.test.ts, test/fixtures/chat/agy-* |
| C5 UI | webview/chat.tsx, webview/chat.css, webview/chat/**, src/chat/strings.ts, test/unit/chatUi*.test.ts, test/integration/chat*, docs/reviews/chat-c5/** |

Các tệp dùng chung gồm src/chat còn lại, src/core, src/extension.ts, src/accountCommands.ts, test/fakes, bộ integration chung, test/fixtures/README.md, manifest, cấu hình build và tài liệu kế hoạch. **Chỉ bổ sung và giữ tương thích.** Thêm trường tùy chọn hoặc loại message mới cùng validator và test, giữ tên, chữ ký, ý nghĩa ID và thứ tự xử lý hiện có. Giữ fixture C0 làm đối chứng, thêm file mới cho phép đo khác. Ghi lệch kế hoạch ở cuối nhật ký. Gom thay đổi buộc phải đổi cấu trúc, đăng ký sidebar và đóng gói phát hành ở C6.
