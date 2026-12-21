# Review chat-c3 · Codex · 2026-12-21

Phạm vi: nhánh `chat-c3` (worktree `tui-wt/c3`), `git diff 2503f75..6705db1` (`feat(chat-c3): codex`), báo cáo `docs/chat-log/codex.md`. Đối chiếu PLAN.md §8, [PLAN-chat](../PLAN-chat.md), [hợp đồng](../chat-contracts.md), [review C1](chat-c1.md) và mã adapter đã ghim `@agentclientprotocol/codex-acp` 2.16.1 (`ACP/` bên dưới là `node_modules/@agentclientprotocol/codex-acp/dist/index.js`). Người review không chạy CLI hay adapter có credential, không gửi prompt thật, không sửa file hay commit trong worktree.

## Kết luận

**PASS có điều kiện.**

Nhánh chỉ sửa file được phép và không thêm dependency. Gộp với `main` (gồm `ca4144f`) không xung đột văn bản. typecheck, lint, unit, build và integration đều đạt trên nhánh lẫn bản gộp thử. Hook usage khớp hoàn toàn với polling v1 và `mergeWindows`: khóa `codex:primary`/`codex:secondary`, nhãn rỗng khi biết độ dài cửa sổ, resetsAt tính bằng ms. Nhánh không giả định usage thay toàn bộ cửa sổ và không dựa vào việc `display()` cũ che đường dẫn. Phần an toàn quyền làm kỹ: buộc `session/set_mode` ngay cả khi adapter đã báo `read-only`. Lý do có trong mã adapter: `applyModeChange` xóa `restoredPermissions` (`ACP:58279-58285`), còn khi `restoredPermissions` còn thì `turn/start` không gửi agentMode (`ACP:60426`). Integration kiểm lại qua bundle thật rằng `turn/start` có `readOnly`, `networkAccess: false`, `on-request` và reviewer `user`.

Điều kiện:

1. **M1** (sửa trên nhánh, một dòng test): `chat-codex-2.mjs` hỏng sau khi gộp C5, vì picker lệnh `/` của C5 nuốt phím Enter. Đã tái hiện trên bản gộp thử và xác nhận cách sửa.
2. m1 do người gộp quyết định. Hook mode hiện dựa vào thứ tự xử lý `open` và việc C1 dùng chung object `result`. Nên đổi thành cờ tường minh trong hợp đồng.
3. m2 sửa trên nhánh: thu hẹp phân loại quota.

Số finding: **0 blocker, 1 major, 2 minor, 2 nit.**

## Finding

