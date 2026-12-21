# Review C5 · Giao diện chat (`chat-c5`, `6e57c5a`) · 2026-12-21

Người review: Claude Opus 5.5. Phạm vi: `git diff 2503f75..6e57c5a` tại `tui-wt/c5`, nhật ký `docs/chat-log/ui.md`, ảnh `docs/reviews/chat-c5/{dark,light,contrast}.png`. Đối chiếu PLAN.md §8, PLAN-chat §6/§7/§8 (C5), `docs/chat-contracts.md`, review C1 (R3) và `main` (`ca4144f`). Đã dựng thử cây gộp main + C2 + C3 + C4 + C5 để tìm xung đột ngữ nghĩa.

## Kết luận

**PASS có điều kiện.** Không có blocker. Nhánh chỉ sửa file thuộc quyền C5 và không thêm dependency. Bốn nhánh gộp vào `main` không xung đột văn bản. Trên nhánh C5, typecheck, lint, unit, build và integration (1.95.0 và stable 1.151.1) đều xanh. Lần chạy integration này không dùng hook bỏ `checkBundles`. Gần như toàn bộ §6 đã có. Markdown an toàn (`html:false`, link và ảnh đều đi qua `target()` rồi kiểm lại trên host, highlight chỉ dựng lại span có class). Permission inline có focus, phím 1–4 và xếp hàng. Ảnh 3 theme đạt yêu cầu C5. Mỗi lần `interact` đều assert 0 lỗi CSP và 0 lỗi webview.

Còn **2 major về gộp**. Trên cây gộp tạm, integration hỏng ở `chat-agy.mjs` (nhãn nút đóng tab, đã nêu ở M1 review C4), sửa xong thì hỏng tiếp ở `chat-codex-2.mjs` (Enter trên lệnh `/` gõ đủ chỉ hoàn thành chứ không gửi). Sau khi vá tạm cả hai trong bản sao ở /tmp, suite gộp đạt trên 1.95.0 và stable. Ngoài ra **R3 mới đóng một nửa**: vẫn không áp `search.exclude`.

Số finding: blocker 0 · major 2 · minor 2 · nit 3.

## Findings

