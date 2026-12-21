# C2 · Claude · 2026-12-21

## Thay đổi

- Giữ bundle ESM `@agentclientprotocol/claude-agent-acp` 0.118.1, SDK 2.15.0 và launch spec của C1. Kiểm phiên bản Claude Code từ 2.1.327, kể cả biên prerelease. Không thêm dependency.
- Hook riêng từng phiên nhận hai dạng auth, quota và `_claude/rateLimit`. Chỉ đưa tên gói đã kiểm và cửa sổ hạn mức sang header/sidebar. Không gọi thêm API usage. Dừng khi mất đăng nhập hoặc khi adapter báo nguồn API key, gateway hay backend ngoài gói. Lỗi quota qua mã ACP, `data.errorKind` hoặc từ chối trong metadata đều có gợi ý đổi tài khoản.
- Dùng `usage_update.used/size` cho context. Nếu thiếu cập nhật trong lượt thì dùng `_meta.quota.token_count.totalTokens` hoặc tổng từ response, giữ kích thước đã biết. C5 chỉ tính phần trăm khi kích thước dương. Trong `claude-perm`, context cuối là 16.150/1.000.000 dù tổng lượt tính cả lần gọi tool là 32.005. Không cộng thêm `model_usage`.
- Kiểm thử bằng fixture C0, agent giả stdio và bundle thật với CLI giả. Kịch bản riêng kiểm quyền theo optionId, xác nhận riêng khi cho phép lâu dài, lỗi quota, subagent, mất đăng nhập. Các đường cho phép đều tổng hợp, không thực thi công cụ. Integration qua Extension Host và CDP kiểm mode trước prompt, phản hồi, gói và hạn mức sidebar, sau đó kiểm PID adapter đã dừng khi CLI nhận `--resume` với đúng ID, cwd và env. Tài khoản kiểm thử được gỡ khỏi danh sách trước reload.

## Đối chiếu PLAN và hợp đồng

- Theo chính sách bắt buộc của [hợp đồng](../chat-contracts.md) và PLAN-chat §6–7, chỉ cho chọn `default` và `plan` khi ACP quảng bá. Không bật `acceptEdits`, `auto` hay bypass dù đề bài C2 có nêu. Giữ `allowDangerouslySkipPermissions: false` cả new/load.
- Dùng `session/load` để phát lại khi khôi phục và `claude --resume` để chuyển sang TUI theo §2. Host C1 không gọi RPC `session/resume` riêng vì RPC đó không phát lại lịch sử.
- Với `clientCapabilities: {}`, adapter thể hiện subagent qua tool Agent/Task. Gộp các phần cập nhật theo toolCallId và hỗ trợ cả `subagent_update` chuẩn. Thử qua stdio cho thấy SDK ghim từ chối hai tag AIR riêng của Tern (`subagent_spawned`, `subagent_state_update`) với -32602 trước khi đến hook. Không thay SDK hay sửa client chung.

## Smoke và kiểm tra

Smoke Claude System default **hoãn theo quy tắc 4**. Có hai tiến trình Claude Code cùng người dùng đã chạy từ trước, không có `CLAUDE_CONFIG_DIR`. Giữ nguyên cả hai. Không chạy CLI hoặc adapter với credential, 0/5 prompt thật. Chưa kiểm được đăng nhập, refresh, load và TUI thật trên tài khoản này.

Đối chứng không đăng nhập trên Electron VS Code 1.95.0, Linux, `--ozone-platform=x11`, Claude Code 2.1.353 và HOME trống riêng. Dùng launch spec sản phẩm và bundle thật, không sao chép hay liên kết credential. Phiên sinh thẻ auth và dừng như dự kiến, không gửi prompt. Kiểm tên biến của hai CLI con qua `/proc`, không thấy override PLAN §2, Orca, CLAUDECODE, CLAUDE_CODE_PLUGIN_DIRS hay ELECTRON_RUN_AS_NODE. Không có credential trong HOME tạm, không còn tiến trình theo cwd tạm hoặc bundle C2.

Metadata System default ngày 21/12/2026, giờ Bangkok, chỉ đọc để kiểm điều kiện và đối chiếu trước/sau đối chứng.

| Mốc | mtime credential | expiresAt | Còn lại | mtime ~/.claude.json | Số file backups/ |
|---|---|---|---|---|---|
| 07:08:44 | 06:35:02.325 | 14:35:02.294 | 446 phút | 06:55:06.682 | 5 |
| 07:08:46 | 06:35:02.325 | 14:35:02.294 | 446 phút | 06:55:06.682 | 5 |

Không quan sát thấy refresh. Không dùng profile Orca, không login/logout.

Kiểm lại lúc 07:12:09 sau integration, còn 442 phút và cả hai tiến trình cũ vẫn chạy. Các mốc sửa và số backup không đổi. Không còn tiến trình của C2, đã dọn thư mục tạm.

`pnpm typecheck && pnpm lint && pnpm test && pnpm build` đạt. Vitest 19 file, 156 test đạt, bỏ qua 1 test dành riêng Windows. `xvfb-run -a pnpm test:integration` đạt trên 1.95.0 và stable 1.151.1 với X11.
