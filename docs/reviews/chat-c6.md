# Review C6 · Tích hợp và đóng gói 0.3.0 (`37ae4a3..e606201`) · 2026-12-21

Người review: Claude Opus 5.5. Phạm vi: `git diff 37ae4a3..HEAD` (bỏ qua file review), gồm `f20396a feat(chat-c6)` và `e606201 fix(chat-claude)` (N1 của [review merge](chat-merge.md)), cùng `agent-accounts-0.3.0.vsix` ở gốc repo. Đối chiếu với [PLAN-chat](../PLAN-chat.md) §3 (dòng “Refresh usage sidebar sau mỗi turn”), §8 (C6), §11 và [hợp đồng](../chat-contracts.md). `ACP/` = `node_modules/@agentclientprotocol/claude-agent-acp/dist/`. Kiểm tra chạy trực tiếp trong `/home/thangnd11/Projects/tui`. Chỉ dùng agent giả, CLI giả và `.vscode-test` với user-data/extensions tạm. Không chạy CLI hay adapter thật, không gửi prompt, không đụng credential hay daemon, không cài vào VS Code thật.

## Kết luận

**Sẵn sàng cài 0.3.0 cho chủ dự án dùng cá nhân trên Linux x64.** Không có blocker, major hay minor. Toàn bộ lệnh kiểm tra đều đạt, gồm integration và VSIX trên VS Code 1.95.0 và stable 1.151.1. VSIX trong repo khớp từng byte với bản build từ HEAD. Hai nit ghi bên dưới không chặn việc cài.

Hạng mục C6 đều đã làm và khớp README:

- **Mở chat/terminal.** `agentAccounts.defaultOpenMode` (`chat` | `terminal`, mặc định `chat`) điều khiển ba đường: bấm tên tài khoản (`webview/components/AccountRow.tsx:48-50`, Shift+bấm vẫn mở terminal mới), Ctrl/Cmd+Esc và nút editor/title. Hai cặp keybinding/menu loại trừ nhau theo `config.agentAccounts.defaultOpenMode` (`package.json` `contributes.keybindings`, `menus.editor/title`). Nút 💬 luôn gọi `openChat`, ▶ luôn mở terminal. Message `openChat` từ sidebar được `validate` kiểm `accountId` (`src/ui/protocol.ts:68`) và đi vào `panel.open` (`src/extension.ts:242`). Đổi setting kích hoạt `update()` qua `onDidChangeConfiguration` (`src/extension.ts:268-270`).
- **Chấm đang chạy.** `Session.running` = `running | permission` (`src/chat/session.ts:54`). Panel phát `onActivity` khi trạng thái của một tab đổi, và khi đóng một tab đang bận (`src/chat/panel.ts:103-110,261`). `state()` gộp mọi tab của tài khoản (`panel.isRunning`). Một tab vẫn bận thì chấm còn sáng khi đóng tab khác (unit `chatPanel.test.ts`). Integration kiểm chấm bật và tắt qua lượt có thẻ quyền, từ chối và dừng.
- **Một lịch refresh sau lượt.** `Session` gọi `turnEnded` trong `finally` của mọi lượt, kể cả lượt hủy, lượt lỗi hoặc lượt có return sớm (`session.ts:319-327`). Panel chuyển tiếp sang `usage.turnEnded(account.id)`. `UsageService` giữ `afterTurn` theo tài khoản: mỗi lượt đặt lại mốc `now + 30 s` (debounce và gộp mọi tab), mốc này đi qua cùng một timer với poll, backoff và đóng terminal (`src/core/usageService.ts:118-122,155-193`). `retry.at` được ưu tiên trước mọi mốc khác, nên vẫn giữ backoff. Thiếu focus thì chờ có focus lại. Tắt polling hoặc workspace chưa tin cậy thì xóa mốc (`:171-173`). Một lần đọc bắt đầu sau lượt (tự động hay thủ công) sẽ thay mốc này (`:242`). Lượt kết thúc trong lúc đang đọc vẫn được đọc lại sau 30 s. Đã xóa hẳn `src/providers/antigravity/turnUsage.ts`, nhánh `turn` của agy và lệnh refresh thủ công riêng. Không còn tham chiếu nào trong `src/` hay trong `dist/extension.cjs` của VSIX, nên không còn chạy song song hai lịch.
- **Workspace Trust.** Giữ `untrustedWorkspaces.supported: false` và bổ sung `description`. Lệnh, menu và phím tắt đều có `isWorkspaceTrusted`. `panel.open` kiểm lại trust sau QuickPick (`panel.ts:93`). `enabled` của polling cũng kiểm trust.
- **README/CHANGELOG/version.** `version` 0.3.0, `private: true`. CHANGELOG có mục `0.3.0 · 2026-12-21` và chuyển các ghi chú Unreleased vào đó. README tiếng Việt có cảnh báo “Chỉ dùng cá nhân…”, bảng thao tác, mục sidebar và bảng cài đặt khớp với mã (từng dòng đã đối chiếu ở trên). VSIX dùng `dist/README.md` đã bỏ khối ảnh review (`esbuild.mjs`, `--readme-path`).
- **ThirdPartyNotices.** Đã đối chiếu metafile esbuild của cả năm entry với các module gộp sẵn trong `codex-acp/dist/index.js`:
  - `claude.mjs` = claude-agent-acp, `@agentclientprotocol/sdk`, `@anthropic-ai/claude-agent-sdk` 0.3.347, diff, zod.
  - `codex.mjs` = codex-acp, cùng sdk, cross-spawn, isexe, which, path-key, shebang-*, open/default-browser/…/wsl-utils, vscode-jsonrpc, diff, zod.
  - `extension.cjs` = sdk, diff, zod.
  - `chat.js` = preact, markdown-it 14.3.4, linkify-it 5.0.4, mdurl 2.1.0, uc.micro 2.1.0, punycode.js 2.3.1, entities 4.5.0, highlight.js 11.13.0, codicons 0.0.36.
  - `main.js` = preact, codicons.

  Mọi gói và phiên bản đều có mục tương ứng kèm giấy phép đầy đủ: MIT, BSD-2/3, ISC, Apache-2.0, CC-BY-4.0 cho codicons, và điều khoản “All rights reserved” của Claude Agent SDK. SDK không chứa `@license` của bên thứ ba khác. Các peer `@anthropic-ai/sdk` và `@modelcontextprotocol/sdk` không bị bundle.
