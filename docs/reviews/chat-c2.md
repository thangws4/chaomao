# Review chat-c2 · Claude · 2026-12-21

Phạm vi: nhánh `chat-c2` (worktree `tui-wt/c2`), `git diff 2503f75..794007d`, báo cáo `docs/chat-log/claude.md`. Đối chiếu PLAN.md §8, PLAN-chat, `docs/chat-contracts.md` và mã adapter đã ghim `@agentclientprotocol/claude-agent-acp` 0.118.1 (đường dẫn `ACP/` bên dưới là `node_modules/@agentclientprotocol/claude-agent-acp/dist/`). Người review không chạy CLI hay adapter có credential, không gửi prompt thật.

## Kết luận

**PASS có điều kiện.**

Nhánh chỉ sửa file được phép, không thêm dependency, gộp sạch với `main` (gồm `ca4144f`) và mọi kiểm tra đều đạt trên nhánh lẫn bản gộp thử. Hook usage tương thích với `mergeWindows` vì luôn gửi đủ các cửa sổ đã biết, và không phụ thuộc hành vi che đường dẫn cũ của `display()`.

Điều kiện:

1. **M1** cần một quyết định hợp đồng của người gộp trước C6: chính sách “mode đổi ngoài dự kiến thì ngắt phiên” đang làm chế độ `plan` của Claude không dùng được. Card ExitPlanMode còn cho chọn auto hoặc acceptEdits. Nếu chưa sửa kịp thì tạm bỏ `plan` khỏi `allowedModes`.
2. Sửa m1–m3 trên nhánh. Đây là các sửa nhỏ, cục bộ trong `src/chat/agents/claude/**`.
3. Smoke thật (0/5) phải chạy khi đủ điều kiện, theo danh sách ở mục cuối.

## Finding

