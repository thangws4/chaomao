# Kế hoạch v2: Terminal panel giống Claude Code extension

> Người thực hiện: **GPT-6.3 Astra** · Review: **Claude Opus 5.5** · Quy trình giống `docs/PLAN.md` §7–§8 (mỗi phase: check xanh → commit → review → sửa).
> Nền tảng: MVP v1 đã xong (sidebar tài khoản + usage + terminal native). File này **bổ sung** `docs/PLAN.md`; mọi quy tắc ở PLAN §2 (token, env, quote), §8 (checklist), §10 (quy ước) vẫn áp dụng.
> Chủ dự án đã chốt: **vẫn là terminal chạy TUI thật của CLI** (`claude`, `codex`, `agy`), KHÔNG phải chat UI. Giao diện: **panel webview bên phải** kiểu Claude Code extension, **tab nằm trong panel**.

## 1. Mục tiêu

```text
┌ Sidebar trái (v1, giữ) ┬──── Editor ────┬──────────── Panel "Agent Terminal" (ViewColumn.Beside) ────────────┐
│ Claude                 │                │ [● Claude·Công việc ×] [○ Codex·Dự án ×] [+]                      │ ← tab trong panel
│  Công việc ▶ ⟳ ⋯       │                │ ┌──────────────────────────────────────────────────────────────┐  │
│  5 giờ ███░ 72%        │                │ │ ✺ Công việc  Max   5g ███░ 72% · 2g13p   Tuần ████ 86% · 5n │  │ ← header tài khoản
│ Codex                  │                │ │                         [⇄ Đổi tài khoản] [↻] [⧉] [■]      │  │
│  Dự án ▶ ⟳ ⋯           │                │ └──────────────────────────────────────────────────────────────┘  │
│ Antigravity            │                │  ╭─ Claude Code ──────────────────────────╮                       │
│  System default        │                │  │ > sửa bug login                        │   ← xterm.js chạy     │
│                        │                │  ╰────────────────────────────────────────╯     TUI thật của CLI  │
│                        │                │ ~/Projects/app · đang chạy · claude 2.1.337        [Mở terminal VS Code] │ ← footer
└────────────────────────┴────────────────┴───────────────────────────────────────────────────────────────────┘
```

- Mở từ sidebar (▶), lệnh, hoặc phím tắt → panel duy nhất bên phải; mỗi phiên là **một tab trong panel**.
- Header cho tab đang chọn: tài khoản, plan, các cửa sổ usage + đếm ngược reset (dùng UsageService v1), đổi tài khoản (mở tab mới với tài khoản khác — tiến trình CLI không đổi account giữa chừng được), khởi động lại, mở bằng terminal native, dừng.
- Terminal là **PTY thật** + **xterm.js**: màu, chuột, phím tắt của TUI CLI hoạt động như terminal thường.

## 2. Quyết định kiến trúc (đã chốt)

| Vấn đề | Chọn | Lý do / loại bỏ |
|---|---|---|
| Hiển thị | `WebviewPanel` singleton ở `ViewColumn.Beside`, icon riêng, title "Agent Terminal"; tab do webview tự vẽ | Giống Claude Code extension; tab trong panel theo yêu cầu. |
| Terminal emulator | `@xterm/xterm` 5.x + addon `fit`, `web-links`, `unicode11`, `search`, `webgl` (fallback DOM renderer khi WebGL lỗi) | Chuẩn de-facto, chính VS Code dùng. |
| PTY | **`node-pty` đi kèm VS Code** nạp từ `vscode.env.appRoot` (thử lần lượt các vị trí `node_modules/node-pty`, `node_modules.asar.unpacked/node-pty`; Remote: thư mục server tương ứng) | Đúng ABI Electron/Node của chính VS Code, không phải build native, **một VSIX cho mọi nền tảng**. |
| Khi không nạp được PTY | **Fallback tự động** về terminal native v1 (`TerminalManager`) + thông báo một lần có lý do | Không bao giờ để người dùng không mở được terminal. Không đóng gói node-pty riêng. |
| Tiến trình trong PTY | Shell mặc định của người dùng (theo `terminal.integrated.defaultProfile.<os>` nếu đọc được, nếu không `$SHELL`/`ComSpec`) ở chế độ login/interactive, rồi gõ lệnh launch đã quote (tái dùng quote v1) | Giữ PATH/nvm/rc như terminal thường; CLI thoát vẫn còn shell. |
| Env | `adapter.env(account)` v1 (gồm gỡ biến kế thừa), cộng `TERM=xterm-256color`, `COLORTERM=truecolor` | Không đổi chính sách env v1. |
| Ẩn/hiện panel | `retainContextWhenHidden: true` cho panel (terminal cần giữ state) + **ring buffer phía host** (mặc định 2 MB/tab, cấu hình được) để dựng lại khi webview reload | Không mất màn hình khi đổi tab editor. |
| Khởi động lại VS Code | `WebviewPanelSerializer` khôi phục panel + danh sách tab ở trạng thái "đã kết thúc" kèm nút **Khởi động lại** (PTY không sống qua restart) | Trung thực, không giả lập phiên đã chết. |
| Luồng dữ liệu | Host gom output PTY mỗi ~16 ms (hoặc 64 KB) rồi `postMessage`; flow control theo watermark: webview báo đã `write` xong, host `pause()/resume()` PTY khi backlog > 1 MB | Tránh treo webview khi CLI in nhiều. |
| Cài đặt mới | `agentAccounts.terminal.location`: `panel` (mặc định) \| `native`; `agentAccounts.terminal.scrollbackBytes`; `agentAccounts.terminal.renderer`: `auto` \| `webgl` \| `dom` | |

