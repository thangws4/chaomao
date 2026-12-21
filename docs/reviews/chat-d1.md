# Review D1 · Agent Chat trong Secondary Side Bar (`e475182..6c664f0`) · 2026-12-21

Người review: Claude Opus 5.5. Phạm vi: `git diff e475182..6c664f0` trong worktree `tui-wt/d1` (nhánh `chat-d1`), gồm `6c664f0 feat(chat-d1): host chat in secondary side bar`. Đối chiếu [PLAN-chat-ui](../PLAN-chat-ui.md) §2 và §4 D1, các quy tắc còn hiệu lực của [PLAN-chat](../PLAN-chat.md) và [hợp đồng](../chat-contracts.md). Mọi lần chạy đều dùng agent giả, CLI giả, `.vscode-test` và HOME/user-data/extensions tạm. Không chạy CLI thật, không cài vào VS Code thật. Probe chạy trong bản sao tạm `/tmp/d1-probe` (đã xóa), không sửa worktree.

## Kết luận

**PASS có điều kiện.** Cutover sạch, manifest đúng, vòng đời phiên, khôi phục sau Reload Window, Restricted Mode và bề ngang hẹp đều đạt. Toàn bộ lệnh kiểm tra xanh trên 1.106.0 và stable 1.151.1. Cần sửa **M1** trước khi gộp D1: điều kiện `focusedView == agentAccounts.chatView` không bao giờ đúng khi focus nằm trong webview chat. Vì vậy Ctrl/Cmd+Esc trong khung chat không làm gì, còn `agentAccounts.chat.resume` luôn bị ẩn khỏi Command Palette. Đây là hồi quy so với 0.3.0. Nên sửa thêm m1 (tab editor “Agent Chat” chết sau khi nâng cấp từ 0.3.0).

Số finding: **blocker 0 · major 1 · minor 1 · nit 2.**

## Finding

### M1 · major · Ctrl/Cmd+Esc trong khung chat và `chat.resume` không dùng được

- **Vị trí:** `package.json:88` (`enablement` của `agentAccounts.chat.resume`), `package.json:161`, `package.json:167` (`when` của hai keybinding Ctrl/Cmd+Esc).
- **Vấn đề:** Bản 0.3.0 dùng `activeWebviewPanelId == agentAccounts.chat`, nên điều kiện đúng khi panel chat là editor đang hoạt động. D1 đổi thành `focusedView == agentAccounts.chatView`. VS Code không đặt `focusedView` khi focus nằm trong iframe của webview view, kể cả ngay sau lệnh `agentAccounts.chatView.focus`.
- **Bằng chứng:** Probe CDP chạy trên 1.106.0 và 1.151.1. Bấm chuột thật vào ô nhập của chat. Trong frame chat, `document.activeElement` là `TEXTAREA` và `hasFocus=true`. Kết quả:
  - Ctrl+Esc không mở QuickPick “Mở trò chuyện” ở cả hai trường hợp: sau khi bấm vào ô nhập và chỉ sau lệnh `.focus`.
  - Với cùng focus đó, F1 vẫn mở Command Palette. Như vậy phím vẫn được chuyển từ webview lên workbench. Gõ `Agent Accounts: ` cho thấy mọi lệnh khác trừ **“Mở phiên chat trong terminal”**: lệnh này bị lọc vì `enablement` sai.
  - Đối chứng: chỉ bỏ vế `focusedView == agentAccounts.chatView` ở bản sao manifest. Khi đó Ctrl+Esc mở picker từ khung chat và Palette hiện “Mở phiên chat trong terminal”.
  - Vì không còn keybinding hay menu nào khác gọi lệnh này, `chat.resume` không có lối vào nào trong UI. Điều này trái với §2 của PLAN-chat-ui và yêu cầu “Ctrl/Cmd+Esc … `chat.resume` đều reveal view rồi mở tab đúng”.
  - Integration chỉ thử Ctrl+Esc từ editor (`interact.mjs` `shortcut-*`), nên không bắt được lỗi.
