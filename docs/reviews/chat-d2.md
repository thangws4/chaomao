# Review D2 · Giao diện Reader cho Agent Chat (`bc18780..af0492b`) · 2026-12-21

Người review: Claude Opus 5.5. Phạm vi: `git diff bc18780..af0492b` trên `main` (`af0492b feat(chat-d2): Tern-style chat UI`), đối chiếu [đặc tả Tern](../design-tern.md), [PLAN-chat-ui](../PLAN-chat-ui.md) §3–4, [hợp đồng](../chat-contracts.md), 25 ảnh Tern thật trong [`tern-ref/`](tern-ref/README.md) và 42 ảnh D2 trong [`chat-d2/`](chat-d2/README.md). Lệnh chạy trên HEAD `68443cd`, chỉ khác `af0492b` ở `docs/reviews/chat-d1.md`. Mọi lần chạy đều dùng CLI và agent giả, `.vscode-test`, HOME tạm. Không chạy CLI thật. Probe hiệu năng và popup chạy trong Chrome headless với bundle webview dựng từ `git archive` vào `/tmp/rvbench` (đã xóa). Ảnh xác minh nằm trong [`chat-d2/review/`](chat-d2/review/).

## Kết luận

**PASS có điều kiện.** So với 0.3.0, D2 đẹp và gọn hơn rõ rệt. Có thẻ user lệch phải, gộp công việc thành một dòng, chân lượt, cây tệp, diff nội tuyến, dock chứa thẻ quyền và mode/model. Chức năng cũ không hồi quy: quyền 1–4, focus và xếp hàng, @ và /, Sửa tin, Dừng, khôi phục sau reload đều có test và xanh trên 1.106.0 và stable 1.151.1. Giao thức `preview` được validate chặt ở cả host lẫn webview, render bằng text node, CSP giữ nguyên.

Cần sửa 4 major trước khi phát hành:

- **M1:** mỗi chunk stream và mỗi giây đều dựng lại toàn bộ trang tin, chậm khoảng 4,5 lần so với trước D2.
- **M2:** cây tệp và bảng hạn mức tự đóng ngay khi có chunk mới. Vì vậy không dùng được trong lúc agent đang chạy.
- **M3:** trợ lý phụ hiện ba lần trên cùng một màn hình.
- **M4:** nền diff quá đậm so với Tern.

Các minor chủ yếu về thẩm mỹ ở 320 px và một lỗ hổng mẫu lọc bí mật trong preview.

Số finding: **blocker 0 · major 4 · minor 8 · nit 7.**

## Kết quả lệnh

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | ✅ exit 0 |
| `pnpm lint` | ✅ exit 0 |
| `pnpm test` | ✅ 24 file, 206 passed, 1 skipped |
| `pnpm build` | ✅ exit 0 |
| `xvfb-run -a pnpm test:integration` | ✅ `PASS 1.106.0` (activate … chat tabs · permission · cancel · reload · cleanup … quota), `PASS 1.106.0 · Restricted Mode`, `PASS 1.151.1` (stable, cùng danh sách), `PASS 1.151.1 · Restricted Mode`. Exit 0, 115 giây |
| Probe hiệu năng (Chrome headless, 300 item, 200 patch) | Trước D2: 1,2 ms/patch stream, 0,5 ms/patch rỗng. D2: **5,2 ms** và **4,7 ms**. D2 sau khi thêm `memo` theo đề xuất M1: 1,0 ms và 0,5 ms |
| Probe popup (Chrome headless) | Mở cây tệp → `hidden=false`. Một chunk stream → `scroll:MAIN` → `hidden=true` (M2) |
| Probe lọc preview `.env` | 8/10 dòng bí mật lọt qua (m6) |

## Finding

### M1 · major · Mỗi chunk stream và mỗi giây dựng lại toàn bộ 300 mục đang hiển thị