## 3. Đặc tả

### 3.1 Tab strip
- Mỗi tab: icon provider, `Provider · label`, chấm trạng thái (đang chạy / đã thoát với mã / lỗi), nút ×; tooltip: cwd, thời gian bắt đầu.
- `+`: QuickPick tài khoản (provider đã cài CLI) → tab mới; middle-click đóng; `Ctrl+PageUp/PageDown` đổi tab khi focus trong panel; đóng tab đang chạy → hỏi xác nhận (setting tắt được) rồi kill cây tiến trình.
- Click ▶ ở sidebar: tài khoản đã có tab → focus tab đó (`reuseExisting` v1); Shift/“Mở terminal mới” → tab mới.

### 3.2 Header tài khoản (tab đang chọn)
- Icon, label, email mờ, badge plan; mỗi `UsageWindow` một mini bar + `%` + đếm ngược (dùng lại format v1, ngưỡng màu 80/100%); trạng thái không `ok` hiện chữ (Token hết hạn — chạy CLI để làm mới…).
- Nút: ⇄ Đổi tài khoản (QuickPick → tab mới cùng cwd), ↻ Khởi động lại phiên, ⧉ Mở bằng terminal native (cùng account/cwd), ■ Dừng (SIGINT rồi kill sau timeout). Thu gọn header được (nhớ trạng thái).
- Usage refresh khi tab được focus nếu dữ liệu cũ (tôn trọng backoff v1).

### 3.3 Vùng terminal
- Theme lấy từ biến `--vscode-terminal-*` (background, foreground, cursor, selection, 16 màu ANSI) và cập nhật khi đổi theme; font/size/lineHeight/cursorStyle từ `terminal.integrated.*` (host gửi, cập nhật khi config đổi).
- Copy/paste: `Ctrl+Shift+C/V` (Linux/Windows), `Cmd+C/V` (macOS), chuột phải menu Copy/Paste/Select All/Clear; paste nhiều dòng dùng bracketed paste của xterm.
- Link: URL → `openExternal` (qua host); `path:line[:col]` tương đối với cwd hoặc tuyệt đối trong workspace → mở file tại dòng trong editor bên trái.
- Tìm kiếm `Ctrl/Cmd+F` (addon search). Kéo thả file từ Explorer → chèn path đã quote.
- Phím: xterm nhận mọi phím trừ danh sách chuyển cho VS Code (`Ctrl/Cmd+P`, `Ctrl/Cmd+Shift+P`, `Ctrl/Cmd+B`, `Ctrl/Cmd+\``, phím tắt mở/đóng panel của extension) qua `attachCustomKeyEventHandler`; danh sách cấu hình được.
- Lệnh "Gửi vùng chọn sang Agent Terminal" (`Alt+K`): chèn `@<path>#L<a>-<b>` (Claude) hoặc path + dòng (provider khác) vào tab đang chọn, không tự Enter.
- Accessibility: `screenReaderMode` theo `editor.accessibilitySupport`; tab strip/header điều hướng bằng bàn phím, `aria-label`.

### 3.4 Footer
cwd (rút gọn), trạng thái tiến trình, phiên bản CLI, nút "Mở terminal VS Code".

### 3.5 Vòng đời & tài nguyên
- Đóng panel → hỏi nếu còn tab đang chạy; đồng ý → kill toàn bộ. Deactivate → kill cây tiến trình mọi PTY. Không tiến trình mồ côi (kiểm `ps` như v1).
- Xoá account (v1 §6.6) → đóng các tab của account trước.
- Sau khi tiến trình CLI kết thúc trong tab → refresh usage account đó (debounce, tôn trọng backoff).