| # | Mức | Vị trí | Bằng chứng | Đề xuất | Ai sửa |
|---|---|---|---|---|---|
| M1 | major | `test/integration/chat-codex-2.mjs:13-17,29-30` | `submit` gán `value`, phát `input`, rồi phát `keydown` Enter trong microtask. Trên C5, `onInput` mở picker khi văn bản khớp `/^(\/[^\s]*)$/` và header có commands (`chat-c5:webview/chat/state.ts:77`, `composer.tsx:69-75`). Preact render picker trước microtask Enter, nên Enter đi vào nhánh `choose(results[active])` (`composer.tsx:177-180`) và chỉ chèn `/status `, không gửi. Tôi đã chạy thử trên cây tạm `main + chat-c5 + diff C3` (VS Code 1.95.0): `Error: chat-codex-2.mjs Không nhận /status`. Thêm `ctrlKey: true` thì cùng cây PASS. Cây `main + C5 + C2 + C3` cũng PASS. Giao diện cũ của C1 cũng nhận Ctrl+Enter (`webview/chat.tsx:115` tại `2503f75`). | Dòng 17: `new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })`. Cách này chạy được trước lẫn sau C5. | sửa trên nhánh (hoặc C5 sửa khi rebase) |
| m1 | minor | `src/chat/agents/codex/index.ts:23,27-34`, phụ thuộc `src/chat/session.ts:168-177` (C1) | Việc buộc set_mode chỉ chạy được vì Session gọi `observe({type:'open', result})` trên **cùng object** rồi mới đọc `result.modes` (dòng 172-174). `model.mode` còn `undefined` chỉ vì `mapUpdate` bỏ mọi `current_mode_update` khi `turn === 0`. Hợp đồng chỉ cho `observe` quan sát, không nói hook được sửa `result`. Nếu người gộp hoặc C1 đổi thứ tự, truyền bản sao, hay gán `model.mode` từ `configOptions`, thì lệnh set_mode bắt buộc sẽ mất mà không báo lỗi. Khi đó lỗi `restoredPermissions` quay lại: `turn/start` thiếu sandbox và approval. Nếu object bị đóng băng thì `delete` ném lỗi và phiên không mở được (fail-closed). Hiện chỉ integration `chat-codex-1` bắt được hồi quy này, unit test không kiểm có gửi `session/set_mode`. Báo cáo của nhánh đã tự nêu rủi ro này. | Thêm vào `LaunchSpec` một cờ như `confirmMode: true` (hoặc Session luôn gửi `session/set_mode` khi mở, chỉ tốn một RPC). Sau đó bỏ `delete event.result.modes`, bỏ lọc `current_mode_update` theo `turn` và `sink.header({modes})` trong hook. Thêm một unit test cho thấy agent giả nhận `session/set_mode` cả khi `currentModeId` đã là `read-only`. | người gộp sửa (đổi hợp đồng), nhánh rebase |
| m2 | minor | `src/chat/agents/codex/usage.ts:64-71` (dùng ở `index.ts:21` và `updates.ts:49`) | `quota()` coi `codexErrorInfo === 'rateLimitExceeded'`, `code === 429` và mọi message chứa `rate limit` hoặc `429` là hết hạn mức. Adapter thì tách riêng: `rateLimitExceeded` → `rate_limited` với hành động `retry`, chỉ bốn mã `usageLimitExceeded`/`*SpendLimitExceeded` là `quota_exhausted` (`ACP:41045-41047`, `ACP:45772-45780`, `ACP:45732-45738`). Lỗi quota thật đến dưới dạng `-32003` (`QuotaExceededError`, `ACP:41048-41051`). Mã JSON-RPC không mang giá trị HTTP 429. Hệ quả: lỗi tạm thời, chẳng hạn “exceeded retry limit, last status: 429”, hoặc lỗi rate limit ngắn hạn sẽ hiện “Đã đạt hạn mức. Mở phiên mới bằng tài khoản khác.” và đẩy người dùng sang đổi tài khoản. C2 có cùng lỗi (review chat-c2 m1). | Giữ `-32003` và bốn mã quota ở trên. Bỏ `rateLimitExceeded`, `code === 429` và regex message. Các trường hợp khác trả `undefined` để hiện thông báo chung “thử lại”. Thêm case `rateLimitExceeded` vào unit test. | sửa trên nhánh |
| n1 | nit | `src/chat/agents/codex/usage.ts:59` | Khi pool `codex` có `state: 'exhausted'`, mỗi lần nhận `quota/status_update` hook lại gọi `sink.put`. `sink.put` gọi `model.finish()` (`session.ts` sink), nên nếu bản tin đến giữa lượt (adapter phát `account/rateLimits/updated` trong lượt, integration cũng làm vậy), tin nhắn assistant đang stream bị cắt làm hai item. | Chỉ `put` khi trạng thái chuyển từ chưa hết sang hết (nhớ trong closure factory), hoặc để Session tự xử lý lỗi `-32003` của prompt. | sửa trên nhánh |
| n2 | nit | `src/chat/agents/codex/usage.ts:54` | Khi thiếu `window`, nhãn là “Chính”/“Phụ”. Polling v1 cho cùng khóa lại dùng nhãn `''` (`src/providers/codex/usageParser.ts:31`). Vì `mergeWindows` thay theo khóa, nhãn sẽ đổi qua lại giữa nguồn trực tiếp và polling. Trường hợp này hiếm: adapter luôn có `window` khi `windowDurationMins > 0`. | Dùng `''` như v1, hoặc sửa cả hai nơi cùng một nhãn. | sửa trên nhánh |

