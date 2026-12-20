# Agent Accounts

Nhấn Ctrl+Esc (macOS dùng Cmd+Esc) trong sidebar hoặc terminal của Agent Accounts để mở terminal tài khoản. Muốn đổi phím, tìm `agentAccounts.openTerminal` trong Keyboard Shortcuts.

Trên Windows, nếu đối số có `%` hoặc `!`, hãy dùng PowerShell thay cho cmd. Với shim .cmd/.bat của lệnh nền, cần đường dẫn không chứa hai ký tự này. PowerShell cũ có thể làm sai đối số rỗng, chứa nháy kép hoặc có khoảng trắng và kết thúc bằng dấu gạch chéo ngược. Extension từ chối các đối số đó.

Nếu Windows không cho tạo symlink, file cấu hình chia sẻ của Claude chỉ được sao chép lần đầu. Các thay đổi tiếp theo ở file nguồn sẽ không tự đồng bộ.

Khi terminal thiếu Shell Integration, chuyển sang terminal khác hoặc đóng tab đăng nhập để cập nhật danh tính và hạn mức.

## Claude Code

Chọn **Claude · System default** để đọc phiên mặc định. Chọn **Claude** để tạo home riêng và chạy `claude auth login` trong terminal. `agentAccounts.claude.shareConfig` mặc định bật, chia sẻ settings.json, CLAUDE.md, agents, commands, skills và plugins nếu có. Các liên kết dùng chung nên chỉnh sửa có thể ảnh hưởng cấu hình gốc. Extension không làm mới OAuth. Khi phiên hết hạn, mở CLI để xử lý rồi bấm **Làm mới**.

### M1 chờ người dùng chạy script

Chưa có phản hồi 200 thật từ máy này. Parser hiện dựa trên mẫu công khai và Claude Code 2.1.337. Khi có phiên còn hạn, chạy `node scripts/capture-claude-usage.mjs` từ repo bằng Node 20.18 trở lên. Kiểm tra trước biến `CLAUDE_CONFIG_DIR` vì Orca có thể đặt sẵn biến này. Muốn dùng phiên mặc định trên POSIX, chạy `env -u CLAUDE_CONFIG_DIR node scripts/capture-claude-usage.mjs`. Trên macOS script đọc Keychain theo thư mục đã chọn.

Script gửi một GET tới Anthropic, không theo redirect và không refresh. Chỉ HTTP 200 mới tạo `test/fixtures/claude-usage-200.json`. Script che chuỗi ngoài mốc ISO và trường định danh, giữ cấu trúc và số hạn mức. Không ghi đè tệp cũ. Kiểm tra lại nội dung cục bộ trước khi chia sẻ và ghi ngày, phiên bản cùng nguồn vào `test/fixtures/README.md`.

## Antigravity và kiểm chứng M2

Chọn **Antigravity · System default** để dùng phiên agy hiện tại trên máy chạy extension. Shell và agy giữ HOME hiện tại. Hạn mức cần agy từ 1.5.22 trở lên. Nếu tài khoản chưa đủ điều kiện, sidebar báo **Không đủ điều kiện**. Chế độ Gemini API key không hỗ trợ xem hạn mức.

**Tài khoản cô lập đang tắt mặc định.** Chưa kiểm chứng agy có ghi đè phiên trong keyring khi đăng nhập bằng HOME riêng hay không. Đừng bật thử nghiệm nếu chưa kiểm tra thành công cả hai trường hợp dưới đây. Windows hiện chỉ hỗ trợ System default.

### Kiểm tra trên Linux

1. Dùng terminal tương tác trên máy có agy, Bash, jq, dbus-run-session, gnome-keyring-daemon và busctl. Chuẩn bị tài khoản thử đủ điều kiện khác tài khoản mặc định. Ghi nhớ phiên mặc định để kiểm tra lại sau khi chạy.
2. Trong thư mục dự án hoặc thư mục extension, chạy `bash scripts/verify-agy-isolation.sh`. Script kiểm tra trạng thái mặc định trước và sau. Hai lượt đăng nhập dùng HOME tạm và `--no-browser`. Tự mở URL trong trình duyệt quen dùng và chọn cùng tài khoản thử ở cả hai lượt. Không ghi log terminal, không chia sẻ URL hay mã xác minh.
3. Lượt không có D-Bus cần trạng thái 1 trước login, 0 sau login, đọc được quota và home thứ hai vẫn trả 1. Lượt có D-Bus phải dùng keyring dùng một lần, trạng thái chuyển từ 1 sang 0, đọc được quota và keyring không đổi. Cả hai lượt cần tệp phiên dưới `.gemini/antigravity-cli` của home thử. Script dừng server thử và xóa thư mục tạm khi thoát.
4. Đối chiếu các số quota với tài khoản đã chọn trong trình duyệt. Kiểm tra trạng thái và danh tính mặc định trước và sau đều giống nhau. Nếu có lỗi hoặc không chắc chắn, giữ setting tắt. Chỉ sau khi đạt M2 mới bật `agentAccounts.antigravity.isolatedAccounts` trong cài đặt máy rồi chọn **Antigravity** để thêm tài khoản riêng.

### HOME và cấu hình dùng chung

Chỉ agy và công cụ con nhận HOME, XDG riêng và `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`. Shell vẫn đọc cấu hình cũ. Cấu hình agy, MCP, Git và SSH trong công cụ con có thể khác phiên mặc định. `agentAccounts.antigravity.linkHomeEntries` mặc định liên kết `.gitconfig` và `.config/git`. Chỉ thêm `.ssh` nếu chấp nhận cho công cụ con truy cập **toàn bộ thư mục SSH**. Chỉnh sửa qua liên kết ảnh hưởng tệp gốc. Thay đổi danh sách có hiệu lực khi tạo terminal mới. Tắt thử nghiệm không tự đóng terminal đang chạy. Khi xóa tài khoản riêng, extension dừng server agy trong HOME đó trước khi xóa.
