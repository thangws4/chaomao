# Review C4 · Antigravity (`chat-c4`, `e871f41`) · 2026-12-21

Người review: Claude Opus 5.5. Phạm vi: `git diff 2503f75..e871f41` tại `tui-wt/c4`, nhật ký `docs/chat-log/agy.md`, đối chiếu PLAN.md §8, PLAN-chat §4/§6/§7, `docs/chat-contracts.md` và trạng thái `main` (`ca4144f`: `displayText`, `mergeWindows`).

## Kết luận

**PASS có điều kiện.** Không có blocker. Nhánh chỉ sửa file thuộc quyền C4, không thêm dependency, gộp với `main` không xung đột văn bản, các kiểm tra đều xanh. Logic agy (M2, update_steps → plan, subagent, auth/eligibility, refresh usage sau lượt có tôn trọng backoff v1) đúng hợp đồng. Còn một **major về gộp**: `test/integration/chat-agy.mjs` bám vào DOM của webview tối thiểu C1. Đã thử gộp tạm main + C4 + C5, integration hỏng ngay ở bước đầu. Người gộp phải sửa khi đưa C5 vào. Các finding còn lại ở mức minor/nit.

Số finding: blocker 0 · major 1 · minor 3 · nit 3.

## Findings

| # | Mức | Vị trí | Bằng chứng | Đề xuất | Ai sửa |
|---|---|---|---|---|---|
| M1 | **major** (gộp) | `test/integration/chat-agy.mjs:8,20,21` | Bộ chọn `button[aria-label="Đóng phiên"]` yêu cầu khớp tuyệt đối. Test còn khẳng định trang **không** có chữ "Mở trong terminal". C5 (`6e57c5a`) đặt nhãn `aria-label={t.close + ' · ' + label}` (`webview/chat/header.tsx:28`) và luôn vẽ nút `resume` với `<span>Mở trong terminal</span>`, chỉ disabled cho agy (`header.tsx:88-89`). Đã dựng cây gộp tạm (`git merge-tree` main+C4, sau đó thêm C5) và chạy `VSCODE_VERSION=1.95.0 xvfb-run -a pnpm test:integration`: `Error: chat-agy.mjs Chưa mở tab agy`. C5 không có quyền sửa `chat-agy.*`. | Dùng `button[aria-label^="Đóng phiên"]`. Thay phép khẳng định không có chữ bằng kiểm tra không có nút resume nào đang bật, ví dụ `![...document.querySelectorAll('button')].some(b => b.textContent.includes('Mở trong terminal') && !b.disabled)`. Kiểm lại `footer button:enabled` vì footer C5 có nhiều nút luôn bật, khiến kiểm tra "nhập được prompt" luôn đúng. | Người gộp sửa khi rebase/gộp C5 |
| m1 | minor | `src/chat/agents/antigravity/index.ts:43-46,64-66`; `src/chat/session.ts:189-195,290-295` | Lỗi eligibility: `classify` trả undefined, `observe(error)` thêm thẻ "chưa đủ điều kiện" với retryable=false. Sau đó host vẫn thêm lỗi chung "CLI không hoàn thành lượt. Hãy thử lại." với retryable=true ở lượt prompt, hoặc "Không mở được phiên. Kiểm tra CLI, đăng nhập…" ở bước open. Người dùng nhận hai thông báo trái nhau: một bên bảo đổi tài khoản, một bên bảo thử lại. Nhật ký nhánh đã nêu. | Mở rộng hợp đồng `classify` trên main, ví dụ thêm giá trị `'handled'` hoặc cho trả thông báo đã lọc, để host bỏ lỗi chung khi provider đã tự báo. | Người gộp sửa (đổi hợp đồng) |
| m2 | minor | `src/chat/agents/antigravity/index.ts:50-52`; main `src/extension.ts:151-153,162` | Tên gói lấy từ tier chỉ được đưa vào `live`. Snapshot v1 của agy không có `plan` (`usageParser.ts` không đọc tier, fixture `agy-usage-public.json` không có trường gói). `readIdentity` trả `{}`. Khi có lần đọc v1 mới hơn, `snapshotFor` xóa `live`, nên tên gói biến mất khỏi header và sidebar. Lần đọc đó chính là refresh 30 s sau lượt đầu do C4 tự hẹn. Không test nào kiểm tên gói sau khi đã poll. | Nhánh: giữ tier đã lọc trong `TurnUsage` (chỉ ở host) và gắn `plan` vào kết quả `fetchUsage` của System default (đều là file của C4, `snapshotForCache` đã giữ `plan`). Cách khác cho người gộp: `snapshotFor` giữ `latest.plan` khi snapshot không có. | Sửa trên nhánh (ưu tiên) |
| m3 | minor | `src/chat/agents/antigravity/index.ts:52`; main `src/extension.ts:155` | Tab agy nào mở thành công cũng gọi `sink.usage({ plan })`. Khi đó `live` mới hơn snapshot nên `snapshotFor` ép `status: 'ok'` và `fetchedAt = now`. Nếu v1 đang ở `error` hoặc `unavailable` (đang backoff, agy usage lỗi), sidebar mất dòng lỗi phụ (`AccountRow.tsx:32`) và báo vừa cập nhật dù cửa sổ đã cũ, tới lần poll sau. Logic host có sẵn, nhưng C4 là provider đầu tiên gửi usage chỉ có gói ở mỗi lần mở. | Host chỉ ép status/fetchedAt khi `live` có `windows`. Chỉ có `plan` thì chỉ ghép tên gói. | Người gộp sửa |
| n1 | nit | `src/chat/agents/antigravity/index.ts:53-54` | Phiên agy thật luôn có `_meta.antigravity`, nên mọi tab, kể cả mỗi lần khôi phục bằng session/load, đều thêm notice "Chưa xác minh được agy mở đúng phiên trong terminal…". C1 đã ẩn nút và C5 có tooltip riêng `noResume` ("Phiên này chưa hỗ trợ mở trong terminal."). Sau khi gộp, transcript lặp lại thông tin của một nút không bấm được. Điều kiện `record(meta)` cũng không liên quan tới terminal. | Bỏ notice này, để tooltip C5 giải thích. | Sửa trên nhánh hoặc người gộp khi gộp C5 |
| n2 | nit | `src/chat/agents/antigravity/subagents.ts:9-16`; C5 `webview/chat/timeline.tsx:81-84` | C4 gửi `subagent.state` đã dịch ("Đang chạy", "Đang rảnh"…). C5 lại chờ mã máy (`running`, `completed`, `failed`, `cancelled`…) để tự dịch, mã lạ thì in nguyên văn. Hiện vẫn hiển thị được nhưng hai quy ước trái nhau, và `running` của C4 không thành nhãn chung của C5. Hợp đồng chỉ ghi `state: string`. | Chốt trong hợp đồng: provider gửi mã trạng thái ACP (`running/idle/requires_action/unknown`), C5 dịch. | Người gộp chốt hợp đồng |
| n3 | nit | `docs/chat-log/agy.md:15,19` | Lượt printf "chưa kết thúc sau 45 giây" không ghi thẻ quyền có xuất hiện không và đã trả lời gì. Phép thử TUI không ghi env của PTY (env sản phẩm hay env harness, có DBUS/keyring session không). Thiếu hai chi tiết này thì không phân biệt được agy treo hay harness không trả lời, và không biết dòng yêu cầu đăng nhập của TUI do đâu. | Bổ sung vào nhật ký, chỉ ghi tên biến và loại env, không ghi giá trị. | Sửa trên nhánh (tài liệu) |

