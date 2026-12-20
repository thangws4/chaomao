# Review sửa lỗi Phase 3–5, Phase 6 (UI + status bar) và Phase 7 (đóng gói): Agent Accounts

> Reviewer: Claude Opus 5.5 · Ngày: 20/12/2026 · Phạm vi: `git diff aa8c259..5760f40`, gồm `175deda` (fix(review-3-5)), `af92f9b` (feat(phase-6)) và `5760f40` (feat(phase-7)).
> Đối chiếu: `docs/PLAN.md` §1, §6.1, §6.4, §6.5, §7, §8 và nhật ký thay đổi PLAN. Review trước: `docs/reviews/phase-3-5.md`.

## 1. Kết luận

**Phase 7: PASS. Phase 6: PASS về giao diện. Fix review 3–5: CHƯA QUA vì còn 1 major mới (MA1).** MA1 là hồi quy do `175deda` gây ra, sửa được trong vài dòng.

- **Đã sửa đủ 8/8 finding của review 3–5** (MA1, mi1–mi3, n1–n4). Đã chạy lại các phép thử cũ:
  - `Retry-After: 1` nay chỉ gọi 1 request HTTP trong 5,5 giây, delay là 1 phút (backoff).
  - `Retry-After: 86400` bị chặn ở 6 giờ.
  - Rời tab login 5 lần thì `loginEnded` chỉ chạy 1 lần.
  - Khi thiếu `agy`, extension hỏi lại rồi vẫn xóa được.
  - Script M2 so dấu vân tay trước/sau và không còn chạy agy trên HOME thật.
- **MA1 (mới):** `afterLogin` thay `usage.refresh(id)` (thủ công) bằng một job poll thường. Job này bị bỏ ngay nếu cửa sổ VS Code không có focus, hoặc nếu provider đã tắt polling. Login OAuth mở trình duyệt, nên lệnh login thường kết thúc đúng lúc VS Code **không có focus**. Kết quả: sau khi login thành công, dòng tài khoản vẫn hiện "Chưa đăng nhập" thêm tối đa một chu kỳ poll (đo được: 7 phút với chu kỳ 10 phút). Email cũng bị ẩn vì trạng thái vẫn là `not_signed_in`. Lỗi này làm hỏng tiêu chí nghiệm thu Phase 3/4 "login trong terminal phải → sidebar hiện email/plan + 5h/weekly".
- **Phase 6 đủ 16/16 mục** trong danh sách "cho Phase 6" của review 3–5. Thay kéo thả bằng nút lên/xuống và Alt+↑/↓: đã ghi trong nhật ký PLAN, được chấp nhận.
  - Bảo mật webview đạt: CSP `default-src 'none'` + nonce, không có `innerHTML`, host validate mọi message, webview không nhận path hay token.
  - Dữ liệu minh họa **không lọt vào bản production**. Đã kiểm `.vsix` và `dist/`.
  - Ảnh 3 theme đúng bố cục: tài khoản ở sidebar trái, terminal ở nhóm bên phải. Tự chạy lại phép kiểm: 0 vi phạm CSP, 0 lỗi webview.
- **Phase 7 đạt:**
  - README tiếng Việt khớp hành vi thật (settings, phím tắt, script). Có LICENSE, CHANGELOG.
  - `package.json` có đủ icon 256×256, `extensionKind: ["workspace"]`, engines `^1.95.0`.
  - `.vscodeignore` chặt: VSIX chỉ có 21 tệp.
  - Tự chạy `pnpm package`, rồi cài VSIX vào VS Code sạch (thư mục tạm, xvfb) trên **1.95.0 và 1.151.1**: activate được, các thao tác add, openTerminal, reuse, Shift, env, remove đều đạt.
- Mọi lệnh dự án và integration test đều đạt. mtime credential không đổi. Không còn tiến trình nào sót lại.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 1 |
| minor | 1 |
| nit | 4 |

## 2. Xác minh fix của review Phase 3–5

Script đặt ở `/tmp/rev67` (ngoài repo), bundle từ source bằng esbuild. `vscode` được thay bằng mock tối thiểu.