| # | Mức | Vị trí | Bằng chứng | Đề xuất | Ai sửa |
|---|---|---|---|---|---|
| M1 | **major** (gộp) | `webview/chat/header.tsx:28` ↔ C4 `test/integration/chat-agy.mjs:8` | C5 đổi `aria-label` nút đóng tab thành `t.close + ' · ' + label`. Bộ chọn `button[aria-label="Đóng phiên"]` của C4 cần khớp tuyệt đối nên không còn phần tử nào khớp. Chạy cây gộp `VSCODE_VERSION=1.95.0 xvfb-run -a pnpm test:integration` thì gặp `Error: chat-agy.mjs Chưa mở tab agy`. Trùng M1 của [review C4](chat-c4.md). | Giữ nhãn mới, vì các nút cùng tên "Đóng phiên" khó phân biệt với trình đọc màn hình. Khi gộp, đổi bộ chọn của C4 thành `button[aria-label^="Đóng phiên ·"]`. Đã thử bản này trên cây gộp tạm và đạt. | Người gộp sửa (file của C4) |
| M2 | **major** (gộp + UX) | `webview/chat/composer.tsx:177-180` ↔ C3 `test/integration/chat-codex-2.mjs` (`submit('/status')`) | Khi mở picker `/`, Enter luôn gọi `choose()`, kể cả khi văn bản đã đúng tên lệnh. Gõ `/status` rồi Enter chỉ ra `/status ` mà không gửi, phải nhấn Enter lần nữa. codex-acp có quảng bá `status` (`codex-acp/dist/index.js:51362`). Cây gộp (sau khi vá M1) hỏng với `Error: chat-codex-2.mjs Không nhận /status`. Với Claude, `/help`, `/compact` gõ tay cũng bị vậy. | Không chặn Enter khi mục đang chọn trùng toàn bộ văn bản: thêm `&& !(e.key === 'Enter' && !files && results[active].name === text)` vào điều kiện ở dòng 177. Tab vẫn dùng để hoàn thành. Đã thử đúng bản vá này: cây gộp đạt cả 1.95.0 lẫn stable, `chat-ui-timeline` (Tab → `/help `) vẫn đạt. | Sửa trên nhánh (trước khi rebase) |
| m1 | minor | `src/chat/ui/index.ts:82` | R3 mới sửa một nửa. Glob đã chứa query nên không còn bị giới hạn 1000 tệp đầu (đúng), nhưng tham số exclude vẫn là `undefined`. Theo `@types/vscode` (`findFiles`): *"When undefined, default file-excludes (e.g. the files.exclude-setting but **not** search.exclude) will apply"*. Giới hạn chỉ còn 100 kết quả theo thứ tự tùy ý. Trong repo có `node_modules`, truy vấn phổ biến như `@index` hay `@util` có thể toàn kết quả trong `node_modules` và mất tệp nguồn. Nhật ký nhánh không nhắc R3. | Dựng exclude từ các khóa có giá trị `true` trong `files.exclude` và `search.exclude` (`workspace.getConfiguration(section, Uri.file(cwd))`). Gộp thành `{a,b,…}`, bỏ những khóa tự chứa `{` vì glob VS Code không hỗ trợ ngoặc lồng, và luôn có `**/node_modules/**`. Thêm test integration: tạo `node_modules/x/sample-dep.txt` trong work và assert `@sam` không trả tệp đó. | Sửa trên nhánh |
| m2 | minor | `webview/chat/timeline.tsx:94,108,130-135` | Khi người dùng cuộn lên dù chỉ hơn 24 px, `anchor = items.length` giữ cố định `end`. Item mới **không được vẽ** (`items.slice(start, end)`). Cuộn tay về cuối cũng không bỏ neo, vì `end === items.length` đã sai từ khi có item mới. Người dùng thấy nút "Mới hơn · N" thay vì tin mới, và tự cuộn tắt cho tới khi bấm nút. Lỗi xảy ra cả với hội thoại dưới 300 mục, khi việc ổn định trang không cần thiết. Thêm vào đó, `else setUnread(true)` chạy với mọi thay đổi `items`, kể cả khi chỉ một item đang hiển thị stream thêm, nên "↓ Tin mới" hiện dù không có gì mới. | Trong `onScroll`, nếu đang ở cuối và phần đuôi còn nằm trong trang hiện tại (`items.length - start <= page`) thì `setAnchor(undefined); setUnread(false)`. Chỉ `setUnread(true)` khi `items.length > end`. | Sửa trên nhánh |
| n1 | nit | `src/chat/ui/files.ts:38` | Với query không có `/`, glob `**/*q*` chỉ khớp **tên tệp**. Bộ lọc phía host và comment ("Literal substring search, including path fragments") lại so trên cả đường dẫn. Vì vậy `@chat` không ra `src/chat/panel.ts`, trong khi C1 tìm được. | Với query một đoạn, thêm nhánh `**/*q*/**` (thư mục chứa chuỗi) vào include, hoặc ghi rõ hành vi chỉ tìm theo tên tệp. | Sửa trên nhánh |
| n2 | nit | `src/chat/panel.ts:150` (file chung) ↔ `webview/chat/state.ts` (`pending`) | Từ C5, ô nhập ở trạng thái `readOnly` cho tới khi nhận `submitted`. Nhưng panel `return` trước `ui.submit` khi `!folders().includes(session.cwd)`. Message không hợp lệ hoặc workspace không tin cậy cũng bị bỏ im lặng ở dòng 135. Khi đó nháp khóa vĩnh viễn. `submit` đã tự kiểm `folders()` và trả `accepted:false`. Hiếm (thư mục workspace bị gỡ khi tab còn mở). | Người gộp chuyển `prompt/enqueue` lên trước kiểm `folders()` ở `panel.ts:150` để `submit` luôn trả lời. | Người gộp sửa |
| n3 | nit | `dist/webview/chat.js` 262,5 KB | Phân tích metafile (minify, theo package): `entities` 77 KB (bảng entity của markdown-it), `highlight.js` 76 KB (core + 12 ngôn ngữ), `markdown-it` 51 KB, mã C5 23 KB, preact 20 KB, linkify-it/mdurl/uc.micro/punycode khoảng 22 KB. So với `dist/agents` (3,7 MB) và hạn VSIX 5 MB thì không đáng kể. Webview chỉ nạp một lần cho mỗi panel. Không phải blocker. | Giữ nguyên. Nếu C6 cần bớt dung lượng, có thể bỏ `diff`/`xml` khỏi bộ ngôn ngữ, hoặc tách highlight ra chunk riêng (cần sửa CSP/esbuild, việc của người gộp). Kiểm giấy phép `entities` (BSD-2), `linkify-it`, `mdurl`, `uc.micro`, `punycode.js` (MIT) trong ThirdPartyNotices ở C6. | Người gộp (C6) |

