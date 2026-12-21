# Hợp đồng chat sau gộp C2–C5

[PLAN-chat](PLAN-chat.md) quy định phạm vi từng phase. [Spike C0](spikes-chat.md) ghi phép đo và những gì chưa được kiểm chứng. Tệp TypeScript được dẫn dưới đây là định nghĩa chuẩn cho host, provider và webview.

## Mở phiên

`agentAccounts.openChat` nhận mã tài khoản cục bộ tùy chọn. Nếu thiếu, host mở QuickPick. Cần workspace tin cậy. View `agentAccounts.chatView` trong Secondary Side Bar chứa nhiều tab độc lập, mỗi tab sở hữu một `Session`, một cwd và một tiến trình ACP. Nút ▶ và `agentAccounts.openTerminal` dùng TerminalManager.

[agents.ts](../src/chat/agents.ts) là nơi duy nhất đăng ký `Record<ProviderId, Agent>`. `launchSpec(root, account, adapter, signal)` kiểm tra provider và cổng cô lập v1, tìm CLI tuyệt đối, chuẩn bị home và gọi factory với env cho process. Nếu thiếu CLI, hàm trả undefined và phiên báo lỗi. Giá trị null trong env xóa biến kế thừa. Không ghép lệnh shell, không chuyển nhãn tài khoản vào argv.

| ProviderId | Factory | Entry và biến | Mode ban đầu |
|---|---|---|---|
| claude | [claude](../src/chat/agents/claude/index.ts) | dist/agents/claude.mjs, CLAUDE_CODE_EXECUTABLE | default, tắt allowDangerouslySkipPermissions |
| codex | [codex](../src/chat/agents/codex/index.ts) | dist/agents/codex.mjs, CODEX_PATH | read-only |
| antigravity | [antigravity](../src/chat/agents/antigravity/index.ts) | agy acp, giữ cổng M2 | default |

Factory `(cli, bundle, env, version?) => LaunchSpec` tạo state riêng cho từng phiên. Trả `file, args, env, mode`, tùy chọn `meta` cho new/load, `notice` đã lọc và các hook bên dưới. Hai bundle ESM chỉ dùng cá nhân/nội bộ. Entry chạy bằng process.execPath với ELECTRON_RUN_AS_NODE=1 rồi xóa biến trước khi sinh CLI. [env.ts](../src/core/env.ts) gỡ override PLAN §2, Orca, ngữ cảnh Claude/Codex, log và cấu hình adapter kế thừa, VSCODE_*, ELECTRON_*, GDK_BACKEND và CHROME_DESKTOP trước khi áp env tường minh của tài khoản và adapter. Truyền .cmd nguyên vẹn. Nếu launcher Codex dùng env node, kiểm node trong PATH trước --version. Claude Code cần ≥ 2.1.327. Adapter Claude tự gọi auth status khi initialize và đầu mỗi prompt, chat không gọi thêm.

## Hook theo provider