| ID | Kết quả | Bằng chứng |
|---|---|---|
| MA1 (Retry-After thay backoff) | **Đã sửa** | `usageService.ts:256-258`: `delay = max(backoff, min(RetryAfter, 6h))`. `r1.ts` dùng `ClaudeAdapter` thật + `UsageService` thật, `fetch` giả luôn trả 429. Với `Retry-After: 1`: **1 HTTP trong 5,5s**, delay 1 phút. Với `Retry-After: 86400`: 1 HTTP, delay **360 phút**. Gọi `afterLogin` trong cửa sổ chờ không phát sinh HTTP. Có test `usageService.test.ts:277,291` |
| mi1 (thiếu agy thì không xóa được) | **Đã sửa** | `accountCommands.ts:105-117`, regex nay đọc cả stdout (`adapter.ts:95`). `r3.ts` với `PATH=/usr/bin:/bin`: `beforeRemove` ném `ENOENT`. Hủy ở xác nhận thứ hai thì account còn nguyên. Chọn "Vẫn xóa" với "Chỉ xóa khỏi danh sách" thì account bị gỡ, home giữ lại. Chọn "Xóa cả thư mục home" thì gỡ cả account và home. Lỗi khác ENOENT vẫn giữ account (test cũ `accountCommands.test.ts:150`) |
| mi2 (`loginEnded` lặp khi rời tab) | **Đã sửa**, nhưng gây ra MA1 mới | `terminalManager.ts:77` xóa mục login trước khi gọi. `r2.ts`: 5 lần rời tab thì **1 lần** `loginEnded`. Đường `loginEnded` nay gọi `usage.afterLogin`, tôn trọng backoff và cổng 401. Nhưng chính job này bị bỏ khi mất focus (xem MA1) |
| mi3 (phép kiểm mặc định của script M2) | **Đã sửa** | `verify-agy-isolation.sh:20-33`: băm `stat` + SHA-256 của tệp token và `~/.config/antigravity/*`, cùng danh sách item Secret Service (`SearchItems`, không mở khóa, không đọc secret). Dừng ngay nếu không lấy được (`pipefail`). Không còn chạy agy trên HOME thật. Đã chạy riêng hàm này 2 lần (chỉ đọc): kết quả xác định, hai lần ra cùng hash. README ghi rõ giới hạn: danh sách item không phát hiện được thay đổi nội dung tại chỗ |
| n1 (regex `refresh token` quá rộng) | Đã sửa | `codex/usageParser.ts:12` chỉ khớp `no refresh token`. Test `codex.test.ts:48` kiểm "failed to refresh token while getting account…" cho ra `error` |
| n2 (số định danh lọt vào fixture M1) | Đã sửa | `capture-claude-usage.mjs:35`: chỉ giữ số dưới `utilization`, `monthly_limit`, `used_credits`. Số trong mảng bị che |
| n3 (mất email Claude sau reload) | Đã sửa | `credentials.ts:49-56` `localEmail` chỉ đọc `<home>/.claude.json` (hoặc `~/.claude.json` với System default), không chạy CLI. Kiểm `lstat` và định dạng email. Gọi một lần khi activate (`extension.ts:42-44`) |
| n4 (`no quota summary`, sentinel lệch) | Đã sửa | `antigravity/usageParser.ts:32,46`. Test `antigravity.test.ts:142` |

## 3. Findings mới

### Major