- **`.vscodeignore` và nội dung VSIX.** Có 22 mục, 1.368.705 byte:
  - Manifest: `package.json`, `package.nls.json`.
  - Văn bản: `ThirdPartyNotices.txt`, `LICENSE.txt`, `changelog.md`, `readme.md`.
  - Script: `scripts/verify-agy-isolation.sh` (README dùng tới).
  - Ảnh: `media/icon.png`, `media/accounts.svg`.
  - `dist/extension.cjs`, `dist/agents/{claude,codex}.mjs`.
  - `dist/webview/{main,chat}.{js,css}`, `codicon-*.ttf` và ba logo SVG.

  Không có test, agent giả, fixture, `.map`, `docs/` hay ảnh review. `readme.md` không còn liên kết tới `docs/reviews/`.

**N1 NotebookEdit.** Mã sửa đúng. Thẻ có `title: 'NotebookEdit'` với `allow-with-updates` bị ẩn, chỉ còn `allow-once` và `reject` (unit `chatClaude.test.ts`, scenario `claude-notebook`, fake thoát mã 22 nếu nhận được quyền ghi). Bundle trong VSIX có `title==="NotebookEdit"`. Khi kiểm lại, tôi thấy finding gốc thực ra không xảy ra được với 0.118.1. Với client không phải AIR, `permissionToolCall` gửi `name: toolUse.name` (`ACP/tool-calls/renderer.js:208-210`). Schema `zToolCallUpdate` của SDK unstable mà host đang dùng có trường `name`. Probe trực tiếp `buildClaudePermissionPresentation({toolName:'NotebookEdit'})` trả về `{title:'NotebookEdit', kind:'other', name:'NotebookEdit'}`. Vì vậy điều kiện `name === 'NotebookEdit'` cũ đã bắt được thẻ này. Review merge đã probe trên kết quả của reporter thay vì trên toolCall của yêu cầu quyền. Điều kiện theo title giờ là lớp phòng thủ dư, vô hại. Chỉ có comment là sai (nit n1).

Số finding: **blocker 0 · major 0 · minor 0 · nit 2.**

