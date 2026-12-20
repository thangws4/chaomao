# Review sửa lỗi Phase 4, Phase 3 (Claude) và Phase 5 (Antigravity): Agent Accounts

> Reviewer: Claude Opus 5.5 · Ngày: 20/12/2026 · Phạm vi: `git diff 2afefe2..d3d04e5` gồm `9a0d81d` (fix(review-4)), `d9b2f94` (feat(phase-3)), `d3d04e5` (feat(phase-5)) và `scripts/`.
> Đối chiếu: `docs/PLAN.md` §2, §3.1, §3.3, §4, §6, §8 và nhật ký thay đổi PLAN (cổng M1, M2). Review trước: `docs/reviews/phase-4.md`.

## 1. Kết luận

**Phase 5: PASS. Phase 3: CHƯA QUA, vì còn 1 major (MA1). Lỗi này sửa được bằng một dòng.** Cổng M1 (mẫu 200 thật của Claude) và M2 (kiểm chứng agy cô lập) vẫn chờ người dùng, đúng nhật ký PLAN.

- **Đã sửa đủ 8/8 finding của review Phase 4** (3 minor, 5 nit). Đã chạy lại các phép thử cũ: `usedPercent` 100.4 và 104 nay được kẹp về 100, không còn bị bỏ. Lỗi "revoked" và "already used" nay ra `token_expired`.
- **Phase 3 đúng §3.1 ở các điểm sau:**
  - Credential theo platform. macOS dùng `security find-generic-password -s <service> -a $USER -w` với argv đúng, service có hậu tố `sha256(NFC(path))[0:8]`.
  - `expiresAt` hết hạn thì trả `token_expired`, **0 request HTTP**.
  - Không refresh token.
  - Header và endpoint đúng, có `redirect: 'error'`, timeout 15s.
  - Sau 401, các lần poll tiếp theo không gọi mạng cho tới khi mtime credential đổi hoặc người dùng bấm làm mới.
  - Parser generic chịu được key lạ, thiếu hoặc sai `resets_at` và `limits` dạng mảng. Key là email hoặc chuỗi hex không lọt ra nhãn.
  - `shareConfig` không bao giờ link credential, `projects`, `history*` hay `.claude.json`.
  - System default gỡ các biến kế thừa.