| ID | file:line | Vấn đề | Bằng chứng | Đề xuất sửa |
|---|---|---|---|---|
| MA1 | `src/core/usageService.ts:132-135`; `src/extension.ts:93` | `afterLogin` gọi `enqueue(id, false)`. `drain()` bỏ job không thủ công khi `!this.focused` hoặc `!enabled(account)` (`usageService.ts:191`) mà không ghi nhớ gì. Lệnh `claude auth login`/`codex login` kết thúc ngay khi trình duyệt nhận callback OAuth, tức lúc VS Code **thường không có focus**. Khi người dùng quay lại, `schedule(regained)` chỉ refresh nếu lần kiểm tra gần nhất cách quá 5 phút. Nhưng tài khoản vừa được poll lúc thêm (ra `not_signed_in`), nên không có refresh nào. Dòng tài khoản hiện "Chưa đăng nhập [Đăng nhập]" và ẩn email cho tới chu kỳ poll sau. Nếu provider tắt `usagePolling`, sau login không bao giờ có usage cho tới khi bấm ⟳. Trước `175deda`, đường này dùng `usage.refresh(id)` (thủ công) nên không bị lỗi | `r4.ts` (`UsageService` thật, giả lập `Date.now`): thêm tài khoản thì 1 fetch, ra `not_signed_in`. Mất focus, login xong sau 2 phút, `afterLogin` vẫn **1 fetch**. Lấy lại focus sau 1 phút vẫn **1 fetch**, timer kế tiếp sau **~7 phút**. Test `usageService.test.ts:277` chỉ chạy khi đang có focus nên không bắt được | Ghi nhận "cần kiểm tra" thay vì enqueue trực tiếp, để `schedule()` tự chạy khi có focus và vẫn giữ cổng retry: `afterLogin(id) { this.afterClose.set(id, Date.now()); this.schedule() }` (có thể đổi tên map thành `dueSoon`). Như vậy `due = retry?.at ?? min(…, afterClose)` vẫn tôn trọng backoff, và được kích hoạt khi `setFocused(true)`. Với provider tắt polling, nên chạy một lần (cho phép bỏ qua `enabled`, nhưng không bỏ qua retry). Thêm test: `focused: false` → `afterLogin` → `setFocused(true)` → có fetch |

### Minor

| ID | file:line | Vấn đề | Bằng chứng | Đề xuất sửa |
|---|---|---|---|---|
| mi1 | `webview/format.ts:18-32`; `src/ui/statusBar.ts:24` | Nhãn reset chỉ có `HH:mm`, kể cả khi mốc reset cách hơn 24 giờ. Với hạn mức tuần, người dùng không biết là ngày nào. Đếm ngược chỉ có đơn vị giờ, nên reset 6 ngày tới hiện là "Reset sau 143g 59p". PLAN §1 yêu cầu "đếm ngược + giờ địa phương" để biết khi nào được dùng lại | Ngay trong ảnh `dark.png`, lúc chụp khoảng 21:09: "Reset sau 16g 10p · 13:19" và "Reset sau 12g 10p · 09:19" đều là **ngày mai**, nhưng nhãn trông như hôm nay. Seed tuần thật có thể tới 10080 phút | Khi mốc không cùng ngày địa phương với `now`, thêm thứ hoặc ngày qua `Intl.DateTimeFormat(language, { weekday: 'short', hour, minute })` (hoặc `day/month`). Đếm ngược ≥ 24 giờ dùng đơn vị ngày: "5n 03g". Chuỗi đơn vị lấy từ `strings`. Status bar dùng chung hàm |

### Nit

| ID | file:line | Vấn đề | Đề xuất |
|---|---|---|---|
| n1 | `webview/components/AccountRow.tsx:71` | Mỗi lượt poll, mọi dòng chuyển sang `loading`. Khi đó dòng `<p role="status">Đang tải…</p>` được chèn phía trên các thanh rồi biến mất, gây giật layout. Với N tài khoản, trình đọc màn hình đọc N lần "Đang tải…" mỗi chu kỳ (mỗi dòng là một live region) | Khi đã có `usage` thì không thay dòng trạng thái bằng "Đang tải…". Chỉ đổi chấm hoặc icon xoay (`aria-busy` trên `article`). Chỉ đặt `role="status"` cho thay đổi có ý nghĩa (lỗi, chưa đăng nhập) hoặc dùng một live region chung |
| n2 | `webview/components/AccountRow.tsx:78` | "Cập nhật x phút trước" chỉ dùng phút. Dữ liệu cũ vài ngày (cache khi mở lại VS Code, hoặc provider tắt polling) sẽ hiện "Cập nhật 4320 phút trước" | Dùng `Intl.RelativeTimeFormat(language)` với đơn vị phút, giờ hoặc ngày |
| n3 | `src/providers/index.ts:11` | Thứ tự nhóm trong sidebar theo thứ tự registry: Codex → Claude → Antigravity (xem ảnh). Thứ tự này khác §1, README và CHANGELOG (Claude, Codex, agy), do Phase 4 làm trước | Đổi Map thành `[claude, codex, agy]`, hoặc sắp `providers` trong `state()` |
| n4 | `src/extension.ts:166-170`; `src/ui/protocol.ts:73` | `installed` chỉ được kiểm khi activate và khi bấm làm mới tất cả. `statusOf` ưu tiên `cli_missing` trước trạng thái usage. Nếu người dùng cài CLI sau khi mở VS Code, hoặc `--version` thất bại tạm thời lúc khởi động, mọi dòng của provider vẫn báo "Không tìm thấy CLI" kèm "Chưa cài", kể cả khi terminal đang chạy CLI và usage trả `ok`. README có ghi nút làm mới tất cả, nhưng trạng thái này dễ gây hiểu nhầm | Đặt `installed.set(id, true)` khi `open()` dò thấy CLI hoặc khi fetch trả status khác `cli_missing`. Hoặc chạy lại `detect()` khi cửa sổ lấy lại focus |