## Đối chiếu trọng tâm

- **Quyền sửa.** 11 file đều thuộc C4: `src/chat/agents/antigravity/**`, `src/providers/antigravity/{adapter,turnUsage}.ts` (nằm trong `src/providers/antigravity/**`), `test/unit/chatAgy*.test.ts`, `test/fakes/scenarios/agy/`, `test/integration/chat-agy.*`, `docs/chat-log/agy.md`. Không đụng file chung, fixture C0 hay README fixture. Scenario chỉ đọc fixture v1 `test/fixtures/agy-usage-*.txt`.
- **M2.** Factory ném `LaunchError` khi env có `HOME` hoặc `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` khác null (`index.ts:33-36`). Như vậy ACP vẫn bị chặn ngay cả khi `antigravity.isolatedAccounts` bật cho terminal v1 và `launchSpec` cho qua. Lỗi đi theo nhánh `LaunchError` của `session.ts:193`. System default có `AGY_CLI_FORCE_FILE_TOKEN_STORAGE: null` từ `launcherOverrides` nên vẫn qua. Có test đầy đủ.
- **Quyền, cancel, prompt chồng/steer.** Dùng nguyên `Session` C1: một prompt đang chạy, tối đa một lượt chờ, chỉ gửi sau `end_turn`, không quảng bá hay gọi `_session/steering`. Test có reject_once → tool failed → vẫn gửi lượt chờ, và cancel bỏ lượt chờ. Smoke thật cũng thấy cancel trả `cancelled` và reject_once làm tool failed.
- **update_steps → plan.** Nhớ toolCallId khi tên đến trước rawInput, ẩn tool_call update_steps chưa có bước (bản C1 vẫn hiện thẻ tool trong trường hợp này), gắn nhãn failed/skipped, quên toolCallId khi completed/failed. Đúng hợp đồng.
- **Subagent.** `subagent_update` có trong SDK 2.15 (`types.gen.d.ts:3427`), cập nhật tại chỗ bằng key host. `invoke_subagent` chỉ báo đã khởi chạy, không phát lại Prompt, có test che `private detail`. Toàn bộ dựa trên dữ liệu tổng hợp, chưa có mẫu thật.
- **Auth/eligibility.** -32000, chuỗi đăng nhập trong lỗi hoặc notice, và `_auth/status_update` unauthenticated đều thành item auth. Eligibility tách riêng, không lộ URL xác minh. Xem m1 về lỗi chung bị chồng.
- **Usage sau lượt.** Không có lịch riêng song song với `UsageService`: timer 30 s chỉ gọi lệnh `agentAccounts.refresh` → `usage.refresh(id)`, lệnh này đi qua hàng đợi, khử trùng job, timeout 15 s và giới hạn 2 lượt đồng thời của v1. Backoff được tôn trọng bằng cờ `blocked`. Cờ bật khi bắt đầu đọc, chỉ tắt khi lần đọc v1 thành công, kể cả lúc v1 tự timeout và hủy signal. Trước khi gửi còn kiểm trust, focus và `usagePolling`. Timer `unref`, bị hủy khi bắt đầu một lần đọc v1 hoặc khi xóa tài khoản. `chatAgyUsage.test.ts` chạy với `UsageService` thật và kiểm gộp hai tab, giữ backoff sau 429, bỏ lượt khi mất focus và không để timer sót. C2/C3 không có lịch sau lượt nên hiện chưa chạy trùng. C6 nên chuyển lịch này thành hook chung của `UsageService` (nhánh đã ghi). Kiểu debounce kéo dài: nếu các lượt cách nhau dưới 30 s thì refresh lùi đến khi rảnh 30 s, vẫn khớp chữ "debounce 30 s" của PLAN §7.
- **Ẩn "Mở trong terminal".** `canResume('antigravity', …)` đã trả false từ base và nhánh có test. C5 vẽ nút disabled kèm tooltip, xem M1 và n1.
- **Phụ thuộc `display()` cũ và usage thay cả cửa sổ.** Không có. Nhánh không gửi `windows`. Test che dữ liệu riêng kiểm theo chuỗi (`private-`, `Prompt`, `https`) chứ không dựa vào che đường dẫn. Notice auth/eligibility bị bỏ hẳn bằng `mapUpdate → null`, không nhờ bộ lọc. Đã chạy unit test của C4 trên cây gộp với `ca4144f` và đều xanh.