## Đối chiếu §6 PLAN-chat

| Mục | Trạng thái | Ghi chú |
|---|---|---|
| 6.1 Tab | Đạt | Icon provider, `Provider · tài khoản`, chấm trạng thái có `aria-label`, ×, +. Có phím ←/→/Home/End/Delete. |
| 6.2 Header | Đạt | Tài khoản (bấm để mở phiên mới cùng cwd), gói, thanh usage và đếm ngược theo format v1 (cập nhật 30 s), mode, model (chỉ giá trị được quảng bá), ⧉ Mở trong terminal (disabled theo `canResume`, agy có tooltip riêng), ⟲ lịch sử dạng `<dialog>`. `key` cửa sổ là chỉ số theo `ca4144f`, C5 chỉ dùng làm key Preact. |
| 6.3 Tin nhắn | Đạt, xem m2 | Markdown dựng từ token, không dùng `innerHTML`. Ảnh chỉ còn alt. `command:`, `javascript:`, `data:` và `vscode:` bị loại, có test. Code block có highlight (≤ 50.000 ký tự), Sao chép (qua host) và Chèn (editor trong cwd, có test undo). Thinking thu gọn. Tool card một dòng có icon theo `toolKind`, mở ra xem vị trí và output. Diff có +/−, **Mở diff** dùng `vscode.diff` gốc ở cột một và dọn tài liệu ảo khi lỗi. Đường dẫn mở `file:dòng` qua host. Plan dạng checklist, có card subagent. |
| 6.4 Permission | Đạt | Thẻ đầu tiên tự focus, phím 1–4, các thẻ sau "Chờ quyết định trước". Rút quyền đúng ID (`ui-queue`). Có cảnh báo từ chối của Codex và cảnh báo "Luôn cho phép" (host xác nhận modal). |
| 6.5 Ô nhập | Đạt, xem M2/m1/n1 | Textarea tự giãn tối đa 40vh. Enter/Ctrl+Enter cấu hình được. `@` có debounce, cache 5 s và giới hạn 100. `/` lấy từ `commands`. Dán ảnh PNG/JPEG/WebP tổng ≤ 5 MiB theo capability. Chip editor và vùng chọn tắt được. Có mode, Gửi ↔ Dừng, "Gửi sau" (một lượt chờ, không steering), context % chỉ khi `size > 0`. Nháp chỉ bị xóa khi host xác nhận đã nhận (`submitted`). Thiết kế tốt, xem n2. |
| 6.7 Theme/a11y | Đạt | CSS chỉ dùng `--vscode-*`, không có mã màu cứng, dùng codicons. `aria-live` chỉ nhận tin trợ lý đã hoàn chỉnh của tab đang mở, có unit test. Có `:focus-visible`. Ảnh High Contrast có viền đầy đủ. |
| Ảo hoá | Lệch có ghi | Phân trang 300 mục thay cho ảo hoá liên tục (đã ghi trong nhật ký). Chấp nhận được, xem m2. |
| Alt+K | Đạt | Nối vào nháp, không tự gửi, giữ khi đang `pending`, có test (C1 `chat-ui-selection` + unit). |

Ảnh: cả ba theme cùng có phiên dài (315 mục), plan, thinking, tool, diff +2/−1, permission 1–4, context 38%, usage tổng hợp. Chữ đọc được, highlight không bị chìm ở High Contrast. Ảnh không có card subagent và hộp lịch sử. Hai phần này có trong integration.

## Quyền sửa