### Ghi chú (không phải finding)

- **Kéo thả:** thay bằng ⋯ → Đưa lên/Đưa xuống và Alt+↑/↓, đã ghi trong nhật ký PLAN. Cách này dùng được bằng bàn phím, tốt hơn HTML5 DnD về accessibility.
- **Mở thư mục home** dùng `revealFileInOS`. Trong Remote-SSH/WSL (`extensionKind: workspace`), lệnh này có thể không mở được đường dẫn phía remote [INFERENCE: chưa thử remote]. Cần xem lại khi kiểm thử remote.
- **Script M2:** `SearchItems` liệt kê item của mọi ứng dụng. Nếu ứng dụng khác thêm hoặc xóa item trong lúc login, script sẽ báo thất bại. Đây là thất bại an toàn và README đã nêu.
- **Lệnh `openTestTerminal`** vẫn có trong `contributes.commands` và `activationEvents` của bản production (ẩn khỏi palette bằng `when`). Đây là lỗi có từ Phase 1, không thuộc diff này.

## 4. Phase 6 theo PLAN §6.1, §6.4, §6.5

### 4.1. Đối chiếu 16 mục "cho Phase 6" trong review 3–5

| # | Mục | Kết quả |
|---|---|---|
| 1 | Header: `+`, làm mới tất cả, sắp xếp (lưu `agentAccounts.sort.v1`) | Đạt. Chế độ "Gần cạn nhất" dùng `max(usedPercent)` của bucket không `disabled` (`quota.ts`), sắp trong từng nhóm |
| 2 | Nhóm thu gọn được (`vscode.getState`), dòng "Chưa cài" + link | Đạt. URL cài đặt do host quyết định (`install`) |
| 3 | Icon, label, email mờ, badge plan, chấm trạng thái, số terminal, màu 80%/100%, `Intl` theo `env.language` | Đạt. `progress` tô màu bằng `--accent`. Giờ địa phương thiếu ngày (mi1) |
| 4 | Dòng trạng thái kèm hành động | Đạt: [Đăng nhập] cho `not_signed_in`, "Mở hướng dẫn" cho cảnh báo agy, `not_eligible`, `cli_missing`. `token_expired` có chữ hướng dẫn |
| 5 | "Cập nhật x phút trước" khi cũ hơn `intervalMs`, tick 30s với độ lệch đồng hồ | Đạt (`state.ts:17,26`). Đơn vị chỉ có phút (n2) |
| 6 | Menu ⋯: đổi tên (chặn `\p{Cc}`), đăng nhập lại, activate (ẩn), mở home (host tự lấy path, ẩn với System default), mở terminal mới, xóa | Đạt |
| 7 | Bàn phím, aria, list/listitem, focus ring, high contrast | Đạt. Toàn bộ là `<button>` thật. Escape đóng menu. `aria-label` của thanh: "5 giờ, 72% đã dùng, Reset sau …". `--vscode-focusBorder`, `--vscode-contrastBorder`. Có n1 |
| 8 | Reorder | Đạt, bằng nút và Alt+↑/↓ (xem ghi chú). Host kiểm hoán vị |
| 9 | Shift+click, "Mở terminal mới" | Đạt, integration test có bước Shift |
| 10 | Email Claude sau reload | Đạt (n3 cũ). agy không có email do giới hạn của CLI |
| 11–13 | Status bar: ưu tiên terminal đang focus, nếu không thì chọn toàn cục. Có tooltip, click mở sidebar. Cập nhật theo usage, terminal, store và tick 30s. Ẩn khi không có dữ liệu, gỡ `$(`, không lộ email | Đạt. Ảnh cho thấy `Claude·Công việc 86% · 16g 10p` |
| 14 | Message `state` theo §6.5, `strings` gửi một lần (`init`) | Đạt |
| 15 | Các message webview → host | Đạt, thêm `sort`, `install`, `guide` (đã ghi trong nhật ký PLAN) |
| 16 | Validate ở host | Đạt (`protocol.ts:43-70`): whitelist type, không nhận key lạ, `accountId` phải tồn tại, `newTab` boolean, hoán vị đủ và không trùng, `activate` chỉ cho shared-switch, `revealHome` không cho System default. Có test `ui.test.ts:46` |