| Hook đồng bộ | Hợp đồng |
|---|---|
| `confirmMode` | Khi true, host luôn đợi `session/set_mode` thành công sau new/load, kể cả khi agent đã báo đúng mode. Codex bắt buộc dùng cờ này để xóa restoredPermissions trước turn/start. |
| `permissionMode(tool, option)` | Với lựa chọn cho phép, trả ID mode đích, `null` để ẩn hoặc `undefined` nếu không đổi mode. Host ẩn mọi đích ngoài allowedModes và mọi quyền switch_mode không rõ đích. Luôn giữ lựa chọn từ chối. Không còn lựa chọn thì trả cancelled. |
| `mapUpdate(update)` | Trả SessionUpdate thay thế, `null` để bỏ hoặc `undefined` để giữ. agy đổi update_steps thành plan và nhớ toolCallId trong factory. Host kiểm mode trên update gốc trước khi map. |
| `observe(event, sink)` | Chỉ quan sát, không sửa result hoặc dựa vào thứ tự gán trường của Session. Nhận initialize/open/turn với result, update gốc sau reducer, notification với method và params kiểu unknown, error với phase open/prompt và lỗi chỉ dùng trên host. |
| `sink.put(item, key?)` | Bỏ id, host cấp chỉ số. Cùng key trong cùng phiên thay item tại vị trí cũ, thiếu key sẽ thêm. Codex dùng thông báo cố định và willRetry cho lỗi thread. |
| `sink.header(value)` | Cập nhật từng trường model/modelOption/models, mode/modes, commands, context và image. Mode phải khớp mode đã yêu cầu. Host giữ tên tài khoản và provider. |
| `sink.usage({ plan, windows })` | Cửa sổ tài khoản theo UsageWindow v1, usedPercent 0–100 đã dùng, resetsAt epoch ms. Gộp cửa sổ theo key, bỏ mốc reset đã qua. Polling mới hơn thay số đo trực tiếp. Gói cập nhật riêng, giữ khi polling thiếu gói. Tin chỉ có gói không đổi status hay fetchedAt. Phân biệt với context token. |
| `sink.login()`, `sink.fail(message)` | Cả hai ngắt phiên. login thêm item auth. fail thêm một lỗi đã lọc, không yêu cầu đăng nhập lại, ví dụ khi Claude dùng API key. |
| `classify(error, phase)` | Trả auth, quota, `{ message }` đã lọc để kết thúc phiên bằng một lỗi cụ thể (eligibility), hoặc undefined cho xử lý chung. -32000 luôn là auth. Không chuyển nguyên lỗi, payload auth, env hay metadata lên UI hoặc log. |

**Quyền và hạn mức**

- [LiveUsage](../src/chat/liveUsage.ts) dùng chung cho header và sidebar. Claude quy `overage` và `extra_usage/monthly_cap` về `extra_usage`. Polling ưu tiên `utilization_precise` hợp lệ, làm tròn một chữ số thập phân như adapter, dự phòng bằng `utilization`. Codex dùng `codex:primary` và `codex:secondary`, nhãn rỗng như v1. Nếu thiếu độ dài, host dịch nhãn Chính/Phụ trước khi thay key bằng chỉ số cho webview.
- Claude và Codex nhận quota theo -32003. Claude còn nhận `quota_exhausted` hoặc `rateLimit.status=rejected`. Codex nhận `usageLimitExceeded` và ba mã giới hạn chi tiêu API key, project, organization. HTTP 429, rate_limit hay rateLimitExceeded riêng lẻ không chứng minh hết hạn mức.
- Mode chỉ thay đổi khi host yêu cầu hoặc người dùng chọn quyền có mode đích hợp lệ. Host đặt `expectedMode` ngay khi chốt lựa chọn trên thẻ còn hiệu lực, trước khi trả optionId gốc. Từ chối, rút quyền, hủy hoặc bác hộp xác nhận không đổi mode dự kiến. Claude EnterPlanMode + allow_once dẫn tới plan, ExitPlanMode + exit-plan-default dẫn tới default. Ẩn các lựa chọn tự duyệt và quyền ghi kèm allow-with-updates có thể đặt acceptEdits. agy chỉ nhận switch_mode với allow_once và đích rõ ràng trong optionId hoặc rawInput.modeId/mode khi optionId là allow hay allow_once. Dạng agy này mới kiểm bằng agent giả.
- Mở và load dùng `LaunchSpec.mode` trong bảng. Đổi từ bộ chọn khi idle bằng `session/set_mode`, chỉ nhận giao của mode được quảng bá và `allowedModes`. Claude và agy cho phép default và plan. Codex giữ read-only. Thiếu danh sách thì chỉ cho mode ban đầu. Không bật auto, accept edits, workspace-write hoặc bypass. Host chờ xác nhận, kiểm mode trước từng prompt kể cả lượt chờ, ngắt nếu current_mode_update hoặc config_option_update báo mode khác dự kiến. Giữ lựa chọn hợp lệ giữa các lượt. Chỉ đổi model được quảng bá qua `session/set_config_option`, không dùng đường này để đổi quyền.

