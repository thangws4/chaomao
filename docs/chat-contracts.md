# Hợp đồng chat từ C1

[PLAN-chat](PLAN-chat.md) quy định phạm vi từng phase. [Spike C0](spikes-chat.md) ghi phép đo và những gì chưa được kiểm chứng. Tệp TypeScript được dẫn dưới đây là định nghĩa chuẩn cho các nhánh C2–C5.

## Mở phiên

`agentAccounts.openChat` nhận mã tài khoản cục bộ tùy chọn. Nếu thiếu, host mở QuickPick. Cần workspace tin cậy. Một panel Agent Chat chứa nhiều tab độc lập, mỗi tab sở hữu một `Session`, một cwd và một tiến trình ACP. Nút ▶ và `agentAccounts.openTerminal` dùng TerminalManager.

[agents.ts](../src/chat/agents.ts) là nơi duy nhất đăng ký `Record<ProviderId, Agent>`. `launchSpec(root, account, adapter, signal)` kiểm tra provider và cổng cô lập v1, tìm CLI tuyệt đối, chuẩn bị home và gọi factory với env cho process. Nếu thiếu CLI, hàm trả undefined và phiên báo lỗi. Giá trị null trong env xóa biến kế thừa. Không ghép lệnh shell, không chuyển nhãn tài khoản vào argv.

| ProviderId | Factory | Entry và biến | Mode C1 |
|---|---|---|---|
| claude | [claude.ts](../src/chat/agents/claude.ts) | dist/agents/claude.mjs, CLAUDE_CODE_EXECUTABLE | default, tắt allowDangerouslySkipPermissions |
| codex | [codex.ts](../src/chat/agents/codex.ts) | dist/agents/codex.mjs, CODEX_PATH | read-only |
| antigravity | [antigravity.ts](../src/chat/agents/antigravity.ts) | agy acp, giữ cổng M2 | default |

Factory `(cli, bundle, env) => LaunchSpec` trả `file, args, env, mode` và tùy chọn `meta, observe, untestedCodex`. Hai bundle ESM chỉ dùng nội bộ. Entry chạy bằng process.execPath với ELECTRON_RUN_AS_NODE=1 rồi xóa biến trước khi sinh CLI. Gỡ biến Orca và override đăng nhập. Truyền .cmd nguyên vẹn. Nếu launcher Codex dùng env node, kiểm node trong PATH trước --version. Claude Code cần ≥ 2.1.327. Adapter Claude tự gọi auth status khi initialize và đầu mỗi prompt, chat không gọi thêm. `meta` chuyển vào _meta của new/load. Mỗi lần gọi factory có thể đóng gói state riêng trong `observe(event)`. Sự kiện host đồng bộ gồm initialize và open với result, update với SessionUpdate, notification với method và params chưa kiểm kiểu của phương thức bổ sung, turn với PromptResponse. Tách dữ liệu hiển thị theo whitelist tại provider. Không lưu payload auth hoặc ghi raw RPC vào log. Đọc configOptions dù thiếu models. Cửa sổ quota và kích thước context có ý nghĩa khác nhau.

[acpClient.ts](../src/chat/acpClient.ts) dùng SDK v1 2.15.0 qua /unstable, Web Streams và NDJSON. [session.ts](../src/chat/session.ts) quản lý initialize → new hoặc load → đặt mode nếu cần → idle → prompt. Khi nhận quyền, giữ request đến khi người dùng chọn hoặc hủy. Trả optionId gốc theo chỉ số đã kiểm tra. Cancel là notification, đợi prompt kết thúc. Lượt cancelled có thể do từ chối quyền. end_turn vẫn có thể chứa tool thất bại. SDK dùng connect cho cả phiên. Đóng phiên giải quyết quyền đang treo, close kết nối và dọn cây tiến trình.