### 4.2. Bảo mật webview

- CSP: `default-src 'none'; img-src/style-src/font-src ${cspSource}; script-src 'nonce-<24 byte ngẫu nhiên>'`. `localResourceRoots` chỉ gồm `dist/webview` và `media`. Không có style inline: Preact không dùng prop `style`, logo dùng `mask-image` trong CSS.
- `grep` toàn bộ `src`, `webview`, `test/integration` không thấy `innerHTML`, `dangerouslySetInnerHTML`, `insertAdjacentHTML`, `eval` hay `new Function`. JSX tự escape. Chuỗi cảnh báo trong HTML ban đầu (tên biến) có escape `&` và `<`.
- Webview chỉ nhận `AccountView` (không có `homeDir`) và `UsageSnapshot` đã qua `snapshotForCache`. `message` đều là chuỗi cố định đã dịch. `ProviderView.cli` là tên lệnh, không phải path. Cảnh báo env chỉ có tên biến. Tooltip status bar là chuỗi thường, không phải `MarkdownString`.
- Mọi message đi qua `validate(message, state())` trước `dispatch`.

### 4.3. Dữ liệu minh họa test-only

- Dữ liệu minh họa nằm ở `test/integration/seed.cjs`. `screenshots.mjs` sao chép extension vào HOME tạm, đặt seed làm `dist/extension.cjs` và bản thật làm `production.cjs`. Repo và manifest không bị sửa.
- Đã giải nén VSIX vừa đóng gói và grep `Công việc`, `Dự án`, `production.cjs`, `seed`, `openTest`, `remote-debugging`, `127.0.0.1`: **không có**. Chỉ còn chuỗi `AGENT_ACCOUNTS_TEST` của lệnh dev Phase 1, bị chặn bởi `extensionMode === Development`. `dist/` chỉ gồm `extension.cjs` và 6 tệp webview. Không có hook đọc biến môi trường test nào trong `src/`.

### 4.4. Đếm ngược, accessibility, hiệu năng

- `countdown` làm tròn lên theo phút. Mốc reset đã qua hiện "Đã đến giờ reset". `localTime` dùng `hourCycle: 'h23'`, có fallback khi locale lỗi. `now` của webview = `Date.now()` + độ lệch so với host. Hạn chế: mi1.
- High contrast: mọi nút có viền `contrastBorder`, `--muted` chuyển sang foreground, logo theo `currentColor` (ảnh `contrast.png`).
- Hiệu năng:
  - Host chỉ `postMessage` khi view đang hiển thị, và gửi lại khi view hiện ra.
  - Không có `retainContextWhenHidden`.
  - Webview chỉ có một timer 30s, không fetch.
  - Status bar có một timer 30s, `state()` rẻ.
  - Mỗi job poll có 2 lần `onDidChange` (loading và xong). Chấp nhận được, nhưng gây hiện tượng ở n1.