Tất cả 26 file đều thuộc C5: `webview/chat.tsx`, `webview/chat.css`, `webview/chat/**`, `src/chat/ui/{diff,files,index,protocol}.ts`, `src/chat/strings.ts`, `test/unit/chatUi.test.ts`, `test/fakes/scenarios/ui/conversation.mjs`, `test/integration/chat-ui-*.{cjs,mjs}`, `test/integration/{chatInteract,screenshots}.mjs`, `docs/reviews/chat-c5/*.png` và `docs/chat-log/ui.md`. Nhánh không sửa package/lockfile/esbuild, `src/chat/protocol.ts`, panel, patch, session hay runner. `strings.ts` chỉ import (đọc) `sidebarStrings` của v1. Message mới `copy`/`submitted` khai báo trong `src/chat/ui/protocol.ts` và xử lý trong `receive`/`submit` đúng hợp đồng. Validator từ chối khóa thừa và chuỗi rỗng, có unit test.

## Gộp

- **Văn bản:** dùng `git merge-tree` main → C2 → C3 → C4 → C5 (commit tạm không gắn ref), không có xung đột. Không nhánh nào sửa chung file với C5. `ca4144f` không chạm `src/chat/ui/**`. `canSuggest` dùng `display(path)` với path tương đối nên `displayText`/`display` mới không đổi kết quả. Header nhận `key` theo chỉ số như trước.
- **Ngữ nghĩa:** cây gộp có typecheck, lint và unit xanh (183 test đạt, 1 bỏ qua). Integration hỏng theo thứ tự M1 rồi M2. Sau khi vá tạm cả hai trong bản sao `/tmp`, integration đạt trên 1.95.0 và 1.151.1.
- Một số test C2–C4 vẫn đạt nhưng đã yếu đi sau C5, người gộp nên siết lại khi gộp:
  - `chat-agy.mjs:20` khẳng định trang không chứa "Mở trong terminal". Test chỉ đạt vì `.resume span` bị ẩn khi panel hẹp hơn 600 px (ảnh 808 px vẫn có chữ). Nên kiểm `.resume:disabled`.
  - `footer button:enabled` (chat-agy) luôn đúng vì nút `@` luôn bật. Nên dùng `footer .send:enabled`.
  - C4 gửi `subagent.state` đã dịch, trong khi C5 mong mã máy (n2 review C4). Hiện vẫn hiển thị vì C5 in nguyên văn mã lạ.
- Thứ tự: C5 rebase sau cùng, sửa M2 và m1/m2 trên nhánh. Người gộp sửa bộ chọn của C4 (M1), `panel.ts:150` (n2) và chép nhật ký `docs/chat-log/ui.md` vào PLAN-chat §11.

## Kết quả lệnh

| Lệnh | Nơi | Kết quả |
|---|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | `tui-wt/c5` | Đạt. Vitest: 19 file, 149 đạt, 1 bỏ qua. `dist/webview/chat.js` 262,5 KB, `chat.css` 35,6 KB |
| `xvfb-run -a pnpm test:integration` (1.95.0 + stable), **không** hook bỏ `checkBundles` | `tui-wt/c5` | `PASS 1.95.0 source …`, `PASS 1.151.1 source …` |
| `git merge-tree --write-tree` main+C2+C3+C4+C5 | repo chính (commit tạm, không ref) | Không xung đột văn bản |
| `pnpm typecheck && pnpm lint && pnpm test` | cây gộp `/tmp` | Đạt. 23 file, 183 đạt, 1 bỏ qua |
| `VSCODE_VERSION=1.95.0 xvfb-run -a pnpm test:integration` | cây gộp nguyên trạng | **Hỏng**: `chat-agy.mjs Chưa mở tab agy` (M1) |
| như trên, vá tạm bộ chọn C4 | cây gộp | **Hỏng**: `chat-codex-2.mjs Không nhận /status` (M2) |
| như trên, vá tạm thêm composer:177 | cây gộp, 1.95.0 và stable | `PASS 1.95.0`, `PASS 1.151.1` |
| esbuild metafile `webview/chat.tsx` | cây gộp | Bảng phân bổ ở n3 |

Chỉ dùng agent giả stdio, CLI giả trong HOME tạm và Xvfb với `--ozone-platform=x11`. Không chạy CLI thật, không gửi prompt thật, không đụng credential. `checkProcesses` của runner đã chạy sau mỗi lần và không còn tiến trình thử nghiệm. Không sửa file hay commit trong worktree. Có một tác dụng phụ: khi chạy `pnpm` trong cây gộp (dùng symlink `node_modules` của c5), pnpm kiểm deps và ghi lại `node_modules/.modules.yaml` của c5. Lockfile giống hệt, `git status` của c5 vẫn sạch. Bản sao `/tmp` đã được xóa.