- **Vị trí:** `webview/chat/timeline.tsx:46-79` (`Message` không còn `memo`), `webview/chat/timeline.tsx:145-150`, `webview/chat.tsx:19-24` (`setInterval(draw, 1000)` vẽ lại cả App).
- **Vấn đề:** Bản trước D2 bọc `Message` bằng `memo`, với prop là `item` và `tab` (chuỗi). D2 bỏ `memo`, truyền `current` (object `Tab` mới sau mỗi message host), `session` và các `Row` mới do `rows()` tạo lại. Vì vậy mỗi patch 33 ms và mỗi tick 1 giây khi đang chạy đều diff lại mọi `User`, `Work`, `StepRow`, `Reply` và `Text`/`fileLinks` của trang, đồng thời ghép lại `reply.text` cho mọi lượt. Đồng hồ chạy cả khi view bị ẩn: host ngừng gửi patch lúc `!view.visible` (`src/chat/view.ts:263`), nên `status` trong webview giữ nguyên `running` và vòng lặp 1 Hz không dừng cho tới khi view hiện lại.
- **Bằng chứng:** Bundle `webview/chat.tsx` dựng từ `bc18780` và `af0492b`, nạp với CSS thật trong Chrome headless 480×1000. Snapshot có 300 item, gồm 60 lượt user, thinking, read, edit có preview và trả lời Markdown 20 dòng mã. Sau đó gửi 200 patch nối chữ vào item cuối, rồi 200 patch rỗng, tương đương một tick. Chạy ba lần với kết quả ổn định:

  | Bản | ms/patch stream | ms/patch rỗng (≈ tick) |
  |---|---|---|
  | `bc18780` | 1,18–1,38 | 0,48–0,57 |
  | `af0492b` | 5,04–5,45 | 4,69–4,74 |
  | `af0492b` + `memo` dưới đây | 1,03 | 0,50–0,55 |

  Với 30 patch/s, riêng phần render đã dùng khoảng 16% một nhân trên máy review, so với khoảng 4% trước D2. Máy laptop yếu hơn sẽ tốn nhiều hơn. Thử với 3.000 item cho kết quả tương tự vì có giới hạn trang 300.
- **Cách sửa:**
  1. Bọc mỗi hàng bằng `memo` và so sánh theo dữ liệu thay vì object `current`:
     ```tsx
     const Entry = memo((p: Props & { row: Row; start: number; end: number; tick?: number; revision: number }) =>
       <><Message {...p}/>{p.row.reply && <Reply {...p} reply={p.row.reply}/>}</>,
       (a, b) => a.row.item === b.row.item && a.row.running === b.row.running && a.row.active === b.row.active &&
         a.row.reply?.text === b.row.reply?.text && (a.row.steps?.length ?? -1) === (b.row.steps?.length ?? -1) &&
         (a.row.steps ?? []).every((s, i) => s === b.row.steps![i]) && a.start === b.start && a.end === b.end &&
         a.current.id === b.current.id && a.current.status === b.current.status && a.tick === b.tick && a.revision === b.revision)
     ```
  2. `folds` và `target` đang là Map hoặc trường mutable. Thêm `session.revision++` trong `disclosure().onClick` và các thao tác “Đến nhiệm vụ”/chọn tệp, rồi truyền `revision` để hàng vừa mở hoặc đóng được vẽ lại.
  3. Bỏ `setInterval(draw)` ở `App`. Chỉ truyền `tick` cho hàng có `row.running`. Đặt đồng hồ trong hook `useNow(active)` dùng ở `Tray` và hàng live. Như vậy mỗi giây chỉ vẽ lại vài phần tử.
  4. Thêm unit hoặc probe: sau một patch chỉ đổi item cuối, các `article` trước đó giữ nguyên node và không bị render lại. Có thể đếm số lần render bằng `options.diffed` của Preact.

### M2 · major · Cây tệp và bảng hạn mức tự đóng ở mỗi chunk khi đang theo đáy