### 3.6 Bảo mật (bổ sung checklist PLAN §8)
- CSP: script chỉ nonce; nếu xterm cần `style-src 'unsafe-inline'` thì chỉ mở cho style (ghi lý do ở spike); `localResourceRoots` chỉ `dist/webview` + `media`.
- Webview không nhận env/token/path ngoài cwd hiển thị; message input từ webview chỉ được ghi vào PTY của tab tồn tại; validate kích thước resize (cols/rows trong giới hạn hợp lý).
- Link mở qua host; file link chỉ trong workspace hoặc cwd của tab.

## 4. Các phase

| Phase | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| T0. Spike | (1) Nạp node-pty của VS Code từ `appRoot` trên 1.95.0 và stable (Linux, xvfb + test-electron), ghi đường dẫn thật, API (`spawn`, `onData`, `resize`, `pause/resume`, `kill`), hành vi Remote (ghi lý thuyết nếu không thử được); (2) xterm.js 5 trong webview với CSP nonce — cần `unsafe-inline` cho style không, WebGL có chạy dưới xvfb không; (3) phím chuyển cho VS Code từ webview; (4) đo throughput (`yes \| head -c 50M`, `cat` file lớn) với batching + flow control; (5) bộ nhớ `retainContextWhenHidden`; (6) chạy `claude`/`codex` TUI thật trong PTY prototype (không gửi prompt, chỉ mở rồi thoát) xem render/resize đúng. Kèm: chạy test parser Claude v1 với `test/fixtures/claude-usage-200.json` (fixture thật mới, đóng cổng M1), ghi lệch nếu có | `docs/spikes-terminal.md` với bảng Verified/Unverified/Contradicts, đề xuất sửa plan |
| T1. Core PTY + panel | `src/terminalPanel/{ptyHost.ts (nạp node-pty + fallback), session.ts, sessionManager.ts, panel.ts, serializer.ts, protocol.ts}`; webview xterm 1 tab; batching + flow control + ring buffer | Unit test batching/flow control/ring buffer/nạp node-pty fallback; integration: mở panel bên phải, gõ `echo` nhận output, resize, kill không mồ côi |
| T2. Tabs + header + footer | §3.1, §3.2, §3.4, khôi phục sau reload/restart, đổi tài khoản, fallback native, setting `terminal.location`, sidebar ▶ mở tab | Integration: nhiều tab, đổi tab, đóng tab kill tiến trình, reload webview giữ màn hình |
| T3. Hoàn thiện terminal | §3.3 đầy đủ (theme/font sync, copy/paste, link URL + file:line, search, kéo thả, phím chuyển, Alt+K, a11y), §3.5 | Ảnh 3 theme (Dark+, Light+, High Contrast) với CLI giả lập in màu/khung kiểu TUI trong `docs/reviews/terminal-t3/`; 0 lỗi CSP |
| T4. Đóng gói | README/CHANGELOG, VSIX (ghi dung lượng), integration 1.95.0 + stable, cài VSIX vào VS Code sạch, README ghi cách fallback | `pnpm package` không cảnh báo |

## 5. Ngoài phạm vi
Chat UI có cấu trúc (bỏ — chủ dự án không cần), chia đôi màn hình trong panel, lưu/khôi phục phiên CLI qua restart (resume), tự chuyển tài khoản khi chạm giới hạn.

## 6. Rủi ro
| Rủi ro | Giảm thiểu |
|---|---|
| node-pty nội bộ VS Code đổi vị trí/API | Dò nhiều vị trí, kiểm API khi nạp, fallback native + thông báo; test integration trên 1.95.0 và stable |
| Phím tắt VS Code bị xterm nuốt | Danh sách chuyển tiếp cấu hình được |
| Output lớn làm lag | Batching, flow control, WebGL renderer |
| Bộ nhớ khi giữ nhiều tab | Ring buffer giới hạn, `scrollback` xterm theo setting |

## 7. Nhật ký thay đổi
- 2026-12-20: Thay thế `docs/PLAN-chat.md` (hiểu sai yêu cầu — chủ dự án muốn giao diện cho terminal, không phải chat). Fixture `claude-usage-200.json` thu được trong lúc chạy C0 bị huỷ được giữ để đóng cổng M1.
- 2026-12-20 · [T0](spikes-terminal.md) đóng M1. Hai đường dẫn §2 không đủ trên stable 1.151.1. Prototype thử thêm `node_modules.asar/node-pty` sau `node_modules.asar.unpacked/node-pty` và nạp thành công. Xterm 5.5.0 cần style inline ở cả thẻ và thuộc tính, script vẫn chỉ nonce. Spike dùng ngưỡng đọc lại 512 KiB dưới watermark 1 MiB. Chỉ cài dependency trong thư mục tạm. Smoke chạy trực tiếp CLI với home tường minh theo yêu cầu T0, tách khỏi phép thử Bash. Claude dừng ở chọn theme. Xem đề xuất cho T1–T3 cuối báo cáo, chưa thay đổi code sản phẩm.