## Finding

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| n1 | nit | `src/chat/agents/claude/index.ts:44-45` | Comment ghi “The adapter sends NotebookEdit as kind `other` without a tool name”. Với client không phải AIR, adapter 0.118.1 gửi `name` trong toolCall của `session/request_permission` (`ACP/tool-calls/renderer.js:208-210`), và `zToolCallUpdate` của `@agentclientprotocol/sdk/unstable` giữ `name` (`sdk/dist/v1/unstable/schema/zod.gen.js:315`). Probe adapter trả về `name:'NotebookEdit'`. Scenario `claude-notebook` cũng bỏ `name`, nên test chỉ kiểm dạng giả định. | Sửa comment cho đúng: title là lớp dự phòng khi thiếu `name`. Có thể thêm `name: 'NotebookEdit'` vào một biến thể của scenario để khớp dạng thật. Không cần đóng gói lại. |
| n2 | nit | `test/integration/vsix.mjs:8-12`, `README.md` mục “Phát triển và đóng gói” | `test:vsix` cài file `agent-accounts-<version>.vsix` có sẵn, không build và không so với nguồn. README gọi đây là “cài VSIX vừa đóng gói”. Nếu sửa mã mà quên `pnpm package` thì lệnh vẫn PASS trên VSIX cũ. Lần này tôi đã tự đối chiếu: 8 tệp bundle và README trong VSIX trùng SHA-256 với `pnpm build` tại HEAD. | Cho `vsix.mjs` so hash các tệp `dist/*` với các mục tương ứng trong VSIX rồi dừng nếu khác, hoặc ghi rõ trong README là phải chạy `pnpm package` ngay trước. |

### Rủi ro chưa thành finding

- **Tần suất đọc sau lượt.** Mốc sau lượt không có khoảng cách tối thiểu tính từ lần đọc trước. Nếu các lượt cách nhau hơn 30 s, mỗi lượt sẽ có một lần đọc nền. Đây đúng là spec (PLAN §3: “Refresh usage sidebar sau mỗi turn kết thúc (debounce 30 s, tôn trọng backoff v1)”). Với Claude, mỗi lần đọc gọi API hạn mức chưa công khai. Gặp 429 thì backoff 1–30 phút, Retry-After tối đa 6 giờ. Với Codex, mỗi lần đọc chạy `codex app-server` trong khi codex-acp của tab chat có thể vẫn đang chạy. README đã cảnh báo app-server có thể làm mới phiên và hướng dẫn tắt `codex.usagePolling`. Cần quan sát trên CLI thật (xem mục cuối).
- Nút editor/title chỉ hiện sau khi extension đã kích hoạt, vì context `agentAccounts.hasAccounts` được đặt lúc activate và không có `onStartupFinished`. Điều này đã có từ trước C6. Ctrl/Cmd+Esc vẫn kích hoạt được extension qua lệnh.
- Ở chế độ `chat`, nếu cửa sổ chưa mở thư mục, bấm tên tài khoản chỉ hiện cảnh báo thay vì mở terminal như 0.2.0. Đây là thay đổi có chủ ý và README có nêu. Shift+bấm hoặc ▶ vẫn mở terminal.

## Kết quả lệnh

Chạy tại `/home/thangnd11/Projects/tui`, HEAD `e606201`, Node 26.13.1. SHA-256 của VSIX không đổi trước và sau khi chạy (`sha256sum -c` OK).

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | Đạt |
| `pnpm lint` | Đạt |
| `pnpm test` | Đạt. 24 file, 201 test đạt, 1 bỏ qua (Windows) |
| `pnpm build` | Đạt, không cảnh báo |
| `xvfb-run -a pnpm test:integration` | `PASS 1.95.0 source …` và `PASS 1.151.1 source · activate · add · CLI recovery · openTerminal · reuse · Shift · chat tabs · permission · cancel · reload · cleanup · env · remove · simulated login · quota`, EXIT 0 |
| `xvfb-run -a pnpm test:vsix` | `VSIX · 1368705 bytes`. `PASS 1.95.0 VSIX …` và `PASS 1.151.1 VSIX …` (đã kiểm version, danh sách tệp, chỉ có `media/icon.png` là PNG, các mục ThirdPartyNotices, readme không chứa `docs/reviews/`), EXIT 0 |
| `unzip -l` + so SHA-256 với `dist/` sau khi build | 22 mục. `extension.cjs`, `agents/claude.mjs`, `agents/codex.mjs`, `webview/{chat,main}.{js,css}` và `readme.md` ↔ `dist/README.md` trùng hash. `package.json`, `package.nls.json`, `ThirdPartyNotices.txt` và `changelog.md` trùng nguồn |
| Metafile esbuild (xuất ra `/tmp`, đã xóa) | Danh sách gói bundle như mục Kết luận. Phiên bản trùng `ThirdPartyNotices.txt` |
| Probe `buildClaudePermissionPresentation` (NotebookEdit) | `{"title":"NotebookEdit","kind":"other","name":"NotebookEdit"}` |