- **Vị trí:** `webview/chat/popup.tsx:21-23`, `webview/chat/popup.tsx:30` (`document.addEventListener('scroll', outside, true)`).
- **Vấn đề:** Popup đóng khi bất kỳ phần tử nào ngoài popup cuộn. Khi người dùng đang ở đáy, `Timeline` tự đặt `scrollTop = scrollHeight` sau mỗi patch làm tăng chiều cao (`timeline.tsx:107`, `timeline.tsx:126`). `main` phát sự kiện `scroll`, nên popup đóng ngay. Lỗi này ảnh hưởng tới cả cây tệp `+N −M` của nhóm đang làm và bảng hạn mức trên header, dù header không hề di chuyển. Đây chính là lúc người dùng cần xem cây tệp nhất. Integration chỉ mở cây khi lượt đã xong nên không bắt được.
- **Bằng chứng:** Probe headless với 80 tin cũ, nhóm `edit` (có diff) cộng `execute` `in_progress`, trạng thái `running`. Bấm `.work .popup > button` sau 500 ms thì `openBeforeChunk: true`. Gửi một patch nối chữ vào câu trả lời đang stream. Log ghi `chunk@903`, `scroll:MAIN@903`, sau đó `openAfterChunk: false`.
- **Cách sửa:** Khi cuộn, chỉ đặt lại vị trí popup. Chỉ đóng khi nút kích hoạt đã ra khỏi khung nhìn:
  ```ts
  const scroll = (e: Event) => {
    if (root.current?.contains(e.target as Node)) return
    const r = button.getBoundingClientRect()
    if (r.bottom < 0 || r.top > innerHeight) set('closed')
    else position()
  }
  document.addEventListener('scroll', scroll, true)   // thay cho outside
  ```
  Thêm vào `chat-ui-views.mjs`/`chat-ui-timeline.mjs`: mở cây khi tab `running`, phát thêm một patch, rồi kiểm tra `.flyout:not([hidden])`.

### M3 · major · Trợ lý phụ hiện ba lần cùng lúc (luồng + thẻ dock + nút dock)

- **Vị trí:** `webview/chat/tray.tsx:35-37`, `webview/chat/timeline.tsx:77`. Ảnh: `dark-480-work.png`, `dark-320-work.png`, `light-480-work.png`, `contrast-480-work.png`. Ảnh cắt: [`review/subagent-duplicate.png`](chat-d2/review/subagent-duplicate.png).
- **Vấn đề:** Khi trợ lý phụ đang chạy, khối “Trợ lý phụ · Review / Kiểm tra các mốc 0, 30 và 60 giây. / Đang chạy” hiện đầy đủ trong luồng. Cùng khối đó lặp lại trên dock (`<Agent item={active}/>`), cạnh nút “● Trợ lý phụ (1)”. Ở 320 px, phần dock (hoạt động, thẻ, nút, ô nhập ba hàng, cảnh báo hai dòng) chiếm khoảng 300/1028 px. Tern chỉ để một dòng step “Task Review” trong luồng ([work-open](tern-ref/work-open.png)) và đặt thẻ ở khay ([subagent](tern-ref/subagent.png)).
- **Cách sửa (theo Tern):** Trong luồng, hiển thị trợ lý phụ thành một hàng step và giữ thẻ đầy đủ trên dock:
  ```tsx
  case 'subagent': return <div class="step"><Icon name="organization"/>{t.subagent}
    <bdi class="target">{item.name}</bdi><small class={item.state}>{label(item.state)}</small></div>
  ```
  Ghép số lượng vào thẻ dock, ví dụ đặt `(1)` cạnh tiêu đề thẻ. Chỉ hiện nút “Trợ lý phụ (n)” khi không có thẻ đang hoạt động, tức khi đã thu gọn hoặc `compact`.

### M4 · major · Nền dòng diff quá đậm, lệch hẳn tông Tern

- **Vị trí:** `webview/chat.css:133-134`. Ảnh: `dark-480-work.png`, `dark-320-work.png`, `dark-320-permission.png`, `light-480-work.png`. So sánh: [`review/diff-colors.png`](chat-d2/review/diff-colors.png).
- **Bằng chứng:** Màu đo trên ảnh: Dark Modern có dòng xóa **#4B1818** và dòng thêm **#373D29**. Light Modern có dòng xóa **#FFCCCC** và dòng thêm #EBF1DD. Tern ([diff-inline](tern-ref/diff-inline.png)) dùng xóa #EAE2E2 và thêm #E1E6E1 trên nền #F3F3F3. Nguyên nhân là D2 dùng nguyên `diffEditor.*LineBackground` (alpha 0,2), vốn dành cho editor toàn màn hình. Trong khối 3–10 dòng giữa văn bản chat, màu này thành mảng đỏ/ô liu chói.
- **Cách sửa:**
  ```css
  .line.add { background: color-mix(in srgb, var(--vscode-diffEditor-insertedLineBackground, var(--vscode-diffEditor-insertedTextBackground)) 45%, transparent) }
  .line.remove { background: color-mix(in srgb, var(--vscode-diffEditor-removedLineBackground, var(--vscode-diffEditor-removedTextBackground)) 45%, transparent) }
  .line.add > span:nth-child(2) { color: var(--vscode-gitDecoration-addedResourceForeground) }
  .line.remove > span:nth-child(2) { color: var(--vscode-gitDecoration-deletedResourceForeground) }
  ```
  Kết quả tính được: Dark xóa ≈ #331C1C, thêm ≈ #2A2D24. Light xóa ≈ #FFE8E8. Các màu này gần Tern và vẫn theo theme. High Contrast giữ nguyên vì không có nền và đã có dấu +/−.