## Smoke và resume TUI agy

Nhật ký cho thấy nhánh tuân thủ 9 quy tắc: chỉ System default, không dùng cờ thư mục, chạy lần lượt, kiểm tên biến trong `/proc`, 4/5 prompt, không cấp quyền nào, kiểm `ps`, dọn thư mục tạm, chỉ ghi metadata. Khi TUI hiện dòng yêu cầu đăng nhập, nhánh dừng đúng quy tắc 5.

Đánh giá rủi ro (phần suy luận đánh dấu [INFERENCE]):

- Keyring dùng chung chỉ đổi mtime **một lần**, trong phiên ACP đầu tiên (`new` + prompt 1–2), sau 1 giờ 17 phút không dùng. Các phiên sau, `agy usage` và phép thử TUI đều không đổi mtime. `credential-user-scope` giữ nguyên, không có file token mới ở thư mục mặc định. [INFERENCE] Đây là keyring chung của phiên đăng nhập, ứng dụng khác cũng có thể ghi vào. Nếu do agy thì phù hợp với việc làm mới access token Google (khoảng 1 giờ) tại chỗ, quy tắc 5 coi là bình thường. Không thấy credential xuất hiện ở nơi khác.
- TUI `agy --conversation <ID ACP>` hiện dòng yêu cầu đăng nhập nhưng **không ghi** keyring. Người gộp đã xác nhận `agy` System default vẫn dùng bình thường, nên login chưa bị hỏng. [INFERENCE] Hai khả năng: PTY của harness không có ngữ cảnh keyring/DBus như terminal thật, hoặc ID phiên ACP không phải conversation ID mà TUI chấp nhận và TUI rơi về luồng auth. Thiếu env PTY (n3) nên chưa phân biệt được.
- **Kết luận resume TUI agy: chưa xác minh, không bật.** Giữ `canResume` false cho agy và không thêm `--conversation`/`--resume` vào ▶. Nếu muốn mở, chủ dự án tự thử trong terminal VS Code thường, ngoài harness, sau khi đã đóng ACP, rồi so mtime keyring trước và sau. Không để agent tự thử lại.

