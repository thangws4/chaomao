#!/bin/sh
if [ "$1" = "--version" ]; then echo "1.0.0"; exit 0; fi
if [ "$1" = "app-server" ]; then exit 1; fi
printf '\033[?2004h\033[2J\033[H\n'
printf '\033[33m  ╭── ✻  Claude Code ──────────────────────────────╮\n'
printf '  │                                                │\n'
printf '  │    \033[1mAgent Terminal\033[0;33m       CLI mô phỏng           │\n'
printf '  │    \033[0mCông việc\033[33m           ~/demo                  │\n'
printf '  │                                                │\n'
printf '  ╰────────────────────────────────────────────────╯\033[0m\n\n'
printf '  \033[1m› Kiểm thử bộ phân tích hạn mức\033[0m\n\n'
printf '  \033[32m●\033[0m  Đọc  \033[36msrc/usage.ts:18:5\033[0m\n'
printf '  \033[32m●\033[0m  Chạy  \033[36mpnpm test\033[0m\n\n'
printf '     \033[32m✓\033[0m  Tính phần trăm đã dùng\n'
printf '     \033[32m✓\033[0m  Đếm ngược thời gian đặt lại\n'
printf '     \033[32m✓\033[0m  Xử lý cửa sổ hết hạn\n\n'
printf '  \033[1;32m3/3\033[0m  Đã qua kiểm thử\n\n'
printf '  ──────────────────────────────────────────────────\n'
printf '  › \n  ──────────────────────────────────────────────────\n'
printf '  \033[36m?\033[0m phím tắt                         \033[33mDemo · offline\033[0m\033[2A\r\033[4C'
read -r input