### m1 · minor · Tab phiên lặp tên nhà cung cấp, bị cắt còn “Antigravity · D…”, tab trái bị cắt ngang

- **Vị trí:** `webview/chat/header.tsx:31` (`<b>{label}</b>`, với label do host ghép `providerNames + ' · ' + account` ở `src/chat/view.ts:270`) và `webview/chat.css:45` (`flex: none; max-width: 180px`). Ảnh: mọi ảnh 320 và 480, xem [`review/narrow-320.png`](chat-d2/review/narrow-320.png).
- **Vấn đề:** Logo 16 px đã cho biết nhà cung cấp, nhưng chữ “Antigravity · ” vẫn chiếm gần hết 180 px. Vì vậy hai tab cùng nhà cung cấp chỉ khác nhau ở “Sy…” và “D…”. Tab không co lại, nên ở 480 px với 3 tab, tab đầu bị cắt ngang thành “vity · Sy…” ở mép trái.
- **Cách sửa:** Hiển thị `<b>{header.account}</b>` và giữ `label` đầy đủ trong `title`/`aria-label` của nút. CSS dùng `nav span { flex: 0 1 180px; min-width: 72px }` để 3 tab vừa 480 px (khoảng 148 px mỗi tab) trước khi phải cuộn.

### m2 · minor · Nhịp dọc giữa các hàng step quá thưa (≈40 px so với 26 px của Tern)

- **Vị trí:** `webview/chat.css:89` (`article + article { margin-top: 12px }`). Ảnh: `light-480-reader.png` (“Kế hoạch · 3/3” → “Đã làm trong…” → “Trợ lý phụ”). So sánh: [`review/rhythm-480.png`](chat-d2/review/rhythm-480.png).
- **Vấn đề:** Plan, nhóm công việc, thought và trợ lý phụ đều là hàng cao 26–28 px, nhưng giữa chúng có thêm 12 px. Cụm này vì vậy trông rời rạc, không thành một danh sách như “Worked for… / Todo / Read / Grep” của Tern.
- **Cách sửa:**
  ```css
  article:is(.plan,.group,.thinking,.tool,.subagent,.permission) + article:is(.plan,.group,.thinking,.tool,.subagent,.permission) { margin-top: 2px }
  ```

### m3 · minor · Hàng điều khiển ô nhập ≤430 px có lỗ hổng giữa “/” và thư mục, ô “Kế hoạch” kéo giãn

- **Vị trí:** `webview/chat.css:220-227`. Ảnh: `dark-320-welcome.png`, `light-320-composer.png`, `dark-320-work.png`, xem [`review/narrow-320.png`](chat-d2/review/narrow-320.png).
- **Vấn đề:** `.model { grid-column: 1 / 3; width: 26vw }` buộc cột 2 nở theo chiều rộng model (khoảng 55 px). Vì vậy nút “/” lơ lửng, còn biểu tượng thư mục cách khoảng 50 px. `select.mode` nằm trong cột `1fr` và mặc định `justify-self: stretch`, nên chữ “Kế hoạch” ở trái còn mũi tên ở tận bên phải. Số “38%” đứng một mình, không có nhãn nhìn thấy được.
- **Cách sửa:** Gói `Model` và `Mode` trong `<div class="choices">` (`composer.tsx:215-216`), rồi dùng:
  ```css
  .choices { display: flex; gap: 4px; min-width: 0 }
  @media (max-width: 430px) {
    .composer .toolbar { grid-template-columns: auto auto auto minmax(0,1fr) auto }
    .choices { grid-row: 2; grid-column: 1 / 5 }
    .choices > * { flex: 0 1 auto; max-width: 50% }
    .actions { grid-row: 1 / 3; grid-column: 5; align-self: end }
  }
  ```
  Ở ≥430 px, hiện chữ “Ngữ cảnh” trước % (bỏ `class="sr"`) hoặc dùng vạch 2 px như đặc tả §5.

