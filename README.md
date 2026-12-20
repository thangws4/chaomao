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