| # | Mức | Vị trí | Bằng chứng | Đề xuất | Ai sửa |
|---|---|---|---|---|---|
| M1 | major | `src/chat/agents/claude/index.ts:34` (`allowedModes: ['default','plan']`) cùng `src/chat/session.ts:84-88,141-142` (C1) | Ở plan mode, Claude luôn kết thúc bằng tool ExitPlanMode. Card do adapter dựng (`ACP/permissions/options/tools.js:42-76`) gồm “Yes, and use auto mode” (allow_always, khi auto được quảng bá, đúng với cấu hình đang dùng vì chỉ tắt bypass) hoặc “Yes, auto-accept edits”, cùng “Yes, manually approve edits” (allow_once → `default`) và “No, keep planning”. Chọn bất kỳ “Yes” nào thì adapter `publishCurrent(mode)` trước khi trả kết quả cho CLI (`ACP/v1/acp-agent.js:7615-7626`, `ACP/permissions/effects.js:86-90`). Host nhận `current_mode_update` khác `expectedMode='plan'` rồi `fail("Chế độ quyền đã thay đổi")`. Vì vậy duyệt kế hoạch luôn giết phiên, và plan mode chỉ còn đường “keep planning”, vốn cũng hủy lượt. Ngược lại, ở `default`, Claude có thể tự gọi EnterPlanMode (card “Yes, enter plan mode”, `tools.js:40`). Duyệt card này cũng đổi mode và ngắt phiên [INFERENCE: đường status frame → `modeReported` → `current_mode_update`, chưa bắt được trên CLI thật]. Option auto/acceptEdits (allow_always) chỉ được chặn bằng việc giết tiến trình *sau khi* CLI đã nhận quyền. Hộp xác nhận “Luôn cho phép” của host còn mô tả sai hậu quả. Unit test không chạm đường này vì agent giả không gọi ExitPlanMode. | Sửa hợp đồng (người gộp, commit nhỏ trên main): (a) thêm hook provider lọc option quyền, để Claude bỏ `exit-plan-auto`, `exit-plan-accept-edits`, `exit-plan-bypass` khi mode đích không thuộc `allowedModes`; (b) khi người dùng chọn một option mà provider ánh xạ sang mode đích thuộc `allowedModes` (ExitPlanMode `exit-plan-default` → `default`, EnterPlanMode allow_once → `plan`), host đặt `expectedMode` ngay lúc `choose`, trước khi `current_mode_update` đến. Mọi đổi mode khác vẫn ngắt phiên. Câu hợp đồng đề xuất: “Mode chỉ được đổi khi host yêu cầu hoặc người dùng đã chọn trên card một option mà provider khai báo dẫn tới mode thuộc `allowedModes`. Card không hiển thị option dẫn tới mode ngoài danh sách.” Nếu chưa kịp: C2 tạm để `allowedModes: ['default']`. | người gộp (hợp đồng, `agents.ts`, `session.ts`), C2 cài hook sau khi rebase |
| m1 | minor | `src/chat/agents/claude/index.ts:24-25` | Hàm `classify` coi mọi `data.errorKind === 'rate_limit'` là quota. Adapter phân biệt rõ: chỉ `rate_limit` kèm `rateLimit.status === 'rejected'` mới là hết hạn mức (-32003). Lỗi 429 do gửi dồn vẫn giữ lỗi nội bộ (`ACP/quota-status.js:150-157`). Hệ quả: lỗi tạm thời lại hiện “Đã đạt hạn mức. Mở phiên mới bằng tài khoản khác.” | Bỏ điều kiện `data.errorKind === 'rate_limit'` đứng riêng. Giữ `-32003`, `quota_exhausted` và `rateLimit.status === 'rejected'`. Trường hợp khác trả `undefined` để hiện thông báo chung “thử lại”. Bỏ luôn `error.code === 429`, vì mã lỗi JSON-RPC không dùng giá trị này. | sửa trên nhánh |
| m2 | minor | `src/chat/agents/claude/usage.ts:49-53,85` | Cửa sổ dùng thêm lấy khóa `overage`, còn polling v1 (`src/providers/claude/usageParser.ts`) tạo khóa `extra_usage` từ `extra_usage.utilization`. Từ `ca4144f`, sidebar gộp theo `key` (`mergeWindows`), nên tài khoản có bật extra usage sẽ thấy hai thanh cho cùng một hạn mức (“extra usage” và “Dùng thêm”). | Dùng khóa `extra_usage` cho cả `quota/status_update` (`extra_usage`/`monthly_cap`) và `rateLimitType: 'overage'`, đồng thời thống nhất nhãn với v1. | sửa trên nhánh |
| m3 | minor | `src/chat/agents/claude/usage.ts:10-11` | Regex của `subscription()` chỉ nhận `max`, `pro`, …. Adapter ghi rằng CLI mới trả `subscriptionType` dạng “Claude Max” (`ACP/auth-status.js:269-273`), và người dùng đang chạy 2.1.353. Khi đó gói trực tiếp bị bỏ, header và sidebar phải lùi về plan của polling v1 (không sai, nhưng mất nguồn trực tiếp). | Nhận thêm tiền tố tùy chọn `claude ` và khoảng trắng, ví dụ `/^(?:claude\s+)?(?:free|pro|max(?:[ _-]?(?:5|20)x)?|ultra|team|enterprise|education)$/i`. Thêm case trong unit test. | sửa trên nhánh |
| n1 | nit | `src/chat/agents/claude/subagents.ts:28,36` | Trạng thái `pending` (tool_call đầu) và `requires_action` được đưa nguyên chuỗi. Timeline của C5 (`webview/chat/timeline.tsx` trên `chat-c5`) chỉ dịch completed/failed/running/cancelled/disconnected, nên UI tiếng Việt sẽ hiện “pending” hoặc “requires_action”. | Ánh xạ `pending` → `running`. `requires_action` ánh xạ sang `running` hoặc để C5 thêm chuỗi. | sửa trên nhánh (hoặc C5) |
| n2 | nit | `src/chat/agents/claude/usage.ts:20-24` | Khi nguồn là `api_key`/`gateway`/`external`, hook thêm notice rồi gọi `sink.login()`. Card hiện “đã đăng xuất” kèm nút đăng nhập, trong khi đăng nhập lại không gỡ được `apiKeyHelper` hay backend ngoài. Việc chặn là đúng ý PLAN-chat (“Không dùng API key”), chỉ thông điệp khắc phục chưa khớp. | Cân nhắc dừng phiên bằng một item lỗi riêng (không có nút đăng nhập). Có thể cần thêm đường `fail` trong sink, tức là việc của người gộp. | người gộp quyết định |
| n3 | nit | `src/chat/agents/claude/usage.ts:42,58-60` | Map `windows` không bao giờ bỏ cửa sổ đã qua `resetsAt`. Adapter thì bỏ (`ACP/quota-status.js:317-321`). Phía host, `mergeWindows` cũng giữ cửa sổ cũ, nên sau khi reset, header và sidebar có thể còn hiện 100% với mốc reset đã qua cho tới khi polling v1 về. | Lọc `resetsAt <= Date.now()` khi publish. Muốn xóa hẳn phía host thì người gộp cần cơ chế “bỏ khóa” trong `mergeWindows`. | sửa trên nhánh + người gộp (nếu cần) |

Đã kiểm, không thành finding:

- Quyền và hủy: `optionId` gốc được trả theo chỉ số. allow_always đi qua `confirmAlways` (đã test cả nhánh từ chối xác nhận), reject_once ra `failed`, hủy bằng notification và đợi lượt kết thúc.
- Kiểm phiên bản 2.1.327 đúng biên prerelease. `detectCli` đã tách sẵn chuỗi phiên bản nên regex chặt không làm hỏng chuỗi “2.1.353 (Claude Code)”.
- Context lấy `usage_update.used/size`, chỉ dùng `token_count` của lượt làm phương án dự phòng, không cộng `model_usage`.
- Lệnh `/`, model, `session/load` dùng phần chung của C1.
- “Mở trong terminal” được integration kiểm: adapter đã dừng, argv đúng `--resume <id>`, đúng cwd.
- Usage: mỗi lần publish đều gửi toàn bộ cửa sổ đã biết, sắp theo key, và chỉ gửi `plan` khi cần. Dù người gộp chọn gộp hay thay toàn bộ thì kết quả vẫn đúng. Phần trăm đã quy về 0–100 (rateLimit ×100, quota/status_update giữ nguyên), resetsAt tính bằng ms.
- Không test hay hook nào dựa vào việc `display()` che đường dẫn. Tên và task của subagent giờ đi qua `displayText`, đúng hợp đồng mới.

