# Kế hoạch: VS Code extension "Agent Accounts"

> Người thực hiện: **GPT-6.3 Astra** (implement) · Người review: **Claude Opus 5.5**
> Tham chiếu hành vi: Orca (stablyai/orca) — hot-swap account, usage tracking.
> Phạm vi bản này: MVP. Các tính năng khác chủ dự án sẽ bổ sung sau (xem §11).

## 1. Mục tiêu

Một VS Code extension cho phép dùng **nhiều tài khoản AI coding** của **một hoặc nhiều nhà cung cấp** (Claude Code, Codex, Antigravity `agy`) trong VS Code:

- **Bên trái**: sidebar liệt kê tài khoản, mỗi tài khoản hiển thị usage theo từng cửa sổ giới hạn (5h, weekly, theo model/nhóm model) và **thời gian reset** (đếm ngược + giờ địa phương).
- **Bên phải**: trang terminal (editor group bên phải, giống cách Claude Code extension mở panel `Beside`) chạy CLI của provider **dưới đúng tài khoản đã chọn**.
- Nhiều terminal của nhiều tài khoản chạy song song (với provider hỗ trợ cô lập), mỗi terminal là 1 tab trong editor group bên phải.

```mermaid
flowchart LR
  subgraph Left[Sidebar trái - WebviewView]
    A1[Claude · work] --- A2[Claude · personal] --- A3[Codex · team] --- A4[Antigravity · gmail]
  end
  subgraph Right[Editor group phải - ViewColumn.Beside]
    T1[Terminal: claude @work] 
    T2[Terminal: codex @team]
  end
  A1 -- Open terminal --> T1
  A3 -- Open terminal --> T2
  US[UsageService poll/cache] --> Left
```

## 2. Quyết định kiến trúc (đã chốt, không đổi nếu không hỏi lại)

| Vấn đề | Chọn | Lý do / phương án bị loại |
|---|---|---|
| Restricted Mode | Tắt extension trong workspace chưa tin cậy | Lệnh CLI chạy trong workspace. |
| Terminal | **VS Code native terminal** `window.createTerminal({ location: { viewColumn: ViewColumn.Beside } })` | Loại xterm.js + `node-pty` trong webview: `node-pty` là native module, phải build theo từng Electron/OS, hack `require` node-pty nội bộ của VS Code rất dễ vỡ. Native terminal có sẵn shell integration, copy/paste, link, theme. |
| Sidebar | **WebviewView** trong Activity Bar container riêng | TreeView không vẽ được progress bar/đếm ngược. |
| UI webview | **Preact + TypeScript**, CSS dùng biến `--vscode-*`, icon `@vscode/codicons` | Nhẹ, JSX quen thuộc; không dùng UI kit nặng. |
| Bundle | **esbuild** (2 entry: extension Node CJS, webview browser IIFE) | Chuẩn của extension hiện đại. |
| Cô lập tài khoản | Mỗi account có **home riêng** + biến môi trường của CLI | Giống Orca: không ghi đè login mặc định của người dùng. |
| Nơi lưu account home | `~/.agent-accounts/<provider>/<accountId>/` (đổi được qua setting `agentAccounts.homeRoot`), quyền `0700` | Không dùng `globalStorageUri` vì VS Code dọn khi gỡ extension → mất login. |
| Metadata account | `context.globalState` (key `agentAccounts.v1`) | Không chứa token. |
| Token | **Không bao giờ** copy/lưu token vào state của extension; chỉ đọc từ home của CLI khi fetch usage; không gửi token vào webview, không log | Bảo mật. |
| Refresh OAuth token | **Không tự refresh** token Claude/Codex | Refresh token bị rotate → CLI bị đăng xuất. Token hết hạn → trạng thái `token_expired`, gợi ý mở terminal để CLI tự refresh. |
| `extensionKind` | `["workspace"]` | Chạy ở máy có CLI (Remote-SSH/WSL/Container). |
| Tài khoản "System default" | Có, cho mỗi provider: dùng home mặc định (`~/.claude`, `~/.codex`) | System default **gỡ** (`env: { VAR: null }`) các biến `CLAUDE_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR`, `CODEX_HOME` nếu VS Code kế thừa chúng (ví dụ khi mở từ Orca), để CLI dùng đúng `~/.claude` và `~/.codex`. |
| Biến môi trường gỡ bỏ | Cả account cô lập và System default gỡ các biến có thể thay login theo bảng dưới. | Sidebar cảnh báo khi phát hiện biến kế thừa, chỉ nêu tên biến. Lệnh phụ xoá biến trên bản sao của `process.env`. |

| Provider | Biến gỡ bỏ (`null`) |
|---|---|
| Claude | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_PROFILE`, `ANTHROPIC_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR` |
| Codex | `OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`, `CODEX_SQLITE_HOME` |
| agy | `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `AGY_ADC_AUTH`, `GOOGLE_APPLICATION_CREDENTIALS`, `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` (chỉ đặt lại cho agy cô lập) |

## 3. Cơ chế theo từng provider