Sau khi chạy, không còn tiến trình `.vscode-test`, Xvfb, xvfb-run hay agent giả nào. Không đụng tới VS Code thật của người dùng hay daemon Codex 445863/445954. Đã xóa các tệp tạm trong `/tmp`.

## Việc chủ dự án tự kiểm trên CLI thật

Cài bằng **Extensions → ⋯ → Install from VSIX…** với `agent-accounts-0.3.0.vsix`, tải lại cửa sổ rồi mở một thư mục tin cậy. Mỗi mục chỉ cần ghi đạt hoặc lỗi, không chia sẻ thông tin tài khoản.

1. **Cơ bản.** Trang Extensions báo 0.3.0. Sidebar hiển thị tài khoản cũ và hạn mức cũ. Bấm tên mở Agent Chat, 💬 mở chat, ▶ mở terminal, Shift+bấm tên mở terminal mới. Đổi `agentAccounts.defaultOpenMode` sang `terminal` thì tên, Ctrl+Esc và nút editor/title đều mở terminal. Đổi lại `chat`. Mở một thư mục chưa tin cậy (Restricted Mode) thì extension phải bị tắt.
2. **Claude, plan mode thật.**
   - Ở **Hỏi trước**, yêu cầu lập kế hoạch. Thẻ EnterPlanMode chỉ có cho phép một lần và từ chối. Chọn cho phép thì header chuyển **Kế hoạch** và phiên không bị ngắt.
   - Khi Claude gọi ExitPlanMode, thẻ chỉ còn “exit-plan-default” và từ chối. Chọn thì về **Hỏi trước**. Lượt tiếp theo không báo “Chế độ quyền đã thay đổi”.
   - Thử từ chối EnterPlanMode và hủy lượt ngay sau khi duyệt EnterPlanMode. Ghi lại nếu phiên bị ngắt (rủi ro fail-closed đã nêu ở review merge).
   - Thẻ Edit, Write hoặc NotebookEdit (sửa một `.ipynb`) không có lựa chọn “allow all edits during this session”.
   - Sau mỗi lượt, khoảng 30 s sau hạn mức sidebar cập nhật, không có 429 dồn dập trong kênh Output **Agent Accounts**. Chấm cạnh 💬 sáng khi đang trả lời hoặc chờ quyền, tắt khi xong.
3. **Codex.** Phiên bắt đầu ở **Chỉ đọc**. Thử một thẻ quyền, cả từ chối (có thể hủy lượt) lẫn cho phép một lần. `/status` gửi được. **Mở trong terminal** đóng tab chat rồi mở lại đúng phiên, tài khoản cô lập chạy với `--no-daemon`. Hạn mức cập nhật sau lượt. Sau vài lượt kèm lần đọc `app-server` nền, phiên chat và `codex` terminal vẫn đăng nhập, không bị đăng xuất hay báo token lỗi.
4. **Antigravity (System default).** Chat mở được, header có gói, hạn mức cập nhật khoảng 30 s sau lượt, nút **Mở trong terminal** bị khóa. Việc agy mở lại đúng lịch sử trong TUI (resume) vẫn chưa xác minh, và M2 (`antigravity.isolatedAccounts`) vẫn để tắt cho tới khi chạy `scripts/verify-agy-isolation.sh` thành công.
5. **Khôi phục.** Mở tab của cả ba CLI, gửi mỗi tab một lượt rồi **Developer: Reload Window**. Các tab phải nạp lại lịch sử, đúng tài khoản và thư mục. **Lịch sử phiên** liệt kê được phiên cũ.
6. **Xóa tài khoản trong lúc chat** (dùng tài khoản thử). Tab chat và terminal của tài khoản đóng trước khi xóa, không còn tiến trình adapter (`ps`).