- **Cách sửa đề xuất:**
  1. Dùng context key riêng thay cho `focusedView`. Webview gửi `focus` (true/false) từ `window` `focus` và `blur` (`webview/chat.tsx`). Thêm message này vào `validate`. Host gọi `setContext('agentAccounts.chatFocus', value && this.view === view)` và đặt lại `false` khi view ẩn hoặc dispose. Keybinding dùng `… && (editorTextFocus || focusedView == agentAccounts.sidebar || agentAccounts.chatFocus)`.
  2. Không gắn `chat.resume` với focus vì Palette lấy focus khỏi webview. Dùng `isWorkspaceTrusted && agentAccounts.chatVisible`, với key đặt theo `resolveWebviewView`, `onDidChangeVisibility` và `onDidDispose`. Cũng có thể chỉ dùng `isWorkspaceTrusted` vì `resume()` đã focus view và tự bỏ qua khi tab hiện tại không resume được.
  3. Thêm integration: bấm vào textarea chat, nhấn Ctrl+Esc rồi chờ picker. Mở Palette từ chat và kiểm tra có “Mở phiên chat trong terminal”.
- *Ghi chú (không tính là finding, có từ trước D1):* vế `focusedView == agentAccounts.sidebar` cũng không bao giờ đúng khi focus nằm trong webview tài khoản. Probe cho thấy Ctrl+Esc từ sidebar không mở picker trên cả hai bản. Có thể sửa cùng lúc theo cách 1.

### m1 · minor · Nâng cấp từ 0.3.0 để lại tab editor “Agent Chat” trống vĩnh viễn

- **Vị trí:** `package.json:28` (bỏ `onWebviewPanel:agentAccounts.chat`) và phần xóa `src/chat/serializer.ts`. Không có bước dọn tương ứng trong `src/extension.ts:29-58`.
- **Vấn đề:** Nếu 0.3.0 đang mở panel chat lúc đóng hoặc reload cửa sổ, VS Code lưu một editor webview `mainThreadWebview-agentAccounts.chat`. Sau khi lên D1, không còn reviver cho viewType này. VS Code khôi phục tab ở trạng thái chờ revive và giữ nó qua các lần reload cho đến khi người dùng tự đóng.
- **Bằng chứng:** Probe trên 1.106.0 và 1.151.1. Lượt 1 tạo panel `agentAccounts.chat` có serializer, mô phỏng 0.3.0. Lượt 2 sau reload không có serializer. `tabGroups` còn `["Agent Chat", TabInputWebview, "mainThreadWebview-agentAccounts.chat"]`, và ảnh chụp cho thấy editor “Agent Chat” trống ở nhóm chính, cạnh Agent Chat mới ở Secondary Side Bar. Người dùng dễ nhầm đó là chat cũ bị hỏng.
- **Cách sửa đề xuất:** Khi activate, đóng các tab webview cũ mà không cần serializer:
  ```ts
  const stale = window.tabGroups.all.flatMap(g => g.tabs).filter(t =>
    t.input instanceof TabInputWebview && t.input.viewType.endsWith('agentAccounts.chat'))
  if (stale.length) void window.tabGroups.close(stale)
  ```
  Thêm một dòng vào CHANGELOG nhắc người dùng đóng tab “Agent Chat” cũ nếu tab còn sót, chẳng hạn khi extension chưa activate. Cách này vẫn giữ cutover sạch: không có `registerWebviewPanelSerializer` hay `onWebviewPanel:`.

### n1 · nit · Mỗi lần hiện view lại gửi snapshot toàn bộ lịch sử