> Mọi mục đánh dấu **[SPIKE]** phải được Astra xác minh ở Phase 0 trên máy thật và ghi kết quả vào `docs/spikes.md` trước khi code phần đó. Nếu thực tế khác kế hoạch → sửa theo thực tế và ghi rõ trong spikes.md.

### 3.1 Claude Code (`claude`, đã thấy bản 2.1.337)

- **Cô lập**: `CLAUDE_CONFIG_DIR=<home>` cho cả terminal và lệnh phụ.
- **Login**: mở terminal account, chạy `claude auth login`. `claude auth status` mặc định ra JSON (có `--text`), exit 1 khi chưa login nhưng vẫn in JSON. Lấy `email` và `planTier ?? subscriptionType`. Lệnh này ghi `.claude.json` và `backups/` nên không gọi mỗi lần poll. Trạng thái chỉ phản ánh login cục bộ.
- **Credential**:
  - Linux/Windows: `<home>/.credentials.json` → `claudeAiOauth.{accessToken, expiresAt, subscriptionType}`.
  - `expiresAt` là epoch ms. Nếu `expiresAt < Date.now()` thì trả `token_expired` mà không gọi HTTP.
  - macOS: Keychain. Service là `Claude Code-credentials` nếu không đặt override, ngược lại là `Claude Code-credentials-<sha256(NFC(path))[0:8]>`. `CLAUDE_SECURESTORAGE_CONFIG_DIR` ưu tiên hơn `CLAUDE_CONFIG_DIR`. Account là `$USER`: `security find-generic-password -s "$service" -a "$USER" -w`. Chưa kiểm trên macOS thật.
- **Usage**: `GET https://api.anthropic.com/api/oauth/usage`, headers `Authorization: Bearer <accessToken>`, `anthropic-beta: oauth-2025-04-20`. Response có các cửa sổ `five_hour`, `seven_day`, các weekly theo model (vd `seven_day_opus`…), mỗi cái `{ utilization, resets_at }`, có thể có credits. Response 401 (`OAuth access token has been revoked.` / `Invalid bearer token`) trả `token_expired`, không gọi lại cho tới khi file credential đổi mtime hoặc người dùng refresh tay. `utilization` thang 0–100 và là % đã dùng. `resets_at` là ISO 8601 có thể có phần lẻ giây, hoặc null. Parser duyệt mọi object có `utilization` và cả mảng `limits`. **M1 đã đóng** với [mẫu 200 thật đã lọc](../test/fixtures/claude-usage-200.json). Parser nhận hai cửa sổ có `utilization` dạng số. Gửi User-Agent, chưa xác minh header bắt buộc. Schema lạ không có cửa sổ hợp lệ trả `unavailable` kèm thông báo.
- Rủi ro schema Claude chỉ còn `limits[].percent` hoặc `seven_day_breakdown.rows`. Mẫu hiện tại thiếu enum, chưa suy diễn thành cửa sổ. Lần chụp sau chỉ giữ enum đã duyệt dạng `[a-z_]{1,32}`, che tên hiển thị và định danh. Khi đủ mẫu, xét fallback limits nếu thiếu utilization.
- **Chia sẻ cấu hình**: tuỳ chọn `agentAccounts.claude.shareConfig` (mặc định `true`): symlink từ `~/.claude` sang home account các mục `settings.json`, `CLAUDE.md`, `agents/`, `commands/`, `skills/`, `plugins/` nếu tồn tại. **Không bao giờ** link `.credentials.json`, `projects/`, `history*`, `.claude.json`. Windows: dùng junction cho thư mục, copy cho file nếu symlink bị từ chối.

### 3.2 Codex (`codex`, type sinh từ 0.179.0)

- CLI 0.179.0 có thể tạo app-server daemon tách phiên kể cả trong terminal native v1. Xem chính sách launch ở PLAN-terminal-ui §3.5.
- **Cô lập**: `CODEX_HOME=<home>`.
- **Login**: terminal account chạy `codex login`.
- **Cấu hình**: trước mỗi lần mở terminal, **copy** (không symlink) `~/.codex/config.toml` → `<home>/config.toml` nếu nguồn đọc được và không rỗng; lỗi thì giữ bản cũ + hiện cảnh báo (giống Orca).
- **Usage (nguồn chính thức)**: spawn `codex app-server` (stdio JSON-RPC) với env `CODEX_HOME=<home>`, ngắn hạn:
  - Framing NDJSON (một JSON mỗi dòng, LF, không có Content-Length, không cần `jsonrpc`). `initialize {clientInfo:{name,title:null,version}, capabilities:null}`, rồi notification `initialized`, rồi `account/read {refreshToken:false}` (**bắt buộc false**: `true` sẽ kích hoạt refresh token). Nếu `account == null` thì trả `not_signed_in` và dừng. Quota cần mạng. Tiếp theo `account/rateLimits/read {excludeResetCreditDetails:true}`. Bỏ qua mọi message không có `id` (server tự đẩy `configWarning`, `account/updated`, …). Lỗi -32600 'authentication required' trả `not_signed_in`. -32603 (mạng/backend) trả `error` và backoff. Child phát exit/error trước khi trả lời thì reject ngay. Timeout cứng 15s và kill cả process group.
  - `usedPercent` là % đã dùng, kẹp giá trị vượt trần về 100. `resetsAt` là epoch **giây** (×1000), có thể null. Ưu tiên `rateLimitsByLimitId`, fallback `rateLimits`, không cộng trùng. `prepareHome` đảm bảo `CODEX_HOME` tồn tại trước khi spawn (nếu không, exit 1). App-server ghi SQLite và log vào home, kể cả với System default. Không bao giờ dùng `--startup-sign-out`. Field ngoài bindings (vd `workspaceRouting`) bị bỏ qua và không chuyển sang webview.
  - Sinh type từ `generate-ts` vào `src/providers/codex/protocol/` (commit file sinh ra, ghi version codex trong header), chỉ import type cần dùng.
