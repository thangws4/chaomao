# C0 · Chat ACP trên Linux x64

Ngày 2026-12-21 · [PLAN-chat §4](PLAN-chat.md) · [Nguồn fixture](../test/fixtures/README.md#chat-acp--2026-12-21)

> **Đính chính sau review C0**. Chỉ dùng [PLAN-chat §4](PLAN-chat.md#4-kết-luận-c0-và-quy-tắc-smoke-c2c4) cho smoke. Những mô tả về bản sao, symlink hay home tạm có credential dưới đây là lịch sử thử nghiệm đã phát hiện rủi ro. Không tái sử dụng cho bất kỳ CLI nào.

**Chọn hai bundle ESM một file trong VSIX và gọi trực tiếp `agy acp`.** Ghim `@agentclientprotocol/claude-agent-acp` 0.118.1, `@agentclientprotocol/codex-acp` 2.16.1 và `@agentclientprotocol/sdk` 2.15.0. Cả ba nói ACP v1. CLI trên máy là Claude Code 2.1.353, codex-cli 0.179.0 và agy 1.6.1.

| Trạng thái | Giả thuyết | Kết quả |
|---|---|---|
| Verified | Dùng Electron chạy JS adapter, không kèm binary | Cả hai bản ESM initialize, mở phiên và chạy prompt trên VS Code 1.95.0 và 1.151.1. |
| Contradicts | Hai entry `.cjs` của §3 | Claude lỗi build vì top-level await. Codex lỗi lúc chạy vì mất `import.meta.url`. |
| Contradicts | SDK dùng `ClientSideConnection` | Bản 2.15.0 xuất `client()`, không xuất lớp này. Đã khởi tạo cả ba qua SDK. |
| Verified | Đúng CLI và nguồn đăng nhập | PATH không có tên hai CLI vẫn mở được phiên qua đường dẫn tuyệt đối. Đối chứng home rỗng khác rõ rệt. |
| Contradicts | Symlink credential Claude giữ đồng bộ với mặc định | CLI tự refresh rồi thay symlink bằng file mới trong home tạm. Xem §1. |
| Verified | Stream, permission, cancel, load và resume | Cả ba trả chunk, chấp nhận lựa chọn từ chối và kết thúc lượt bị dừng bằng `cancelled`. Chỉ load phát lại nội dung. |
| Verified | Dùng ID ACP với TUI cùng tài khoản và cwd | Cả hai TUI hiện lại đúng lịch sử. |
| Contradicts | Hai cờ thư mục agy đủ để cô lập | Vẫn truy cập đường dẫn chung và bus phiên. Tài khoản mặc định chạy prompt thành công. |
| Unverified | M2 sau login, steering thực thi, VSIX ≤ 5 MB, hệ điều hành khác | Không đổi login, không gửi steering. Mới đo file JS, chưa đóng gói bản C6. |

## Cách đo chung

Tham chiếu Tern `5803524`, chỉ đọc `lib/acp/src/`. `catalog.rs` và `launch.rs` chọn biến chỉ CLI, `install.rs` quản lý prefix, khoá và manifest. `ext.rs` mô tả steering, auth, quota và rate limit. Khác với host đầy đủ trong `host.rs`, client đo gửi `clientCapabilities: {}`, không cấp fs hoặc terminal. Client trả lỗi cho request ngoài permission. Với permission, chọn đúng `optionId` có `kind: "reject_once"`, nếu thiếu thì huỷ. Không có file `c0-empty` sau thử nghiệm.

Dùng thư mục tạm quyền 0700, cwd con chỉ có README vô hại. Dựng env từ danh sách cho phép, loại biến đăng nhập kế thừa theo PLAN §2, không dùng profile Orca. Hai adapter có HOME tạm, `CLAUDE_CONFIG_DIR` và `CODEX_HOME` đặt rõ. agy dùng HOME hệ thống, không kế thừa hai biến đó. Không login/logout. Prototype gửi NDJSON qua stdin/stdout, ghi hai chiều sau khi lọc trong RAM. Không lưu stderr vào fixture.

| Provider | Prompt thật | Model đã chọn | Phép thử |
|---|---:|---|---|
| Claude | 4/5 | haiku, sự kiện xác nhận claude-haiku-5-5 | Câu ngắn, hỏi quyền bằng lời, huỷ, thử Bash |
| Codex | 4/5 | gpt-5.6-luna, low | Câu ngắn, hỏi quyền bằng lời, huỷ, thử yêu cầu quyền shell |
| agy | 3/5 | gemini-4-hydrogen, low | Câu ngắn, thử quyền terminal, huỷ |

Chọn model nhẹ trong danh sách và mức suy luận thấp khi có. ACP không cung cấp bảng giá để xác nhận thứ tự chi phí. Lượt đầu yêu cầu đáp “blue boat”, trả lần lượt 2, 2 và 1 chunk. Claude và Codex chỉ hỏi bằng văn bản khi prompt yêu cầu “Ask permission”. Phiên riêng yêu cầu dùng tool mới sinh RPC thật. Huỷ bằng notification `session/cancel` cùng sessionId khoảng 450 ms sau khi bắt đầu lượt liệt kê số nguyên tố. Chờ response của `session/prompt`, không chờ response cho notification.

### Cài và bundle

Các lệnh dưới đây đã cập nhật banner theo review n1. Số đo trong bảng vẫn là bản gốc C0, với R là repo, T là thư mục tạm, chạy trong T. Ba prefix riêng cài song song. Adapter npm chạy qua chính entry `dist/index.js`. Thư mục `out` nằm ngoài mọi cây `node_modules` vừa cài.

```bash
time npm install --prefix "$T/npm/claude-agent-acp" --no-fund --no-audit --loglevel=silent @agentclientprotocol/claude-agent-acp@0.118.1
time npm install --prefix "$T/npm/codex-acp" --no-fund --no-audit --loglevel=silent @agentclientprotocol/codex-acp@2.16.1
time npm install --prefix "$T/npm/sdk" --no-fund --no-audit --loglevel=silent @agentclientprotocol/sdk@2.15.0
du -sh npm/*
for package in claude-agent-acp codex-acp; do
  name=${package%%-*}
  "$R/node_modules/.bin/esbuild" "npm/$package/node_modules/@agentclientprotocol/$package/dist/index.js" \
    --platform=node --target=node20.18 --bundle --minify --format=esm \
    --external:@openai/codex '--external:@anthropic-ai/claude-agent-sdk-*' \
    --banner:js='delete process.env.ELECTRON_RUN_AS_NODE;' --outfile="out/$name.mjs"
  wc -c < "out/$name.mjs"
  gzip -9nc "out/$name.mjs" | wc -c
done
```

esbuild 0.28.2. Bản CJS dùng cùng tham số với `--format=cjs`, banner rỗng và đuôi `.cjs`. Codex ESM đã có `createRequire` ở entry. Bản đo Claude ESM có banner createRequire. Review n1 xác minh SDK tự tạo require, nên bản build hiện tại bỏ banner đó và cả hai entry xóa ELECTRON_RUN_AS_NODE ngay khi chạy. Không cần copy worker, package.json hay file hỗ trợ vào `out` cho các luồng đã chạy.

| Adapter | JS ESM (byte) | gzip -9 (byte) | Thời gian build | CJS |
|---|---:|---:|---:|---|
| Claude | 2 610 602 | 750 167 | 217 ms | 3 lỗi top-level await ở dist/index.js dòng 13, 15, 51 |
| Codex | 1 273 134 | 319 907 | 125 ms | 1 275 118 byte, stable thoát trước init với ERR_INVALID_ARG_VALUE ở createRequire(undefined) |

### Thời gian initialize

Một mẫu mỗi ô, đồng hồ monotonic từ ngay trước spawn đến khi đọc response có id khớp, gồm startup của tiến trình. Home thử không có login cho bảng này. Không tính npm install, build hay session/new. Chạy `node "$entry"` hoặc `ELECTRON_RUN_AS_NODE=1 "$R/.vscode-test/vscode-linux-x64-$version/code" "$entry"` với pipe, gửi request đầu của fixture. Dùng binary Electron trực tiếp ở chế độ Node, không mở GUI.

| Runtime | Claude npm | Claude ESM | Codex npm | Codex ESM |
|---|---:|---:|---:|---:|
| Node 26.13.1 | 393 ms | — | 267 ms | — |
| VS Code 1.95.0, Electron 32.2.1, Node 20.18.0 | 396 ms | 268 ms | 278 ms | 245 ms |
| VS Code stable 1.151.1, Electron 43.8.13, Node 24.22.3 | 318 ms | 217 ms | 230 ms | 200 ms |

Claude npm cảnh báo JSON modules experimental trên 1.95.0. Package khai báo Node ≥22, nên giữ kiểm thử trên bản VS Code tối thiểu khi nâng pin. agy native mất 136 ms ở lần thăm dò mặc định. Đây là số đo cục bộ, chưa phải phân phối độ trễ.

## 1. Claude

- `CLAUDE_CODE_EXECUTABLE` trỏ tuyệt đối tới CLI đã cài. `/proc` xác nhận executable con đúng binary 2.1.353. Thử rút PATH còn Node và công cụ hệ thống vẫn thành công. Home thử có đăng nhập trả `auth/status_update.state=authenticated`, home rỗng vẫn tạo được session nhưng trả `unauthenticated`. Không dùng thành công của session/new làm dấu hiệu đã đăng nhập.
- `initialize` trả `authMethods: []`, image, embeddedContext, MCP HTTP/SSE/ACP, load, list, resume, close, fork, status, quota và `_meta.steering.supported=true`. Có cả `_auth/status_update` và `auth/status_update`.
- `session/new` trả modes và configOptions, thiếu models. Đặt `_meta.claudeCode.options.allowDangerouslySkipPermissions=false`. Phiên đầu từ auto chuyển sang default bằng `session/set_mode` trước prompt. Danh sách còn có acceptEdits và plan. Đặt model qua `session/set_config_option` với configId model và value haiku. Lượt thử quyền đặt default và yêu cầu hỏi với Bash, Write, Edit trong settings tạm.
- `available_commands_update` có 34 tên riêng ở phiên đầu, 35 ở phiên thử quyền, gồm compact, goal, usage, context, model, effort, rename, mcp và plugin. Danh sách đầy đủ nằm trong [main](../test/fixtures/chat/claude-main.jsonl) và [perm](../test/fixtures/chat/claude-perm.jsonl). Cập nhật theo từng phiên.
- `usage_update._meta["_claude/rateLimit"]` có status, rateLimitType, resetsAt epoch giây và unifiedWindows. Ví dụ utilization 0,88 trùng 88 trong `quota/status_update.params.pools[].meters[].usedPercent`. Trường sau dùng phần trăm và resetsAt ISO. Không nhân 100 hai lần. `result._meta.quota` chứa token_count và model_usage ở lượt hoàn tất, thiếu ở lượt huỷ Claude.

**Sự cố cần lưu ý cho lần thử sau.** Theo cách smoke được phép ở C0, home tạm ban đầu có symlink `.credentials.json` tới mặc định. Khi gần hết hạn, CLI tự refresh. Đường dẫn tạm trở thành file thường, thời hạn tăng và refresh token khác bản gốc khi so trong bộ nhớ. Mốc sửa file gốc không đổi. Nếu máy chủ vô hiệu hoá bản cũ, lần refresh mặc định sau có thể thất bại. Không thử lại token cũ, không đồng bộ ngược và không giữ credential tạm. Khi được chủ dự án cho phép smoke System default theo PLAN-chat §4, dùng HOME mặc định và **unset** CLAUDE_CONFIG_DIR cùng các biến override, tránh symlink và tránh đặt biến này thành đường dẫn `~/.claude`. Extension không tự refresh.

## 2. Codex

- `CODEX_PATH` là đường dẫn tuyệt đối của codex-cli 0.179.0. `CODEX_HOME` trỏ thư mục tạm có bản sao auth.json quyền 0400. Bản gốc và bản sao giữ nguyên mốc sửa. Đối chứng không có auth trả `-32000 Authentication required` khi tạo phiên.
- `spawnCodexProcess` trong dist/index.js chỉ resolve `@openai/codex/bin/codex.js` khi thiếu CODEX_PATH. Đã thấy tiến trình con `codex app-server` với env tạm, ngay cả khi PATH không có tên codex. Adapter ESM hoạt động ngoài prefix npm và không mang theo `@openai/codex` 0.178.0. CLI người dùng trên máy là bản cài npm, launcher riêng vẫn cần Node trên PATH. Codex cảnh báo không tạo helper alias khi CODEX_HOME dưới /tmp. Không ảnh hưởng luồng đã thử.
- `authMethods` có api-key và chat-gpt. Image, embeddedContext, MCP HTTP/ACP, load, resume, list, close, fork, quota và steering được quảng bá. `session/new` có cả models, modes, configOptions. Từ agent chuyển sang read-only trước prompt, chọn model qua config option. Cũng có workspace-write và agent-full-access, không chọn chúng. Nhận 17 tên lệnh ở [main](../test/fixtures/chat/codex-main.jsonl), gồm plan, mcp, skills, status, review, compact và goal.
- `session_info_update._meta.codex.threadStatus` đi qua active, activeFlags có waitingOnApproval khi xin quyền, rồi idle. [Từ chối](../test/fixtures/chat/codex-perm.jsonl) kết thúc tool bằng failed và lượt bằng cancelled dù chưa gửi session/cancel cho lượt đó. `_meta.quota` có token_count và model_usage cả khi huỷ. `quota/status_update` có pool codex với primary, secondary và pool credits riêng. Không suy ra toàn bộ tài khoản hết quota chỉ từ credits.

## 3. Antigravity

`agy acp --log-file /dev/null --cli_log_file /dev/null --disable-telemetry` trả protocolVersion 1, authMethods oauth-personal, gemini-api-key, agent-platform. Có image, audio, embeddedContext, MCP HTTP, load, resume, list, close, fork, không quảng bá `_meta.steering`. Phiên mặc định có modes default, accept-edits, plan. Giữ default, chọn model và thought_level qua hai lần set_config_option. Tài khoản dùng được trong lần thử này, không tái hiện lỗi eligibility v1.

`available_commands_update` có 14 tên riêng, gồm goal, compact, schedule, plan và usage. [Usage](../test/fixtures/chat/agy-main.jsonl) có used, size và `_meta.antigravity.turnUsage` gồm inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens, thoughtTokens, totalTokens. Không thấy quota theo cửa sổ hay `_meta.quota` trong prompt response.

Thêm các đối số sau vào lệnh trên, giữ HOME hệ thống. Dùng `strace -f -qq -e trace=openat,newfstatat,statx,connect -s 300` và lọc đường dẫn trong RAM. Mọi hàng đều initialize thành công, không gửi prompt vào các phiên này.

| Thử nghiệm | session/new | Quan sát |
|---|---|---|
| [abs](../test/fixtures/chat/agy-abs.jsonl) · `--app-data-dir "$T/data" --gemini-dir "$T/gem"` | -32603 | `Failed to start Antigravity: language server failed to start: must not be absolute: /tmp/acp/data` sau chuẩn hoá |
| [relative](../test/fixtures/chat/agy-relative.jsonl) · `--app-data-dir c0-data --gemini-dir "$T/gem"` | Thành công | State nằm trong `$T/gem/c0-data`, vẫn thấy `~/.config/antigravity/credential-user-scope` và kết nối D-Bus phiên |
| [file](../test/fixtures/chat/agy-file.jsonl) · `--app-data-dir c0-data --gemini-dir "$T/gem-force"` với AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 và XDG_CONFIG_HOME, XDG_DATA_HOME, XDG_CACHE_HOME tạm | -32000 | `Authentication required`. Tìm credential-user-scope dưới XDG tạm và antigravity-oauth-token dưới gem-force/c0-data |

Đường dẫn và kết nối bus chưa xác định item keyring nào được dùng. Hàng file thay đổi cả XDG và backend lưu token. Chỉ kết luận được chiều đọc từ kho rỗng. **Giữ M2 mở**, không bật tài khoản cô lập. Đề xuất thêm vào nghiệm thu M2 một biến thể HOME giữ nguyên trong môi trường thử với keyring dùng một lần, XDG riêng, gemini-dir tuyệt đối và app-data-dir tương đối. Sau login thử do chủ dự án thực hiện, kiểm tra CLI và ACP qua tiến trình mới dùng đúng quota, token chỉ nằm trong kho thử, đăng nhập mặc định và keyring không đổi.

## 4. Dự phòng cài như Tern

Cả hai bundle chạy được, nên không cần installer runtime. Có số đối chứng từ lượt cài npm thường ở trên, đo wall time bằng time và dung lượng cấp phát bằng du, không giả định cache lạnh.

| Prefix | Thời gian | Dung lượng |
|---|---:|---:|
| claude-agent-acp | 30,401 s | 379 MiB |
| codex-acp | 6,010 s | 426 MiB |
| sdk | 0,765 s | 14 MiB |

Hai bundle cộng 3 883 736 byte, gzip riêng cộng 1 070 074 byte. Gzip chỉ giúp ước lượng, không thay phép đo VSIX. Để dành cách cài có khoá `.lock` và `installed.json` của Tern cho trường hợp pin tương lai không thể bundle.

## 5. Mở trong terminal và khôi phục

Sau khi đóng từng adapter, mở một PTY mới ở cùng cwd và home của phép đo. Truyền trực tiếp sessionId của phiên đầu qua argv vào `claude --resume "$sid"` hoặc `codex resume "$sid"`. Không truyền prompt. Cả hai ID khớp tên file lịch sử của CLI. Cả hai TUI hiện câu hỏi đầu, “blue boat” và “c0-empty” của lượt tiếp theo. Claude hiện onboarding và hỏi trust cho thư mục tạm trước khi hiện lịch sử. Codex TUI tạo managed daemon riêng, đã dừng daemon và app-server con theo CODEX_HOME tạm. Daemon System default có từ tối 20/12 trước C0 được giữ nguyên.

Gửi riêng `session/load` và `session/resume` trên các kết nối mới sau initialize, với sessionId cũ, cwd và mcpServers rỗng. Đếm chunk trước response, không gửi thêm prompt.

| Provider | load · user / agent | resume · user / agent | session/new lần hai trong cùng tiến trình |
|---|---|---|---|
| Claude | 4 / 2 | 0 / 0 | ID khác |
| Codex | 3 / 2 | 0 / 0 | ID khác |
| agy | 1 / 1 | 0 / 0 | ID khác, thử riêng với app-data-dir tương đối |

Chưa thử hai prompt đồng thời. C1 nên giữ một tiến trình mỗi phiên để huỷ và dọn độc lập. Chọn load khi khôi phục UI trống, resume khi đã có lịch sử. Chỉ kiểm chứng chuyển sang TUI sau khi đóng adapter.

## 6. Đề xuất sửa PLAN-chat

1. **§3, C1** · Dùng `dist/agents/claude.mjs` và `dist/agents/codex.mjs` với phiên bản ghim đầu tài liệu. Chạy bằng process.execPath và ELECTRON_RUN_AS_NODE=1 trên desktop. Bắt buộc resolve CLI trước khi spawn, báo thiếu rõ ràng vì bundle không chứa binary dự phòng. Giữ shim .cmd cho adapter. Chỉ đóng gói nội bộ, kiểm tiếp Windows và Remote ở C6.
2. **§3, §5** · SDK 2.15.0 đã thử bằng `client().onNotification('*', handler).connectWith(ndJsonStream(output, input), async ctx => …)` rồi `ctx.request('initialize', params)` trên cả ba. Dùng Web Streams, output ghi vào stdin và input đọc stdout. Đối chiếu thêm export `/unstable` cho các phương thức v1 chưa ổn định. Giữ thứ tự xử lý update và tách request id hai chiều. Dùng connect cho phiên dài, connectWith cho probe.
3. **§5–§7** · Đọc configOptions ngay cả khi thiếu models. Chọn quyền theo kind, trả optionId gốc. Đảm bảo mode hỏi quyền trước prompt vì Claude có thể khởi tạo ở auto. Không suy ra thành công từ end_turn hay suy ra người dùng bấm Dừng chỉ từ cancelled. Mỗi provider ở dưới đều phát **đủ** các update `available_commands_update`, `config_option_update`, `session_info_update`, `agent_message_chunk`, `usage_update`, `tool_call`, `tool_call_update` và `user_message_chunk` khi tính cả load. Không quan sát thấy plan hay agent_thought_chunk ở các lượt ngắn.

| Provider | RPC permission → optionId đã chọn | Sau từ chối · tool / lượt | Sự kiện bổ sung thực thấy |
|---|---|---|---|
| Claude | id số 0 → reject | failed / end_turn | _auth/status_update, auth/status_update, quota/status_update, _claude/rateLimit |
| Codex | id số 0 → cancel | failed / cancelled | _auth/status_update, auth/status_update, quota/status_update, threadStatus |
| agy | id chuỗi "1" → deny | failed / end_turn | turnUsage trong usage_update |

4. **§3, §7** · Dùng quota/status_update cho cửa sổ khi có, phân biệt context với quota tài khoản và giữ polling v1. Chỉ đưa dữ liệu cần hiển thị sang webview. Hai dạng thông báo auth có thể cùng chứa dữ liệu cá nhân. Tránh log chuỗi thô hoặc lọc từng chunk độc lập vì đường dẫn trong câu trả lời Claude đã bị chia giữa các chunk.
5. **§4, C2–C4** · Cả Claude và Codex chỉ được chạy có credential tại chỗ theo PLAN-chat §4. Giữ cổng M2 agy như §3. Trong C0 không thử login, logout, bypass, steering, chạy tool sau khi cho phép hay sửa credential mặc định.

### Kiểm tra dữ liệu và dọn dẹp

[15 file JSONL](../test/fixtures/chat/) có 262 bản tin. Prototype ghép request/response theo hướng và id, không còn request treo, kiểm ba lựa chọn thực sự có kind reject_once, ba lượt cancel chủ động và liên kết toolCallId. 252 params/result qua schema Zod v1 unstable trong SDK 2.15.0, 8 thông báo riêng `_auth/status_update` và 2 lỗi agy kiểm riêng. Không commit prototype. Đã kiểm dữ liệu nhạy cảm, đối chiếu cwd, env và argv các tiến trình, dừng cây tiến trình thử và dọn thư mục tạm.