### 4.5. Đánh giá UI qua 3 ảnh

- **Bố cục đúng ý đồ §1:** sidebar trái là WebviewView, tài khoản nhóm theo provider, mỗi hạn mức một thanh kèm "% đã dùng" và "Reset sau … · HH:mm". Terminal `Claude · Công việc` nằm ở nhóm editor bên phải (cột 2). Status bar có mục hạn mức.
- **Độ rõ:**
  - Dark và Light: nhãn rõ. Màu cảnh báo (86%) và cạn (100%) dễ phân biệt.
  - Bucket `disabled` được làm mờ có chủ đích.
  - Ở Light, chữ "Cập nhật 16 phút trước" màu `editorWarning` (vàng cam) trên nền sáng hơi nhạt, nhưng vẫn theo token theme.
  - High contrast có viền đầy đủ, focus rõ.
- **Lỗi hiển thị:**
  - Không thấy chữ bị cắt hay chồng nhau.
  - Nhãn reset hạn mức tuần thiếu ngày (mi1).
  - Thứ tự nhóm Codex đứng trước Claude (n3).

## 5. Phase 7

| Mục | Đánh giá |
|---|---|
| README tiếng Việt | Khớp hành vi thật. Bảng 9 setting đúng tên, mặc định và scope trong `package.json`. Ctrl/Cmd+Esc khớp keybinding. Shift, ⋯, Alt+↑/↓, Escape khớp code. Retry-After 6 giờ khớp `usageService`. `verify-agy-isolation.sh` có trong VSIX và đúng đường dẫn. Lệnh `test:integration`, `test:visual`, `test:vsix` đúng. Mục `publisher` mẫu được nêu rõ. Chưa liệt kê các lệnh trong Command Palette, nhưng không có chỗ nào sai |
| LICENSE | MIT, `license: "MIT"` trong manifest. vsce đóng gói thành `LICENSE.txt` |
| CHANGELOG | 0.1.0, nêu đúng phạm vi và hai cổng M1/M2 còn chờ |
| `package.json` | `publisher` mẫu (đã ghi chú), `icon` PNG 256×256, `categories`, `engines ^1.95.0`, `extensionKind ["workspace"]`, `untrustedWorkspaces: false`. Bỏ `view/title` vì thanh công cụ đã nằm trong webview. Lệnh vẫn có trong palette. Không có `repository`, nên dùng `--allow-missing-repository` |
| `.vscodeignore` | Mặc định loại tất cả rồi mở từng tệp. VSIX 112 KB, 21 tệp: manifest, nls, readme, changelog, LICENSE, script M2, `media/` (6), `dist/extension.cjs` và 6 tệp webview. Không có source, test, docs hay fixture |
| `pnpm package` + cài vào VS Code sạch | Xem mục 6 |

## 6. Kết quả lệnh

Môi trường: Node v26.13.1, pnpm, `xvfb-run`. VS Code thử nghiệm nằm trong `.vscode-test` (1.95.0 và 1.151.1).

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | Đạt |
| `pnpm lint` | Đạt |
| `pnpm test` | Đạt: 12 file, **101 passed, 1 skipped** (round-trip Windows), 1.18s |
| `pnpm build` | Đạt: `extension.cjs` 56.6kb, `main.js` 20.6kb, `main.css` 29.9kb, codicon 78.3kb, 3 SVG |
| `xvfb-run -a pnpm test:integration` | Đạt, 30s: `PASS 1.95.0 source` và `PASS 1.151.1 source` (activate, add, openTerminal, reuse, Shift, env, remove) |
| `pnpm package` | Đạt: `agent-accounts-0.1.0.vsix`, 21 tệp, 112.17 KB |
| `xvfb-run -a pnpm test:vsix` | Đạt: `PASS 1.151.1 VSIX …`. Lệnh này cài bằng CLI vào `--extensions-dir`/`--user-data-dir` tạm và kiểm `extensionPath` nằm trong thư mục đó |
| `VSCODE_VERSION=1.95.0 xvfb-run -a pnpm test:vsix` | Đạt: `PASS 1.95.0 VSIX …` (phiên bản engines tối thiểu) |
| Cài tay `code --extensions-dir <tmp> --user-data-dir <tmp> --install-extension` (1.151.1) | `--list-extensions` cho ra `agent-accounts.agent-accounts@0.1.0`. Đã xóa thư mục tạm |
| `xvfb-run -a pnpm test:visual` (chạy trên **bản sao repo** trong `/tmp` để không ghi đè ảnh) | Đạt. Cả `dark`, `light` và `contrast` đều có `CSP violations=0 · webview errors=0`. Alt+↓ đổi thứ tự, kiểm qua `order()` |
| Phép thử riêng `/tmp/rev67/r1–r4` | Xem mục 2 và MA1 |

