# Agent Accounts

Nhấn Ctrl+Esc (macOS dùng Cmd+Esc) trong sidebar hoặc terminal của Agent Accounts để mở terminal tài khoản. Muốn đổi phím, tìm `agentAccounts.openTerminal` trong Keyboard Shortcuts.

Trên Windows, nếu đối số có `%` hoặc `!`, hãy dùng PowerShell thay cho cmd. Với shim .cmd/.bat của lệnh nền, cần đường dẫn không chứa hai ký tự này. PowerShell cũ có thể làm sai đối số rỗng, chứa nháy kép hoặc có khoảng trắng và kết thúc bằng dấu gạch chéo ngược. Extension từ chối các đối số đó.

Nếu Windows không cho tạo symlink, file cấu hình chia sẻ của Claude chỉ được sao chép lần đầu. Các thay đổi tiếp theo ở file nguồn sẽ không tự đồng bộ.

Khi terminal thiếu Shell Integration, chuyển sang terminal khác hoặc đóng tab đăng nhập để cập nhật danh tính và hạn mức.