- **Vấn đề chặn Phase 3 (MA1):** `Retry-After` của 429 **thay thế** hoàn toàn backoff mũ và không có cận dưới. Với `Retry-After: 1`, extension gọi lại endpoint mỗi giây trong suốt thời gian bị rate-limit (đo được 6 request trong 5,5 giây). Điều này trái với §6.3 và biện pháp giảm rủi ro ở §9.
- **Phase 5 đúng §3.3 và quyết định M2:**
  - Parser: fraction được đổi sang % đã dùng. Bucket chỉ có số lượng thì không suy ra %. Bucket `disabled` được làm mờ. Sentinel 1970 bị bỏ. Hỗ trợ nhiều group.
  - Regex `not_eligible` khớp cả hai fixture.
  - `isolatedAccounts` mặc định `false` và scope `machine`, chặn ở mọi lớp: add, open, prepareHome, launchArgs, fetchUsage, readIdentity.
  - Env HOME/XDG chỉ áp vào tiến trình `agy` qua `env …`. Shell vẫn giữ HOME.
  - `linkHomeEntries` có danh sách trắng, chặn link `.ssh` gián tiếp và link token.
  - Chạy `agy server stop` khi xoá account cô lập, không chạy với System default.
  - Script M2 **không thể ghi đè login mặc định**: các lượt thử dùng `env -i`, HOME tạm, `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, D-Bus chết hoặc D-Bus riêng có keyring dùng một lần. Tuy vậy, phép kiểm "mặc định trước/sau" của script quá yếu (mi3).
- Toàn bộ lệnh dự án và integration test đều đạt. mtime credential của Claude và Codex (mặc định và profile Orca) cùng các tệp `~/.gemini/antigravity-cli/*` không đổi. Không còn tiến trình `agy` hay `app-server` nào sót lại.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 1 |
| minor | 3 |
| nit | 4 |

## 2. Xác minh fix của review Phase 4

Script nằm ở `/tmp/rev35` (ngoài repo), bundle từ source bằng esbuild.

| ID | Kết quả | Bằng chứng |
|---|---|---|
| m1 (`usedPercent > 100` bị bỏ) | **Đã sửa** | `codex/usageParser.ts:28` chỉ loại giá trị không hữu hạn hoặc âm, kẹp bằng `Math.min(100, …)`. `t1.ts`: `100.4/20` cho ra `[primary 100, secondary 20]`, `104/104` cho ra `[100, 100]`, `33.333333` giữ nguyên. `codex.test.ts:124` có case 104 |
| m2 (refresh bị thu hồi) | **Đã sửa** | `codex/usageParser.ts:12`: các chuỗi "already used", "revoked" và "no refresh token; sign in again" đều cho ra `token_expired`. Lỗi mạng `failed to fetch codex rate limits` vẫn là `error`. Có fixture `codex-refresh-errors-synthetic.json`. Regex hơi rộng, xem n1 |
| m3 (race kill/xoá trên Windows) | **Đã sửa** (chưa thử trên Windows thật) | `killTree` thành `async`, chờ `taskkill` đóng rồi chờ child `close` (`exec.ts:7-25`). `exec` và `appServerClient` chỉ reject/resolve sau khi `stopped` xong. `UsageService.pending` giữ mọi request đang thoát và `cancel()` chờ hết (`usageService.ts:121-130, 226-234`). `remove` chờ `cancelIdentity` + `usage.cancel` tối đa 3s, quá hạn thì báo EBUSY mà không xoá (`accountCommands.ts:94-102`). `rm` có `maxRetries: 5`. Có test `accountCommands.test.ts:115` và `usageService.test.ts:256` |
| n1 (% lẻ) | Đã sửa | `webview/main.tsx:25` dùng `Math.round` |
| n2 (login thiếu shell integration) | Đã sửa, có tác dụng phụ (mi2) | `TerminalManager.activeChanged` gọi `loginEnded` khi rời tab login. README có ghi chú |
| n3 (`catch {}` nuốt lỗi) | Đã sửa | `accountCommands.ts:129-131` ghi `code` hoặc message qua `Log` (có redact). EBUSY/EPERM có thông báo riêng |
| n4 (tên provider, nhãn cứng) | Đã sửa | `providerNames` dùng chung (`types.ts:1`). Nhãn thời lượng dịch trong webview (`webview/format.ts`, `strings.duration`). Ưu tiên `limitName` đã lọc |
| n5 (mất cache khi xoá dở) | Đã sửa | `accounts: () => store.list()`, cờ `removing` tách riêng và chỉ chặn job mới (`extension.ts:42`, `usageService.ts:157,173,192,244`) |

## 3. Findings mới

### Major

| ID | file:line | Vấn đề | Bằng chứng | Đề xuất sửa |
|---|---|---|---|---|
| MA1 | `src/core/usageService.ts:251-252`; `src/providers/claude/adapter.ts:11-15,73` | Khi có `retryAfterMs`, giá trị này **thay hẳn** backoff mũ, không có cận dưới hay cận trên. `Retry-After: 1` khiến extension poll lại mỗi giây trong suốt thời gian 429 kéo dài, vì số lần thất bại vẫn tăng nhưng không được dùng. Đây là API không công khai: §6.3 yêu cầu backoff 1→30 phút, §9 dùng backoff để tránh bị rate-limit. Ngược lại, `Retry-After: 86400` dừng poll cả ngày, chỉ refresh tay mới gỡ được | `t2.ts`: `ClaudeAdapter` thật + `UsageService` thật, `fetch` giả luôn trả 429 với `Retry-After: 1`. Kết quả **6 request HTTP trong 5,5 giây**. Với `Retry-After: 86400` thì `retryAfterMs = 86400000`. Test hiện tại chỉ kiểm giá trị 75s nên không bắt được lỗi này | `const backoff = Math.min(30, 2 ** (failures - 1)) * minute; const delay = Math.max(backoff, Math.min(retryAfterMs ?? 0, 6 * 60 * minute))`. Như vậy Retry-After chỉ có thể **kéo dài** khoảng chờ, và bị chặn trên. Thêm test: hai lần 429 liên tiếp với `Retry-After: 1` chỉ được fetch lại sau ≥ 1 phút rồi ≥ 2 phút |

### Minor

| ID | file:line | Vấn đề | Bằng chứng | Đề xuất sửa |
|---|---|---|---|---|
| mi1 | `src/providers/antigravity/adapter.ts:84-98`; `src/accountCommands.ts:103` | Nếu `agy` không có trong PATH (đã gỡ cài đặt, hoặc PATH của VS Code khác shell), `beforeRemove` throw `ENOENT`. Khi đó account agy cô lập (home còn tồn tại) **không thể xoá**, kể cả khi chọn "Chỉ xóa khỏi danh sách". Người dùng chỉ thấy thông báo chung "Không thể xóa tài khoản…". Test `accountCommands.test.ts:150` cho thấy việc giữ account khi `stop` lỗi là có chủ đích, nhưng với ENOENT thì không có cách nào gỡ ngoài việc cài lại agy. Ngoài ra regex "no server" chỉ đọc `stderr`, trong khi agy 1.6.1 in `Shared CLI server is not running.` ra **stdout** (exit 0, nên hiện chưa gây lỗi) | `t4.ts`: `PATH=/usr/bin:/bin`, home tồn tại. `beforeRemove` throw `ENOENT` với cả `isolatedAccounts` true lẫn false. Probe trong HOME tạm (D-Bus chết, proxy chặn mạng, không có credential): `agy server stop` trả exit 0, stdout `Shared CLI server is not running.`, stderr rỗng | Coi ENOENT là "không có CLI để dừng": ghi log rồi tiếp tục, hoặc hiện modal riêng "Không tìm thấy agy để dừng server. Vẫn xoá?". Với các lỗi khác, nêu rõ nguyên nhân trong thông báo. Regex nên đọc `stderr + stdout` |
| mi2 | `src/core/terminalManager.ts:73-80`; `src/extension.ts:86` | `activeChanged` không xoá mục `login` sau khi gọi `loginEnded`. Vì vậy **mỗi lần** người dùng rời tab login không có shell integration, `refreshIdentity` lại chạy: `claude auth status` (ghi `.claude.json` và `backups/` mỗi lần, §3.1 yêu cầu gọi hạn chế), rồi `usage.refresh(id)` với `manual=true`. Cờ này **bỏ qua cổng 401 theo mtime, backoff và Retry-After**, nên mỗi lần chuyển tab là một request HTTP | `t3.ts`: `TerminalManager` thật, host giả không có shell integration, rời tab login 5 lần thì `loginEnded` được gọi **5 lần** | Chỉ kích hoạt một lần: `this.login.delete(last)` trước khi gọi `loginEnded`, hoặc kèm throttle theo account. Đường `loginEnded` nên refresh usage như một poll thường (`manual=false`), vì cổng mtime vẫn cho qua khi CLI vừa ghi credential mới |
| mi3 | `scripts/verify-agy-isolation.sh:20-26,37-41,102-104` | Phép kiểm "login mặc định giữ nguyên" chỉ so exit code của `agy login --status` trên HOME thật **khi đã chặn HTTPS**. Nếu access token mặc định đã hết hạn, lệnh này trả 1 cả trước và sau, nên script vẫn báo đạt dù token mặc định bị xoá hoặc ghi đè. Script cũng chấp nhận `before == 1`. Ngoài ra, đây là lần duy nhất script chạy agy thật trên phiên mặc định. Binary có chuỗi `Clearing stored token for %s after failure`, nên việc gọi refresh trong lúc mạng bị chặn chưa chắc vô hại [INFERENCE: chưa xác minh hành vi] | Nhật ký PLAN Phase 5: "Smoke chỉ đọc thực tế trả `not_signed_in` khi chặn OAuth", tức trên máy này trạng thái mặc định khi chặn mạng là 1. `strings` agy 1.6.1 có các chuỗi `Clearing stored token…` và `Stored token was removed externally…` | Không chạy agy trên HOME thật. Thay bằng dấu vân tay không đọc secret: `stat` (mtime, size) + `sha256sum` các tệp `~/.gemini/antigravity-cli/antigravity-oauth-token*` và `~/.config/antigravity/*` nếu có. Kiểm sự tồn tại của item Secret Service qua `busctl … SearchItems` theo attribute, không gọi `GetSecret`. Nếu vẫn giữ `login --status` thì bắt buộc `before == 0` |

### Nit

| ID | file:line | Vấn đề | Đề xuất |
|---|---|---|---|
| n1 | `src/providers/codex/usageParser.ts:12` | `refresh token` quá rộng. `failed to refresh token while getting account: error sending request…` (refresh lỗi do mất mạng, chuỗi có trong codex 0.179.0) bị xếp vào `token_expired` và gợi ý đăng nhập lại, thay vì `error` + backoff | Chỉ khớp `refresh token (?:was\|has been) (?:already used\|revoked)\|no refresh token` |
| n2 | `scripts/capture-claude-usage.mjs:34-35` | Mọi chuỗi đã được che, nhưng **số** dưới key không thuộc danh sách riêng tư thì giữ nguyên. Thử với JSON giả lồng sâu: email, UUID, org, khoá động là email/UUID/hex và `cus_…` đều bị che. Riêng `workspace.ref: 987654321012` và `seat_count` vẫn còn. Một ID dạng số nằm dưới key vô hại sẽ lọt vào fixture sẽ commit | Chỉ giữ số dưới key thuộc danh sách trắng (`utilization`, `monthly_limit`, `used_credits`, …) hoặc số không nguyên hay ≤ 6 chữ số. README đã yêu cầu kiểm tra thủ công |
| n3 | `src/extension.ts:20-23`; `src/accountCommands.ts:74` | Email Claude chỉ có sau lượt login hoặc khi thêm System default (`claude auth status`), rồi chỉ giữ trong bộ nhớ. Sau khi reload cửa sổ, dòng Claude không còn email cho tới lần login sau. Codex không bị vì email đến cùng mỗi lần poll | Đọc `oauthAccount.emailAddress` trong `<home>/.claude.json` (hoặc `~/.claude.json` với System default), chỉ đọc file, không chạy lệnh. Hoặc gọi `readIdentity` một lần mỗi phiên khi usage `ok`. Có thể làm cùng Phase 6 |
| n4 | `src/providers/antigravity/usageParser.ts:42-47` | `no quota summary is available for this account` (có trong binary agy) rơi vào `error` + backoff, trong khi ý nghĩa của nó là `unavailable`. Sentinel chỉ nhận đúng epoch 0. `1970-01-01T00:00:01Z` sẽ hiện "Đặt lại lúc 1/1/1970" (không gây lặp refresh vì `resetTimes` lọc mốc quá khứ) | Thêm `/no quota summary/i` vào nhánh `unavailable`. Coi mọi `reset_time` < 2000-01-01 là chưa biết |

### Ghi chú (không phải finding)

- **Phạm vi `readIdentity` của agy:** `login --status` chỉ cho biết có phiên hay không, nên dòng agy không có email hay plan. Đây là giới hạn của CLI, đã ghi trong code.
- **`claude auth status` trên System default:** lệnh này ghi `~/.claude.json` thật mỗi lần chạy, và chỉ chạy khi thêm System default hoặc khi login kết thúc. Hành vi này đúng §3.1. Riêng mi2 đang khiến nó chạy nhiều hơn mức cần.
- **macOS Keychain:** argv và tên service khớp PLAN và test (`claude.test.ts:58`). Chưa thử trên macOS thật. Có thể `security` hiện hộp thoại "cho phép truy cập" ở lần đọc đầu.
- **Bucket agy cùng group và cùng window** sẽ trùng nhãn (`Gemini · Tuần`), vì tên bucket bị bỏ khi đã có `window`. Mô tả của Google nói mỗi group chỉ có một hạn mức tuần và một hạn mức 5 giờ, nên hiện không xảy ra.

## 4. Kết quả kiểm tra

Môi trường: Node v26.13.1, pnpm, claude 2.1.337, codex-cli 0.179.0, agy 1.6.1, `xvfb-run`.

### 4.1. Lệnh dự án

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | Đạt |
| `pnpm lint` | Đạt |
| `pnpm test` | Đạt: 11 file, **90 passed, 1 skipped** (round-trip Windows), 1.19s |
| `pnpm build` | Đạt: `dist/extension.cjs` 49.2kb, `main.js` 12.7kb, `main.css` 26.4kb, codicon 78.3kb |
| `xvfb-run -a pnpm test:integration` | Đạt (exit 0, 3.8s), VS Code 1.95.0 trong `.vscode-test`. Log lỗi D-Bus và GPU là của Electron dưới xvfb |

### 4.2. Phép thử riêng (`/tmp/rev35`)

| Script | Nội dung | Kết quả |
|---|---|---|
| `t1.ts` | Parser Codex, Claude và agy, `parseResult` | Codex: xem mục 2. Claude: `five_hour` thiếu `resets_at` thì `resetsAt` undefined và 300 phút. `seven_day` 150 kẹp về 100. `resets_at: 'garbage'` bị bỏ. `new_bucket.nested`, `limits.0` được nhận. Key email hoặc hex thành `window-N`. Schema lạ trả `unavailable` kèm message. agy mẫu công khai: 4 window, `0.0000769` còn lại cho ra 99.99% đã dùng, 5h có reset 1970 thành `resetsAt` undefined. Fixture tổng hợp: chỉ có số lượng thì `remainingAmount: 3` và không có %, thiếu cả hai field thì để trống, `disabled: true`, fraction 0 cho ra 100%. Fraction 1.5 hoặc -0.1 bị bỏ. Cả 2 fixture not-eligible cho ra `not_eligible`, not-signed-in cho ra `not_signed_in`, API key cho ra `unavailable`, exit 0 mà không phải JSON cho ra `unavailable` |
| `t2.ts` | `ClaudeAdapter.fetchUsage` + `UsageService`, `fetch` giả, credential giả trong home tạm | Hết hạn: `token_expired`, **0 lần fetch**. 401: 1 lần, poll lại vẫn 1 lần, refresh tay 2 lần, đổi mtime 3 lần rồi `ok`, plan `max`. Request: `GET https://api.anthropic.com/api/oauth/usage`, `redirect: error`, header `Authorization: Bearer …`, `anthropic-beta: oauth-2025-04-20`, `User-Agent`. 429: `error` + `retryAfterMs`, snapshot không chứa token. **MA1**: 6 request trong 5,5s |
| `t3.ts` | `TerminalManager.activeChanged` | **mi2**: 5 lần rời tab thì 5 lần `loginEnded` |
| `t4.ts` | `AntigravityAdapter.beforeRemove` khi thiếu agy | **mi1**: throw `ENOENT` |
| Probe agy | `env -i` + HOME/XDG tạm, `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, D-Bus không tồn tại, `HTTPS_PROXY` chết, không credential | `agy server --help` liệt kê `start\|status\|stop\|restart\|run`. `agy server stop` trả exit 0, stdout `Shared CLI server is not running.`. Thư mục tạm không có tệp mới và đã xoá |
| Capture script với credential thật | Preload thay `fetch` bằng hàm báo động, `HTTPS_PROXY` chết. Chạy cả hai trường hợp: gỡ `CLAUDE_CONFIG_DIR` và giữ biến kế thừa từ Orca | Cả hai in `Thiếu credential Claude còn hạn. Chưa gửi yêu cầu.`, exit 1. **Không gọi `fetch`**, không tạo `claude-usage-200.json` |
| `sanitize` của capture script | JSON giả lồng sâu có email, UUID, org, `cus_…`, khoá động là email/UUID/hex, mảng `limits` | Mọi chuỗi ngoài ISO đều bị che. Khoá động bị đổi thành `<redacted>N`. `seven_day_oauth_apps` được giữ (nhờ `auth(?!_apps)`). Số dưới key thường vẫn giữ nguyên (n2) |

### 4.3. Checklist §3.1 và §8 cho Phase 3

| Mục | Đánh giá |
|---|---|
| Credential Linux/Windows | `<dir \|\| ~/.claude>/.credentials.json`, bắt buộc là tệp thường (`lstat`). ENOENT cho ra `not_signed_in`. Thiếu `expiresAt` hữu hạn thì báo lỗi credential, không đọc tiếp |
| macOS Keychain | `/usr/bin/security find-generic-password -s 'Claude Code-credentials[-hash8]' -a $USER -w`, `env:{}`, timeout 5s, code 44 cho ra `not_signed_in`. `version = sha256(raw)` chỉ nằm trong bộ nhớ |
| Hết hạn cục bộ | `expiresAt <= Date.now()` thì trả `token_expired` mà không gọi HTTP |
| Không refresh | Không có endpoint token hay `refresh_token` nào trong `src/providers/claude` |
| Header/endpoint | Đạt, kèm `redirect: 'error'` và `AbortSignal.any([signal, timeout 15s])` |
| 401 | `rejected[accountId] = mtime \| hash`. Poll chỉ gọi lại khi version đổi hoặc refresh tay. Status `token_expired` không kích hoạt backoff |
| 429 | Có đọc `Retry-After` (giây hoặc HTTP-date), nhưng ghép với backoff sai (**MA1**) |
| Parser | Duyệt BFS mọi object có `utilization` hữu hạn ≥ 0, kẹp 100, chỉ nhận `resets_at` dạng ISO. Nhãn đã qua `safeName`. Không lấy credits (PLAN ghi "có thể có", chưa có mẫu 200 thật) |
| shareConfig | Danh sách trắng 6 mục. `configSource` chặn cả đích symlink trỏ tới credential, `projects` hay `history`. Test `claude.test.ts` "chỉ link config đã cho phép" |
| Env | Account riêng: `CLAUDE_CONFIG_DIR=<home>`. System default: gỡ `CLAUDE_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR`, `CODEX_HOME` và 6 biến Claude. `childEnv` gỡ mọi override kế thừa cho tiến trình phụ |
| Identity | `claude auth status` đọc JSON cả khi exit 1. Lấy `email` (chỉ giữ trong bộ nhớ) và `planTier ?? subscriptionType` (đã qua `safeName`) |
| Token/định danh | Token không vào log, snapshot (test `JSON.stringify` không chứa token), globalState hay webview. Message lỗi là chuỗi cố định |

### 4.4. Checklist §3.3 và M2 cho Phase 5

| Mục | Đánh giá |
|---|---|
| Parser | Đạt (mục 4.2). Kiểm `status === 'SUCCESS'` và `command.name === 'usage'` |
| Lỗi | Exit ≠ 0: eligibility > API key > sign in > `error`. Message cố định, không chứa URL |
| `isolatedAccounts` | Mặc định `false`, scope `machine` (workspace không ghi đè được), so sánh `!== true`. Chặn add (trước và sau khi nhập nhãn), open, `prepareHome`, `launchArgs`/`loginArgs` (throw), `fetchUsage` (`unavailable` + cảnh báo), `readIdentity`. Windows luôn bị chặn |
| Env nhánh A | `target === 'process'` mới đặt HOME/XDG×4 + `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`. `launchArgs = ['env', …, 'agy']`. Shell chỉ nhận các biến `null`. Test shell thật xác nhận HOME của shell không đổi |
| `linkHomeEntries` | Enum 3 mục, mặc định `.gitconfig` và `.config/git`. Bỏ chọn thì chỉ gỡ đúng symlink trỏ về nguồn. Chặn `.ssh` gián tiếp, link token, sai loại file/thư mục |
| Xoá | `agy server stop` trong env account trước khi xoá, kể cả khi setting đã tắt. Không chạy với System default. Thiếu CLI thì kẹt (mi1) |
| Script M2 | Không thể ghi đè login mặc định. Mọi lượt thử chạy dưới `env -i` với HOME/XDG/TMPDIR tạm, `FORCE_FILE_TOKEN_STORAGE=1`. `DBUS_SESSION_BUS_ADDRESS` được đặt tường minh tới socket không tồn tại, hoặc tới bus riêng của `dbus-run-session` có keyring tạm, nên không rơi về `/run/user/<uid>/bus`. Kiểm SHA-256 keyring tạm, kiểm tệp token chỉ nằm trong `.gemini/antigravity-cli` của home thử. `trap` dừng server thử và xoá thư mục tạm. Điểm yếu duy nhất là phép kiểm mặc định (mi3) |

### 4.5. An toàn khi review

- Không login/logout, không sửa `~/.claude*`, `~/.codex`, `~/.config/orca`, `~/.gemini` hay keyring. Không chạy `verify-agy-isolation.sh`.
- `stat` (mtime, size) trước và sau toàn bộ quá trình review: `.credentials.json` của `~/.claude` và của profile Orca, `auth.json` của `~/.codex` và của profile Orca, cùng 19 tệp trong `~/.gemini/antigravity-cli/`. **Không đổi.**
- Chỉ chạy agy thật trong HOME tạm rỗng, với D-Bus chết và proxy chặn mạng (không có credential nào để refresh). Capture script chạy với `fetch` bị thay và chỉ dừng ở bước kiểm `expiresAt`.
- Không in token, email hay account id. Sau khi chạy không còn tiến trình `agy` hay `app-server` nào.

## 5. Danh sách việc cho Phase 6

**Trước Phase 6 (bắt buộc):** sửa MA1. Nên sửa luôn mi1–mi3.

**UI đầy đủ §6.1:**

1. Header:
   - `+` Add account (đã có lệnh).
   - Refresh tất cả.
   - **Sắp xếp**: thủ công hoặc giới hạn gần cạn nhất lên đầu. Hiện `agentAccounts.sort` chỉ focus sidebar. Cần lưu chế độ sắp xếp (globalState) và tính "gần cạn" từ `max(usedPercent)` của các window không `disabled`.
2. Nhóm theo provider, thu gọn được (lưu trạng thái trong `vscode.getState()` của webview). Provider thiếu CLI hiện dòng "Chưa cài `claude`/`codex`/`agy`" và link cài đặt. Kết quả `detectCli` cần được cache theo provider và gửi qua `ProviderView`.
3. Row:
   - Icon provider (SVG trong `media/`), label, email mờ, badge plan.
   - Chấm trạng thái theo `UsageStatus` và số terminal.
   - Thanh màu: < 80% bình thường, ≥ 80% `--vscode-editorWarning-foreground`, ≥ 100% `--vscode-errorForeground`. Có thể dùng thanh `div` thay `<progress>` để tô màu được.
   - Nhãn reset dạng "reset sau 2g 13p · 14:30": đếm ngược + giờ địa phương, dùng `Intl` theo `vscode.env.language` thay cho `'vi-VN'` cố định.
4. Dòng trạng thái khác `ok`:
   - Có nút hành động: [Đăng nhập] cho `not_signed_in`. "Token hết hạn — mở terminal để làm mới" cho `token_expired`.
   - `not_eligible`, `cli_missing`, cảnh báo agy cô lập bị tắt (message hiện có) kèm link mở README.
5. "Cập nhật x phút trước" chỉ hiện khi dữ liệu cũ hơn 1 chu kỳ poll. Host gửi thêm `intervalMs` hoặc cờ `stale` (đã có `UsageService.isStale`). Đếm ngược tick 30s trong webview dựa trên `now` của host cộng độ lệch đồng hồ, không fetch lại.
6. Menu ⋯:
   - Đổi tên (`AccountStore` cần `rename` qua InputBox, chặn `\p{Cc}`).
   - Đăng nhập lại.
   - Activate: ẩn vì không có provider shared-switch.
   - Mở thư mục home: `revealFileInOS` hoặc `vscode.openFolder` mở cửa sổ mới, host tự lấy path, webview không nhận path. System default thì ẩn.
   - Xoá.
7. Bàn phím:
   - Tab/Enter/Space trên row và nút.
   - `aria-label` cho thanh: "5 giờ, 72% đã dùng, đặt lại lúc …".
   - `role="list"`/`listitem`.
   - Focus ring dùng `--vscode-focusBorder`.
   - High contrast dùng `--vscode-contrastBorder`.
8. Kéo thả reorder: HTML5 DnD + phím tắt Alt+↑/↓ thay thế, gửi `reorder {ids}`. `AccountStore.reorder` đã kiểm hoán vị.
9. `Shift`+click hoặc menu "Mở terminal mới" gửi `openTerminal {newTab: true}`. `TerminalManager.open` đã hỗ trợ `newTab`.
10. Hiển thị email agy/Claude: xem n3.

**Status bar §6.4 (`src/ui/statusBar.ts`, hiện chưa có):**

11. Một `StatusBarItem`, ưu tiên account của terminal đang focus (`manager.owner(window.activeTerminal)`). Nếu không có, chọn account toàn cục có window gần cạn nhất.
12. Văn bản dạng `$(pulse) Claude·work 72% · 1g05p`, tooltip liệt kê các window. Click thì gọi `agentAccounts.sidebar.focus`.
13. Cập nhật theo `usage.onDidChange`, `onDidChangeActiveTerminal`, `store.onDidChange` và tick 30s cho đếm ngược. Ẩn khi không có account hoặc dữ liệu. Không lộ email.

**Protocol §6.5 (`src/ui/protocol.ts`):**

14. host → webview: `{type:'state', providers: ProviderView[], accounts, usage: Record<id, UsageSnapshot>, now}`. Bỏ cách gửi `usage` lồng trong `AccountView` cho khớp PLAN, hoặc cập nhật PLAN nếu giữ. Gửi `strings` một lần.
15. webview → host: thêm `addAccount`, `openTerminal {newTab?}`, `refresh {accountId?}` (không có id thì refresh tất cả), `rename`, `activate`, `reorder {ids}`, `revealHome`.
16. Kiểm hợp lệ ở host:
    - Whitelist type.
    - `accountId` phải tồn tại.
    - `newTab` phải là boolean.
    - `reorder` phải là hoán vị đủ id, không trùng.
    - `activate` chỉ áp dụng cho `isolation === 'shared-switch'`.
    - Giữ CSP và nonce hiện tại, không dùng `innerHTML`.

**Nghiệm thu Phase 6:** ảnh theme sáng, tối và high contrast trong `docs/reviews/phase-6/`. Không có lỗi CSP trong DevTools webview. Integration test thêm assert cho `openTerminal` và message `reorder`.
