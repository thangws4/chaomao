# Nguồn fixture

Ngày thu thập, đối chiếu hoặc dựng mẫu là **2026-12-20**. Các mục “thật” lấy trên Linux trong [spike v1](../../docs/spikes.md) hoặc ghi nguồn riêng bên dưới. Số id trong envelope Codex là số thứ tự request. Mẫu dựng tay chỉ kiểm cấu trúc và các nhánh parser.

| File | Phiên bản | Nguồn và xử lý |
|---|---|---|
| `claude-usage-200.json` | User-Agent 2.1.337 | Phản hồi thật GET usage ngày 2026-12-20, HTTP 200. Đã redact bằng `scripts/capture-claude-usage.mjs`, giữ cấu trúc, mốc ISO, hai số `utilization`, boolean và null, trừ boolean dưới khoá nhạy cảm như user_disabled. Che cả utilization_precise, `limits[].percent` và tên nhóm. [Kiểm lại tại T0](../../docs/spikes-terminal.md#m1). |
| `claude-usage-401-revoked.json` | Claude 2.1.337 | Thật, GET usage trả 401 revoked, lọc request_id (§2.3). |
| `claude-usage-401-invalid.json` | Claude 2.1.337 | Thật, GET với bearer sai chủ đích, lọc request_id (§2.3). |
| `claude-usage-public.json` | CLI chưa rõ | Mẫu công khai [Caleb, tháng 1/2026](https://caleb.software/posts/claude-usage-api.html), giữ các trường gốc. |
| `claude-status-signed-in.json` | Claude 2.1.337 | Thật, §2.1, che đường dẫn, thời hạn, email và tổ chức. |
| `claude-status-signed-out.json` | Claude 2.1.337 | Thật, §2.1, home rỗng, che đường dẫn. |
| `credentials-expired-synthetic.json` | Claude 2.1.337 | Dựng tay từ schema §2.2, chỉ giữ epoch ms đã qua và placeholder. |
| `claude-usage-window-synthetic.json` | CLI chưa rõ | Dựng tay từ schema cửa sổ §2.3, null và [ISO không phần lẻ](https://github.com/anthropics/claude-code/issues/13585). |
| `codex-refresh-errors-synthetic.json` | Codex 0.179.0 | Dựng từ chuỗi lỗi trong review Phase 4 m2 và biến thể yêu cầu đăng nhập lại. |
| `codex-ratelimits.json` | Codex 0.179.0 | Thật, §3.2, che định danh account. |
| `codex-ratelimits-not-signed-in.json` | Codex 0.179.0 | Thật, §3.2, lỗi -32600 trên home rỗng, nguyên envelope. |
| `codex-account-null.json` | Codex 0.179.0 | Thật, §3.2, nguyên phản hồi home rỗng, dàn lại dòng. |
| `codex-account-chatgpt-synthetic.json` | Codex 0.179.0 | Dựng tay từ schema GetAccountResponse §3.1, định danh null. |
| `codex-account-apikey-synthetic.json` | Codex 0.179.0 | Dựng tay từ schema GetAccountResponse §3.1, apiKey. |
| `codex-ratelimits-offline-synthetic.json` | Codex 0.179.0 | Dựng tay từ schema lỗi §3.2, mã -32603 thật, message rút gọn. |
| `codex-ratelimits-multi-synthetic.json` | Codex 0.179.0 | Dựng tay từ schema §3.1 và mẫu quota thật, hai limitId, window/reset null, unlimited, balance và reached type. |
| `agy-usage-public.json` | agy 1.5.22 macOS | JSON nguyên văn từ [Google AI Developers Forum](https://discuss.ai.google.dev/t/google-ai-ultra-gemini-weekly-quota-stuck-at-0-01-after-dec-1-reset-8h-5m-utc-reset-mismatch-vs-3p-pool/208451), giữ cả description, response, usage, duration_seconds và id bucket gốc. |
| `agy-usage-not-eligible.txt` | agy 1.6.1 | Thật, stderr §4.1, che query URL. |
| `agy-usage-not-signed-in.txt` | agy 1.6.1 | Thật, stderr §4.3, home rỗng, nguyên thông báo. |
| `agy-usage-not-eligible-synthetic.txt` | agy 1.6.1 | Dựng tay từ schema thông báo trong changelog (review m9), bỏ tiền tố và URL của stderr thật. |
| `agy-usage-buckets-synthetic.json` | agy 1.6.1 | Dựng tay từ schema Go §4.2 và changelog V8, nhóm rỗng, chỉ số lượng, thiếu cả hai số, thiếu reset, disabled. |

Chưa có mẫu Claude 429 thật, window theo model có dữ liệu hay credits bật. Chưa có lỗi hết hạn thật Codex/agy và text agy khi dùng API key. Không suy diễn các body này từ tên field hoặc status.

## Chat ACP · 2026-12-21

[Spike C0](../../docs/spikes-chat.md) trên Linux x64, ACP v1 qua stdio. Mỗi file `chat/*.jsonl` là một kết nối thật. Mỗi dòng có `direction` (bên gửi `client` hoặc `agent`) và `message` (object JSON-RPC). Giữ thứ tự hai chiều từ initialize tới response cuối của phép thử. Ghép response theo **bên gửi request và id**, kể cả id số 0 và chuỗi "1". Không nối các file thành một kết nối.

| Tiền tố | Nguồn | Runtime |
|---|---|---|
| `claude-` | `@agentclientprotocol/claude-agent-acp` 0.118.1, Claude Agent SDK 0.3.347, Claude Code 2.1.353 | Bundle ESM trên Electron của VS Code 1.151.1, riêng `perm` trên 1.95.0 |
| `codex-` | `@agentclientprotocol/codex-acp` 2.16.1, codex-cli 0.179.0 qua CODEX_PATH | Cùng cách chạy với Claude |
| `agy-` | Antigravity CLI 1.6.1 | `agy acp` trực tiếp |

- `main` chứa phiên mới, chọn model, prompt và stream. Claude và Codex có thêm một lượt trả lời bằng lời, một lượt cancel và lần tạo phiên thứ hai.
- `perm` là phiên mới riêng, có tool call, yêu cầu quyền và lựa chọn `reject_once`. agy có thêm lượt cancel ở đây.
- `load` và `resume` mở lại phiên đầu của `main` trong tiến trình mới, không gửi prompt.
- `agy-abs`, `agy-relative`, `agy-file` kiểm tra thư mục dữ liệu tuyệt đối, tương đối, rồi kho file rỗng cùng XDG riêng. Hai lỗi thật lần lượt nằm ở `abs` và `file`.

Bộ thu lọc trong bộ nhớ trước khi ghi. Thay định danh phiên, message và tool bằng bí danh cục bộ, chuẩn hoá cwd thành `/tmp/acp/work` cả khi đường dẫn bị chia qua nhiều chunk. Che dữ liệu tài khoản, nhãn, URL, mô tả, tiêu đề hội thoại và tên lệnh cục bộ. Giữ tên trường, kiểu id RPC, optionId, model, số usage, mốc thời gian và nội dung thử vô hại. Không có stderr hay bản ghi TUI. Tổng cộng 15 file, 262 dòng. Đối chiếu schema v1 unstable của `@agentclientprotocol/sdk` 2.15.0 và kiểm riêng lỗi cùng extension ngoài chuẩn trong C0.

### Bổ sung tổng hợp sau review C0 · 2026-12-21

`chat/synthetic.json` dựng tay theo SDK ACP v1 2.15.0, cấu trúc auth của các adapter đã ghim và `ext.rs` của Tern. Đây là các sự kiện rời cho agent giả, gồm thought, plan, đổi mode, update_steps, diff, auth với nhãn giả và enum plan, lỗi quota, yêu cầu đăng nhập và retry Codex. Agent giả ghép với lựa chọn `allow_once` từ codex-perm và mô phỏng tool thành công trong bộ nhớ. Không thực thi công cụ. Giữ nguyên 15 bản thu C0. Mẫu mới chỉ giữ enum plan/kind đã kiểm tra và phải lọc thông tin cá nhân. C2–C4 lấy mẫu thật khi đủ điều kiện [PLAN-chat §4](../../docs/PLAN-chat.md), không cấp quyền ghi để lấy diff.