- `clientCapabilities: {}`. Chỉ nhận `session/request_permission`. SDK từ chối fs/* và terminal/* bằng -32601. CLI tự thao tác theo mode, quyết định quyền và sandbox. Kiểm mode trước prompt, không bypass, ngắt khi mode đổi ngoài dự kiến. Cảnh báo cạnh ô nhập về thay đổi ngoài editor không thể undo trong VS Code. Chỉ kiểm đường dẫn cho liên kết của UI. Diff đến từ tool_call.content có type diff.
- Mỗi phiên chỉ có một prompt đang chạy và tối đa một lượt chờ. Chỉ gửi lượt chờ khi lượt cũ trả end_turn, bỏ khi hủy hoặc lỗi. agy coi prompt chồng là steer và trả prompt cũ ngay. Chỉ dùng _session/steering khi được quảng bá và kiểm chứng. Chuyển update_steps thành plan và _meta.codex.error.willRetry thành retryable.
- SDK truyền `$/cancel_request` theo requestId vào AbortSignal của handler, đóng card khi agent rút quyền. Codex reject_once có thể hủy lượt. Host xác nhận riêng cho allow_always, kể cả accept_execpolicy_amendment.
- Cả hai dạng auth/status_update và _auth/status_update có thể chứa dữ liệu riêng. `state=unauthenticated` hoặc lỗi ACP -32000 tạo item auth dẫn tới đăng nhập v1 bằng thao tác người dùng. authMethods rỗng chưa nói lên trạng thái đăng nhập.
- Với resume hoặc login, host kiểm tab và tài khoản, đóng adapter trước khi gọi v1. Resume dùng cwd ban đầu và sessionId do host giữ, khớp `^[A-Za-z0-9._-]{1,128}$`, loại tiền tố dấu trừ, dấu chấm đơn và đôi. Dùng argv của ▶, ép --no-daemon cho Codex cô lập. Shell Integration hoặc quoteArgv trước sendText. Không truyền ID qua webview.

## Dữ liệu và webview

- [model.ts](../src/chat/model.ts) định nghĩa ChatItem và Transcript. id là chuỗi chỉ số trong mảng của một tab, giữ nguyên suốt phiên. Các loại gồm user, assistant, thinking, tool, plan, permission, subagent, auth, error và notice. C1 dùng text thuần. Gộp chunk liên tiếp cùng loại và messageId, kết thúc streaming khi đổi nội dung hoặc kết thúc lượt. Tool dùng toolCallId phía host để cập nhật đúng vị trí và giữ trường thiếu, output giới hạn 20 KiB. Plan thay danh sách của lượt hiện tại.
- [patch.ts](../src/chat/patch.ts) lọc nội dung tích lũy trước khi gửi. Không chuyển env, rawInput, rawOutput dạng object, metadata ACP, khóa tài khoản hoặc sessionId sang giao diện. Chỉ chuyển vị trí tương đối trong cwd. Bất kỳ thao tác mở tệp nào cũng phải kiểm tra lại trên host. Log tùy chọn chỉ gồm chiều và tên RPC đã kiểm tra. Xóa cả APP_SERVER_LOGS và CLAUDE_AGENT_LOGS trước khi chạy adapter.
- [protocol.ts](../src/chat/protocol.ts) là nguồn kiểu chung. Sau ready, snapshot thay toàn bộ state và cung cấp strings. Mỗi patch mang danh sách tabs, active và patches theo tab. Mỗi phần tử trong items thay toàn bộ item tại chỉ số id bằng applyPatch. PatchQueue gộp thay đổi trong 33 ms. Mảng items rỗng không xóa lịch sử. Xóa cache khi tab biến mất. Tab có readOnly, queued và canResume. Trạng thái gồm starting, idle, running, permission, stopping, failed.
- Giao diện gửi ready hoặc new không kèm dữ liệu, select/close/cancel kèm tab, resume/login chỉ kèm tab, prompt/enqueue kèm tab và text, permission kèm tab, id của card và option là chỉ số từ 0, link kèm tab và value dạng file:line[:column]. validate từ chối trường thừa. Host kiểm tab còn mở, tab hiện tại, trạng thái lượt và thứ tự yêu cầu quyền. optionId và resolved trên webview là chuỗi chỉ số cục bộ, -1 chỉ hủy. Dùng kind để hiển thị quyết định.
- [serializer.ts](../src/chat/serializer.ts) chỉ nhận danh sách khóa tab ngẫu nhiên và active từ setState. workspaceState giữ liên kết với fingerprint tài khoản, cwd và sessionId ACP. Chỉ khôi phục khi tài khoản và thư mục còn khớp. session/load phát lại lịch sử. Reload riêng webview chỉ cần snapshot từ host.

## Chạy kiểm thử và thêm fixture

Chạy `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, sau đó `xvfb-run -a pnpm test:integration` cho 1.95.0 và stable. Đặt VSCODE_VERSION khi cần chạy riêng. Bộ integration tạo HOME, workspace và CLI giả, dùng X11, kiểm initialize của hai bundle với home trống, mở chat bằng agy giả, thao tác qua CDP và reload cửa sổ. Không cần tài khoản thật.

[acpAgent.mjs](../test/fakes/acpAgent.mjs) là chương trình stdio chỉ trong test. Trong unit test tạo Session với đối số đầu là đường dẫn cwd tạm, gọi start với Promise của LaunchSpec gồm process.execPath, args là đường dẫn tuyệt đối tới file giả, env rỗng trong HOME tạm và mode default. Xem [chat.test.ts](../test/unit/chat.test.ts). Đợi idle, gọi prompt và luôn await dispose trong finally.

| Prompt hoặc RPC | Kịch bản |
|---|---|
| permission | Thought và plan tổng hợp, hai chunk Codex, tool và quyền agy. Chọn reject_once để nhận failed hoặc hủy khi đang chờ. |
| wait | Chờ session/cancel sau thought. |
| error | Lỗi quota có chi tiết riêng, UI chỉ hiển thị thông báo an toàn. |
| read | Gửi fs/read_text_file và terminal/create, đòi cả hai trả -32601 rồi phát liên kết sample.txt:2. |
| withdraw, allow | Rút quyền bằng $/cancel_request hoặc chọn allow_once với diff tổng hợp, không thực thi lệnh. |
| auth, signed-out, mode, extensions | Lỗi -32000, notification chưa đăng nhập, chuyển mode trái phép hoặc plan agy và lỗi retry Codex. |
| Text khác | Phát thought, plan và hai chunk “blue boat”. |
| session/load | Kiểm ID giả và phát lại user cùng assistant từ agy-load. |

Đặt fixture theo [quy ước C0](../test/fixtures/README.md#chat-acp--2026-12-21), một kết nối mỗi JSONL, giữ direction và message, phân biệt ID theo bên gửi và kiểu số/chuỗi. Lọc trong bộ nhớ trước khi ghi, chuẩn hóa đường dẫn và định danh kể cả khi bị tách giữa các chunk. Bỏ credential, email, mã tài khoản, mã tổ chức, stderr và dữ liệu riêng. Ghi nguồn, phiên bản, ngày, tách phần tổng hợp khỏi bản thu thật. Không đưa agent giả hoặc fixture vào VSIX.

## Smoke C2–C4

Áp dụng nguyên [9 quy tắc của review C0](reviews/chat-c0.md#6-quy-tắc-smoke-cho-c2c4) kể cả khi chỉ chạy `initialize`. Cả hai adapter có thể chạm credential ngay bước này. Không dùng profile Orca, không tự đăng nhập, đăng xuất hoặc refresh OAuth. Không lưu giá trị credential hay định danh cá nhân. M2 ở quy tắc 8 là cổng cô lập agy của v1.

1. **Không bao giờ sao chép, symlink, hard link hay bind-mount** credential (`.credentials.json`, `auth.json`, token hoặc keyring của agy) sang một thư mục khác để chạy CLI hay adapter. Home tạm chỉ dùng cho đối chứng **không đăng nhập**.
2. CLI có credential chỉ chạy **tại chỗ** trên đúng thư mục gốc của tài khoản, để refresh (nếu có) ghi vào đúng nơi và đi qua khoá của chính CLI:
   - Tài khoản cô lập: `CLAUDE_CONFIG_DIR` hoặc `CODEX_HOME` = home của tài khoản trong `homeRoot` của extension. Ưu tiên một **tài khoản thử riêng do chủ dự án đăng nhập** qua extension.
   - System default: không đặt `CLAUDE_CONFIG_DIR`/`CODEX_HOME`, HOME thật. Chỉ dùng khi chủ dự án đồng ý cho phase đó, vì lịch sử phiên sẽ ghi vào `~/.claude/projects` và `~/.codex/sessions`.
   - Env dựng bằng đúng hàm của sản phẩm (`childEnv` cộng danh sách gỡ cho chat), không dùng allowlist riêng của prototype.
3. **Trước smoke**, chỉ ghi metadata, không in token: mtime, tuổi của `expiresAt` (Claude), tuổi của `last_refresh` (Codex). Nếu access token Claude đã hết hạn hoặc còn dưới 1 giờ, hoặc `last_refresh` của Codex quá 7 ngày, thì hoãn smoke và để chủ dự án dùng CLI bình thường một lần trước.
4. Không chạy hai tiến trình CLI của cùng tài khoản cùng lúc trong smoke. "Mở trong terminal" chỉ chạy sau khi adapter đã đóng. Dùng `--no-daemon` cho Codex cô lập, dọn `app-server` theo CODEX_HOME.
5. **Sau smoke**, so lại metadata. Credential được refresh tại chỗ là bình thường. Xuất hiện file credential ở nơi khác, hoặc CLI báo lỗi đăng nhập, thì **dừng và báo chủ dự án ngay**, không tự thử lại hay login.
6. Kiểm env của tiến trình CLI con qua **tên biến** trong `/proc/<pid>/environ` (không đọc giá trị): không có `ELECTRON_RUN_AS_NODE`, `CLAUDECODE`, `CLAUDE_CODE_PLUGIN_DIRS` hay biến override của PLAN §2.
7. Giữ các quy tắc cũ: tối đa 5 prompt ngắn và vô hại mỗi provider mỗi phase, cwd tạm, model rẻ nhất, không bypass. Chỉ được `allow_once` cho **một** lệnh vô hại trong cwd tạm khi cần fixture đường cho phép (m7). Còn lại đều `reject_once`.
8. agy: giữ cổng M2, smoke C4 chỉ chạy với System default và không dùng `--gemini-dir`/`--app-data-dir`. Phép thử M2 do chủ dự án làm theo đề xuất ở spike §3.
9. Sau mỗi smoke, kiểm `ps` không còn tiến trình con. Không đụng daemon `--managed-daemon` có từ trước.

Ghi kết quả trước và sau mỗi lần thử bằng metadata, chỉ nêu loại tài khoản và provider. Báo rõ nếu CLI tự refresh. Kiểm tra tiến trình theo cwd tạm, home tài khoản và adapter Node, dọn thư mục tạm. Không tự cấp quyền ghi để lấy diff. Dùng fixture tổng hợp khi chưa đủ điều kiện thử thật.

## Quyền sửa khi chạy song song

| Nhánh | Tệp riêng |
|---|---|
| C2 Claude | src/chat/agents/claude.ts, src/chat/agents/claude/**, test/unit/chatClaude*.test.ts, test/fixtures/chat/claude-* |
| C3 Codex | src/chat/agents/codex.ts, src/chat/agents/codex/**, test/unit/chatCodex*.test.ts, test/fixtures/chat/codex-* |
| C4 agy | src/chat/agents/antigravity.ts, src/chat/agents/antigravity/**, test/unit/chatAgy*.test.ts, test/fixtures/chat/agy-* |
| C5 UI | webview/chat.tsx, webview/chat.css, webview/chat/**, src/chat/strings.ts, test/unit/chatUi*.test.ts, test/integration/chat*, docs/reviews/chat-c5/** |

Các tệp dùng chung gồm src/chat còn lại, src/core, src/extension.ts, src/accountCommands.ts, test/fakes, bộ integration chung, test/fixtures/README.md, manifest, cấu hình build và tài liệu kế hoạch. **Chỉ bổ sung và giữ tương thích.** Thêm trường tùy chọn hoặc loại message mới cùng validator và test, giữ tên, chữ ký, ý nghĩa ID và thứ tự xử lý hiện có. Giữ fixture C0 làm đối chứng, thêm file mới cho phép đo khác. Ghi lệch kế hoạch ở cuối nhật ký. Gom thay đổi buộc phải đổi cấu trúc, đăng ký sidebar và đóng gói phát hành ở C6.
