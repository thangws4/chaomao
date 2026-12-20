# Phase 0 · Agent Accounts

> Sau review, xem [tên và nguồn fixture hiện tại](../test/fixtures/README.md). Dùng [review §5](reviews/phase-0.md) thay cho phép thử cũ ở §4.4. Chính sách HOME hiện hành theo PLAN §3.3.

## 1. Tóm tắt và phạm vi kiểm chứng

Linux, 20/12/2026. **Ưu tiên nhánh A cho agy, cần người dùng thử login trước khi chốt.** Home mới không thấy login hệ thống. Chưa có phép thử ghi credential rồi đọc lại sau login. Chưa có bằng chứng buộc chuyển sang B.

| Mục trong PLAN | Trạng thái | Bằng chứng và quyết định |
|---|---|---|
| §3.1 [SPIKE] Claude auth status | Đã xác minh | JSON mặc định, có email và plan. Home rỗng trả false, exit 1. |
| §3.1 [SPIKE] Keychain | Chưa xác minh trên macOS | Đã tìm được công thức service và thứ tự ưu tiên biến môi trường trong bundle. |
| §3.1 [SPIKE] Claude usage | Chưa xác minh HTTP 200 trên máy | Cả hai GET trả 401. Có hai body thật và một mẫu thành công từ nguồn công khai lưu riêng. |
| §3.2 [SPIKE] Codex initialize và quota | Đã xác minh | Stdio NDJSON, type 0.179.0, đo online, offline và chưa login. |
| §3.3 [SPIKE] agy usage | Mâu thuẫn PLAN | CLI tại máy là 1.6.1. JSON có fraction hoặc số lượng. Lỗi eligibility thật, cấu trúc thành công đối chiếu binary và mẫu công khai. |
| §3.3 [SPIKE] agy isolation | Chưa xác minh sau login | Đã xác minh chiều đọc trên home rỗng. Xem §4 để kiểm tra chiều ghi. |
| §7 Phase 0, terminal editor | Đã xác minh API, chưa chạy GUI | Type có từ 1.64, tất cả API cần dùng có ở 1.93. Giữ mốc 1.95 của dự án. |

### Điều kiện chạy

Đọc toàn bộ `docs/PLAN.md`. Chỉ tạo báo cáo và fixtures. Lệnh trong báo cáo rút gọn phần sandbox và lọc output. `$T` là thư mục của `mktemp -d /tmp/tui-spike.XXXXXXXX`, `umask 077`. Đã dùng `bwrap --ro-bind / / --dev /dev --proc /proc`, cho phép ghi trong `$T`, thư mục làm việc tạm và `--clearenv` rồi cấp lại PATH, HOME, TMPDIR, LANG và biến riêng của từng phép thử. Môi trường cha có cả `CLAUDE_CONFIG_DIR` và `CODEX_HOME`. Đã loại cả hai cho System default để CLI tự tìm đúng home. Không lấy credential ở profile kế thừa. Các phép thử đặc thù được ghi bên dưới.

Các chuỗi định danh, đường dẫn riêng và URL có query được lọc trước khi ghi. JSON CLI đi qua `jq` với danh sách trường được giữ. Không chạy login tương tác, logout thực tế hay chủ động refresh. Không cài package hệ thống.

## 2. Claude Code 2.1.337

### 2.1. Trạng thái và đường dẫn

```sh
claude --version
claude auth status --help
timeout 12 claude auth status --json
CLAUDE_CONFIG_DIR="$T/cc" timeout 12 claude auth status --json
find "$T/cc" -printf '%P\n'
```

Help ghi `--json  Output as JSON (default)`, `--text  Output as plain text` và `-h, --help`. Hai kết quả theo thứ tự, exit 0 và 1.

```json
{
  "loggedIn": true, "authMethod": "claude.ai", "apiProvider": "firstParty",
  "analyticsDisabled": false, "projectsDirectory": "<redacted>",
  "configDirectory": "<redacted>", "loginExpiresAt": "<redacted>",
  "consoleProfileSignInOffered": true,
  "email": "user@example.com",
  "orgId": "<redacted>", "orgName": "<redacted>", "subscriptionType": "pro",
  "storedClaudeAiLogin": true, "planTier": "pro",
  "storedLoginOrganizationUuid": "<redacted>"
}
```

```json
{
  "loggedIn": false, "authMethod": "none", "apiProvider": "firstParty",
  "analyticsDisabled": false, "projectsDirectory": "<redacted>",
  "configDirectory": "<redacted>", "loginExpiresAt": null,
  "consoleProfileSignInOffered": true
}
```