### An toàn khi review

- Không login/logout, không sửa `~/.claude*`, `~/.codex`, `~/.config/orca`, `~/.gemini` hay keyring. Không chạy agy thật. Chỉ chạy riêng hàm `default_fingerprint` (chỉ đọc metadata, kết quả được băm) và không chạy toàn bộ `verify-agy-isolation.sh`.
- Không cài extension vào VS Code thật đang chạy của người dùng. Mọi phép cài và chạy dùng VS Code trong `.vscode-test`, HOME, `--user-data-dir` và `--extensions-dir` tạm.
- So `stat` (mtime, size) trước và sau của 24 tệp: `.credentials.json` của `~/.claude` và profile Orca, `~/.claude.json`, `auth.json` của `~/.codex` và profile Orca, các tệp trong `~/.gemini/antigravity-cli/`. **Không đổi.**
- Sau khi chạy: không còn tiến trình `agy`, `app-server`, `.vscode-test` hay Xvfb nào. Không còn thư mục `/tmp/agent-host-*`. `git status` sạch (VSIX nằm trong `.gitignore`).

## 7. Đánh giá MVP so với PLAN §1 và §7

**Đã có:**

- §1: sidebar trái liệt kê tài khoản của 3 provider, kèm usage theo từng cửa sổ (5h, tuần, nhóm model agy) và thời gian reset.
- Terminal native ở nhóm editor bên phải, đúng tài khoản, gỡ biến kế thừa.
- Nhiều terminal song song của nhiều tài khoản Claude/Codex.
- Status bar.
- §7 Phase 0–7 đều có commit, review và tiêu chí hoàn thành. Riêng Phase 7 đã kiểm VSIX trên VS Code sạch ở cả phiên bản tối thiểu và stable.

**Còn thiếu để coi MVP hoàn thành (ngoài cổng M1/M2 chờ người dùng):**

1. **Sửa MA1** và thêm test cho trường hợp mất focus. Đây là đường dùng chính "thêm tài khoản → login → thấy usage".
2. **Smoke end-to-end với CLI thật** trong VS Code tạm, do người dùng thực hiện: thêm một tài khoản Claude riêng và một tài khoản Codex riêng, login thật, xác nhận sidebar hiện email/plan/usage. Mọi integration test hiện dùng CLI giả. Mẫu 200 của Claude cũng chưa có (M1). Vì vậy tiêu chí Phase 3/4 "login → sidebar hiện usage" chưa từng được quan sát trên dữ liệu thật.
3. **Nền tảng chưa thử thật** (§8.4): macOS Keychain (có thể hiện hộp thoại cấp quyền), Windows (taskkill, quote cmd/PowerShell, fallback copy khi không tạo được symlink), Remote-SSH/WSL (`extensionKind: workspace`, `revealFileInOS`). Code và unit test đã có, nhưng chưa chạy trên máy thật.
4. **Antigravity nhiều tài khoản** phụ thuộc M2. Trước khi đạt M2, agy chỉ có System default (một tài khoản), đúng quyết định §2 và §9. Đây là giới hạn đã được chấp nhận chứ không phải lỗi, nhưng cần nêu rõ khi phát hành.
5. **Trước khi phát hành:** thay `publisher` mẫu và ID extension trong test. Thêm `repository` nếu đưa lên Marketplace. Nên sửa mi1 (ngày của mốc reset tuần) vì ảnh hưởng trực tiếp tới mục tiêu "thời gian reset" của §1.