### m4 · minor · High Contrast đóng khung mọi hàng step, nút tổng và nút icon

- **Vị trí:** `webview/chat.css:17` (`button { border: 1px solid var(--vscode-contrastBorder, …) }` áp lên cả `.step`, `.work .summary`, `.popup > button`, `.userActions button`, `.reply button`). Ảnh: `contrast-480-work.png`, `contrast-480-reader.png`, `contrast-320-permission.png`.
- **Vấn đề:** Vẫn đọc được, nhưng “Đang làm… · 5 bước” và “+2 −1” thành hai hộp rời. Mỗi hàng Đọc/Tìm/Sửa/Chạy là một hộp, plan là hộp rộng 100%, còn nhóm là hộp vừa nội dung. Bố cục rối và không giống danh sách của VS Code HC, nơi chỉ viền nét đứt khi hover hoặc focus.
- **Cách sửa:**
  ```css
  body:is(.vscode-high-contrast,.vscode-high-contrast-light) :is(.step,.work button,.popup > button,.userActions button,.reply button,nav button) { border-color: transparent }
  body:is(.vscode-high-contrast,.vscode-high-contrast-light) :is(.step,.work button,.popup > button,.userActions button,.reply button,nav button):hover { border: 1px dashed var(--vscode-contrastActiveBorder) }
  ```
  Focus đã có outline 2px `--focus`, nên vẫn đạt yêu cầu ≥3:1 của §2.

### m5 · minor · Light Modern: mã nội dòng không có nền, khối mã gần như trùng nền

- **Vị trí:** `webview/chat.css:8` (`--surface: var(--vscode-textCodeBlock-background, …)`), `webview/chat.css:164`. Ảnh: `light-480-reader.png` và `light-320-composer.png` (“Math.floor”).
- **Bằng chứng:** Màu đo được dưới `Math.floor` là #F8F8F8, trùng nền sidebar #F8F8F8. Ở Dark, nền này là #2B2B2B trên #181818. Tern dùng chip xám rõ ([reader-480](tern-ref/reader-480.png)).
- **Cách sửa:** `:not(pre) > code { background: var(--soft) }` và `.code { background: color-mix(in srgb, var(--vscode-foreground) 5%, var(--surface)) }`.

### m6 · minor · Bộ lọc preview bỏ sót các dạng bí mật phổ biến trong `.env`

- **Vị trí:** `src/chat/preview.ts:4-6`, `src/chat/preview.ts:14`.
- **Bằng chứng:** Gọi `preview(diffLines('', env), '', env)` với 10 dòng `.env` mẫu. Chỉ `password = …` và `Authorization: Bearer …` bị che. Các dòng sau được gửi nguyên văn sang webview:
  - `AWS_SECRET_ACCESS_KEY=wJalr…`: regex yêu cầu `secret` đứng ngay trước `=`.
  - `AWS_ACCESS_KEY_ID=AKIA…`
  - `sk_live_…` của Stripe.
  - `postgres://admin:S3cr3tPass@…`
  - `xoxb-…`, `glpat-…`, `github_pat_…`
  - `PRIVATE_KEY_B64=…`

  Hợp đồng đã ghi “không thể nhận diện mọi bí mật”. Tuy vậy, sửa `.env` là thao tác agent thường làm, và preview hiện ngay khi mở bước Sửa, không cần bấm “Mở diff”.
- **Cách sửa:**
  ```ts
  .replace(/(?:\bbearer\s+|\w*(?:token|passw(?:or)?d|pwd|secret|api[_-]?key|private[_-]?key|access[_-]?key|credential)\w*["']?\s*[:=]\s*)[^\r\n]+/gi, …)
  .replace(/\b(?:sk_(?:live|test)_|rk_live_|xox[abprs]-|glpat-|github_pat_|AKIA[0-9A-Z]{12})[\w-]*/g, '[redacted]')
  .replace(/(\/\/[^\s/:@]+:)[^\s/@]+@/g, '$1[redacted]@')
  ```
  Không tạo preview cho các tên tệp `.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`, `credentials*`, chỉ giữ số +/− và nút Mở diff. Thêm các mẫu trên vào test `chỉ gửi diff trong cwd…`.