Home rỗng sinh `.claude.json`, `backups/` và `backups/.claude.json.backup.<timestamp>`. Chạy lại trên home mới với `strace -f -e trace=openat,statx,newfstatat` thấy CLI tìm `<home>/.credentials.json`. Status chưa login không tạo file đó. Trên Linux mặc định có `~/.claude.json` và `~/.claude/.credentials.json`. Khi đặt `CLAUDE_CONFIG_DIR` thì cả hai đường dẫn đều nằm ngay trong thư mục chỉ định.

Đọc JSON kể cả khi exit 1, lấy `email` và `planTier ?? subscriptionType` nếu có. `loggedIn` chỉ phản ánh trạng thái cục bộ. Lệnh status có thể ghi cấu hình nên tránh gọi mỗi lần poll.

### 2.2. Credentials và shareConfig

```sh
jq -r 'paths | map(if type=="number" then "[]" else . end) | join(".")' \
  ~/.claude/.credentials.json | sort -u
jq '.claudeAiOauth.expiresAt | [type,(tostring|length),(.>now*1000)]' \
  ~/.claude/.credentials.json
```

Chỉ có key gốc `claudeAiOauth`, dưới đây là phần sau tiền tố đó.

```text
accessToken
accountUuid
expiresAt
organizationUuid
rateLimitTier
refreshToken
refreshTokenExpiresAt
scopes
scopes.[]
subscriptionType
subscriptionTypeSource
```

Kết quả kiểm tra đơn vị là `["number",13,false]`. `expiresAt` là epoch ms, thời điểm đó đã qua. So trực tiếp với `Date.now()`. Không đọc giá trị refresh token để thực hiện refresh.

Kiểm tra `test -e ~/.claude/<mục>` cho sáu tên ở §3.1. Có `settings.json`, `CLAUDE.md`, `skills/`, `plugins/`. Thiếu `agents/` và `commands/`. Giữ allowlist sáu tên, chỉ liên kết mục tồn tại. Loại trừ credential, file trạng thái, history và projects.

### 2.3. GET usage và fixture

Dùng header qua stdin của curl. Đoạn lệnh dưới đây rút gọn bộ lọc cho hai lỗi đã gặp. Output thực tế đi thẳng vào bộ lọc `jq` trước khi lưu. Không chạy riêng phần trích token.

```sh
jq -er '.claudeAiOauth.accessToken | select(test("^[A-Za-z0-9._~+/-]+=*$")) |
  "Authorization: Bearer \(.)"' ~/.claude/.credentials.json |
curl -q -sS --max-time 15 -H @- -H 'anthropic-beta: oauth-2025-04-20' \
  -w '%{stderr}HTTP %{http_code}\n' https://api.anthropic.com/api/oauth/usage |
jq '{type,error:{type:.error.type,message:(.error.message |
    if .=="OAuth access token has been revoked." or .=="Invalid bearer token"
    then . else "<redacted>" end)},request_id:"<redacted>"}'
```

Thử lần hai bằng header `Authorization: Bearer invalid`. Đủ key của hai body thực tế sau lọc như sau.

| File trong `test/fixtures/` | HTTP | `type` | `error.type` | `error.message` | `request_id` |
|---|---|---|---|---|---|
| `claude-usage.json`, mặc định | 401 | error | authentication_error | OAuth access token has been revoked. | `<redacted>` |
| `claude-usage-401.json`, sai có chủ đích | 401 | error | authentication_error | Invalid bearer token | `<redacted>` |

Không thể lấy 200 từ credential này. Giữ nguyên body mặc định ở tên được yêu cầu. Nếu có credential nhưng bị từ chối, trả `token_expired` kèm hướng dẫn mở CLI để kiểm tra lại login. Nếu thiếu credential, trả `not_signed_in`. Không lặp lại request 401 liên tục.