- Chưa làm: tiêu "reset credits" (`account/rateLimitResetCredit/consume`) — để sau.

### 3.3 Antigravity (`agy`, đã thấy bản 1.6.1)

- **Usage**: `agy usage --json` (cần ≥ 1.5.22). JSON `{status:"SUCCESS", command:{name:"usage", data:{groups:[{name, description?, buckets:[{id?, name, description?, window? ('weekly'|'5h'), disabled?, remaining_fraction? (0..1), remaining_amount? (int), reset_time? (ISO)}]}]}}}`. `usedPercent = (1 - remaining_fraction) * 100`. Chỉ có `remaining_amount` thì hiển thị 'N còn lại', không suy ra %. Không có cả hai field thì hiển thị 'Không có dữ liệu'. Bỏ qua hoặc làm mờ bucket có `disabled`. `reset_time` thiếu, sai định dạng hoặc bằng `1970-01-01T00:00:00Z` thì coi là chưa biết giờ reset (không suy ra mức dùng, không kích hoạt refresh). Lỗi: exit ≠ 0, stderr khớp `/eligib|not eligible/i` thì trả `not_eligible`. Nếu khớp `/sign in/i` thì trả `not_signed_in`. Còn lại trả `error` (bỏ URL khỏi message).
- **System default luôn dùng HOME bình thường.** M2 chờ kiểm chứng thủ công. Nhánh A thử nghiệm chỉ bật qua `agentAccounts.antigravity.isolatedAccounts` (mặc định false).
  - **Nhánh A (ưu tiên)**. Cách chạy qua `env` chỉ dành cho POSIX. Trên Windows cần kiểm chứng cách đặt biến riêng cho tiến trình trước khi bật nhánh A. Env: `HOME`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_STATE_HOME` trỏ vào `<home>`, cộng `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`. Chỉ đặt cho **tiến trình agy** (`launchArgs = ['env', …, 'agy']`), không đặt cho shell. Tool con của agy vẫn thấy HOME giả: symlink theo `agentAccounts.antigravity.linkHomeEntries` (mặc định `.gitconfig`, `.config/git`, `.ssh` opt-in, không bao giờ link token). Shared CLI server tách theo HOME (`<home>/.gemini/antigravity-cli/daemon/`): khi xoá account hoặc đổi home thì chạy `agy server stop` trong env account trước. **Chỉ chốt A khi** script kiểm chứng (docs/reviews/phase-0.md §5) đạt cả hai biến thể, kể cả biến thể có D-Bus.
  - **Chủ dự án đã chốt M3**. Chỉ cho phép ba đường dẫn trên, `.ssh` tắt mặc định. UI và README nêu rõ tác động đến git, SSH, cấu hình agy và MCP. XDG lần lượt nằm ở `.config`, `.local/share`, `.cache`, `.local/state` của HOME riêng. Kiểm M2 bằng keyring dùng một lần không đổi, token chỉ ở home thử, login mặc định giữ nguyên và quota đúng account.
  - Không triển khai nhánh B.
- Lỗi đăng nhập bằng Gemini API key → `usage` không hỗ trợ → status `unavailable`.

## 4. Mô hình dữ liệu

```ts
type ProviderId = 'claude' | 'codex' | 'antigravity';

interface Account {
  id: string;              // uuid
  provider: ProviderId;
  label: string;           // người dùng đặt, chỉ để hiển thị — KHÔNG bao giờ đưa vào lệnh shell
  isSystemDefault: boolean;
  homeDir?: string;        // undefined khi isSystemDefault
  identity?: { email?: string; plan?: string };
  createdAt: number;
  order: number;
}

interface UsageWindow {
  key: string;             // vd 'five_hour', 'seven_day', 'codex:primary', 'agy:gemini:weekly'
  label: string;           // '5 giờ', 'Tuần', 'Tuần · Opus', 'Gemini · 5 giờ'
  usedPercent?: number;    // 0..100 đã dùng, thiếu khi chỉ biết số lượng còn lại
  remainingAmount?: number;
  disabled?: boolean;
  resetsAt?: number;       // epoch ms, thiếu hoặc sentinel thì để undefined
  windowMinutes?: number;
}