[acpClient.ts](../src/chat/acpClient.ts) dùng SDK v1 2.15.0 qua /unstable, Web Streams và NDJSON. [session.ts](../src/chat/session.ts) quản lý initialize → new hoặc load → đặt mode nếu cần → idle → prompt. Khi nhận quyền, giữ request đến khi người dùng chọn hoặc hủy. Trả optionId gốc theo chỉ số đã kiểm tra. Cancel là notification, đợi prompt kết thúc. Lượt cancelled có thể do từ chối quyền. end_turn vẫn có thể chứa tool thất bại. SDK dùng connect cho cả phiên. Đóng phiên giải quyết quyền đang treo, close kết nối và dọn cây tiến trình.

- `clientCapabilities: {}`. Chỉ nhận `session/request_permission`. SDK từ chối fs/* và terminal/* bằng -32601. CLI tự thao tác theo mode, quyết định quyền và sandbox. Kiểm mode trước prompt, không bypass, ngắt khi mode đổi ngoài dự kiến. Cảnh báo cạnh ô nhập về thay đổi ngoài editor không thể undo trong VS Code. Kiểm đường dẫn cho liên kết và đính kèm của UI. Diff đến từ tool_call.content có type diff.
- Mỗi phiên chỉ có một prompt đang chạy và tối đa một lượt chờ. Chỉ gửi lượt chờ khi lượt cũ trả end_turn, bỏ khi hủy hoặc lỗi. agy coi prompt chồng là steer và trả prompt cũ ngay. Chỉ dùng _session/steering khi được quảng bá và kiểm chứng. Chuyển update_steps thành plan và _meta.codex.error.willRetry thành retryable.
- SDK truyền `$/cancel_request` theo requestId vào AbortSignal của handler, đóng card khi agent rút quyền. Codex reject_once có thể hủy lượt. Host xác nhận riêng cho allow_always, kể cả accept_execpolicy_amendment.
- Cả hai dạng auth/status_update và _auth/status_update có thể chứa dữ liệu riêng. `state=unauthenticated` hoặc lỗi ACP -32000 tạo item auth dẫn tới đăng nhập v1 bằng thao tác người dùng. authMethods rỗng chưa nói lên trạng thái đăng nhập.
- Với resume hoặc login, host kiểm tab và tài khoản, đóng adapter trước khi gọi v1. Resume dùng cwd ban đầu và sessionId do host giữ, khớp `^[A-Za-z0-9._-]{1,128}$`, loại tiền tố dấu trừ, dấu chấm đơn và đôi. Dùng argv của ▶, ép --no-daemon cho Codex cô lập. Shell Integration hoặc quoteArgv trước sendText. Không truyền ID qua webview.

## Dữ liệu và webview

- [model.ts](../src/chat/model.ts) định nghĩa ChatItem và Transcript. id là chuỗi chỉ số trong mảng của một tab, giữ nguyên suốt phiên. Các loại gồm user, assistant, thinking, tool, plan, permission, subagent, auth, error và notice. Provider gửi mã máy `SubagentState` gồm pending, running, idle, requires_action, completed, failed, cancelled, disconnected và unknown. Webview dịch nhãn theo mã. Gộp chunk liên tiếp cùng loại và messageId, kết thúc streaming khi đổi nội dung hoặc kết thúc lượt. Tool dùng toolCallId phía host để cập nhật đúng vị trí và giữ trường thiếu, output giới hạn 20 KiB. Plan thay danh sách của lượt hiện tại.
- [patch.ts](../src/chat/patch.ts) lọc nội dung tích lũy trước khi gửi. Văn bản tự do (tin nhắn, thinking, tiêu đề và output tool, plan, lỗi, vùng chọn editor) qua `displayText`: giữ nguyên câu, code, URL và mọi đường dẫn, chỉ che chuỗi có tiền tố secret. Nhãn và tên (tài khoản, đính kèm, cửa sổ usage, lựa chọn header) qua `display`: che thêm đường dẫn tuyệt đối ngoài các root. Usage trực tiếp từ provider gộp theo `key` của cửa sổ (`mergeWindows`): provider có thể chỉ gửi cửa sổ thay đổi. Giữ phép thay toàn item để lọc được mẫu bị chia giữa nhiều chunk. Không chuyển env, rawInput, rawOutput dạng object, metadata ACP, khóa tài khoản hoặc sessionId sang giao diện. Chỉ chuyển vị trí tương đối trong cwd. Bất kỳ thao tác mở tệp nào cũng phải kiểm tra lại trên host. Log tùy chọn chỉ gồm chiều và tên RPC đã kiểm tra. Xóa cả APP_SERVER_LOGS và CLAUDE_AGENT_LOGS trước khi chạy adapter.
- [protocol.ts](../src/chat/protocol.ts) là nguồn kiểu chung. Sau ready, snapshot thay toàn bộ state và cung cấp strings. Mỗi patch mang danh sách tabs, active và patches theo tab. Mỗi phần tử trong items thay toàn bộ item tại chỉ số id bằng applyPatch. PatchQueue gộp thay đổi trong 33 ms. Mảng items rỗng không xóa lịch sử. Xóa cache khi tab biến mất. Tab có readOnly, queued và canResume. Trạng thái gồm starting, idle, running, permission, stopping, failed.
- D2 thêm `preview?` trên từng phần tử `tool.diffs` đã lọc trong cwd. [preview.ts](../src/chat/preview.ts) dùng kết quả diffLines trên nội dung agent gửi, không đọc đĩa. Không tạo preview cho `.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc` và `credentials*`. Số dòng thay đổi và thao tác mở diff vẫn còn. Lọc cả hai bản trước khi chọn dòng, che các mẫu của displayText, khóa riêng PEM, bearer, mật khẩu trong URL, các tiền tố khóa thông dụng và phép gán thông tin xác thực. Mỗi dòng dài được cắt sau tối đa 240 đơn vị UTF-16, tránh cắt giữa cặp surrogate, thêm dấu … và đặt `truncated`. Đây là bộ lọc theo mẫu, không thể nhận diện mọi bí mật tùy ý. [validation.ts](../src/chat/validation.ts) giới hạn JSON UTF-8 của mỗi preview ở 4096 byte và 10 dòng. Mỗi dòng trong `lines` có `kind` (context, add, remove), `line` từ 1 và `text` không xuống dòng. Dòng xóa dùng số cũ, dòng khác dùng số mới. Giữ tối đa hai dòng ngữ cảnh mỗi bên và đặt `truncated` khi chạm giới hạn. Nếu preview sai cấu trúc, bỏ preview và giữ nguyên chỉ số mở diff. Bản cập nhật có diff thay danh sách cũ cùng các diffId cũ.
- `Tab.header` mang provider và nhãn account, gói và windows, mode/modes, model/modelOption/models (kể cả nhóm trong configOptions), commands, image và context `{ used, size }`. C5 chỉ tính % khi size dương. Dữ liệu có thể vắng khi CLI chưa gửi.
- [view.ts](../src/chat/view.ts) kiểm trust, validate, tab, cwd và trạng thái. Chỉ prompt/enqueue có thể đến sau khi đã đổi tab và vẫn gửi đúng phiên đích. Chọn quyền chỉ trên tab hiện tại, card chưa xử lý đầu tiên. optionId và resolved trên webview là chuỗi chỉ số cục bộ, -1 chỉ hủy. Host giữ optionId thật.
- [ui/](../src/chat/ui/) nhận UiMessage qua receive, chuẩn bị prompt qua submit và gửi HostMessage qua post. Kiểu chuẩn và validate ở [protocol.ts](../src/chat/protocol.ts) ghép luôn [kiểu và validator riêng UI](../src/chat/ui/protocol.ts). Host xử lý copy và phản hồi submitted qua giao thức UI. Tất cả yêu cầu trừ ready/new/focus có tab, không gửi mã tài khoản, cwd hoặc sessionId. Validator từ chối khóa thừa kể cả trong đính kèm.

| Webview → host | Kết quả |
|---|---|
| focus(focused) | Chỉ nhận boolean từ view hiện tại. Host đặt `agentAccounts.chatFocused` cho phím tắt và đặt lại khi view ẩn hoặc bị hủy. `agentAccounts.chatVisible` điều khiển lệnh resume khi Palette lấy focus. |
| ready, new, select, close, cancel, login, resume, permission(id, option) | snapshot/patch, thao tác tab, quyền hoặc chuyển sang terminal. `agentAccounts.chat.resume` dùng cùng luồng với resume. |
| setMode(mode), setOption(id, value) | Session.configure kiểm danh sách lựa chọn. id là modelOption, value là id của model. |
| prompt/enqueue(text, attachments?) | Luôn trả submitted(tab, accepted) cho tab còn mở. Khi mất trust, mất cwd hoặc yêu cầu không hợp lệ, trả false để giữ và mở khóa nháp. Tối đa 100.000 ký tự và 16 tệp/ảnh. FileAttachment dùng path tương đối trong cwd với dấu /, range tùy chọn tính theo dòng từ 1, bao gồm hai đầu. Kiểm realpath trước khi tạo resource_link. Ảnh PNG/JPEG/WebP base64, tổng tối đa 5 MiB sau giải mã và cần capability image. Transcript chỉ gửi lại nhãn. |
| files(query) | files(tab, query, files) cho @file. Tìm theo tên tệp và thư mục với files.exclude và search.exclude bật theo workspace, bỏ node_modules. Giới hạn 100 kết quả trước khi lọc và hiển thị tối đa 50. Gợi ý / dùng commands từ header. Enter gửi lệnh trùng toàn văn bản theo cài đặt, Tab hoàn thành lệnh. Host gửi editor(tab, file?) và settings(enterToSend, editorContext). Alt+K (`agentAccounts.chat.sendSelection`) gửi selection(tab, text) vào nháp, không tự gửi prompt. |
| link(value), insert(text), openDiff(id, index) | Kiểm link file:line[:column], hỏi trước khi mở HTTP(S), chèn code vào editor trong cwd. id là item tool, index tính từ 0 trong diffs đã lọc. Host giữ oldText/newText, gửi path, added, removed, diffId, preview nếu có và mở vscode.diff bằng tài liệu ảo. |
| history, load(id) | history(tab, entries) lấy trang đầu session/list trong cwd hoặc các phiên đã lưu còn mở của cùng tài khoản. id là khóa ngẫu nhiên chỉ dùng trong danh sách gần nhất của tab. Chọn tab đã mở hoặc gọi session/load ở tab mới. |

- [tabs.ts](../src/chat/tabs.ts) lưu danh sách khóa tab ngẫu nhiên, tab đang chọn, fingerprint tài khoản, cwd và sessionId ACP trong workspaceState. Host chỉ khôi phục một lần ở workspace tin cậy khi tài khoản và thư mục còn khớp. session/load phát lại lịch sử sau Reload Window. Khi ẩn hoặc hủy view, host giữ các phiên và gửi snapshot khi view hiện lại. Đóng tab xóa bản ghi tương ứng, deactivate giữ bản ghi để reload.

## Chạy kiểm thử và thêm fixture

Chạy `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, sau đó `xvfb-run -a pnpm test:integration` cho 1.106.0 và stable. Đặt VSCODE_VERSION khi cần chạy riêng. Bộ integration tạo HOME, workspace và CLI giả, dùng X11, kiểm initialize của hai bundle với home trống, mở chat bằng agy giả, thao tác qua CDP và reload cửa sổ. Không cần tài khoản thật.

[acpAgent.mjs](../test/fakes/acpAgent.mjs) là chương trình stdio chỉ trong test. Trong unit test tạo Session với đối số đầu là đường dẫn cwd tạm, gọi start với Promise của LaunchSpec gồm process.execPath, args là đường dẫn tuyệt đối tới file giả, env rỗng trong HOME tạm và mode default. Xem [chat.test.ts](../test/unit/chat.test.ts). Đợi idle, gọi prompt và luôn await dispose trong finally.

| Prompt hoặc RPC | Kịch bản |
|---|---|
| permission | Thought và plan tổng hợp, hai chunk Codex, tool và quyền agy. Chọn reject_once để nhận failed hoặc hủy khi đang chờ. |
| wait | Chờ session/cancel sau thought. |
| error | Lỗi quota có chi tiết riêng, UI chỉ hiển thị thông báo an toàn. |
| read | Gửi fs/read_text_file và terminal/create, đòi cả hai trả -32601 rồi phát liên kết sample.txt:2. |
| withdraw, allow | Rút quyền bằng $/cancel_request hoặc chọn allow_once với diff tổng hợp, không thực thi lệnh. |
| auth, signed-out, mode | Lỗi -32000, notification chưa đăng nhập hoặc đổi mode trái phép. |
| claude-enter, claude-exit, claude-mismatch, agy-switch | Chọn quyền, xác nhận mode và ngắt phiên khi đổi trái phép. |
| agy-steps, codex-retry | Plan agy và lỗi retry Codex, chạy với hook của provider tương ứng. |
| ui-env, ui-header, ui-attachments, ui-exit | Tên biến tiến trình cháu, context và /help, kiểm resource_link và ảnh, thoát giữa lượt. |
| Text khác | Phát thought, plan và hai chunk “blue boat”. |
| session/load | Kiểm ID giả và phát lại user cùng assistant từ agy-load. |

**Thêm kịch bản.** Agent tự nạp theo thứ tự tên các file `test/fakes/scenarios/<nhánh>/*.mjs`. Export default object ánh xạ prompt riêng có tiền tố nhánh sang hàm nhận `{ sessionId, id, params, update, done, send, fixture, synthetic, fail }`. Dùng update cho SessionUpdate, done(stopReason) hoặc fail(error) để kết thúc. Hàm có thể trả callback nhận `{ id, result, error }` của RPC gửi ngược. Tên trùng giữa module làm agent dừng. Xem [ui/core.mjs](../test/fakes/scenarios/ui/core.mjs). Dùng factory provider với file, args, env ghi đè cho agent giả để chạy hook thật như [chat.test.ts](../test/unit/chat.test.ts).

**Integration.** [suite.cjs](../test/integration/suite.cjs) chạy [chat.cjs](../test/integration/chat.cjs) và [chatInteract.mjs](../test/integration/chatInteract.mjs), sau đó tự nạp `test/integration/chat-<nhánh>*.cjs` và `.mjs` theo thứ tự tên trước reload. CommonJS export `run({ vscode, command, interact, until, choose, right })` trong Extension Host. ESM export `run({ action, until, enter, picker, contexts, evaluate, send })` qua CDP riêng. Xem cặp chat-ui-selection. Giữ hai tab ban đầu để kiểm reload, dọn tài nguyên riêng. Không sửa runner để đăng ký.

Đặt fixture theo [quy ước C0](../test/fixtures/README.md#chat-acp--2026-12-21), một kết nối mỗi JSONL, giữ direction và message, phân biệt ID theo bên gửi và kiểu số/chuỗi. Lọc trong bộ nhớ trước khi ghi, chuẩn hóa đường dẫn và định danh kể cả khi bị tách giữa các chunk. Bỏ credential, email, mã tài khoản, mã tổ chức, stderr và dữ liệu riêng. Ghi nguồn, phiên bản, ngày, tách phần tổng hợp khỏi bản thu thật. Không đưa agent giả hoặc fixture vào VSIX.

## Smoke

Áp dụng [PLAN-chat §4](PLAN-chat.md#4-kết-luận-c0-và-quy-tắc-smoke-c2c4). Điều kiện riêng của lần gộp và metadata trước/sau nằm trong [nhật ký §11](PLAN-chat.md#11-nhật-ký-thay-đổi). Không dùng lại các mốc hạn token của lần thử trước.