Rủi ro chưa thành finding: `noticeAccess` coi **mọi** notice có chữ kiểu "authentication required" là mất đăng nhập agy và ngắt phiên. Nhánh chỉ có notice tổng hợp, chưa có mẫu notice thật của agy. Nếu agy phát notice cho lỗi auth của MCP server hoặc phát lại notice cũ khi load, phiên sẽ bị ngắt nhầm. Nên kiểm khi có traffic thật.

## Gộp

- **File chung bị sửa:** không có. Không đụng package.json, lockfile, esbuild, contracts, session, model, panel, patch, protocol, `src/core`, extension.ts.
- **Dependency cần thêm:** không.
- **Xung đột văn bản:** `git merge-tree --write-tree HEAD chat-c4` trên main (`ca4144f`) sạch. Thêm C5 (`6e57c5a`) lên kết quả đó cũng không xung đột văn bản.
- **Xung đột ngữ nghĩa dự kiến:** M1 (integration agy hỏng sau C5, đã tái hiện), n1 (notice trùng tooltip `noResume` của C5), n2 (quy ước `subagent.state`), m2/m3 (usage chỉ có gói trong `snapshotFor` của main). Ghi chép: `adapter.env` đổi từ thuộc tính thành method có tác dụng phụ (tạo `TurnUsage`). Không chỗ nào gọi `env` mà không gắn `this`, nhưng nếu `launchSpec` sau này bọc lại env bằng spread thì WeakMap mất liên kết. `chatAgyUsage.test.ts` đi qua `launchSpec` thật nên sẽ bắt được.

### Kết quả lệnh (chạy trong `tui-wt/c4`, không sửa file)

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Đạt. 20 file test, 155 ca đạt, 1 skip (Windows) |
| `xvfb-run -a pnpm test:integration` (`--ozone-platform=x11` trong host.mjs) | PASS 1.95.0 và 1.151.1 |
| Cây gộp tạm main `ca4144f` + C4: `tsc --noEmit`, `eslint src test`, `vitest run` | Đạt, 155 ca đạt, 1 skip |
| Cây gộp tạm main + C4 + C5: `VSCODE_VERSION=1.95.0 xvfb-run -a pnpm test:integration` | **FAIL** `chat-agy.mjs Chưa mở tab agy` (M1) |
| `ps` sau mỗi lần chạy | Không còn tiến trình của c4 hay cây tạm. Đã xóa thư mục tạm. Không đụng daemon `--managed-daemon` |

Không chạy agy thật, không gửi prompt, không đọc credential.