type UsageStatus = 'ok' | 'loading' | 'not_signed_in' | 'token_expired'
  | 'not_eligible' | 'unavailable' | 'cli_missing' | 'error';

interface UsageSnapshot {
  accountId: string;
  status: UsageStatus;
  windows: UsageWindow[];
  plan?: string;
  credits?: { balance?: string; unlimited?: boolean };
  fetchedAt: number;
  message?: string;        // đã lọc, không chứa token
}

interface ProviderAdapter {
  readonly id: ProviderId;
  readonly isolation: 'isolated' | 'shared-switch';
  detectCli(signal: AbortSignal): Promise<{ path: string; version: string } | null>;
  prepareHome(account: Account): Promise<void>;             // tạo dir 0700, link/copy config
  env(account: Account, target: 'shell' | 'process'): Record<string, string | null>;     // null gỡ biến kế thừa, HOME riêng của agy xem §3.3
  loginArgs(account: Account): string[];                    // argv, KHÔNG phải chuỗi shell
  launchArgs(account: Account): string[];
  readIdentity(account: Account, signal: AbortSignal): Promise<Account['identity'] | null>;
  fetchUsage(account: Account, signal: AbortSignal): Promise<UsageSnapshot>;
  activate?(account: Account): Promise<void>;               // chỉ shared-switch
}
```

## 5. Cấu trúc thư mục

```text
package.json  tsconfig.json  esbuild.mjs  eslint.config.mjs  vitest.config.ts  .vscodeignore
media/                      icon activity bar, icon provider (svg)
src/
  extension.ts              activate/deactivate, đăng ký mọi thứ
  core/
    types.ts                §4
    paths.ts                homeRoot, tạo dir 0700, link/copy config
    accountStore.ts         CRUD + order, globalState, migration theo version
    usageService.ts         poll, cache, backoff, giới hạn đồng thời, event onDidChange
    terminalManager.ts      tạo/focus terminal theo account, map terminal↔account
    env.ts                  accountEnv cho shell/process, gỡ override kế thừa
    event.ts                đăng ký và hủy listener thay đổi
    exec.ts                 spawn argv có timeout + AbortSignal, shim Windows qua cmd.exe
    log.ts                  OutputChannel, hàm redact token
  providers/
    index.ts                registry
    claude/{adapter.ts, credentials.ts, usageParser.ts}
    codex/{adapter.ts, appServerClient.ts, usageParser.ts, protocol/}
    antigravity/{adapter.ts, usageParser.ts, credentialSwap.ts?}
  ui/
    protocol.ts             kiểu message host↔webview (dùng chung với webview)
    sidebarProvider.ts      WebviewViewProvider, CSP + nonce
    statusBar.ts
webview/
  main.tsx  App.tsx  components/{AccountRow,UsageBar,ProviderGroup,EmptyState}.tsx
  format.ts                 đếm ngược, giờ địa phương, % 
  styles.css