- **Vị trí:** `src/chat/view.ts:231-237` và `src/chat/view.ts:263`.
- **Vấn đề:** Khi view bị ẩn, `send()` bỏ mọi patch. Khi hiện lại, view gửi snapshot của tất cả tab và `project()` lại toàn bộ item. Với `retainContextWhenHidden: true`, webview vẫn sống và vẫn nhận `postMessage` khi ẩn (ChatUi vẫn post `editor`/`submitted` lúc ẩn). Vì vậy, mỗi lần bấm Ctrl+Alt+B, host phải tính lại và gửi lại toàn bộ transcript của mọi tab. Bản 0.3.0 không làm vậy. Nháp vẫn được giữ (`ChatState.receive` giữ `text`), nên lỗi chỉ ảnh hưởng hiệu năng với phiên dài.
- **Cách sửa đề xuất:** Ở `send()`, chỉ kiểm `this.ready && this.view` và vẫn gửi patch khi view ẩn. Bỏ `this.send()` trong `onDidChangeVisibility`, chỉ giữ `flushSelection()`. Snapshot đầy đủ vẫn được gửi khi webview mới gửi `ready`.

### n2 · nit · Chưa có test cho bước cấp trust lúc đang chạy

- **Vị trí:** `src/extension.ts:33-38` (`onDidGrantWorkspaceTrust` và map `waiting`).
- **Vấn đề:** Đây là đường mã mới: view đã resolve bằng thông báo trust được resolve lại bằng provider thật. Integration chỉ kiểm Restricted Mode chặn agent, chưa kiểm bước chuyển sang trusted.
- **Bằng chứng:** Probe tạm trong lượt Restricted Mode mở `workbench.trust.manage`, bấm “Trust” và chờ `isTrusted=true`. Sau đó `agentAccounts.openChat` đã được đăng ký. Frame sidebar hiện UI tài khoản thật, frame chat hiện nút “Phiên mới”. Mã hiện tại chạy đúng, chỉ thiếu test hồi quy.
- **Cách sửa đề xuất:** Đưa đúng các bước trên vào nhánh `RESTRICTED` của `test/integration/suite.cjs`. CLI giả đang `exit 2` khi `RESTRICTED`, nên sau khi trust chỉ cần kiểm UI, không cần chạy agent.

## Kiểm tra theo yêu cầu