### m7 · minor · Một dòng dài làm preview rỗng

- **Vị trí:** `src/chat/preview.ts:33-38`. Test `test/unit/chat.test.ts` chốt `expect(large).toEqual({ lines: [], truncated: true })`.
- **Vấn đề:** Nếu một dòng vượt ngân sách 4096 byte JSON, ví dụ tệp minified, đoạn Markdown dài hoặc lockfile, thì dòng đó bị bỏ và hàm dừng ngay. Thẻ diff khi đó chỉ còn “… Còn thay đổi”. Ngân sách dùng chung cho 10 dòng, nên Markdown thường có đoạn 500–1000 ký tự mỗi dòng sẽ chỉ còn 3–4 dòng.
- **Cách sửa:** Cắt từng dòng trước khi đưa vào, ví dụ `text.length > 240 ? text.slice(0, 240) + '…' : text`, rồi đặt `truncated = true`. Sửa kỳ vọng test thành một dòng đã cắt.

### m8 · minor · Dòng cảnh báo dưới dock chiếm hai dòng ở cả 320 và 480 px

- **Vị trí:** `webview/chat/composer.tsx:231`, `webview/chat.css:212`. Ảnh: mọi ảnh.
- **Vấn đề:** Đặc tả §5 yêu cầu giữ cảnh báo. Nhưng hai dòng 0,87rem cố định dưới dock làm khung trông nặng, khác Tern vốn không có dòng này, và lấy thêm khoảng 34 px chiều cao ở 320 px.
- **Cách sửa:** Viết thành `<aside title={t.safety}><Icon name="info"/><span>{t.safety}</span></aside>`, rồi đặt `aside span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }` và `aside { font-size: .85rem; margin-top: 5px }`. Trình đọc màn hình vẫn đọc đủ câu. Có thể rút chuỗi thành “CLI có thể sửa tệp ngoài trình soạn thảo, VS Code không hoàn tác được.”

### n1 · nit · Ảnh review có vòng focus ở phần tử không phải trọng tâm

`test/integration/chat-ui-views.mjs:69,71,88` gọi `.focus()` để hiện nút. Vì vậy `*-reader.png` có viền xanh quanh nút copy của tin user, `*-tree.png` có viền quanh `+2 −1`, `*-error.png` làm sáng viền ô nhập, và `*-work.png` có viền quanh khối diff được focus sau khi chọn từ cây. Người xem dễ nghĩ đó là lỗi giao diện. Nên dùng `Input.dispatchMouseEvent` `mouseMoved` lên `.user` hoặc `.work .counts` để hover, và `blur()` khối diff trước khi chụp `work`.

### n2 · nit · Chân lượt dùng nhãn chữ dài và có khoảng trắng đôi

`webview/chat/timeline.tsx:86-88`: “Sao chép câu trả lời  · 1 giây · 10:44” (khoảng trắng do `gap` cộng `' · '`). Tern chỉ dùng icon cộng “· 55s · 10:04 AM”. Nên để nút chỉ có icon, giữ `aria-label`/`title` hiện có, và nối bằng `{[time, finished && hour(finished)].filter(Boolean).map(s => ' · ' + s)}`. Tương tự, hàng tin user bắt đầu bằng “· 10:44” mà không có gì đứng trước, nên bỏ dấu “·”.

### n3 · nit · Thanh mã ở 480 px còn chữ “Chèn vào trình soạn thảo”

`webview/chat.css:218` chỉ ẩn chữ trên nút mã dưới 430 px. Ở 431–600 px, thanh mã có “Sao chép” và “Chèn vào trình soạn thảo”, dài hơn nhiều so với “Copy” của Tern. Nên đổi mốc thành `@media (max-width: 600px) { .code button span { display: none } }` hoặc luôn ẩn chữ của nút Chèn.

### n4 · nit · Preview không đánh dấu khoảng nhảy giữa hai hunk

`src/chat/preview.ts:27-30` bỏ các dòng ngữ cảnh ở giữa, nhưng `work.tsx:31-35` vẫn vẽ các dòng liền nhau. Người đọc chỉ thấy số dòng nhảy. Nên chèn hàng `⋯` (`kind: 'context'`, `text: '…'`) hoặc thêm `border-top: 1px dashed var(--line)` khi `line` không liên tiếp.