`claude-usage-public.json` là [mẫu OAuth thành công công khai](https://caleb.software/posts/claude-usage-api.html). Mẫu có `five_hour` và `seven_day` với `{utilization,resets_at}`, các trường null `seven_day_oauth_apps`, `seven_day_opus`, `seven_day_sonnet`, `iguana_necktie` và `extra_usage.{is_enabled,monthly_limit,used_credits,utilization}`. Không coi đây là schema đầy đủ của tài khoản hiện tại.

Trong mẫu, `54.0` là **54% đã dùng**, thang 0–100. `resets_at` là ISO 8601 có offset UTC, ví dụ `2026-01-14T07:00:00.248722+00:00` với sáu chữ số phần giây. [Ví dụ trên issue Claude Code](https://github.com/anthropics/claude-code/issues/13585) cũng có `2026-02-08T12:00:00+00:00`. Chuyển sang epoch ms, chấp nhận giây không có phần lẻ và thời điểm null. Không nhân 100. Bỏ qua window null, tách credits, hỗ trợ key mới và kiểm tra cả `limits` nếu là mảng. Bundle có `seven_day_oauth_apps`, `cinder_cove`, `wattle_ember` và `limits` trong danh sách key xử lý.

### 2.4. Keychain macOS

```sh
readlink -f "$(which claude)"
LC_ALL=C strings -a "$(readlink -f "$(which claude)")" | grep -Fc 'Claude Code-credentials'
LC_ALL=C strings -a "$(readlink -f "$(which claude)")" | grep -Fo 'gyn="-credentials"'
```

Đích là `~/.local/share/claude/versions/2.1.337`. Literal nguyên chuỗi có 0 kết quả. Đọc thêm đoạn JS quanh `gyn`, `C9e`, `Uye` và `OAUTH_FILE_SUFFIX` bằng Python `mmap` trên chính binary.

```text
gyn="-credentials"
function Uye(){return process.env.CLAUDE_CONFIG_DIR}
(Uye()??fe(vn(),".claude")).normalize("NFC")
U("sha256").update(o).digest("hex").substring(0,8)
Claude Code${wn().OAUTH_FILE_SUFFIX}${t}${r}
```

Suy ra với OAuth chuẩn (suffix rỗng), service mặc định là `Claude Code-credentials`. Khi đặt đường dẫn không rỗng, service là `Claude Code-credentials-<hash8>`, trong đó `hash8` là tám ký tự hex đầu, chữ thường, của SHA-256 chuỗi đường dẫn UTF-8 chuẩn hóa NFC. Không tự đổi dấu slash cuối hay resolve symlink trước khi tính. OAuth tùy chỉnh có thể chèn `-custom-oauth` sau `Claude Code`.

**Ngoại lệ quan trọng** là `CLAUDE_SECURESTORAGE_CONFIG_DIR`. Nếu được định nghĩa, biến này ưu tiên hơn `CLAUDE_CONFIG_DIR` cho cả file credential và công thức suffix. Giá trị rỗng chọn store mặc định. Cần loại biến kế thừa này cho account cô lập. Chưa kiểm thử Keychain thật. Trên macOS kiểm tra service với account thử nghiệm bằng `security find-generic-password -s "$service" >/dev/null 2>&1`, chỉ lấy exit code. Không xuất mật khẩu.

## 3. Codex CLI 0.179.0

### 3.1. Giao thức và type

```sh
codex --version
codex login --help
codex app-server --help
CODEX_HOME="$T/gen" codex app-server generate-ts --out "$T/ts"
CODEX_HOME="$T/gen" codex app-server generate-ts --experimental --out "$T/exp"
```

Trích `ClientRequest.ts` và `ClientNotification.ts`. Notification không có id, params hay response.

```ts
type Requests =
  | { method: "initialize", id: RequestId, params: InitializeParams }
  | { method: "account/read", id: RequestId, params: GetAccountParams }
  | { method: "account/rateLimits/read", id: RequestId, params?: GetAccountRateLimitsParams | undefined }
export type ClientNotification = { "method": "initialized" };
```

Định nghĩa từ `generate-ts` mặc định, bỏ comment và import, dàn lại dòng. Kết quả tương ứng nằm trong `result`.

```ts
export type RequestId = string | number;
export type AbsolutePathBuf = string;
export type JsonValue = number | string | boolean | Array<JsonValue> | { [key in string]?: JsonValue } | null;
export type ClientInfo = { name: string, title: string | null, version: string, };
export type InitializeParams = { clientInfo: ClientInfo, capabilities: InitializeCapabilities | null, };
export type InitializeCapabilities = {
  requiredHumanApproval?: boolean,
  explicitGatewayOauth?: boolean,
  experimentalApi: boolean,
  requestAttestation: boolean,
  mcpServerOpenaiFormElicitation?: boolean,
  optOutNotificationMethods?: Array<string> | null,
  extensions?: { [key in string]?: JsonValue } | null,
};
export type InitializeResponse = {
  userAgent: string,
  codexHome: AbsolutePathBuf,
  platformFamily: string,
  platformOs: string,
};
export type PlanType = "free"
  | "go"
  | "plus"
  | "pro"
  | "prolite"
  | "promax"
  | "team"
  | "self_serve_business_prolite"
  | "self_serve_business_usage_based"
  | "business"
  | "ent26"
  | "hc_consumption"
  | "law"
  | "finserv"
  | "enterprise_cbp_automation"
  | "enterprise_cbp_usage_based"
  | "enterprise"
  | "edu"
  | "edu_plus"
  | "edu_pro"
  | "sci"
  | "sci_plus"
  | "unknown";
export type GetAccountParams = { refreshToken?: boolean, };
export type Account =
  | { "type": "apiKey", }
  | { "type": "chatgpt", email: string | null, planType: PlanType, workspaceName: string | null, }
  | { "type": "amazonBedrock", usesCodexManagedCredentials: boolean, }
  | { "type": "gcp", };
export type GetAccountResponse = {
  account: Account | null,
  userId: string | null,
  requiresOpenaiAuth: boolean
};
export type GetAccountRateLimitsParams = {
  threadId?: string | null,
  supportsLunaReserve?: boolean,
  excludeResetCreditDetails?: boolean,
};
export type GetAccountRateLimitsResponse = {
  ordinaryUsageAllowed: boolean | null,
  rateLimits: RateLimitSnapshot,
  rateLimitsByLimitId: { [key in string]?: RateLimitSnapshot } | null,
  rateLimitResetCredits: RateLimitResetCreditsSummary | null,
  accountId: string | null,
  rateLimitUpsell: JsonValue | null,
};
export type RateLimitSnapshot = {
  limitId: string | null,
  limitName: string | null,
  normalModelSlug: string | null,
  primary: RateLimitWindow | null,
  secondary: RateLimitWindow | null,
  credits: CreditsSnapshot | null,
  individualLimit: SpendControlLimitSnapshot | null,
  spendControlReached: boolean | null,
  planType: PlanType | null,
  rateLimitReachedType: RateLimitReachedType | null,
};
export type RateLimitWindow = {
  usedPercent: number,
  windowDurationMins: number | null,
  resetsAt: number | null,
};
export type CreditsSnapshot = { hasCredits: boolean, unlimited: boolean, balance: string | null, };
export type SpendControlLimitSnapshot = {
  unit: SpendControlUnit,
  limit: string,
  used: string,
  remainingPercent: number,
  resetsAt: number,
};
export type SpendControlUnit = "credit" | "usd";
export type RateLimitReachedType = "rate_limit_reached"
  | "workspace_owner_credits_depleted"
  | "workspace_member_credits_depleted"
  | "workspace_owner_usage_limit_reached"
  | "workspace_member_usage_limit_reached";
export type RateLimitResetCreditsSummary = {
  availableCount: bigint,
  credits: Array<RateLimitResetCredit> | null,
};
export type RateLimitResetCredit = {
  id: string,
  resetType: RateLimitResetType,
  status: RateLimitResetCreditStatus,
  grantedAt: number,
  expiresAt: number | null,
  title: string | null,
  description: string | null,
};
export type RateLimitResetType = "codexRateLimits" | "unknown";
export type RateLimitResetCreditStatus = "available" | "redeeming" | "redeemed" | "unknown";
export type AccountRateLimitsUpdatedNotification = { rateLimits: RateLimitSnapshot, };
```

Trong phản hồi thực tế `account/read` có thêm `workspaceRouting` ngay cả với `capabilities:null`. Bản sinh với `--experimental` bổ sung `workspaceRouting: WorkspaceRouting | null` cho `GetAccountResponse`, với các type sau.

```ts
export type WorkspaceRouting = { chatgptAccountId: string, backendOrigin: string, accountRoutingOverride: AccountRoutingOverride, };
export type AccountRoutingOverride = "NO_CONSTRAINT" | "us" | "us_cr";
```

Chỉ trích các trường cần dùng, không chuyển nguyên response sang webview. Type `availableCount` là `bigint` trong bindings, JSON thực nhận là số 0. Import type không tự chuyển đổi giá trị khi parse.

### 3.2. Thử qua stdio

Script Node tạm `$T/rpc.mjs` spawn `codex app-server` với stdin/stdout pipe, bỏ stderr của tiến trình con, nhóm tiến trình riêng, đo từ trước spawn bằng `performance.now()`. Đọc từng dòng qua `readline`, ghép theo id. Gửi tuần tự sau mỗi response, ghi liên tiếp notification và request 2. Kill cả nhóm khi nhận id 3 hoặc quá 15 s. **NDJSON, UTF-8, một JSON mỗi dòng kết thúc LF**, không có Content-Length, không yêu cầu trường jsonrpc.

```json
{"id":1,"method":"initialize","params":{"clientInfo":{"name":"tui_spike","title":null,"version":"0.0.1"},"capabilities":null}}
{"method":"initialized"}
{"id":2,"method":"account/read","params":{"refreshToken":false}}
{"id":3,"method":"account/rateLimits/read","params":{}}
```

`node "$T/rpc.mjs" | jq -c -f "$T/rpc.jq"` chạy với HOME thật, **không đặt CODEX_HOME**. Mount chỉ đọc thuần túy khiến server thoát trước initialize với `Read-only file system`. Vì vậy dùng thêm `bwrap --overlay-src "$HOME/.codex" --tmp-overlay "$HOME/.codex" --ro-bind "$HOME/.codex/auth.json" "$HOME/.codex/auth.json"`. CLI thấy nguyên trạng thư mục mặc định, ghi tạm vào lớp RAM bị hủy khi process thoát. Auth file vẫn chỉ đọc. Đối chiếu `initialize.result.codexHome` với đường dẫn mong đợi trước redact, cả hai lần đều đúng.

| Chế độ | initialize | account/read | rateLimits/read |
|---|---:|---:|---:|
| Mặc định, có mạng | 127 ms | 1867 ms | 2583 ms |
| `CODEX_HOME="$T/empty" node "$T/rpc.mjs"` | 103 ms | 105 ms | 108 ms |
| `bwrap --unshare-net`, mặc định, gọi thẳng quota sau initialized | 107 ms | bỏ qua | 5132 ms, lỗi -32603 |

Mốc cộng dồn của từng lần đo, không phải cam kết hiệu năng. Trích phản hồi mặc định sau lọc, dàn dòng cho dễ đọc và rút gọn id 3.

```json
{
  "id": 1,
  "result": {
    "userAgent": "<redacted>",
    "codexHome": "<redacted>",
    "platformFamily": "unix",
    "platformOs": "linux"
  }
}
{
  "id": 2,
  "result": {
    "account": {
      "type": "chatgpt",
      "email": "user@example.com",
      "planType": "team",
      "workspaceName": "<redacted>"
    },
    "userId": "<redacted>",
    "requiresOpenaiAuth": true,
    "workspaceRouting": {
      "chatgptAccountId": "<redacted>",
      "backendOrigin": "<redacted>",
      "accountRoutingOverride": "<redacted>"
    }
  }
}
{
  "id": 3,
  "result": {
    "rateLimits": {
      "limitId": "codex",
      "primary": {
        "usedPercent": 16,
        "windowDurationMins": 300,
        "resetsAt": 1797774679
      },
      "secondary": {
        "usedPercent": 2,
        "windowDurationMins": 10080,
        "resetsAt": 1798361479
      }
    }
  }
}
```

Home rỗng trả về hai dòng sau.

```json
{"id":2,"result":{"account":null,"userId":null,"requiresOpenaiAuth":true,"workspaceRouting":null}}
{"error":{"code":-32600,"message":"codex account authentication required to read rate limits"},"id":3}
```

Hai fixture `codex-ratelimits.json` và `codex-ratelimits-not-signed-in.json` giữ đầy đủ envelope id 3 sau lọc. Khi account null, trả `not_signed_in` sớm. Không suy ra chưa login từ mọi lỗi -32600.

Khi cắt mạng, lần tuần tự dừng chờ `account/read` đến timeout. Script `node "$T/only.mjs"` bỏ bước đó, quota vẫn lỗi -32603, trích `failed to … rate limits … error sending request … backend … usage`. Server tự gọi mạng để lấy quota, không cần client gọi HTTP trước. Giữ timeout toàn chuỗi và backoff khi mất mạng. Poll nền có thể truyền `excludeResetCreditDetails:true` theo type.

[Codex App Server](https://developers.openai.com/codex/app-server/) và mẫu thực tế nhất quán. `usedPercent` là **% đã dùng**, giữ nguyên 16 và 2. `resetsAt` là epoch **giây**, nhân 1000 khi khác null. Dùng `rateLimitsByLimitId` khi có dữ liệu, fallback `rateLimits` để tránh đếm trùng bucket codex. `ordinaryUsageAllowed` có thể null, không suy quyền sử dụng từ %.

### 3.3. Home và login

`find "$T/empty" -maxdepth 2` thấy `.tmp/`, `skills/.system/`, `installation_id` và các DB `queue_1.sqlite`, `memories_1.sqlite`, `goals_1.sqlite`, `logs_2.sqlite`, `state_5.sqlite` kèm WAL/SHM. Chạy lại với `CODEX_HOME="$T/trace" strace -f -e trace=%file node "$T/rpc.mjs"`, đếm 0 đường dẫn con của `~/.codex/`. Mount mặc định luôn chỉ đọc. Codex cảnh báo không tạo PATH aliases nếu home dưới thư mục tạm. Handshake vẫn chạy được. Dùng home bền vững ngoài tmp cho terminal.

`codex login --help` có subcommand `status`, `help` và flags `--device-auth`, `--with-api-key`, `--with-access-token` (hai flag sau đọc stdin), `-c/--config` deprecated, `--enable`, `--disable`, `-h/--help`. Dùng `codex login` trong terminal, có thể hỗ trợ device auth. Không nhập credential qua extension.

## 4. Antigravity

### 4.1. CLI và lỗi eligibility

```sh
agy --version
agy usage --help
agy login --help
agy logout --help
agy --log-file /dev/null usage
agy --log-file /dev/null usage --json
```

Chỉ lấy help cho logout. `agy --version` trả **1.6.1**, khác mốc 1.5.28 trong PLAN. Ba lệnh help đều có `-h` và `--help`.

| Lệnh | Trích help |
|---|---|
| usage | `--json` là shorthand cho `--output-format json`. Có text, json, stream-json. |
| login | `--no-browser` và `--status` (0 signed in, 1 nếu chưa). |
| logout | Chỉ có hai flag help. |

Chạy usage trong sandbox chỉ đọc, dùng `xdg-dbus-proxy --filter` chỉ cho các phương thức đọc credential và quản lý session cần thiết. Keyring đã mở sẵn, kiểm tra thuộc tính Locked trả false. CLI gọi Unlock kể cả khi đã mở. Không cho phép tạo, sửa, xóa item. Dùng proxy HTTPS cục bộ giới hạn kết nối đến dịch vụ Cloud Code, loại log và OAuth. Khi chặn cả Unlock, CLI báo cần sign in. Do đó riêng kết quả từ môi trường thiếu D-Bus chưa đủ chứng minh cô lập.

Cả hai lệnh usage mặc định đều exit **1**, stdout **0 byte**, stderr có cùng lỗi text sau lọc. `cmp` hai bản trích khớp. Xem `test/fixtures/agy-usage-not-eligible.txt`.

```text
Error: Eligibility check failed: Your current account is not eligible for Antigravity. Verify your account to continue.
https://accounts.google.com/v3/signin/continue?<redacted>
```

Đọc exit code và nhận diện `not eligible for Antigravity` trên stderr trước khi parse JSON, map `not_eligible`. Không hiển thị URL hay log stderr thô. Theo [tài liệu Google](https://antigravity.google/docs/cli/commands/usage/), CLI từ 1.5.22 hỗ trợ usage không tương tác, còn Gemini API key không hỗ trợ, map `unavailable`.

### 4.2. Schema thành công

```sh
LC_ALL=C strings -a "$(which agy)" | grep -E 'printmode\.|remaining_fraction|remaining_amount'
readelf -SW "$(which agy)"
python3 "$T/types.py"
```

Script tạm đọc metadata type Go bằng `mmap` và `struct`, ghép tên field và JSON tag qua `.rela.dyn` và `.data.rel.ro`. Trích quan hệ xác định được trong binary 1.6.1, dấu ? biểu thị `omitempty`.

```text
printmode.quotaJSON   description?, groups: []groupJSON
printmode.groupJSON   name, description?, buckets: []bucketJSON
printmode.bucketJSON  id?, name, description?, window?, disabled?,
                      remaining_fraction? (float64), remaining_amount? (int64),
                      reset_time? (string)
```

Đối chiếu với [JSON thực trên diễn đàn Google](https://discuss.ai.google.dev/t/google-ai-ultra-gemini-weekly-quota-stuck-at-0-01-after-dec-1-reset-8h-5m-utc-reset-mismatch-vs-3p-pool/208451) và [ghi nhận giao thức CLI](https://github.com/rimio-ai/rimz/blob/main/docs/externals/agent-adapter/antigravity-reference.md). `test/fixtures/agy-usage.json` rút gọn mẫu công khai, thay id bucket, giữ bốn fraction và thời gian. Đây là căn cứ cho envelope thành công, chưa có bản chụp thành công trên máy này.

- Đọc `status == "SUCCESS"` và `command.name == "usage"`, duyệt `command.data.groups[].buckets[]`. Mẫu có `window` là `weekly` hoặc `5h`.
- Tính `usedPercent = (1 - remaining_fraction) * 100` cho số hữu hạn trong [0,1], kể cả 0. Chỉ làm tròn khi hiển thị. Ví dụ 0.5 là 50% đã dùng. Theo Google, CLI cũng có thể trả số lượng còn lại. Thiếu tổng thì không suy ra % từ `remaining_amount`. Không gán 0% hoặc 100% khi thiếu dữ liệu.
- `reset_time` là chuỗi ISO UTC trong mẫu. Xử lý thiếu, sai định dạng hoặc sentinel `1970-01-01T00:00:00Z` như chưa biết giờ reset, tránh kích hoạt refresh liên tục. Không suy mức sử dụng chỉ từ timestamp.

### 4.3. Cô lập và quyết định nhánh

```sh
HOME="$T/ag" XDG_CONFIG_HOME="$T/ag/.config" XDG_DATA_HOME="$T/ag/.local/share" \
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 timeout 15 agy usage --json
find "$T/ag" -printf '%P\n'
```

Exit 1, `Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.` → `not_signed_in`. Thử lại với home mới và proxy D-Bus có theo dõi tên phương thức, không thấy yêu cầu đọc Secret Service. Không hoàn tất login.

`strings` có `AGY_CLI_FORCE_FILE_TOKEN_STORAGE`, `NewCompositeTokenStorage`, `KeyringTokenStorage`, `NewFileTokenStorageAt`. Chạy lại lệnh cô lập với `strace -f -e trace=openat,newfstatat,statx,connect` để xác định đường dẫn. Các đường dẫn dưới đây tương đối với HOME tạm.

| Quan sát | Đường dẫn |
|---|---|
| Thử đọc, chưa tạo | `.config/antigravity/credential-user-scope`, `.gemini/antigravity-cli/antigravity-oauth-token`, `.gemini/antigravity-cli/antigravity-oauth-token-unified-session` |
| Đã tạo, trích danh sách | `.gemini/config/{config.json,.migrated,mcp_config.json,projects/default-cli-project.json}`, `.gemini/antigravity-cli/{cache/default_project_id.txt,jetski_state.pbtxt,builtin/}` |

HOME chi phối các đường dẫn `.gemini`. Các XDG đặt dưới HOME nên phép thử không tách riêng tác dụng từng biến. Giữ cả bộ biến cho cả terminal và tiến trình phụ. Nhánh A khả thi ở bước đọc. Chỉ chốt A khi login trong home riêng tồn tại qua process mới và không thay đổi login mặc định. Nếu kiểm tra đó thất bại, đánh giá B riêng trước khi đụng store. Không cài `secret-tool`.

### 4.4. Người dùng kiểm tra sau login

Thực hiện trên Linux trong shell mới, dùng account thử đủ điều kiện khác account mặc định. Đoạn dưới đây dành cho người dùng, chưa chạy trong spike. Filter chỉ in kết quả phân loại, không lưu JSON hay in danh tính. D-Bus thật bị tách khỏi tiến trình login thử. Dùng trình duyệt bên ngoài nếu cần.

```bash
(
  umask 077
  root=$(mktemp -d /tmp/agy-check.XXXXXXXX) || exit 1
  trap 'rm -rf -- "$root"' EXIT
  mkdir "$root/a" "$root/b" || exit 1
  isolated() {
    local d="$root/$1"
    shift
    env -u GEMINI_API_KEY -u GOOGLE_API_KEY HOME="$d" \
      XDG_CONFIG_HOME="$d/.config" XDG_DATA_HOME="$d/.local/share" \
      DBUS_SESSION_BUS_ADDRESS="unix:path=$d/no-bus" \
      AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy --log-file /dev/null "$@"
  }
  isolated a login --status >/dev/null 2>&1
  echo "A trước login = $?"
  isolated a login || exit 1
  isolated a login --status >/dev/null 2>&1
  echo "A sau login = $?"
  isolated a usage --json 2>/dev/null |
    jq -e '.status=="SUCCESS" and .command.name=="usage" and
      ([.command.data.groups[].buckets[]] | length>0)'
  isolated b login --status >/dev/null 2>&1
  echo "B rỗng = $?"
)
```

Mong đợi lần lượt 1, 0, true, 1. Trước và sau thử nghiệm, đối chiếu account mặc định trong giao diện đang dùng và kiểm tra quota A khớp account đã chọn trong trình duyệt. Không gửi URL xác minh hay thông tin đăng nhập. Để kiểm tra cả khi có D-Bus, lặp lại trên **user Linux thử nghiệm** có keyring dùng riêng, bỏ dòng `DBUS_SESSION_BUS_ADDRESS` và đối chiếu login gốc của user đó trước/sau. Chỉ xét B nếu có bằng chứng đăng nhập bị dùng chung.

## 5. VS Code terminal API

Không mở GUI. Đọc trực tiếp tarball của `@types/vscode` vào thư mục tạm, chỉ lấy `index.d.ts`.

```sh
HOME="$T" npm view @types/vscode version
v=1.150.0
curl -q -fsS "https://registry.npmjs.org/@types/vscode/-/vscode-$v.tgz" |
  tar -xzO --wildcards '*/index.d.ts' > "$T/vscode/$v.ts"
```

Kết quả npm **1.150.0**. So sánh các cặp phiên bản liền kề dưới đây và kiểm tra thêm 1.95.0. Đối chiếu `env` cả với source tag [1.17](https://github.com/microsoft/vscode/blob/1.17.0/src/vs/vscode.d.ts) và [1.18](https://github.com/microsoft/vscode/blob/1.18.0/src/vs/vscode.d.ts).

| API | Chưa có | Có từ |
|---|---:|---:|
| `TerminalOptions.env` | 1.17 | 1.18 |
| `strictEnv` | 1.30 | 1.31 |
| `iconPath` | 1.57 | 1.58 |
| `color` | 1.59 | 1.60 |
| `location` nhận `TerminalEditorLocationOptions` | 1.63 | 1.64 |
| `isTransient` | 1.64 | 1.65 |
| `Terminal.shellIntegration.executeCommand` | 1.92 | 1.93 |

Trích chữ ký hiện tại, chỉ giữ các thành viên liên quan.

```ts
interface TerminalEditorLocationOptions {
  viewColumn: ViewColumn;
  preserveFocus?: boolean;
}
interface TerminalOptions {
  env?: { [key: string]: string | null | undefined };
  strictEnv?: boolean;
  iconPath?: IconPath;
  color?: ThemeColor;
  location?: TerminalLocation | TerminalEditorLocationOptions | TerminalSplitLocationOptions;
  isTransient?: boolean;
}
interface Terminal {
  readonly shellIntegration: TerminalShellIntegration | undefined;
}
interface TerminalShellIntegration {
  executeCommand(commandLine: string): TerminalShellExecution;
  executeCommand(executable: string, args: string[]): TerminalShellExecution;
}
```

Mốc kỹ thuật cho toàn bộ API là [1.93](https://code.visualstudio.com/updates/v1_93#_terminal-shell-integration-api). Đề xuất giữ `engines.vscode: "^1.95.0"` theo §7 và kiểm tra type bằng phiên bản sàn. `location: { viewColumn: ViewColumn.Beside, preserveFocus: false }` hợp lệ theo type. Việc mở đúng group, focus và reuse còn cần Extension Host.

Dùng `env` với giá trị null cho override kế thừa cần loại. Nếu bật `strictEnv` phải cấp đủ môi trường để chạy shell và tìm CLI. Cân nhắc `isTransient:true` để tránh tự khôi phục terminal account. `color` áp dụng cho icon. Shell integration có thể undefined, giữ fallback `sendText` đã quote theo shell. Theo chú thích d.ts, overload nhận argv không bảo đảm an toàn với input không tin cậy. Chỉ dùng executable và đối số do adapter kiểm soát, không nội suy label.

## Kiểm tra cuối Phase 0

- Chạy `stat -c %Y ~/.claude/.credentials.json ~/.codex/auth.json`. Trước và sau không đổi. Đây là mtime hai file, không phải phép đo nội dung keyring.
- Sáu fixture JSON parse được bằng `jq`. Một fixture text chỉ giữ thông báo và URL đã lọc query.
- Dò bí mật bằng mẫu grep được yêu cầu trên cả báo cáo và fixture. Chỉ có hai dòng email mẫu trong báo cáo.

## Đề xuất sửa PLAN

1. **§2 và §3.1–3.2** — System default cần loại override kế thừa. Thêm `CLAUDE_SECURESTORAGE_CONFIG_DIR` vào danh sách biến cần xử lý. Phân biệt login cục bộ với credential dùng được. Chờ mẫu Claude 200 từ login hợp lệ trước khi kết luận đủ schema.
2. **§3.2 và §8** — Ghi NDJSON, `refreshToken:false`, đọc quota có mạng và có thể có field ngoài bindings mặc định. Sửa checklist để giữ nguyên phần trăm đã dùng của Codex. Server có thể ghi SQLite khi khởi động, cần tính đến việc đó khi yêu cầu home mặc định chỉ đọc.
3. **§3.3 và §4** — Cập nhật agy 1.6.1, JSON theo group/bucket, fraction khác số lượng. Nếu muốn hiển thị số lượng không có mẫu số, bổ sung trường riêng trong mô hình. Ghi rõ điều kiện kiểm tra login trước khi chọn A hay B. Không dùng thời gian reset bị thiếu để suy ra chưa dùng.
4. **§7 và §12** — Phase 0 kiểm tra type, chuyển thử GUI sang Phase 1 hoặc integration. Trước scaffold không có package scripts hay repo Git để chạy kiểm tra pnpm và commit. Giữ nguyên `docs/PLAN.md`.