## Gộp

- **Quyền sửa:** 8 file, tất cả nằm trong phạm vi C2: `docs/chat-log/claude.md`, `src/chat/agents/claude/{index,usage,subagents}.ts`, `test/fakes/scenarios/claude/turns.mjs`, `test/integration/chat-claude.{cjs,mjs}`, `test/unit/chatClaude.test.ts`. Không đụng file chung. Chỉ import (đọc) `core/types`, `providers/common#isoReset`, `agents/common#record`.
- **Dependency:** không thêm. Bundle `dist/agents/claude.mjs` vẫn 2.5 MB như C1.
- **Xung đột:** `git merge-tree --write-tree main chat-c2` sạch, tree `a7dcaa8`. Danh sách file không giao với C3, C4, C5.
- **Rủi ro khi rebase C5:** `chat-claude.mjs` dựa vào DOM webview: `textarea`, gán `value` rồi phát `input` và `keydown Enter`, tìm frame theo chữ “Antigravity”, chờ chữ “Sẵn sàng”, sidebar `article .plan` và `progress.value`. C5 đổi composer và timeline, nên phải chạy lại integration sau khi rebase C5. Hiện `strings.ts` của C5 vẫn giữ “Sẵn sàng”, composer vẫn gửi bằng Enter.
- **M1** cần commit hợp đồng nhỏ trên main (hook lọc option quyền và ánh xạ mode sau khi chọn), sau đó C2 rebase để cài hook cho Claude. Nhiều khả năng C4 (agy cũng cho `plan`) cần xem lại cùng lúc.
- **Nhật ký nhánh:** `docs/chat-log/claude.md` chép vào PLAN-chat §11. Nên ghi thêm M1 vào phần lệch hợp đồng.

### Kết quả lệnh (người review chạy)

| Lệnh | Nơi chạy | Kết quả |
|---|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | worktree c2 (`794007d`) | đạt. Vitest 19 file, 156 đạt, 1 bỏ qua (chỉ chạy trên Windows) |
| `xvfb-run -a pnpm test:integration` (X11) | worktree c2 | đạt 1.95.0 và 1.151.1 |
| typecheck, lint, test, `test:integration` | bản gộp thử main(`ca4144f`)+c2, cây `a7dcaa8` xuất ra thư mục tạm | đều đạt (156/1 bỏ qua; integration đạt 1.95.0 và 1.151.1). Đã xóa thư mục tạm, không còn tiến trình |

## Chưa kiểm chứng và smoke cần chạy khi gộp

Smoke thật của nhánh là 0/5 (hoãn đúng theo quy tắc 4, vì người dùng đang chạy hai tiến trình Claude trên System default). Những phần sau mới chỉ có fixture C0 hoặc dữ liệu tổng hợp:

- đăng nhập thật: hình dạng `_auth/status_update`/`auth/status_update` và chuỗi plan (xem m3);
- `quota/status_update` sau usage read (SDK có định tuyến tới `onNotification('*')` hay không chỉ được kiểm gián tiếp qua bundle thật với CLI giả);
- lỗi -32003 thật, quyền cho phép (đều tổng hợp);
- Agent/Task thật với `clientCapabilities: {}`;
- ExitPlanMode/EnterPlanMode (M1);
- resume TUI trên tài khoản cô lập (`CLAUDE_CONFIG_DIR`; integration chỉ chạy System default);
- `session/load` có lịch sử thật.

Smoke đề xuất, tối đa 5 prompt, áp dụng đủ 9 quy tắc. Nên dùng tài khoản thử cô lập khi người dùng đang dùng System default.

1. Kiểm metadata trước, rồi mở phiên: thấy auth `account` và plan (ghi dạng chuỗi plan, không ghi danh tính). Modes được quảng bá có `auto`, host đặt `default`. Đổi model sang haiku. Có lệnh `/`. Kiểm tên biến trong `/proc` của CLI con.
2. Prompt 1 vô hại: context `used/size` khớp `usage_update`. Cửa sổ trong header và sidebar khớp polling v1 về key và % (không bị nhân đôi, xem m2).
3. Prompt 2 cần Bash: reject_once. Prompt 3: allow_once đúng một lệnh vô hại trong cwd tạm (fixture m7). Prompt 4: hủy giữa lượt.
4. Prompt 5 ở `plan` (chỉ khi M1 đã sửa, nếu chưa thì bỏ qua): chờ card ExitPlanMode, ghi danh sách option, chỉ chọn “No, keep planning” hoặc option `default` theo hợp đồng mới. Không chọn auto hay acceptEdits.
5. Đóng adapter, chạy “Mở trong terminal” (`claude --resume`) cùng cwd. Đóng terminal, reload cửa sổ để kiểm `session/load`. Kiểm metadata sau, `ps` sạch, dọn thư mục tạm.
