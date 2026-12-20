# Review T4 · Đóng gói 0.2.0

Ngày 2026-12-21 · Reviewer: Claude Opus 5.5 · Đối tượng: `git diff c4f729d..46e7de4`, gồm `e7764a8` (sửa review T3) và `46e7de4` (Phase T4, đóng gói 0.2.0), cùng tệp `agent-accounts-0.2.0.vsix`. Đối chiếu PLAN §8, PLAN-terminal-ui §3 và §4 (T4), và [danh sách T4 của review T3](terminal-t3.md#7-danh-sách-cho-t4-đóng-gói-và-mức-sẵn-sàng-020).

## Kết luận

**Có thể phát hành 0.2.0 cho Linux (VSIX nội bộ).** Không có blocker hay major.

- Major #1 của T3 (cmd trên Windows) đã đóng theo phương án dự phòng mà review T3 chấp nhận. Profile Command Prompt không chạy trong PTY nữa mà chuyển sang terminal tích hợp, có thông báo, và README ghi rõ.
- Hai minor (#2 tab HC, #3 `minimumContrastRatio`) và năm nit (#4–#8) của T3 đều đã sửa. Reviewer kiểm lại bằng code, unit test, integration và đo pixel trên ảnh mới.
- T4 đủ hạng mục:
  - README tiếng Việt khớp phím tắt và setting thật, ghi giới hạn kéo thả và cách fallback.
  - CHANGELOG 0.2.0, `version` 0.2.0, ThirdPartyNotices.
  - VSIX gồm 24 tệp, 291,1 KiB. Không chứa bench, harness, fixture, ảnh review hay dữ liệu giả.
  - Bản cài VSIX qua integration đầy đủ trên VS Code sạch 1.95.0 và 1.151.1: mở panel bên phải, nhiều tab, `echo ROUND-TRIP`, `stty size`, dọn tiến trình.
- Mọi lệnh kiểm đều xanh. `pnpm package` không có cảnh báo.

Còn hai vấn đề mới, không chặn phát hành Linux:

- **Minor #1.** Khi khớp phím chuyển tiếp theo vị trí phím US (`event.code`), danh sách mặc định bị sai trên bàn phím không phải US. Ví dụ AZERTY: Ctrl+Z không tới CLI mà bị chuyển cho VS Code. Dvorak: Ctrl+L và Ctrl+X bị chuyển cho VS Code.
- **Nit #2.** Trên Linux, dán bằng chuột giữa (PRIMARY) đi thẳng vào xterm nên không qua bộ lọc `\e[201~` mới.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 0 |
| minor | 1 |
| nit | 1 |

## 1. Xác minh sửa lỗi T3

| # T3 | Trạng thái | Bằng chứng của reviewer |
|---|---|---|
| #1 major · cmd trên Windows | **Đã đóng (fallback)** | `launcher()` trả `undefined` khi `kind === 'cmd'` (`src/terminalPanel/launcher.ts:9`), và nhánh `case 'cmd'` cũ đã bị xoá. `SessionManager.launch` gọi `host.fallback('Agent Terminal chưa hỗ trợ Command Prompt (cmd.exe)')` rồi trả `false` (`sessionManager.ts:299-303`). Caller `accountCommands.ts:53-54` khi đó mở `TerminalManager.open` native. Các đường ＋, ⇄, ↻ trong panel cũng đi qua `services.launch`, nên cùng fallback. Unit test `terminalManager.test.ts:31` kiểm `launcher(cmd)` là `undefined` và terminal native nhận nguyên văn `"codex" "--no-daemon"` sau timeout Shell Integration. Thông báo chỉ hiện một lần mỗi phiên (`PtyHost.warned`), README ghi như vậy (`README.md:59`). Chưa thử trên Windows thật. |
| #2 minor · tab đang chọn trong HC | **Đã sửa** | Tab đang chọn có `border-bottom` 2 px, màu `tab-activeBorderTop → contrastActiveBorder → focusBorder`, và chữ đậm (`webview/terminal.css:12-13`). Nút header có `contrastBorder`. Đo trên [ảnh HC](terminal-t3/contrast.png) ở y = 94–100: tab đang chọn có 378 px màu `#F38518`, hai tab còn lại 0 px. Dark+ và Light+ có vạch xanh (`#0090F1` trên Light+). `terminalCapture.mjs` assert viền 2 px khác màu tab thường. |
| #3 minor · `minimumContrastRatio` | **Đã sửa** | `config.ts:14` đọc `terminal.integrated.minimumContrastRatio` (mặc định 4,5, kẹp 1–21). Giá trị đi vào `term.options` qua `configure()`, và `extension.ts:267` gửi lại khi `terminal.integrated` đổi. Đo trên [ảnh Light+](terminal-t3/light.png): chữ vàng "Agent Terminal" giờ là `#757900`, đạt **4,68:1**, còn "Demo · offline" đạt **4,60:1** (T3 chỉ có 2,1:1). Harness ảnh assert ≥ 4,5 với DOM renderer. |
| #4 nit · font ảnh | **Đã sửa** | Ảnh chụp lại bằng Noto Sans Mono cho cả editor và terminal (`host.mjs:124`). Xem cả ba ảnh: "Kiểm thử", "Đếm ngược", "Xử lý cửa sổ", "Chuyển đến", "để đổi" có dấu đúng chỗ ở cả xterm lẫn Monaco. Ảnh vẫn nằm ở `docs/reviews/terminal-t3/`, không tạo thư mục `terminal-t4/`. |
| #5 nit · Ctrl/Cmd+click link | **Đã sửa** | `controls.ts:52-63`: URL, OSC 8 và `path:line` chỉ gửi `link` khi có `ctrlKey` (hoặc `metaKey` trên macOS). Click thường chỉ focus terminal. Hover hiện tooltip "Ctrl + nhấp để mở". Integration click thường trước rồi assert `document.hasFocus()` vẫn ở webview, sau đó Ctrl+click mở `sample.txt` ở cột 1, con trỏ (2,3). |
| #6 nit · phím theo code | **Đã sửa, có tác dụng phụ** | `links.ts:30-31` lấy chữ, số và dấu huyền từ `event.code`. Unit test kiểm `ctrl+shift+\`` (key `~`), `ctrl+shift+5` (key `%`) và Option+X trên macOS (key `≈`). Cách này làm sai danh sách mặc định trên AZERTY và Dvorak. Xem finding #1. |
| #7 nit · `skip` khi resize | **Đã sửa** | Host gửi kèm `limit = rows + scrollback + 1` của headless lúc tính `skip` (`flow.ts:79`, `replay.ts:84`). Webview chỉ dùng `skip` khi `rows + scrollback + 1` của mình ≤ `limit` (`protocol.ts:56-58`, `webview/terminal.ts:147`). Renderer nhỏ hơn thì phần bị bỏ vẫn bị cuộn khuất. `superseded` chỉ đếm CRLF, nên cột rộng hơn cũng không làm sai. Unit test render so từng ô với (14, 256) và (8, 512). Đây đúng là hai trường hợp reviewer đã tái hiện ở T3. |
| #8 nit · lọc `\e[201~` khi dán | **Đã sửa** cho đường host | `sessionManager.ts:224-227` bỏ `ESC[200~`, `ESC[201~`, `CSI 200~/201~` dạng C1, cùng mọi ESC và C1 trước khi xterm bọc. Reviewer chạy regex với `a\e[201~b\x9b200~c\e\e[201~d\exe\u0085f` và nhận `abcdxef`. Integration dán `x\e[201~\ny\x9b200~`, CLI nhận đúng 15 byte `\e[200~x\ry\e[201~`. Đường dán bằng chuột giữa chưa được lọc (finding #2). |
| Rủi ro T3 §5 · fish sau SIGINT | **Astra đã sửa** | `launcher.ts:25` tách thành `-C <cli> -C <marker>$status`, vì fish huỷ cả phần sau dấu `;` khi nhận SIGINT. PLAN ghi đã thử fish 4.2.1 và zsh 5.9 đều cho 130 và giữ shell. Reviewer **không chạy lại** vì máy không có fish. |

### Danh sách T4 của review T3

| # | Mục | Trạng thái |
|---|---|---|
| 1 | Sửa #1 hoặc fallback cmd kèm ghi README | Fallback, README:59. Chưa smoke Windows (PowerShell 5.1/7), CHANGELOG ghi "chưa kiểm chứng". |
| 2 | #2, #3, chụp lại ảnh | Đã làm (bảng trên). |
| 3 | README, CHANGELOG | Đã làm (mục 2). |
| 4 | Version, package không cảnh báo, test VSIX trên 1.95.0 và stable | Đã làm, reviewer chạy lại (mục 4). |
| 5 | Smoke Claude/Codex thật | Astra chạy trên stable 1.151.1 với HOME tạm, symlink credential Claude chỉ đọc và bản sao `auth.json` Codex 0400. Không gửi prompt, ghi rằng mtime không đổi. Reviewer không chạy lại vì quy tắc an toàn. Không còn bản sao `auth.json` hay `.credentials.json` nào trong `/tmp`. |
| 6 | Smoke fish và zsh | Astra đã làm, reviewer không tái hiện được (không có fish). |
| Nên làm | ThirdPartyNotices | Có cho xterm và 7 addon/headless (MIT), Preact (MIT) và Codicons (CC BY 4.0 + MIT), khớp `dependencies`. |

## 2. T4: README, CHANGELOG, version, VSIX

**README (tiếng Việt), đối chiếu với code và `package.json`.**

| Nội dung | Khớp hành vi thật? |
|---|---|
| Ctrl+Esc / Cmd+Esc chọn tài khoản khi ở sidebar, panel hoặc terminal của extension | Khớp keybinding `ctrl+escape`, `mac: cmd+escape` và `when` (sidebar, `ownTerminalFocused`, `activeWebviewPanelId`). |
| Ctrl+PageUp/PageDown đổi tab, cả trên macOS | Khớp: `webview/terminal.ts` dùng `e.ctrlKey` cho mọi nền tảng. |
| F6, ←/→/Home/End | Khớp `controls.ts` và `terminalBar.tsx`. |
| Ctrl+Shift+C/V, Cmd+C/V; Ctrl/Cmd+F | Khớp `controls.ts:155-166`. |
| Ctrl+nhấp / Cmd+nhấp mở link | Khớp `controls.ts:54`. |
| Alt+K / Option+K | Khớp keybinding `alt+k` với `editorTextFocus && editorHasSelection`. Chỉ nhận `file` và `vscode-remote`. |
| Danh sách `passthroughKeys` mặc định và cú pháp | 6 phần tử khớp `package.json`, ghi rõ danh sách tuỳ chỉnh thay thế mặc định. Câu "theo vị trí bàn phím US" mô tả đúng code, nhưng chính hành vi này gây finding #1. |
| Kéo thả: giữ Shift; 1.151.1 dưới Xvfb không nhận drop; dùng Alt+K thay thế | Ghi trung thực giới hạn đã đo. |
| Fallback: node-pty không nạp được hoặc API sai thì thông báo một lần rồi mở terminal tích hợp; cmd.exe; shell lạ cần Shell Integration; `location: native` | Khớp `ptyHost.ts:47-77` và `sessionManager.ts:292-303`. |
| rc chạy hai lần, cảnh báo đóng tab dừng tiến trình nền, chưa thử Windows/macOS/Remote | Có. |
| Bảng setting | Đủ 15 khoá trong `contributes.configuration`, mặc định và khoảng (`scrollback` 0–50.000, `renderer` auto/webgl/dom áp dụng cho phiên mới) đều khớp. |
| Hướng dẫn cài VSIX 0.2.0, lệnh `test:vsix` | Khớp `package.json` và `vsix.mjs`. |

**CHANGELOG 0.2.0**: sáu gạch đầu dòng bằng ngôn ngữ người dùng. Có ghi fallback cmd, `--no-daemon` và "chưa kiểm chứng Windows, macOS, Remote". Đạt.

**Version**: `package.json` và manifest trong VSIX đều là `0.2.0`, engine `^1.95.0`.

**`.vscodeignore`** dùng allowlist (`**/*` rồi `!…`) và liệt kê tên bundle cụ thể thay vì `*.js`. README trong VSIX được sinh bởi `scripts/package-readme.mjs`: bỏ khối ảnh, ném lỗi nếu còn `docs/reviews/`. Reviewer so README trong VSIX với README nguồn đã bỏ khối `<!-- screenshots -->`: chỉ khác một dòng trống. Không còn liên kết tương đối nào.

**Nội dung `agent-accounts-0.2.0.vsix`** (reviewer đóng gói lại, 298.091 byte, 24 tệp):

```
extension.vsixmanifest, [Content_Types].xml
extension/package.json, package.nls.json, readme.md, changelog.md, LICENSE.txt, ThirdPartyNotices.txt
extension/dist/extension.cjs (269 kB)
extension/dist/webview/terminal.js (445 kB), terminal.css, main.js, main.css,
  codicon-QHVHTGEQ.ttf, claude-/codex-/antigravity-*.svg
extension/media/icon.png, icon.svg, accounts.svg, claude.svg, codex.svg, antigravity.svg
extension/scripts/verify-agy-isolation.sh   (README hướng dẫn người dùng chạy)
```

Không có `docs/`, `test/`, bench, harness, fixture, `*.map`, ảnh review hay `node_modules`. `suite.cjs` cũng assert điều này trên bản đã cài.

## 3. Findings mới

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| 1 | **minor** (bàn phím không phải US) | `src/terminalPanel/links.ts:30-31` (mô tả ở `README.md:46`, `package.nls.json`) | Chữ cái giờ luôn lấy từ `event.code`, tức vị trí phím US, kể cả khi `event.key` đã là một chữ ASCII hợp lệ. Danh sách **mặc định** vì vậy khớp sai phím trên layout khác. Reviewer chạy `passthrough()` thật với 6 binding mặc định: AZERTY Ctrl+Z (`key 'z'`, `code KeyW`) → **true**; Dvorak Ctrl+L (`KeyP`) → true; Dvorak Ctrl+X (`KeyB`) → true; Colemak Ctrl+; (`KeyP`) → true; Dvorak Ctrl+P (`KeyR`) → false. Khi `passthrough` trả true, `attachCustomKeyEventHandler` bỏ phím (`controls.ts:152`) và sự kiện nổi lên workbench. Hệ quả: người dùng AZERTY không gửi được Ctrl+Z (suspend/undo) cho CLI, người dùng Dvorak mất Ctrl+L và Ctrl+X trong TUI. Còn Ctrl+P theo layout của họ lại không mở Quick Open. VS Code ánh xạ keybinding theo layout hiện tại, nên terminal tích hợp không có lỗi này. Trước bản vá (so theo `event.key`), các trường hợp này đều đúng. | Dùng `event.key` khi nó đã là `[a-z0-9\`]`. Chỉ khi key là ký tự khác (Shift+5 ra `%`, Option ra `≈`, layout không Latin) mới dùng `event.code`. Ví dụ: `const k = event.key.toLowerCase(); const key = /^[a-z0-9\`]$/.test(k) ? k : (code === 'backquote' ? '\`' : code?.match(...)?.[1] ?? k)`. Thêm ca AZERTY (`key 'z'`, `code 'KeyW'` → false với `ctrlcmd+w`) vào unit test và sửa câu "theo vị trí bàn phím US" trong README/nls. |
| 2 | nit (hardening paste, Linux) | `src/terminalPanel/sessionManager.ts:224-227`; đường bị bỏ sót ở `@xterm/xterm/src/browser/Terminal.ts:343-370` | Bộ lọc chỉ áp cho `paste` do host đọc clipboard (Ctrl+Shift+V, menu). Trên Linux, xterm 5.5 đưa textarea xuống dưới con trỏ khi `auxclick` nút giữa, để Chromium dán PRIMARY selection vào đó. Sự kiện `paste` của textarea được `handlePasteEvent` xử lý: nó lấy `text/plain` rồi bọc bracketed paste mà không lọc. Vì vậy nội dung đã bôi đen chứa `\e[201~…` vẫn thoát được bracketed paste khi dán bằng chuột giữa. [INFERENCE] Reviewer chưa thử thao tác chuột giữa trong webview dưới Xvfb, chỉ đọc code. Terminal VS Code cũng có cùng hành vi. | Thêm listener `paste` ở pha capture trên `root` trong `controls.ts`: `preventDefault()`, `stopImmediatePropagation()`, rồi `term.paste(clean(e.clipboardData.getData('text/plain')))`. Dùng chung hàm `clean` với host, ví dụ đặt trong `protocol.ts`. |

**Các điểm đã kiểm và không thấy lỗi.**

- Fallback cmd không bỏ qua bước xác nhận hay huỷ tab cũ. Nhánh nằm trước `confirm`/`stop`, nên không đụng tới tab `replace`.
- `safeSkip` và `limit`:
  - `limit` chỉ gửi khi có `skip`.
  - Webview chỉ dùng `skip` khi đang ở đáy normal buffer và không có selection.
  - Kích thước lớn hơn ở phía renderer làm `skip = 0`, tức ghi đủ batch.
  - ACK vẫn tính đủ `data.length`.
- Link: `linkHandler` (OSC 8), `WebLinksAddon` và provider `path:line` đều dùng chung `handler`. Khi dispose có gọi `leave()` nên tooltip không bị kẹt.
- CSS HC: `:has()` có từ Chromium 105. VS Code 1.95 dùng Electron 32, nên dùng được.
- CSP và vòng đời không đổi so với T3. Integration không báo vi phạm CSP, không còn `/tmp/agent-host-*` và không có daemon Codex mới.

## 4. Kết quả lệnh

Mọi lệnh chạy với `env -u CLAUDE_CONFIG_DIR -u CODEX_HOME`. Harness tạo HOME, user-data và extensions tạm, chạy Xvfb với `--ozone-platform=x11`.

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Xanh. Vitest 15 file, **146 pass, 1 skip**. `dist/extension.cjs` 262,9 kB, `terminal.js` 434,6 kB, `terminal.css` 8,5 kB. |
| `xvfb-run -a pnpm test:integration` | `PASS 1.95.0 source` và `PASS 1.151.1 source` (activate · add · CLI recovery · openTerminal · reuse · Shift · panel tabs · reload · switch · Ctrl+P · Ctrl+Shift+J · Ctrl+Esc · search · clipboard · theme · link · Alt+K · Ctrl+C · drop · echo · stty · cleanup · env · remove · simulated login · quota). |
| `pnpm package` | `DONE Packaged: agent-accounts-0.2.0.vsix (24 files, 291.1 KB)`, **không có cảnh báo**. |
| `xvfb-run -a pnpm test:vsix` (cài VSIX vào VS Code sạch) | `PASS 1.95.0 VSIX` và `PASS 1.151.1 VSIX`. Extension chạy từ `HOME/extensions`, version 0.2.0, readme đúng, không có tệp test-only. Panel mở ở `ViewColumn.Two`, tạo nhiều tab, `echo ROUND-TRIP` ra dòng riêng và vào `HISTFILE`, `stty size` khớp, dọn tiến trình. |

Reviewer không chạy lại benchmark C2/C5 vì T4 không đổi đường dữ liệu, ngoài `limit`, và unit test đã bao phủ phần đó.

## 5. Sẵn sàng phát hành và việc chủ dự án cần tự kiểm

**Linux: sẵn sàng phát hành 0.2.0** dưới dạng VSIX nội bộ. Finding #1 chỉ ảnh hưởng người dùng bàn phím không phải US, nên sửa ở bản vá 0.2.1, hoặc ngay bây giờ nếu nhóm có người dùng AZERTY/Dvorak. Finding #2 là hardening.

Chủ dự án nên tự kiểm trước hoặc ngay sau khi phát hành:

1. **Claude Code và Codex thật trên máy mình**, trên 1.95.0 và stable. Astra chỉ smoke trên stable. Mở tab, đổi tab, reload khi đang ở alt screen, ■, đóng tab, rồi kiểm `ps` theo cwd/`CODEX_HOME`/`CLAUDE_CONFIG_DIR`. Không gửi prompt nếu không cần.
2. **Kéo tệp thật từ Explorer** trên desktop thật (không phải Xvfb) với stable 1.151.1 và Shift. Astra ghi là không nhận drop dưới Xvfb.
3. **fish**, nếu bạn dùng: ■ phải trả 130 và giữ shell.
4. **Windows**: PowerShell 5.1/7 trong panel (Ctrl+C, ■, đóng tab, `taskkill /T` không sót), và Command Prompt phải chuyển sang terminal tích hợp kèm thông báo. **macOS**: Cmd+C/V/F/W, Cmd+click, Option+K. **Remote SSH/WSL**: nạp `node-pty` từ VS Code Server. CHANGELOG đã ghi là chưa kiểm chứng.
5. Trước khi đưa lên Marketplace: đặt `publisher` và `repository` thật, cân nhắc bỏ `--allow-missing-repository`, rồi đóng gói và chạy `test:vsix` lại.
6. Ghi nhận: smoke thật của Astra dùng symlink credential Claude (chỉ đọc) và bản sao `auth.json` Codex có mạng. Nếu chính sách dự án không cho phép điều đó, hãy kiểm lại phiên đăng nhập mặc định.

## 6. An toàn

- Không login/logout, không gửi prompt, không chạy `claude`/`codex` thật, không đọc hay sửa credential.
- Integration và VSIX dùng HOME/user-data/extensions tạm, Xvfb, `--ozone-platform=x11`. Không cài extension vào profile thật.
- `pnpm package` ghi đè `agent-accounts-0.2.0.vsix` (bị gitignore) bằng bản cùng kích thước 298.091 byte.
- Không có daemon Codex mới. Hai daemon 445863 và 445954 có từ trước vẫn còn và không bị đụng tới. Không còn `/tmp/agent-host-*`. Đã xoá các tệp tạm `/tmp/t4rev-*`.

## 7. Xác minh bbd8912

Đối tượng: `git diff b0bacce..bbd8912` (`fix(review-t4)`). Kết quả: **PASS**. Cả hai finding đều đã đóng.

| # | Trạng thái | Bằng chứng của reviewer |
|---|---|---|
| 1 minor · phím chuyển tiếp theo layout | **Đã sửa** | `bindingKey()` (`src/terminalPanel/links.ts:29-34`) dùng `event.key` nếu đó là `[a-z0-9\`]`. Chỉ khi key là ký tự khác mới dùng `event.code`. Reviewer chạy lại `passthrough()` thật với 6 binding mặc định. **Chuyển cho VS Code:** US Ctrl+P/W/Shift+P/\`, AZERTY Ctrl+W (`KeyZ`), Dvorak Ctrl+P (`KeyR`), Cyrillic Ctrl+з (`KeyP`) và Ctrl+ц (`KeyW`). **Tới CLI:** US Ctrl+Z, AZERTY Ctrl+Z (`KeyW`), Dvorak Ctrl+L (`KeyP`) và Ctrl+X (`KeyB`), Cyrillic Ctrl+я (`KeyZ`). `ctrl+shift+5` (key `%`) và Option+X trên macOS (`≈`) vẫn khớp. Hành vi giờ giống cách VS Code ánh xạ theo layout. Unit test `it.each` lấy danh sách mặc định trực tiếp từ `package.json`. README và `package.nls.json` đã mô tả lại đúng. Còn một trường hợp biên không đáng kể: Colemak Ctrl+; (ký tự không phải chữ/số, nằm ở vị trí `KeyP`) vẫn được chuyển cho VS Code. Tổ hợp này không sinh mã điều khiển trong terminal. |
| 2 nit · lọc `\e[201~` khi dán PRIMARY | **Đã sửa** | `cleanPaste()` dùng chung trong `protocol.ts`. `controls.ts` thêm listener `paste` ở pha capture trên `root`, chạy trước handler của textarea xterm. Listener gọi `preventDefault`, `stopImmediatePropagation`, rồi `term.paste(cleanPaste(…))`. Tab chỉ đọc không dán. `cleanPaste('a\e[201~\nb\x9b200~c\e\e[201~d')` cho ra `"a\nbcd"`. Integration phát một `ClipboardEvent('paste')` có `a\e[201~\nb\x9b200~` vào textarea xterm, và CLI giả nhận đúng 15 byte `\e[200~a\rb\e[201~` (`PRIMARY_OK`). Nếu không có listener mới, handler của xterm sẽ gửi chuỗi chưa lọc và test sẽ fail. Chưa thử bằng thao tác chuột giữa thật trên X11. |

`suite.cjs` có thêm một thay đổi: chờ selection của link được áp dụng thay vì assert ngay. Thay đổi này hợp lý và không nới lỏng điều kiện kiểm tra.

| Lệnh (`env -u CLAUDE_CONFIG_DIR -u CODEX_HOME`) | Kết quả |
|---|---|
| `pnpm test` | 15 file, **153 pass, 1 skip** |
| `xvfb-run -a pnpm test:integration` (harness `--ozone-platform=x11`, HOME/user-data/extensions tạm) | `PASS 1.95.0 source`, `PASS 1.151.1 source` |

Không còn finding mở. An toàn: không dùng credential, không có `/tmp/agent-host-*` sót lại, không có daemon Codex mới (445863 và 445954 có từ trước vẫn không bị đụng tới). Kết luận phát hành 0.2.0 cho Linux giữ nguyên. Việc chủ dự án cần tự kiểm vẫn như mục 5.