## 8. Xác minh c6102d3

> Phạm vi: `git diff e5614cd..c6102d3` (`fix(review-6-7)`).

**Kết luận cuối cùng: PASS.** Đã sửa MA1, mi1 và n1–n4. Không còn finding mở ở mức blocker, major hay minor. Phase 6 và Phase 7 qua. Cổng M1/M2 vẫn chờ người dùng, cùng các mục kiểm tra thủ công ở mục 7 (README đã bổ sung checklist).

| ID | Kết quả | Bằng chứng |
|---|---|---|
| MA1 | **Đã sửa** | `usageService.ts`: `afterLogin` thêm id vào `pendingLogin` rồi gọi `schedule()`. Id chỉ được gỡ khi job **bắt đầu** chạy (`drain`). `canCheck` cho phép kiểm tra khi có focus, kể cả khi polling đã tắt. Trong `schedule`, `due = retry?.at ?? now`, nên backoff và Retry-After vẫn được tôn trọng. Chạy lại `r4.ts`: mất focus, login xong thì vẫn 1 fetch. Quay lại focus thì **2 fetch, `ok`**, timer kế tiếp sau 10 phút. Phép thử mở rộng `r5.ts` cho ba kết quả. (1) Polling bật: 1 → 1 → 2 (ok), poll thường tiếp tục. (2) Polling tắt: 1 → 1 → 2 (ok), sau đó **không** poll thêm trong 30 phút. (3) Đang backoff 20 phút: lấy lại focus chưa fetch (vẫn `error`), hết backoff mới fetch (ok). Có 3 unit test mới (`usageService.test.ts:277-323`), gồm trường hợp có lượt đọc cũ đang chạy lúc login |
| mi1 | **Đã sửa** | `format.ts`: `localTime(at, now, language)` thêm ngày/tháng khi khác ngày địa phương (kể cả qua nửa đêm chỉ vài phút). `countdown` từ 24 giờ trở lên dùng "Xn YYg". Status bar dùng chung. Ảnh mới `dark.png`: "Reset sau 5n 03g · 12/26, 00:55", "12g 10p · 12/21, 09:50", status bar "86% · 5n 03g". Định dạng ngày theo `env.language`, ở đây là `en` của VS Code thử nghiệm |
| n1 | Đã sửa | `statusOf` giữ trạng thái usage khi đã có dữ liệu. "Đang tải" chỉ hiện ở lần đầu. Khi tải chỉ đổi chấm, thêm `aria-busy`. `role="status"` không gắn cho `loading` |
| n2 | Đã sửa | `relativeAge` dùng `Intl.RelativeTimeFormat` cho phút, giờ, ngày. Ảnh: "Cập nhật 3 ngày trước" |
| n3 | Đã sửa | Registry đổi thứ tự thành Claude → Codex → Antigravity (ảnh) |
| n4 | Đã sửa | `installed` được cập nhật khi `open()` dò CLI và khi fetch Codex/agy trả trạng thái chứng tỏ CLI chạy được (Claude bị loại vì đọc HTTP). Kết quả mới thắng lần dò `--version` đang chạy (`probing`). Integration test có bước "CLI recovery" |

Kiểm tra thêm:
- Không có hook test nào mới trong `src/`. Codex/login mô phỏng chỉ nằm trong CLI giả của `test/integration/host.mjs`. Test lấy ID extension từ manifest.
- CI mở rộng ra `macos-latest` (workflow `cli.yml`).

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Đạt: 12 file, **107 passed, 1 skipped** |
| `xvfb-run -a pnpm test:integration` | Đạt: `PASS 1.95.0 source` và `PASS 1.151.1 source` (activate, add, CLI recovery, openTerminal, reuse, Shift, env, remove, simulated login, quota) |
| An toàn | mtime và size của 24 tệp credential không đổi so với lúc bắt đầu review. Không còn tiến trình `agy`, `app-server`, `.vscode-test` hay Xvfb. Không còn `/tmp/agent-host-*`. Không chạy agy thật, không đụng VS Code thật |