## Đã kiểm, không thành finding

| Trọng tâm | Kết quả |
|---|---|
| Quyền sửa | Có 9 file, tất cả nằm trong phạm vi C3: `src/chat/agents/codex/**`, `test/unit/chatCodex.test.ts`, `test/fakes/scenarios/codex/chat.mjs`, `test/integration/chat-codex-{1,3}.cjs`, `chat-codex-2.mjs`, `docs/chat-log/codex.md`. Không đụng file chung, không thêm fixture C0 mới. Chỉ import đọc `providers/common#isoReset` và kiểu `PlanType`. |
| Approval | allow_once và reject (`cancel`, kind reject_once) trả optionId gốc. `accept_execpolicy_amendment` có kind `allow_always`, nên đi qua `Session.choose` → `confirmAlways` → modal VS Code (`panel.ts:157-161`). Unit test kiểm: chưa có xác nhận thì không gửi, xác nhận false thì vẫn ở trạng thái permission, optionId không lọt sang webview. Integration bấm modal “Luôn cho phép” rồi kiểm app-server giả nhận đúng `acceptWithExecpolicyAmendment`. |
| Cancel | Hủy khi đang hiện card thì card được giải quyết với `''`, lượt cancelled, phiên về idle và mode vẫn read-only (unit test, load `fake-10`). |
| Mode/sandbox | Factory giữ `mode: 'read-only'`, không có `allowedModes`, nên header chỉ quảng bá `read-only`. Unit test kiểm `agent-full-access`/`workspace-write` bị từ chối, còn `config_option_update` trái phép làm phiên failed. `readOnly: account.provider === 'codex'` ở `panel.ts:202` vẫn đúng vì Codex không có mode nào khác read-only. Nhánh không cần sửa và đã không sửa. |
| Model | `set_config_option` chỉ cho model đã quảng bá (C1). Smoke không chỉnh được reasoning effort, nhánh đã ghi lệch này. |
| Usage | `_auth/status_update` chỉ lấy `plan` theo danh sách `PlanType`, bỏ email và account id. `quota/status_update` chỉ lấy pool `codex`, bỏ credits. Định dạng `window` khớp `formatRateLimitWindow` (`ACP:…P{n}D/PT{n}H/PT{n}M`). resetsAt ISO → ms. Gửi `{plan}` riêng hay `{windows}` riêng đều đúng với nhánh `next.windows ? merge : previous` trong `extension.ts`. Các bucket polling khác pool `codex` vẫn còn nhờ `mergeWindows`. Nếu dùng phép thay toàn bộ của C1 cũ thì các bucket này sẽ mất. Header chat vẫn đánh lại khóa theo chỉ số. |
| `displayText`/`display` | Nhánh tự lọc dòng `**Account:**`/`**Session:**` của `/status` (khớp `buildStatusMessage`, nối bằng `"  \n"`, `ACP:51636-51656`). Notice và lỗi đều là chuỗi cố định. Không chỗ nào dựa vào việc che đường dẫn trong văn bản tự do. |
| Retry, thread | Lỗi `willRetry` của `session_info_update` dùng khóa `codex-error-<turn>`, nên mỗi lượt có một item và item này được thay khi thử lại. `closed`/`archived` (`ACP:46235-46246`) là notice cố định. `unauthorized` chuyển sang login. `threadStatus` active/waitingOnApproval không sinh item. |
| Plan, lệnh `/` | Plan ACP đi thẳng vào transcript. `update_steps` được chuyển theo toolCallId. Bản 2.16.1 không phát `update_steps` (`grep` ra 0), nên phần này chỉ để phòng xa và vô hại. `/logout` bị bỏ khỏi gợi ý. |
| Mở trong terminal | Integration `chat-codex-3`: bật `codex.useDaemon` cho tài khoản cô lập, argv vẫn là `--no-daemon resume fake-c3`, cwd đúng, PID adapter đã thoát trước khi CLI chạy (`terminalManager.ts:132-135` của C1). System default giữ `codex resume <id>`. Không có mã nào kill daemon. |
| Thiếu `node` | Linux giữ nguyên logic shebang `env node`. Windows mới nhận shim npm/pnpm `.cmd` (`_prog=node`, dòng `node …`). Nếu `node.exe` nằm cạnh shim thì `resolveCli('node.exe')` vẫn tìm thấy trong cùng thư mục PATH, nên không báo nhầm. |
| Smoke | Báo cáo ghi 5/5 prompt System default, reject_once cho hai yêu cầu, last_refresh khoảng 32,7 giờ (< 7 ngày), kiểm env qua `/proc` và `ps`. Tôi kiểm lại: mtime `~/.codex/auth.json` vẫn là `2026-12-19T15:26:41.718Z`, tức không có refresh. Hai daemon 445863/445954 vẫn chạy, không còn tiến trình `agents/codex.mjs`, `codex-acp` hay `resume`. Phần mode của bản cuối chỉ được kiểm bằng load thật không prompt cộng CLI giả, vì đã hết ngân sách prompt. Báo cáo đã ghi rõ. |

