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