test/
  unit/**.test.ts           vitest
  fixtures/                 claude-usage-200.json (M1), claude-usage-public.json, claude-usage-401-revoked.json, claude-usage-401-invalid.json, codex-*.json, agy-usage-public.json, agy-usage-*.txt, *-synthetic.json, README.md (nguồn, version, ngày lấy, phần đã redact hoặc cắt của từng file).
  integration/              @vscode/test-electron: activate + lệnh cơ bản
docs/PLAN.md  docs/spikes.md  docs/reviews/
```

## 6. Đặc tả hành vi

### 6.1 Sidebar (bên trái)
- Header: tiêu đề, nút `+` (Add account → QuickPick provider → nhập label → tạo home → mở terminal login), nút refresh tất cả, nút sắp xếp (thủ công / giới hạn gần cạn nhất lên đầu).
- Nhóm theo provider (có thể thu gọn); provider không có CLI → dòng "Chưa cài `claude`" + link cài đặt.
- Mỗi account (row):
  - Icon provider, label, email (mờ), badge plan, chấm trạng thái + số terminal đang mở của account.
  - Một thanh cho mỗi `UsageWindow`: label, `% đã dùng`, "reset sau 2g 13p · 14:30". Màu: < 80% bình thường, ≥ 80% `--vscode-editorWarning-foreground`, ≥ 100% `--vscode-errorForeground`.
  - Trạng thái không phải `ok` → 1 dòng chữ thay cho thanh (Đang tải… / Chưa đăng nhập [Đăng nhập] / Token hết hạn — mở terminal để làm mới / Không khả dụng / lỗi ngắn).
  - "Cập nhật x phút trước" khi dữ liệu cũ > 1 chu kỳ poll.
  - Hành động: ▶ Mở terminal, ⟳ refresh, ⋯ menu (Đổi tên, Đăng nhập lại, Activate [chỉ shared-switch], Mở thư mục home, Xoá).
- Đếm ngược chạy trong webview (tick 30s), không fetch lại; UsageService chịu trách nhiệm refresh đúng 1 lần khi `resetsAt` qua, kể cả khi sidebar đóng.
- Hỗ trợ bàn phím (tab, enter), `aria-label`, theme sáng/tối/high-contrast.

### 6.2 Terminal (bên phải)
- `createTerminal({ name: "<Provider> · <label>", cwd: workspace folder đầu tiên (hoặc folder của file active), env: adapter.env(account, 'shell'), iconPath, color, location: { viewColumn: ViewColumn.Beside, preserveFocus: false } })`, sau đó chạy argv đã quote an toàn theo shell (POSIX, PowerShell, cmd).
- Để dùng cùng editor group bên phải, tìm trong `window.tabGroups.all` (≥1.67) group có tab `TabInputTerminal` với `tab.label` thuộc map terminal của extension, rồi dùng `group.viewColumn`. Không thấy thì dùng `ViewColumn.Beside`. Đặt `isTransient: true`. Fallback `sendText` với argv đã quote khi `shellIntegration` là undefined.
- Setting `agentAccounts.terminal.reuseExisting` (mặc định `true`): click account đã có terminal → focus terminal đó; `Shift`/menu "Mở terminal mới" → luôn tạo mới.
- `onDidCloseTerminal` → gỡ map. Khi terminal đóng → trigger refresh usage của account đó (sau 3s).
- Lệnh + keybinding giống Claude Code extension: `agentAccounts.openTerminal` (`Ctrl+Esc` / `Cmd+Esc`, `when` không xung đột), nút trên `editor/title`.

### 6.3 UsageService
- Poll mỗi `agentAccounts.usage.refreshIntervalMinutes` (mặc định 10, tối thiểu 3) **chỉ khi cửa sổ VS Code focus**; khi focus lại mà dữ liệu > 5 phút → refresh.
- Tối đa 2 request đồng thời; mỗi request có `AbortSignal` + timeout 15s.
- Lỗi/HTTP 429 → exponential backoff (1→2→4→…→30 phút) theo account; refresh thủ công bỏ qua backoff.
- Cache snapshot cuối vào `globalState` để mở VS Code là có số ngay (đánh dấu cũ).
- Setting tắt poll từng provider: `agentAccounts.<provider>.usagePolling` (giống tuỳ chọn tắt polling Claude của Orca).

### 6.4 Status bar
- 1 item: account có cửa sổ gần cạn nhất của terminal đang focus (hoặc toàn cục), vd `$(pulse) Claude·work 72% · 1g05p`. Click → focus sidebar.

### 6.5 Message protocol (webview ↔ host), định nghĩa trong `src/ui/protocol.ts`
- host → webview: `{ type: 'state', providers: ProviderView[], accounts: AccountView[], usage: Record<string, UsageSnapshot>, now: number }`.
- webview → host: `ready`, `addAccount`, `openTerminal {accountId, newTab?}`, `refresh {accountId?}`, `login {accountId}`, `rename {accountId}`, `remove {accountId}`, `activate {accountId}`, `reorder {ids}`, `revealHome {accountId}`.
- Host validate mọi message (accountId phải tồn tại); webview không nhận path/token.

### 6.6 Xoá account
- Hỏi xác nhận; tuỳ chọn "Xoá cả thư mục home (đăng xuất vĩnh viễn)". Không bao giờ xoá home của System default. Đóng terminal của account trước khi xoá.

## 7. Các phase

Từ Phase 1: Astra làm → tự chạy `pnpm typecheck && pnpm lint && pnpm test` xanh → commit → Opus review (§8) → sửa → sang phase tiếp. Đầu Phase 1 chạy `git init -b main`, commit docs và fixtures trước scaffold.

| Phase | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| 0. Spike | Xác minh mọi mục **[SPIKE]** ở §3; chỉ kiểm type terminal, GUI chuyển sang Phase 1 | `docs/spikes.md`: lệnh đã chạy, output (đã redact), kết luận + nhánh chọn cho agy; fixtures trong `test/fixtures/`. Miễn pnpm và commit, đưa vào commit đầu Phase 1 |
| 1. Scaffold | `package.json` (engines vscode ≥ 1.95, activation `onView`/`onCommand`), contributes (viewsContainers, views, commands, menus, keybindings, configuration), esbuild, tsconfig strict, eslint, vitest, scripts `build`, `watch`, `typecheck`, `lint`, `test`, `test:integration`, `package` (`@vscode/vsce`) | F5 mở Extension Host, thấy icon + sidebar rỗng "Chưa có tài khoản". `@types/vscode` ghim `~1.95.0` khớp `engines.vscode ^1.95.0`. Lệnh dev 'Open test terminal' xác nhận trong Extension Host: terminal mở ở group bên phải, lần mở thứ hai vào cùng group, reuse hoạt động, `env: {X:null}` gỡ được biến. |
| 2. Core | `types`, `paths`, `exec`, `log` (redact), `accountStore`, `usageService`, `terminalManager` | Unit test: store CRUD/migration, backoff + poll bằng fake timers, giới hạn đồng thời, quote argv cho 3 loại shell |
| 3. Claude | M1 đã đóng (§3.1). Viết adapter + credentials + parser | Thêm account → login trong terminal phải → sidebar hiện email/plan + 5h/weekly + reset; System default hoạt động; test parser với fixture + key lạ |
| 4. Codex | adapter + `appServerClient` + parser | Như trên cho Codex; process app-server luôn bị kill (test bằng fake process); config.toml được mirror |
| 5. Antigravity | System default và nhánh A sau setting (§3.3) | Usage nhiều nhóm model hiển thị đúng; M2 chờ người dùng chạy cả hai biến thể |
| 6. UI hoàn chỉnh | webview Preact đầy đủ §6.1, status bar, sắp xếp, kéo thả/reorder | Ảnh chụp theme sáng + tối + high contrast trong `docs/reviews/phase-6/`; không lỗi CSP trong DevTools webview |
| 7. Đóng gói | README (tiếng Việt), CHANGELOG, `pnpm package` ra `.vsix`, integration test activate + `openTerminal` | Cài `.vsix` vào VS Code sạch chạy được |

## 8. Checklist review cho Opus 5.5

Output mỗi lần review: `docs/reviews/phase-<N>.md`, mỗi finding có mức `blocker | major | minor | nit`, `file:line`, bằng chứng, đề xuất sửa. Phase chỉ qua khi không còn `blocker`/`major`.

1. **Bảo mật**
   - Token không xuất hiện trong: log/OutputChannel, message tới webview, `globalState`, thông báo lỗi, exception.
   - Webview: CSP chặt (`default-src 'none'`, script có nonce, `localResourceRoots` chỉ `dist/webview` + `media`), không `innerHTML` với dữ liệu người dùng.
   - Không shell injection: label/email không bao giờ vào lệnh; spawn bằng argv không qua shell; quote đúng khi `sendText`.
   - Home dir quyền `0700`; symlink không trỏ credential; không đọc ngoài home account.
   - Không tự refresh OAuth token. Env của từng account gỡ đúng danh sách biến ở §2. Không truyền `refreshToken:true` hay `--startup-sign-out` cho Codex.
2. **Đúng đắn**
   - % luôn là 'đã dùng': Claude `utilization` và Codex `usedPercent` giữ nguyên. Với agy lấy `(1 - remaining_fraction) * 100`. Bucket chỉ có số lượng thì không bịa ra %.
   - `resetsAt` xử lý cả epoch giây/ms/ISO; hiển thị giờ địa phương; reset đã qua → refresh 1 lần, không lặp vô hạn.
   - Parser chịu được field thiếu/thừa; status map đúng (401 → `token_expired`/`not_signed_in`, 429 → backoff).
   - Mỗi terminal chạy đúng account (env đúng, không rò env từ terminal khác).
3. **Tài nguyên**: mọi `Disposable`, timer, child process (`codex app-server`, `agy`, `security`) được dọn khi abort/timeout/deactivate; không poll khi cửa sổ không focus.
4. **Đa nền tảng**: path Windows, junction/copy fallback, macOS Keychain, Linux keyring vắng mặt, Remote-SSH/WSL (`extensionKind`).
5. **UX**: trạng thái rỗng/lỗi rõ ràng; theme; bàn phím; không chặn UI thread của extension host.
6. **Kiểm thử**: với Xvfb luôn thêm `--ozone-platform=x11`, xác minh cửa sổ trên X11 khi đo stable. Test bắt được bug thật (parser, quy đổi %, backoff, quote shell), không test wiring/tautology.

## 9. Rủi ro đã biết

| Rủi ro | Giảm thiểu |
|---|---|
| Endpoint usage Claude là API không công khai, có thể đổi | Parser generic, status `unavailable` khi lỗi schema, có thể tắt polling |
| Codex có thể tự làm mới token lúc đọc quota và ghi auth.json đồng thời với TUI | Extension giữ `refreshToken:false`, có thể tắt polling |
| `codex app-server` đánh dấu experimental | Type sinh từ đúng version, ghi version tối thiểu, lỗi → `unavailable` |
| `agy` chỉ 1 login/máy | Giữ nhánh A tắt mặc định tới khi đạt M2 |
| Đổi HOME làm mất cấu hình git/ssh/shell trong terminal agy | Chỉ đặt env riêng cho tiến trình agy, link có chọn lọc, ghi rõ trong UI và README |
| Token hết hạn khi không mở CLI lâu | Không refresh; hướng dẫn mở terminal |
| Poll nhiều account bị rate-limit | Interval tối thiểu, đồng thời ≤ 2, backoff |
| `Ctrl+Esc` xung đột Claude Code extension nếu cài cả hai | `when` clause + cho phép đổi trong Keyboard Shortcuts |

## 10. Quy ước

- TypeScript `strict`, không `any` ngoài code sinh tự động; không thêm dependency runtime ngoài: `preact`, `@vscode/codicons`. Dev: `esbuild`, `typescript`, `eslint`, `vitest`, `@types/vscode`, `@vscode/test-electron`, `@vscode/vsce`. Bổ sung dev `@types/node` cho API Node trong extension và test, `typescript-eslint` để ESLint đọc TS/TSX và kiểm quy tắc cấm `any`.
- Package manager: `pnpm`. Node theo máy dev (v26).
- Chuỗi UI tiếng Việt qua `vscode.l10n` / `package.nls.json` (để sau thêm tiếng Anh).
- Commit theo phase: `feat(phase-N): …`.

## 11. Ngoài phạm vi MVP (chủ dự án sẽ bổ sung sau)

Tự động chuyển account khi chạm giới hạn, chọn account theo project/workspace, chat UI, tiêu reset credits của Codex, thống kê chi phí, thêm provider khác (Cursor, Gemini CLI, …).

## 12. Prompt giao việc

**Cho GPT-6.3 Astra:**
> Đọc `docs/PLAN.md`. Làm lần lượt Phase 0 → 7. Bắt đầu bằng Phase 0 và không viết code provider trước khi `docs/spikes.md` có kết luận cho mục đó. Tuân thủ §2 (quyết định đã chốt) và §10. Phase 0 không chạy `pnpm` và không commit vì chưa scaffold. Từ Phase 1 chạy `pnpm typecheck && pnpm lint && pnpm test` xanh, commit, rồi dừng chờ review. Nếu thực tế mâu thuẫn với kế hoạch, ghi vào `docs/spikes.md` và chọn phương án an toàn nhất, không âm thầm thu hẹp phạm vi.

**Cho Claude Opus 5.5:**
> Đọc `docs/PLAN.md` và `docs/spikes.md`, review diff của phase vừa commit theo checklist §8. Ghi kết quả vào `docs/reviews/phase-<N>.md` (mức độ, `file:line`, bằng chứng, đề xuất). Tự chạy `pnpm typecheck && pnpm lint && pnpm test`. Chỉ cho qua phase khi không còn finding `blocker`/`major`. Không sửa code trực tiếp trừ khi được yêu cầu.

## Nhật ký thay đổi PLAN

- **2026-12-20** · [Review Phase 0](reviews/phase-0.md) §7. Cập nhật env, giao thức, quota, kiểu dữ liệu, nguồn fixture và cổng M1/M2. Chốt chính sách link home agy (M3), chuyển thử GUI sang Phase 1, sửa checklist, rủi ro và quy trình commit.
- **2026-12-20** · [Review Phase 1–2](reviews/phase-1-2.md). §2, §4–5 ghi rõ Restricted Mode, env, event, signal và đường chạy shim Windows. §3.3 giới hạn cách gọi `env` ở POSIX. Giữ chính sách agy của §2 (n7) đến khi chủ dự án đổi quyết định. §6.1–3 giữ số liệu cũ cùng lỗi, chỉ xét mốc sau khi bắt đầu request gần nhất và gộp các mốc cách lần kiểm tra dưới một phút. Chờ shell integration tối đa 3 giây, chỉ dùng overload argv với lệnh cố định an toàn. `~` hoặc `$HOME` đứng riêng chọn thư mục con mặc định. Kho không tương thích khóa ghi, quarantine chỉ lưu metadata phục hồi để tránh nhân bản dữ liệu nhạy cảm.
- **2026-12-20** · Phase 4 đi trước Phase 3 theo yêu cầu của chủ dự án, M1 và M2 vẫn giữ nguyên. §3.2 dừng sau `account/read` với kiểu đăng nhập ngoài ChatGPT (hiện `unavailable`). §4 thêm `UsageSnapshot.plan?`, dùng credits của bucket chính, giữ email trong bộ nhớ và chỉ lưu plan với UUID cục bộ. Không lưu định danh do Codex trả về. §5 tách lệnh vào `src/accountCommands.ts`. §6 dùng sidebar tối giản trước Phase 6, gửi usage theo từng dòng cùng chuỗi dịch. Khi thêm System default chỉ đọc phiên sẵn có. Không tái sử dụng tab login để chạy CLI. §6.6 chỉ xóa home riêng đúng UUID dưới homeRoot hiện tại và không qua symlink. Nếu đã đổi root, vẫn có thể xóa khỏi danh sách.
- **2026-12-20** · [Review Phase 4](reviews/phase-4.md). §3.2 kẹp % Codex vượt trần và nhận diện phiên bị thu hồi. §6 dịch thời lượng trong webview, kiểm tra lại login khi chuyển terminal nếu dùng sendText. Chờ CLI dừng tối đa 3 giây trước khi cho phép xóa home, giữ cache tới khi xóa thành công. §9 ghi rủi ro Codex tự refresh.
- **2026-12-20** · Theo điều phối, làm liên tiếp Phase 3 và 5 với commit riêng rồi dừng chờ review. M1 **chờ người dùng chạy script** vì các credential hiện có hết hạn, chưa xác minh được schema 200 thật. Dùng mẫu công khai và bundle 2.1.337 (§3.1). M2 **chờ người dùng chạy script** `scripts/verify-agy-isolation.sh` vì chưa thử login với keyring tạm. Giữ System default, nhánh A POSIX tắt mặc định và không triển khai B (§3.3, §7).
- **2026-12-20** · Phase 3. §3.1 dùng User-Agent `claude-code/2.1.337 (Agent Accounts)`, giữ mtime hoặc dấu vân tay Keychain trong bộ nhớ sau 401. §4, §6.3 truyền cờ làm mới thủ công vào fetch và dùng `retryAfterMs` của HTTP 429 khi hợp lệ, không lưu trường này. §5 gom kiểm tra CLI, home và dữ liệu chung vào `src/providers/common.ts`. Script M1 chỉ tạo file mới, che cả chuỗi ngoài thời gian ISO.
- **2026-12-20** · Phase 5. §4 thêm `isolationWarning?` và `beforeRemove?`. §3.3 và §6.6 ngăn sử dụng tài khoản cô lập đã lưu khi tắt setting, vẫn cho dọn daemon riêng lúc xóa. Không dừng daemon System default. Script M2 kiểm tra thêm nội dung keyring tạm bằng SHA-256, hiển thị số quota để đối chiếu, không in JSON gốc. Smoke chỉ đọc thực tế trả `not_signed_in` khi chặn OAuth, chưa xác nhận lại được `not_eligible` trên máy. Hai fixture eligibility vẫn phải đạt.
- **2026-12-20** · [Review Phase 3–5](reviews/phase-3-5.md). §6.3 Retry-After chỉ kéo dài backoff, tối đa 6 giờ. Sau login dùng poll thường, fallback khi rời tab chỉ một lần. §3.1 đọc email cục bộ một lần khi tải lại, M1 chỉ giữ số liệu hạn mức. §3.3 bỏ reset trước năm 2000. M2 so dấu vân tay tệp và danh sách item Secret Service, không chạy agy trên HOME thật. §6.6 thiếu agy thì hỏi lại trước khi tiếp tục xóa.
- **2026-12-20** · Theo yêu cầu vòng này, triển khai Phase 6 và 7 liên tiếp với hai commit riêng rồi dừng chờ Opus. Phase 6 §5–6 chuyển thanh công cụ từ view/title vào Preact để hiện chế độ sắp xếp, đặt trạng thái rỗng trong App. Dùng nút lên/xuống và Alt+↑/↓ trong nhóm. Giao thức thêm init, sort, install và guide, chỉ host quyết định đường dẫn và URL. Giữ dữ liệu cũ khi có lỗi như nhật ký review 1–2. Ảnh dùng bản sao extension trong HOME tạm, dữ liệu minh họa chỉ ở bộ nhớ và CLI giả trong PATH. Chạy bằng xvfb-run -a pnpm test:visual trên Linux.
- **2026-12-20** · Phase 7 §7. VS Code 1.95 từ chối hộp thoại xác nhận dưới `--extensionTestsPath`. Kiểm thử lấy executable qua `@vscode/test-electron`, mở cửa sổ riêng với extension điều khiển tạm và thao tác QuickPick, InputBox, nút xác nhận thật qua DevTools. Xóa API `openTest` khỏi sản phẩm, kiểm tra hai tab bên phải và gỡ biến bằng CLI giả. VSIX được cài bằng CLI vào môi trường tạm, kiểm tra cả đường dẫn extension đang chạy. Giữ publisher mẫu `agent-accounts` cho tới khi phát hành.
- **2026-12-20** · [Review Phase 6–7](reviews/phase-6-7.md). §6.3 thay lượt poll thường sau đăng nhập bằng một lần kiểm tra khi có focus, kể cả khi tắt polling. Giữ yêu cầu đến lúc bắt đầu đọc, vẫn chờ backoff, Retry-After và kiểm tra phiên sau 401. §6.1 và §6.4 thêm ngày địa phương khi reset khác hôm nay, dùng ngày và giờ cho đếm ngược dài, đổi đơn vị tuổi dữ liệu và giữ nội dung khi tải lại. Hiển thị Claude trước Codex và cập nhật kết quả dò CLI khi mở terminal hoặc khi có phản hồi từ CLI. §7–8 kiểm thử lấy ID extension từ manifest, thêm tình huống Codex mô phỏng khi tắt polling và mở rộng CI từ Windows sang macOS. VSIX nội bộ giữ publisher mẫu đến khi có ID phát hành. Trên Linux, VS Code 1.95.0 nhận cả hai CLI thật với HOME trống, chặn mạng, và báo chưa đăng nhập. OAuth thật, Keychain, Windows, Remote SSH và WSL vẫn cần nghiệm thu trên môi trường tương ứng. M1 và M2 tiếp tục chờ người dùng.
- **2026-12-20** · [T0](spikes-terminal.md#m1) đóng **M1**. Đã kiểm tra redaction của phản hồi HTTP 200 thật và chạy parser v1 trên fixture. Kết quả `ok`, hai cửa sổ 5 giờ và 7 ngày, không đếm trùng `limits`. M2 vẫn mở.