| # | Hạng mục | Kết quả |
|---|---|---|
| 1 | Cutover sạch | Đạt. `rg` trong `src/`, `webview/`, `test/`, `package.json` và README không còn `createWebviewPanel`, `registerWebviewPanelSerializer`, `ViewColumn.Beside`, `activeWebviewPanelId`, `onWebviewPanel:` hay câu nói chat là panel/editor. Các chỗ còn lại nằm trong tài liệu lịch sử (`PLAN*.md`, `spikes*`, `bench-*`). Webview bỏ `setState`. `serializer.ts` và `chatPanel.test.ts` đã bị xóa. Chỉ còn tác dụng phụ ở m1. |
| 2 | Manifest | Đạt. `viewsContainers.secondarySidebar` có `agentChat` (icon `media/chat.svg`, đã thêm vào `.vscodeignore` và có trong VSIX), view `type: webview` `agentAccounts.chatView`, `engines ^1.106.0`, `@types/vscode ~1.106.0`. Lockfile dùng 1.106.1 và khớp specifier. `vsce package` không báo lệch engine. Integration kiểm DOM `.part.auxiliarybar [id="workbench.view.extension.agentChat"] .view-agentAccounts-chatView` trên 1.106.0 và stable. Ảnh probe cho thấy tab “AGENT CHAT” trong thanh bên phải, cạnh “CHAT”. `enablement`/`when` có `isWorkspaceTrusted` ở mọi lệnh, menu và keybinding. Riêng `focusedView == agentAccounts.chatView` sai (M1). |
| 3 | Vòng đời | Đạt. `retainContextWhenHidden: true` (`extension.ts:57`, unit `activate.test.ts`). `restore()` chỉ chạy một lần nhờ cờ `restored`. Resolve lại chỉ gắn webview mới, không tạo `Session` mới. Mutation “bỏ cờ `restored`” làm 3/4 test `chatView.test.ts` đỏ. Ẩn rồi hiện vẫn giữ PID agent (integration `hidden`/`visible`). Probe `vscode.moveViews` đưa view sang Explorer: webview được resolve lại, vẫn cùng PID và tab “Sẵn sàng”. Xóa tài khoản dừng tiến trình (integration `remove-chat` sau reload, `/proc/<pid>` biến mất). Restricted Mode: chỉ đăng ký các lệnh view (`*.focus/open/…`). CLI giả không bị gọi, và mọi lệnh của extension đều có `enablement: isWorkspaceTrusted`. Message webview vẫn qua `validate`, và trust được kiểm ở `onDidReceiveMessage`. |
| 4 | Khôi phục sau reload | Đạt. `ChatTabs` đọc cả `{tabs, active}` lẫn mảng của 0.3.0 (unit). Bản ghi bị loại khi owner, cwd, id/sessionId sai hoặc tab/phiên trùng. Integration khôi phục đúng hai phiên và tab đang chọn. Probe đếm số lần spawn trước và sau reload: tăng đúng 1 cho 1 tab, tức `session/load` một lần. Mutation đưa `sessionId = load` về sau `await launch` làm test reload đỏ. Dữ liệu lưu gồm UUID tab, UUID active, hash owner, cwd và sessionId. Không có token hay email. cwd là dữ liệu cần thiết và đã có từ 0.3.0. Tài khoản đã xóa hoặc cwd không còn bị lọc khi restore và bị ghi đè ở lần `save()` sau. |
| 5 | Lối vào | Đạt một phần. Tên tài khoản, nút 💬, Alt+K (`chat-ui-selection`), Ctrl+Esc từ editor, nút editor title và lần mở đầu khi view chưa từng resolve đều hoạt động. `focus()` gọi `restore()` sau `.focus`, selection chờ `ready`. **Ctrl+Esc trong chat và `chat.resume` hỏng (M1).** |
| 6 | Bề ngang 300 px | Đạt. Integration kiểm `innerWidth ≤ 300`, nav cuộn ngang và không phần tử nào tràn. Chiều rộng thực tế: 300 px trên 1.106.0, 290 px trên 1.151.1. Ảnh probe không có thanh cuộn ngang. |
| 7 | Test và tiến trình | Đạt. Test mới bắt được bug thật (hai mutation ở trên đều làm test đỏ). Integration và VSIX xanh trên hai bản, `checkProcesses` không báo tiến trình sót. Sau khi chạy xong, `ps` không còn VS Code/Xvfb/agent giả và không còn `/tmp/agent-host-*`. Còn thiếu test cho M1 và cho bước cấp trust (n2). |

## Kết quả lệnh

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | Đạt |
| `pnpm lint` | Đạt |
| `pnpm test` | Đạt: 24 tệp, 202 đạt, 1 bỏ qua |
| `pnpm build` | Đạt |
| `xvfb-run -a pnpm test:integration` | Đạt: `PASS 1.106.0 source …`, `PASS 1.106.0 · Restricted Mode`, `PASS 1.151.1 source …`, `PASS 1.151.1 · Restricted Mode` |
| `vsce package` + `test/integration/vsix.mjs` (bản sao tạm) | Đạt: 1.369.671 byte, VSIX đạt trên 1.106.0 và 1.151.1, kể cả Restricted Mode |
| Probe M1 (Ctrl+Esc, Palette, đối chứng bỏ `focusedView`) | Lỗi tái hiện trên cả hai bản. Đối chứng đạt. |
| Probe m1 (tab 0.3.0 cũ sau reload) | Lỗi tái hiện trên cả hai bản |
| Probe di chuyển view, reload sau di chuyển, cấp trust | Đạt |
| Mutation `session.ts` / cờ `restored` | Test đỏ như mong đợi |
