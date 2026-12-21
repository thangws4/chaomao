# Review sửa sau gộp C2–C5 (`365cbe7..37ae4a3`) · 2026-12-21

Người review: Claude Opus 5.5. Phạm vi: `git diff 365cbe7..37ae4a3` (43 file, +660/−305), phần “Sửa sau gộp” và “Smoke bổ sung C2” trong [PLAN-chat §11](../PLAN-chat.md#11-nhật-ký-thay-đổi), [hợp đồng](../chat-contracts.md). Đối chiếu từng finding của [C2](chat-c2.md), [C3](chat-c3.md), [C4](chat-c4.md), [C5](chat-c5.md) và mã adapter đã ghim (`ACP/` = `node_modules/@agentclientprotocol/claude-agent-acp/dist/`). Chạy trong worktree chỉ đọc `tui-review-merge` tại `37ae4a3`. Không chạy CLI hay adapter thật, không gửi prompt, không đụng credential hay daemon.

## Kết luận

**PASS có điều kiện.** Không có blocker hay major. Tất cả 9 major và 13 minor của bốn review đều đã đóng, có test đi kèm. Các nit cũng đã đóng, trừ C5 n3 được hoãn sang C6 theo đề xuất ban đầu. Toàn bộ lệnh kiểm tra đều đạt, kể cả integration trên 1.95.0 và stable 1.151.1.

Cơ chế mới đúng hướng. Host lọc option theo `allowedModes` và đặt `expectedMode` ngay lúc chọn, trước khi gửi phản hồi, nên không có race với `current_mode_update` của Claude (adapter chỉ phát mode sau khi nhận phản hồi, `ACP/v1/acp-agent.js:7615-7626`). `confirmMode` đã thay hẳn việc sửa `result`. Phân loại quota khớp adapter. Khóa và độ chính xác usage khớp polling v1.

Điều kiện: sửa **N1** (một điều kiện trong `claude/index.ts`) trước khi đóng gói 0.3.0. Hợp đồng ghi rằng quyền ghi kèm `setMode(acceptEdits)` đã bị ẩn, nhưng với NotebookEdit ở luồng chính thì chưa. N2 là nit UX, có thể để sau.

Số finding mới: blocker 0 · major 0 · minor 1 · nit 1.

## Bảng xác minh

“Đóng” nghĩa là có cả mã sửa lẫn test bắt được hồi quy. Đường dẫn tính từ gốc repo tại `37ae4a3`.

### C2 · Claude

| # | Mức | Trạng thái | Bằng chứng |
|---|---|---|---|
| M1 | major | **Đóng** (còn khe N1) | Thêm hook `permissionMode` (`src/chat/agents.ts`). `Session.ask` lọc option, giữ reject, đặt `expectedMode` khi chọn (`src/chat/session.ts:230-259`). Với Claude: `exit-plan-*` chỉ giữ `exit-plan-default` + allow_once → default, EnterPlanMode + allow_once → plan (`src/chat/agents/claude/index.ts:34-47`). Probe trên dạng toolCall thật của adapter: EnterPlanMode ở luồng chính có `title:'EnterPlanMode', kind:'switch_mode'`, không có `_meta` (`ACP/tool-calls/reporters/interaction.js:53`, `ACP/permissions/presentation.js:112-123`), nhánh dự phòng theo title vẫn trả `plan`. Test `chatClaude.test.ts` (“chỉ cho vào plan…”, “ngắt phiên nếu đổi mode trái quyết định”) với `claude-enter/exit/mismatch`. Smoke thật xác nhận thẻ ExitPlanMode chỉ còn `exit-plan-default` và `reject`. |
| m1 | minor | **Đóng** | `classify` chỉ giữ -32003, `quota_exhausted`, `rateLimit.status==='rejected'` và bỏ `classifyQuota` (`claude/index.ts:20-27`), khớp `isQuotaExceeded` (`ACP/quota-status.js:150-157`). Test `chatContracts.test.ts` “không coi 429 và rate limit tạm thời là hết hạn mức”. |
| m2 | minor | **Đóng** | `overage` và `extra_usage/monthly_cap` đều thành `extra_usage`, nhãn `extra usage` trùng nhãn v1 sau `replaceAll('_',' ')` (`claude/usage.ts:50-58,93`, `src/providers/claude/usageParser.ts:16-19`). Test “nhận Claude Max và gộp dùng thêm theo khóa v1”. |
| m3 | minor | **Đóng** | `subscription()` chuẩn hóa khoảng trắng, nhận tiền tố `claude ` và `ultra` (`claude/usage.ts:10-14`). Test `' Claude  Max '` → `Claude Max`. |
| n1 | nit | **Đóng** | Thêm `SubagentState` (`src/chat/model.ts`). Webview dịch đủ 9 mã (`webview/chat/timeline.tsx:81-85`). |
| n2 | nit | **Đóng** | Thêm `sink.fail`. Nguồn api_key/gateway/external dừng bằng lỗi riêng, không hiện nút đăng nhập (`claude/usage.ts:25`). Đã cập nhật test. |
| n3 | nit | **Đóng** | Bỏ cửa sổ đã qua `resetsAt` ở hook (`claude/usage.ts:56,66-68`), ở `mergeWindows` phía host (`src/chat/patch.ts:33-40`) và ở hai webview (`header.tsx:42`, `AccountRow.tsx:78`). Test `chatLiveUsage.test.ts`. |

### C3 · Codex

| # | Mức | Trạng thái | Bằng chứng |
|---|---|---|---|
| M1 | major | **Đóng** | Sửa tại composer (C5 M2), không thêm `ctrlKey`. Integration `chat-codex-2.mjs` assert `/status` thành tin nhắn user. Integration đạt. |
| m1 | minor | **Đóng** | Thêm cờ `confirmMode` (`session.ts:181`, `codex/index.ts:24`). Bỏ `delete result.modes`, bỏ lọc `current_mode_update` theo `turn`, hợp đồng ghi “observe chỉ quan sát”. Test mới `fake-10`: adapter giả báo `read-only` cả trong update lẫn kết quả load, và chỉ nhận prompt sau `set_mode` an toàn. |
| m2 | minor | **Đóng** | `quota()` chỉ còn -32003 và bốn mã `usageLimitExceeded`/`*SpendLimitExceeded` (`codex/usage.ts:64-70`). Áp dụng cho cả `classify` lẫn lỗi thread (`codex/updates.ts:49`). Test 429/`rateLimitExceeded`. |
| n1 | nit | **Đóng** | Cờ `exhausted` trong closure, chỉ `put` khi chuyển sang hết (`codex/index.ts:16,28`, `codex/usage.ts:58-59`). Test kiểm `put` chỉ được gọi một lần. |
| n2 | nit | **Đóng** | Nhãn `''` như v1 (`codex/usage.ts:54`). Host dịch Chính/Phụ trước khi đổi key sang chỉ số (`patch.ts:46-50`). Test `projectHeader`. |

### C4 · Antigravity

| # | Mức | Trạng thái | Bằng chứng |
|---|---|---|---|
| M1 | major | **Đóng** | Bộ chọn `aria-label^="Đóng phiên ·"`, `button.resume:disabled`, `footer .send:enabled` (`test/integration/chat-agy.mjs:8,16,21`). Integration đạt. |
| m1 | minor | **Đóng** | `classify` trả `{ message }`, Session `fail` một lần (`antigravity/index.ts:54`, `session.ts:197,313`). Bỏ `case 'error'`. Test eligibility khi load (`fake-11`) và khi prompt chỉ còn đúng một item lỗi. |
| m2 | minor | **Đóng** | `LiveUsage` tách gói khỏi số đo. Gói chỉ bị bỏ khi polling mới hơn có `plan` hoặc `not_signed_in` (`src/chat/liveUsage.ts:28-33`). Test “tier agy… còn sau polling v1”. |
| m3 | minor | **Đóng** | Tin chỉ có gói không tạo số đo, nên không ép `status`/`fetchedAt` (`liveUsage.ts:18-24`). Test giữ `status:'error'` và `message`. |
| n1 | nit | **Đóng** | Đã bỏ notice terminal. Test `out.put` không được gọi. |
| n2 | nit | **Đóng** | Provider gửi mã máy (`antigravity/subagents.ts:10-12`). Test `idle`/`unknown`. |
| n3 | nit | **Đóng (ghi nhận)** | PLAN §11 ghi rõ không có dữ liệu để bổ sung, không thử lại agy. Resume TUI agy vẫn chưa xác minh, `canResume` vẫn false. |

### C5 · Giao diện

| # | Mức | Trạng thái | Bằng chứng |
|---|---|---|---|
| M1 | major | **Đóng** | Giữ nhãn mới, sửa test C4 (xem C4 M1). |
| M2 | major | **Đóng** | Enter không `choose` khi mục đang chọn trùng toàn văn bản, mục khớp đúng được đưa lên đầu (`webview/chat/composer.tsx:38-39,176-180`). Tab vẫn hoàn thành lệnh (`chat-ui-timeline` `/help `). |
| m1 | minor | **Đóng** | `excludePattern(files.exclude, search.exclude)` theo resource cwd, luôn có `**/node_modules/**`, tách một nhóm `{}`, bỏ ngoặc lồng, cache theo exclude (`src/chat/ui/files.ts:43-56`, `src/chat/ui/index.ts:78-88`). Integration tạo `node_modules/`, `hidden-search/`, `hidden-files/`, `sample.tmp` và assert `@sam` chỉ có một kết quả. |
| m2 | minor | **Đóng** (phần < 300 mục, xem N2) | Bỏ state `unread`, tính `unread = anchor !== undefined && items.length > anchor`. Khi đuôi còn trong trang thì vẽ tới cuối, cuộn tay về cuối bật lại tự cuộn (`timeline.tsx:94-97,130-134`). Integration kiểm tin mới hiện khi đã cuộn lên, nút “Tin mới” và cuộn về cuối. Với hội thoại ≥ 300 mục, cuộn tay về cuối vẫn chưa bật lại tự cuộn khi có mục mới, đúng giới hạn “ổn định trang” mà đề xuất gốc chấp nhận. |
| n1 | nit | **Đóng** | Glob `{p,p/**}` khớp cả thư mục (`files.ts:34-41`). Integration `@chat` → `src/ChatPanel/index.ts`. |
| n2 | nit | **Đóng** | `prompt/enqueue` luôn nhận `submitted` (từ chối thì `accepted:false`), kể cả khi message không hợp lệ hoặc workspace không tin cậy (`src/chat/panel.ts:135-160`). Integration “Nháp bị khóa sau khi host từ chối”. |
| n3 | nit | Hoãn C6 (chấp nhận) | Đúng đề xuất gốc: kiểm ThirdPartyNotices ở C6. |

## Cơ chế mới

- **Lọc option theo mode đích.** Hook `permissionMode` trả `undefined` thì giữ option, trừ khi tool có kind `switch_mode`. Trả `null` hoặc một đích ngoài `allowedModes` thì ẩn option. Reject luôn được giữ. Không còn option nào thì trả `cancelled`. Index `choose` tính theo danh sách đã lọc nhưng phản hồi vẫn dùng `optionId` gốc. Codex không khai báo hook, nên mọi thẻ `switch_mode` chỉ còn lựa chọn từ chối. Bash hay MCP với `allow-with-updates` không thể kèm `setMode` (`ACP/permissions/options/shell.js` `shellSuggestionsLabel`, `isMcpAllowChangeSet`). Edit/Write có kind `edit` nên bị ẩn đúng. Riêng NotebookEdit lọt (N1).
- **`expectedMode` khi duyệt.** Giá trị được gán đồng bộ trong resolver, trước `resolve()`, tức trước khi phản hồi rời host. Adapter Claude phát `current_mode_update` sau khi nhận phản hồi (ExitPlanMode: `publishCurrent` rồi `updateConfigOption`; EnterPlanMode: PostToolUse/`status` → `modeReported`), nên không có race. Các trường hợp không đổi mode dự kiến: hủy (`finish`/`cancel` gọi resolver không index), `$/cancel_request` (abort), bác modal allow_always (`choose` return trước resolver). Với nhiều thẻ xếp hàng, `choose` chỉ nhận thẻ đầu, mỗi lựa chọn gán theo thứ tự. Hai thẻ đổi mode cùng treo là trường hợp không thực tế với CLI hiện tại.
- **`confirmMode`.** `set_mode` luôn được gửi sau new/load, không còn phụ thuộc thứ tự `observe('open')` hay việc sửa `result`. Bỏ lọc `current_mode_update` ở turn 0 vẫn an toàn vì `expectedMode` chỉ được gán sau open.
- **Rate limit tạm thời và hết hạn mức.** Claude và Codex giờ khớp adapter. agy vẫn dùng `classifyQuota` dựa trên regex message (`agents/common.ts:8`), điều này ngoài phạm vi vì PLAN §5 chỉ nói Claude và Codex.
- **Usage.** Polling v1 dùng `utilization_precise` (0–100) làm tròn một chữ số, trùng `quotaMeter` của adapter (`ACP/quota-status.js:116-141`, `usedPercent: Math.round(percent*10)/10`). Khóa `extra_usage` và nhãn khớp. `LiveUsage` tách gói và số đo, chỉ số đo mới đẩy `fetchedAt`, bỏ cửa sổ hết hạn ở cả bộ nhớ trực tiếp lẫn polling. `onRemoved` gọi `live.delete`.
- **`@` theo `search.exclude`** và **tự cuộn:** xem C5 m1, m2 và N2.

## Finding mới

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| N1 | minor | `src/chat/agents/claude/index.ts:45-46` | Hợp đồng ghi: “Ẩn … quyền ghi kèm allow-with-updates có thể đặt acceptEdits”. Điều kiện ẩn chỉ bắt `tool.kind === 'edit'` hoặc `name ∈ {Edit, Write, NotebookEdit}`. Với client không phải AIR, adapter vẽ NotebookEdit là `{ title: 'NotebookEdit', kind: 'other' }` (`ACP/tool-calls/reporters/file-edit.js:150-153`). `_meta.claudeCode.toolName` chỉ có ở yêu cầu của MCP hoặc subagent (`ACP/permissions/presentation.js:112-123`), và `ToolCallUpdate` của ACP không có `name`. Vì vậy ở luồng chính `name` là undefined và hook trả `undefined`. Session giữ option vì kind khác `switch_mode`. Option này là `buildFilePermissionOptions(..., 'write')`, và changeSet được phép chứa `setMode acceptEdits` cho phiên (`ACP/permissions/options/filesystem.js:4-17,104-106,122-124`). Đã probe bằng chính factory (esbuild bundle tạm trong `/tmp`, mock `vscode`): `permissionMode({title:'NotebookEdit',kind:'other'}, allow-with-updates)` → `undefined`, còn Write → `null`. Hệ quả: người dùng bấm “Yes, allow all edits during this session” rồi xác nhận modal, CLI nhận `setMode acceptEdits`, frame `status` → `modeReported` phát `current_mode_update: acceptEdits` (`ACP/session-mode.js:280-291`), host ngắt phiên **sau khi** CLI đã nhận quyền. Đây đúng là dạng lỗi C2 M1 muốn loại bỏ. Fail-closed nhưng làm mất phiên, và trái với hợp đồng. | Thêm nhánh theo title cố định, giống cách đang làm với EnterPlanMode: `(tool.kind === 'edit' \|\| tool.title === 'NotebookEdit' \|\| name === 'Edit' \|\| name === 'Write' \|\| name === 'NotebookEdit')`. Thêm một case vào scenario `claude/turns.mjs` với `{ title:'NotebookEdit', kind:'other' }`, options `allow-once`, `allow-with-updates`, `reject`, và assert chỉ còn `allow-once` và `reject`. |
| N2 | nit | `webview/chat/timeline.tsx:94-96` | `end = fits ? items.length : anchor`. Khi người dùng cuộn lên lúc hội thoại có A < 300 mục, `anchor = A` và `start = 0`. Các mục mới vẫn được vẽ vì `fits` còn đúng. Đến mục thứ 301 thì `fits` sai, `end` rơi về `A`, nên các mục A…300 **đang hiển thị bỗng biến mất** khỏi DOM và được thay bằng nút “Mới hơn · N”. Trước bản sửa, các mục này không bao giờ hiện, nên lỗi này do patch tạo ra. Chỉ xảy ra khi người dùng đứng ở giữa lúc phiên vượt mốc 300 mục. | Khi không còn `fits`, giữ điểm cuối không nhỏ hơn số mục đã vẽ, ví dụ lưu `shown` (end lần render trước) trong ref và dùng `Math.max(anchor, Math.min(shown, start + page))`. Cách khác: khi chuyển từ `fits` sang không `fits`, đặt lại `anchor = start + page`. |

### Rủi ro chưa thành finding

- **`expectedMode` đổi nhưng mode thật không đổi.** Ví dụ người dùng duyệt EnterPlanMode rồi hủy lượt đúng lúc CLI chưa chạy tool, hoặc adapter ném “Tool use aborted” sau khi nhận phản hồi. Khi đó lượt kế tiếp sẽ ngắt phiên với thông báo “Chế độ quyền đã thay đổi” dù mode không đổi. Đường này fail-closed. Chưa tái hiện được, vì cần CLI thật. Nếu gặp, có thể chỉ chấp nhận đích dự kiến cho tới khi nhận `current_mode_update` đầu tiên, sau đó mới chốt.
- **EnterPlanMode từ subagent.** Yêu cầu có `_meta.claudeCode.toolName/parentToolUseId` cùng sessionId chính (`ACP/v1/acp-agent.js:7415-7430`), nên host ánh xạ sang `plan`. Adapter lại chỉ báo plan cho luồng chính (`ACP/tools.js:313`, `!input.agent_id`). Nếu Claude Code cho subagent gọi EnterPlanMode thì sẽ rơi vào rủi ro ở mục trên [INFERENCE, chưa xác minh CLI có cho hay không]. Biện pháp rẻ: trả `null` khi `meta.parentToolUseId` có giá trị.
- **Query `@` chứa `{` hoặc `}`.** `searchPattern` giờ bọc mẫu trong `{…,…/**}`. Theo bộ phân tích glob của VS Code, `[}]` nằm trong nhóm ngoặc nhọn sẽ đóng nhóm sớm, nên tên tệp có ngoặc nhọn có thể không tìm được [INFERENCE từ mã nguồn `glob.ts`, chưa chạy thử]. Tên tệp như vậy hiếm, ngoặc vuông (`[slug].tsx`) không bị ảnh hưởng.
- Thẻ `switch_mode` của agy (`permissionMode`) mới chỉ có dữ liệu tổng hợp, fixture C0 không có mẫu. Hợp đồng và PLAN đã ghi rõ điều này.

## Hợp đồng, PLAN và nhật ký

- `chat-contracts.md` đã thêm `confirmMode`, `permissionMode`, quy tắc “observe chỉ quan sát”, `sink.fail`, `classify → { message }`, quy tắc usage (`extra_usage`, `utilization_precise`, gói tách khỏi số đo), phân loại quota, `SubagentState` và các scenario mới. Mục Smoke và bảng quyền sửa song song được thay bằng liên kết tới PLAN §4/§11. Anchor `#4-kết-luận-c0-và-quy-tắc-smoke-c2c4` và `#11-nhật-ký-thay-đổi` đều tồn tại. Mô tả khớp mã, trừ câu “ẩn quyền ghi kèm acceptEdits” (N1).
- PLAN-chat §5/§7 đã cập nhật chính sách quota và mode. §11 đã gộp đủ nhật ký bốn nhánh, mục sửa sau gộp ánh xạ được từng finding. `docs/chat-log/` đã bị xóa. Ngoài các review cũ (tài liệu lịch sử), không còn liên kết nào tới thư mục này.
- **Smoke Claude (§11 “Smoke bổ sung C2”).** Gồm 5/5 prompt, kiểm tên biến qua `/proc`, metadata credential không đổi (mtime 23:35:02.325 UTC, expiresAt 07:35:02.294, 5 backup) qua 8 mốc, đã kiểm `ps` và dọn thư mục tạm. Kết quả khớp mã: thẻ ExitPlanMode thật chỉ còn `exit-plan-default` và `reject`. Sai lệch giữa header/sidebar và polling (0,4/0,7 điểm) được giải thích bằng `utilization_precise`, đúng như mã adapter (`quota-status.js:117`). Lệch so với 9 quy tắc, đều đã ghi trong nhật ký: (1) quy tắc 4: chạy song song với tiến trình Claude có sẵn, theo cho phép của chủ dự án với điều kiện token còn ≥ 2 giờ. Người review không có cách kiểm sự cho phép này. (2) quy tắc 7: allow_once cho Read thay cho một lệnh shell. Chặt hơn, chấp nhận được. (3) Khi chuyển sang TUI, agent đã chấp nhận hộp “trust” của Claude cho thư mục tạm. Việc này ghi một mục tin cậy vào `~/.claude.json` dùng chung, nhật ký có ghi mtime đổi. Không hại, nhưng để lại mục cho thư mục đã xóa. Đường duyệt EnterPlanMode/ExitPlanMode thật chưa được chọn, mới kiểm bằng agent giả.

## Kết quả lệnh

Chạy trong worktree `tui-review-merge` (detached `37ae4a3`, `pnpm install --frozen-lockfile --prefer-offline`, `.vscode-test` hard link từ repo chính).

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | Đạt |
| `pnpm lint` | Đạt |
| `pnpm test` | Đạt. 24 file, 196 test đạt, 1 bỏ qua (Windows) |
| `pnpm build` | Đạt. `dist/webview/chat.js` 262,7 KB, `extension.cjs` 276,0 KB, `agents/claude.mjs` 2,5 MB, `agents/codex.mjs` 1,2 MB |
| `xvfb-run -a pnpm test:integration` | `PASS 1.95.0 source …` và `PASS 1.151.1 source …` (đã chạy cả checkBundles) |
| Probe `permissionMode` (esbuild → `/tmp`, mock `vscode`) | NotebookEdit → `undefined`, Write → `null`, EnterPlanMode (title) → `plan` |

Không còn tiến trình do người review tạo. Hai Xvfb `:111/:112` khởi động sau lần chạy của tôi thuộc phiên integration song song nên không đụng tới. Đã xóa thư mục probe và gỡ worktree sau khi review xong.