## Gộp

- **File chung bị sửa:** không có.
- **Dependency cần thêm:** không có.
- **Xung đột văn bản:** `git merge-tree main chat-c3` sạch. Nhánh không có file trùng với C2, C4 hay C5.
- **Xung đột hành vi:**
  - M1: `chat-codex-2.mjs` hỏng sau C5. Sửa trước khi rebase C5.
  - m1: hook mode phụ thuộc thứ tự `open` của C1. Nếu người gộp sửa `session.ts` (chẳng hạn cho M1 của C2 về chính sách mode), phải giữ nguyên thứ tự `observe('open')` trước khi đọc `result.modes` và không gán `model.mode` từ `configOptions`. Cách tốt hơn là thêm cờ hợp đồng như ở m1.
  - Với `ca4144f`: tương thích (xem mục Usage và `displayText` ở trên).
- **Ghi chú cho người gộp (có từ C1, không do nhánh gây ra):** `/logout` gõ tay vẫn tới CLI. codex-acp sẽ đăng xuất CLI của tài khoản đó ngoài luồng v1. Hợp đồng chưa có hook chặn prompt đi, nên cần cân nhắc thêm một hook như `blockCommand`.
- **Ngoài phạm vi C3:** trên cây thử `main + C5 + C2 + C4 + C3`, integration dừng ở `chat-agy.mjs Chưa mở tab agy`. Bỏ C4 khỏi cây thì đạt. `chat-agy` chạy trước `chat-codex-*`, còn C3 chỉ đổi factory Codex, nên lỗi này thuộc phần C4/C5 [INFERENCE]. Cần reviewer C4/C5 xác nhận.

### Kết quả lệnh

| Lệnh | Nơi chạy | Kết quả |
|---|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | worktree `c3` | Đạt. 19 file, 155 test đạt, 1 bỏ qua. |
| `xvfb-run -a pnpm test:integration` (`--ozone-platform=x11`, HOME tạm) | worktree `c3` | PASS 1.95.0 và 1.151.1. |
| `tsc --noEmit && vitest run` | cây tạm `main + C3` (merge-tree) | Đạt, 155 test. |
| `tsc --noEmit && vitest run` | cây tạm `main + C5 + C2 + C4 + C3` | Đạt, 23 file, 183 test. |
| `VSCODE_VERSION=1.95.0 xvfb-run -a pnpm test:integration` | cây tạm `main + C5 + C3` | **FAIL** `chat-codex-2.mjs Không nhận /status`. Thêm `ctrlKey: true` thì PASS. |
| như trên | cây tạm `main + C5 + C2 + C3` (đã sửa M1) | PASS. |

Mọi cây tạm nằm trong `/tmp` và đã xóa. Một lần cây tạm symlink `node_modules` của worktree khiến pnpm 12 ghi lại `node_modules/.modules.yaml` (thư mục bị gitignore). Tôi đã khôi phục bằng `pnpm install --frozen-lockfile --offline` trong worktree: storeDir trở lại kho ở home, `git status` sạch, `pnpm typecheck` đạt. Không có tiến trình mồ côi.