### n5 · nit · Gợi ý / có tên lệnh nằm giữa

`webview/chat.css:85` (`.picker button { justify-content: space-between }`) đặt `/help` giữa icon và mô tả (`light-320-composer.png`). Lỗi này có từ trước nhưng nằm trong phạm vi D2 làm lại. Sửa bằng `.picker button { justify-content: start } .picker button small { margin-left: auto }`.

### n6 · nit · `patch.ts` re-export `displayText`

`src/chat/patch.ts:15` `export { displayText }` chỉ để `view.ts` và `chatContracts.test.ts` giữ đường import cũ. Nên đổi hai chỗ import sang `./preview` và xóa re-export.

### n7 · nit · Lời nhắc đính kèm lại không tắt khi người dùng xóa nháp

`webview/chat/state.ts:88` chỉ xóa `remind` khi lượt gửi được chấp nhận. Nếu bấm Sửa rồi xóa trắng ô nhập, dòng “Đính kèm lại tệp hoặc ảnh của tin cũ.” vẫn còn. Đặt `session.remind = false` trong `change()` khi `value === ''`.

## Đã kiểm, không có lỗi

- **Giao thức `preview`:**
  - Host lọc trên toàn bộ oldText/newText trước khi chọn dòng. Phép thay giữ nguyên số dòng nên tọa độ của `diffLines` không lệch.
  - Dòng xóa dùng số cũ. Thêm và ngữ cảnh dùng số mới. Mỗi bên giữ tối đa hai dòng ngữ cảnh.
  - `validPreview` (`src/chat/validation.ts:12-20`) kiểm đúng 2 khóa, ≤10 dòng, mỗi dòng đúng 3 khóa, `kind` hợp lệ, `line` ≥1, không có CR/LF, tổng JSON UTF-8 ≤4096 byte.
  - `validPreview` được gọi ở `project()` và ở `applyPatch()` của webview. Preview sai thì bị bỏ, còn chỉ số `openDiff` vẫn giữ.
  - Diff bị lọc khỏi cwd, có `\` hoặc ký tự điều khiển thì bị bỏ ở cả preview lẫn chỉ số, vì host tính chỉ số trên cùng một `project()`.
  - Webview render bằng text node `<span class="plain">{text}</span>`, không dùng HTML.
  - CSP ở `src/chat/view.ts:250` không đổi. Integration đếm 0 vi phạm CSP. Style nội tuyến chỉ đặt qua CSSOM.
  - `docs/chat-contracts.md` khớp với code về giới hạn, cách đánh số, `truncated` và việc thay `diffId` cũ.
- **Không hồi quy (integration và đọc code):**
  - Thẻ quyền ở dock, độc lập với trang tin. Phím 1–4 bỏ qua repeat, modifier và IME. Focus đặt một lần và trả về ô nhập.
  - “Còn n yêu cầu chờ”. Agent rút yêu cầu thì đóng đúng thẻ.
  - Mode và model chuyển xuống dock, chỉ đổi được khi idle.
  - @ và / theo vị trí `fixed` phía trên khung, ẩn khi có yêu cầu quyền.
  - Ảnh dán, Enter/Shift+Enter, gửi sau và hủy hàng đợi.
  - Dừng chỉ có icon, có `aria-label`. Lịch sử. ⧉ terminal theo `canResume`. Đổi tài khoản ở header và thẻ lỗi.
  - Sửa tin hỏi trước khi ghi đè nháp. Copy/Chèn mã. Mở diff. Liên kết `tệp:dòng` trong chi tiết tool.
  - Khôi phục sau Reload Window. `aria-live` chỉ đọc khi lượt kết thúc. Nhóm có `aria-expanded`/`aria-controls`. Spinner tĩnh khi `prefers-reduced-motion: reduce`.
- **Test mới có giá trị thật:** unit cho lọc trước khi cắt, giới hạn dòng/byte, thay `diffId`, preview sai cấu trúc, `rows()` không gộp qua câu trả lời và không lặp chân lượt, `Clocks` cho bước song song và lúc dừng. Integration cho Sửa tin, phím bổ trợ, trả focus và mở cây tệp tới đúng diff. Chưa có test cho M1 và M2.
