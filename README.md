# Agent Accounts

Theo dõi hạn mức Claude Code, Codex và Antigravity trong cùng một thanh bên của VS Code. Chọn tài khoản để mở CLI trong terminal bên phải. Mỗi tài khoản có thể dùng nhiều tab.

> **Chỉ dùng cá nhân hoặc nội bộ. Không phát hành lên Marketplace hoặc phân phối lại công khai.** VSIX chứa cả hai adapter ACP. Tệp `dist/agents/claude.mjs` chứa mã Claude Agent SDK của Anthropic, “All rights reserved”. Xem `ThirdPartyNotices.txt` trong gói để biết điều khoản từng thành phần.

## Cài đặt

1. Dùng VS Code từ **1.95.0**. Với Remote SSH, WSL hoặc Dev Container, cài extension và CLI ở máy chạy workspace. Extension tắt trong Restricted Mode.
2. Cài những CLI cần dùng theo hướng dẫn [Claude Code](https://code.claude.com/docs/en/setup), [Codex](https://developers.openai.com/codex/cli/) hoặc [Antigravity](https://antigravity.google/docs/cli/). Kiểm tra lệnh tương ứng có trong PATH của VS Code. Sau khi đổi PATH, có thể cần khởi động lại VS Code.
3. Trong Extensions, chọn **⋯ → Install from VSIX…** rồi chọn gói vừa đóng từ mã nguồn theo hướng dẫn cuối trang. Bản 0.2.0 đã phát hành dùng Agent Terminal. Agent Chat hiện là bản xem trước, số phiên bản sẽ đổi khi phát hành.
4. Chọn biểu tượng **Agent Accounts** ở thanh hoạt động bên trái. Bấm **+**, chọn nhà cung cấp và nhập tên dễ nhận biết. Tránh dùng email hay bí mật làm tên vì tên xuất hiện trên tab và được lưu vào cấu hình tài khoản.

## Dùng thanh bên

- Chọn tên hoặc ▶ để mở CLI trong terminal VS Code bên phải. Giữ Shift khi nhấn để tạo tab mới.
- Mở thư mục tin cậy rồi dùng **Agent Accounts → Mở trò chuyện** hoặc Ctrl+Esc (Cmd+Esc trên macOS) để chọn tài khoản cho Agent Chat. Alt+K thêm vùng chọn vào ô nhập để bạn kiểm tra trước khi gửi.
- Mỗi nhóm có thể thu gọn. Chọn **Thủ công** để đổi thứ tự trong nhóm bằng **⋯ → Đưa lên / Đưa xuống** hoặc Alt+↑/↓ khi đang chọn tài khoản. **Gần cạn nhất** ưu tiên phần trăm đã dùng cao nhất trong các hạn mức đang bật.
- Chấm màu biểu thị trạng thái cập nhật. Số cạnh biểu tượng terminal đếm các phiên còn chạy. Mỗi thanh biểu thị **phần trăm đã dùng**, cảnh báo từ 80% và báo cạn ở 100%. Sau dấu · là giờ địa phương, kèm ngày và tháng nếu khác hôm nay. Đếm ngược cập nhật mỗi 30 giây và dùng ngày, giờ khi còn từ 24 giờ. Khi chỉ có số lượng còn lại, giao diện hiển thị con số đó.
- Bấm ⟳ ở dòng tài khoản để cập nhật riêng, hoặc ở đầu danh sách để kiểm tra lại CLI và cập nhật tất cả. Khi lỗi, số liệu cũ có thể được giữ lại. Làm mới thủ công bỏ qua thời gian chờ khi gặp lỗi.
- Thanh trạng thái hiển thị hạn mức gần cạn nhất của tài khoản trong terminal đang chọn. Nếu thiếu dữ liệu, extension chọn trên toàn bộ danh sách. Bấm vào đó để mở thanh bên.
- **⋯** còn có đổi tên, đăng nhập lại, mở thư mục home riêng và xóa. Chỉ xóa khỏi danh sách sẽ giữ nguyên home. Nếu chọn xóa cả home riêng, dữ liệu đăng nhập và lịch sử trong đó có thể mất vĩnh viễn. Extension đóng các terminal liên quan trước khi xóa. Không có tùy chọn xóa home của **System default**.

Muốn đổi phím mở terminal, tìm `agentAccounts.openTerminal` trong Keyboard Shortcuts.

Trên Windows, nếu đối số có `%` hoặc `!`, hãy dùng PowerShell thay cho cmd. Với shim .cmd/.bat của lệnh nền, cần đường dẫn không chứa hai ký tự này. PowerShell cũ có thể làm sai đối số rỗng, chứa nháy kép hoặc có khoảng trắng và kết thúc bằng dấu gạch chéo ngược. Extension từ chối các đối số đó.

Nếu Windows không cho tạo symlink, file cấu hình chia sẻ của Claude chỉ được sao chép lần đầu. Các thay đổi tiếp theo ở file nguồn sẽ không tự đồng bộ.

Sau khi đăng nhập, extension kiểm tra hạn mức một lần khi cửa sổ VS Code có focus, kể cả khi tắt cập nhật nền. Nếu đang trong thời gian chờ sau lỗi, lượt kiểm tra sẽ đợi hết hạn chờ. Khi terminal thiếu Shell Integration, hãy chuyển sang terminal khác hoặc đóng tab sau khi đăng nhập xong. Khi đã có dữ liệu, thanh bên giữ nguyên nội dung trong lúc kiểm tra và hiện tuổi dữ liệu theo phút, giờ hoặc ngày nếu quá một chu kỳ cập nhật.

## Quyền trong Agent Chat

CLI tự chạy lệnh và sửa tệp theo chế độ quyền, quyết định của bạn và sandbox của CLI. Kiểm tra kỹ trước khi cho phép. Thay đổi ngoài trình soạn thảo có thể không hoàn tác được trong VS Code. Với Codex, từ chối có thể hủy cả lượt. **Luôn cho phép** có thể thay đổi quy tắc cho các phiên sau.

Claude Code cần phiên bản từ 2.1.327. Adapter tự gọi `claude auth status --json` khi kết nối và đầu mỗi lượt, có thể ghi cấu hình và bản sao lưu. Codex cài qua npm cần `node` trong PATH của VS Code. **Mở trong terminal** đóng tab chat rồi mở lại phiên Claude hoặc Codex ở đúng thư mục. Với Codex cô lập, thao tác này luôn dùng `--no-daemon`.

## Dữ liệu và quyền truy cập

Agent Chat lưu khóa tab ngẫu nhiên, mã phiên ACP, thư mục làm việc và dấu vân tay của tài khoản (hàm băm của nhà cung cấp, mã cục bộ và home) trong `workspaceState` để khôi phục khi tải lại cửa sổ. Webview chỉ lưu khóa tab và tab đang chọn. Khi bạn đóng panel, extension xóa các bản ghi khôi phục. Nội dung trò chuyện không nằm trong các bản ghi này. CLI có thể lưu lịch sử riêng trong home tài khoản và chạy công cụ với quyền của bạn. Đóng panel không xóa lịch sử của CLI.

Extension lưu tên, nhà cung cấp, mã cục bộ, đường dẫn home riêng, thứ tự và gói dịch vụ cùng bộ nhớ đệm hạn mức trong `globalState`. Email chỉ ở bộ nhớ phiên, được gửi tới thanh bên để hiển thị. **Extension không lưu token** vào metadata, bộ nhớ đệm, log hoặc webview. CLI quản lý credential trong home hay kho bảo mật của chính nó. Trên POSIX, thư mục riêng dùng quyền `0700`. Gỡ extension không xóa home tài khoản.

**System default** dùng phiên mặc định trên máy chạy extension. Các biến như `CLAUDE_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR` và `CODEX_HOME` kế thừa từ Orca được gỡ trước khi gọi CLI. Thanh bên chỉ cảnh báo tên biến. Khi mở terminal để đăng nhập lại với System default, CLI có thể đổi phiên mặc định.

Extension không tự yêu cầu làm mới OAuth. Claude dùng API hạn mức chưa công khai. Nếu nhận HTTP 401, extension chờ credential thay đổi hoặc bạn làm mới thủ công. Với HTTP 429, thời gian chờ tăng từ 1 đến 30 phút, Retry-After có thể kéo dài đến 6 giờ. Có thể tắt cập nhật nền theo từng nhà cung cấp. Các CLI có thể tự lưu trạng thái khi được chạy.

## Codex

- Chọn **Codex** để tạo home riêng. Hoàn tất `codex login` trong terminal. Chọn **Codex · System default** để dùng phiên mặc định. Hạn mức cần tài khoản ChatGPT. Các kiểu đăng nhập khác có thể hiện “Không khả dụng”.
- Các tab cùng tài khoản cô lập dùng chung `CODEX_HOME` của tài khoản đó và nhận bản sao `~/.codex/config.toml` nếu có. Bản sao có thể thay thế chỉnh sửa riêng. Kiểm tra cấu hình nguồn trước khi chia sẻ, nhất là các thiết lập MCP và thông tin nhạy cảm.
- Mặc định, tài khoản cô lập chạy với `--no-daemon` trong terminal tích hợp. Bật `agentAccounts.codex.useDaemon` để cho phép daemon dùng chung. **System default** giữ hành vi mặc định của CLI.
- Giao thức hạn mức dựa trên Codex CLI 0.179.0. Extension chạy `codex app-server` với `refreshToken: false`. Chính app-server có thể ghi SQLite, log và làm mới phiên khi đọc quota. Nếu muốn tránh gọi nền cùng lúc với CLI, tắt `agentAccounts.codex.usagePolling`. Nút làm mới thủ công vẫn gọi app-server.

## Claude Code

Giao thức tham chiếu Claude Code 2.1.337. Chọn **Claude · System default** để đọc phiên mặc định. Chọn **Claude** để tạo home riêng và chạy `claude auth login` trong terminal. `agentAccounts.claude.shareConfig` mặc định bật, chia sẻ settings.json, CLAUDE.md, agents, commands, skills và plugins nếu có. Các liên kết dùng chung nên chỉnh sửa có thể ảnh hưởng cấu hình gốc. Extension không làm mới OAuth. Khi phiên hết hạn, mở CLI để xử lý rồi bấm **Làm mới**.

Parser đã được kiểm tra với mẫu HTTP 200 thật đã lọc dữ liệu riêng (M1). Bộ kiểm thử dùng fixture cục bộ, không cần gọi lại API.

## Antigravity và kiểm chứng M2

Chọn **Antigravity · System default** để dùng phiên agy hiện tại trên máy chạy extension. Shell và agy giữ HOME hiện tại. Hạn mức cần agy từ 1.5.22 trở lên. Nếu tài khoản chưa đủ điều kiện, sidebar báo **Không đủ điều kiện**. agy không cung cấp email hay gói qua lệnh kiểm tra đăng nhập. Chế độ Gemini API key không hỗ trợ xem hạn mức.

**Tài khoản cô lập đang tắt mặc định.** Chưa kiểm chứng agy có ghi đè phiên trong keyring khi đăng nhập bằng HOME riêng hay không. Đừng bật thử nghiệm nếu chưa kiểm tra thành công cả hai trường hợp dưới đây. Windows hiện chỉ hỗ trợ System default.

### Kiểm tra trên Linux

1. Dùng terminal tương tác trên máy có agy, Bash, jq, dbus-run-session, gnome-keyring-daemon và busctl. Chuẩn bị tài khoản thử đủ điều kiện khác tài khoản mặc định. Ghi nhớ phiên mặc định để kiểm tra lại sau khi chạy.
2. Trong thư mục dự án hoặc thư mục extension, chạy `bash scripts/verify-agy-isolation.sh`. Cần Secret Service đang chạy, sha256sum và timeout. Script so sánh dấu vân tay tệp và danh sách item trước/sau, không đọc secret qua D-Bus và không chạy agy với HOME thật. Danh sách item không phát hiện được mọi thay đổi nội dung tại chỗ, nên vẫn cần đối chiếu phiên mặc định. Hai lượt đăng nhập dùng HOME tạm và `--no-browser`. Tự mở URL trong trình duyệt quen dùng và chọn cùng tài khoản thử ở cả hai lượt. Không ghi log terminal, không chia sẻ URL hay mã xác minh.
3. Lượt không có D-Bus cần trạng thái 1 trước login, 0 sau login, đọc được quota và home thứ hai vẫn trả 1. Lượt có D-Bus phải dùng keyring dùng một lần, trạng thái chuyển từ 1 sang 0, đọc được quota và keyring không đổi. Cả hai lượt cần tệp phiên dưới `.gemini/antigravity-cli` của home thử. Script dừng server thử và xóa thư mục tạm khi thoát.
4. Đối chiếu các số quota với tài khoản đã chọn trong trình duyệt. Kiểm tra trạng thái và danh tính mặc định trước và sau đều giống nhau. Nếu có lỗi hoặc không chắc chắn, giữ setting tắt. Chỉ sau khi đạt M2 mới bật `agentAccounts.antigravity.isolatedAccounts` trong cài đặt máy rồi chọn **Antigravity** để thêm tài khoản riêng.

### HOME và cấu hình dùng chung

Chỉ agy và công cụ con nhận HOME, XDG riêng và `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`. Shell vẫn đọc cấu hình cũ. Cấu hình agy, MCP, Git và SSH trong công cụ con có thể khác phiên mặc định. `agentAccounts.antigravity.linkHomeEntries` mặc định liên kết `.gitconfig` và `.config/git`. Chỉ thêm `.ssh` nếu chấp nhận cho công cụ con truy cập **toàn bộ thư mục SSH**. Chỉnh sửa qua liên kết ảnh hưởng tệp gốc. Thay đổi danh sách có hiệu lực khi tạo terminal mới. Tắt thử nghiệm không tự đóng terminal đang chạy. Khi xóa tài khoản riêng, extension dừng server agy trong HOME đó trước khi xóa.

> **Chỉ dùng cá nhân hoặc nội bộ. Không phát hành lên Marketplace hoặc phân phối lại công khai.** VSIX chứa cả hai adapter ACP. Tệp `dist/agents/claude.mjs` chứa mã Claude Agent SDK của Anthropic, “All rights reserved”. Xem `ThirdPartyNotices.txt` trong gói để biết điều khoản từng thành phần.

## Cài đặt trong VS Code

Tìm `agentAccounts` trong Settings. Các khóa bên dưới đều có tiền tố `agentAccounts.`.

| Khóa | Mặc định | Tác dụng |
|---|---|---|
| `homeRoot` | `~/.agent-accounts` | Home mới nằm dưới thư mục nhà cung cấp theo mã cục bộ. Tải lại cửa sổ sau khi đổi. Tài khoản cũ vẫn giữ đường dẫn ban đầu. |
| `chat.enterToSend` | `true` | Gửi bằng Enter. Khi tắt dùng Ctrl+Enter hoặc Cmd+Enter. |
| `chat.editorContext` | `true` | Cho phép gợi ý tệp và vùng chọn trong thư mục chat. |
| `chat.logTraffic` | `false` | Ghi chiều và tên thao tác ACP, bỏ nội dung và mã định danh. |
| `terminal.reuseExisting` | `true` | Chọn lại tab CLI đã mở. |
| `usage.refreshIntervalMinutes` | `10` | Số phút giữa các lần cập nhật khi cửa sổ có focus, tối thiểu 3. |
| `claude.usagePolling` | `true` | Cập nhật nền Claude. |
| `codex.useDaemon` | `false` | Cho phép dùng daemon khi chạy Codex với tài khoản riêng. |
| `codex.usagePolling` | `true` | Cập nhật nền Codex. |
| `antigravity.usagePolling` | `true` | Cập nhật nền agy. |
| `claude.shareConfig` | `true` | Chia sẻ các mục cấu hình cho phép khi tạo tab. Tắt tùy chọn không tự gỡ liên kết Claude đã tạo. |
| `antigravity.isolatedAccounts` | `false` | Bật nhánh thử nghiệm sau khi kiểm chứng M2. |
| `antigravity.linkHomeEntries` | `[".gitconfig", ".config/git"]` | Danh sách chia sẻ. Có thể thêm `.ssh`. |

## Phát triển và đóng gói

Dùng Node.js 26 và pnpm. Từ thư mục gốc, chạy các lệnh sau.

```sh
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm package
```

`pnpm package` tạo VSIX nội bộ ở thư mục gốc. Giữ `"private": true` trong manifest. Khi đổi phiên bản phụ thuộc, đối chiếu mã trong bundle với `ThirdPartyNotices.txt` trước khi đóng gói lại.

Các lệnh sau chạy trên Linux với Xvfb, Bash và CLI giả trong HOME tạm. Bộ kiểm thử mở VS Code thật với cổng DevTools cục bộ tạm thời. Chỉ chạy trên máy phát triển đáng tin cậy.

```sh
xvfb-run -a pnpm test:integration
xvfb-run -a pnpm test:visual
xvfb-run -a pnpm test:vsix
```

Integration và kiểm thử VSIX chạy trên 1.95.0 và stable. Dùng `VSCODE_VERSION` để chọn một bản. Mỗi lượt có thư mục dữ liệu và extension riêng, chạy trên X11. Lệnh chụp ảnh dùng Noto Sans Mono và dữ liệu mô phỏng. Lệnh cuối cài VSIX vừa đóng gói, kiểm tra phiên bản, mở terminal, kiểm tra chat với agent giả và dọn tiến trình.

### Kiểm tra thủ công trước khi dùng bản nội bộ

- Trong VS Code thử nghiệm với thư mục dữ liệu, extension và home riêng, thêm lần lượt **Claude** và **Codex** bằng tài khoản thử. Hoàn tất đăng nhập trong trình duyệt rồi quay lại VS Code. Kiểm tra email, gói, hai hạn mức 5 giờ và tuần, thời điểm reset và tab terminal bên phải. Thử cả khi tắt cập nhật nền. Chỉ ghi kết quả đạt hay lỗi, không chia sẻ thông tin tài khoản.
- Trên macOS, kiểm tra quyền đọc Keychain của phiên thử. Trên Windows, kiểm tra mở và đóng terminal bằng cmd và PowerShell, xóa home thử trong lúc đọc quota và chia sẻ cấu hình khi thiếu quyền tạo symlink.
- Trong Remote SSH hoặc WSL, kiểm tra CLI chạy ở máy workspace và **Mở thư mục home** trỏ đúng thư mục trên máy đó. Các kiểm tra này độc lập với M1 và M2.
