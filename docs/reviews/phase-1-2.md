# Review Phase 1 (Scaffold) và Phase 2 (Core): Agent Accounts

> Reviewer: Claude Opus 5.5 · Ngày: 20/12/2026 · Phạm vi: `git diff 021eeeb..a645795`, gồm commit `c5ea8d3` (feat(phase-1)) và `a645795` (feat(phase-2)), 33 file.
> Đối chiếu: `docs/PLAN.md` §2, §4, §5, §6, §7 (Phase 1, 2), §8, §10. Review trước: `docs/reviews/phase-0.md`.

## 1. Kết luận

**PASS có điều kiện.**

- **Phase 1 qua.** Bốn lệnh `typecheck`, `lint`, `test`, `build` đều xanh, `test:integration` xanh. Manifest đúng §2/§10. Tôi đã tự kiểm tiêu chí GUI của Phase 1 trong VS Code test instance (mục 3.3): terminal mở ở group bên phải, lần mở thứ hai vào cùng group, `env: {X: null}` gỡ được biến.
- **Phase 2 chưa qua theo §8.** Còn **3 major**, đều nằm trong `UsageService` và luồng activate. Phải sửa trước khi viết adapter Phase 3:
  1. Fetch lỗi (gồm cả 429) xoá sạch số liệu cũ và message (MA1).
  2. Refresh theo mốc reset có thể lặp vô hạn, đo được 190 lần/giây (MA2).
  3. Một setting hoặc state hỏng làm activate thất bại hoàn toàn, không có thông báo (MA3).
- Không có blocker. Phần bảo mật làm tốt: quote POSIX đúng trên bash/dash với 26 chuỗi nguy hiểm, CSP có nonce, không ghi xuyên symlink, home `0700`, gỡ env theo đúng bảng §2, cache lọc field lạ, lỗi exec không chứa argv.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 3 |
| minor | 9 |
| nit | 7 |

## 2. Bảng findings

### Major

| ID | file:line | Vấn đề | Bằng chứng (lệnh → kết quả) | Đề xuất sửa |
|---|---|---|---|---|
| MA1 | `src/core/usageService.ts:182-184`, `:197` | Mọi lỗi fetch (throw, timeout, 429, mất mạng) thay snapshot bằng `{status:'error', windows:[]}` và bỏ luôn `error.message`. Hệ quả: sidebar mất toàn bộ thanh usage và giờ reset trong cả chu kỳ backoff (tới 30 phút), dù §6.3 yêu cầu cache snapshot cuối và §6.1 cần dòng "Cập nhật x phút trước" và "lỗi ngắn". Endpoint Claude hay trả 429, nên trường hợp này sẽ gặp thường xuyên. Lỗi cũng không được ghi vào log, nên không chẩn đoán được. | Script `/tmp/rev12/loop.ts` (bundle bằng esbuild): lần 1 fetch ok trả `[{"key":"five_hour","usedPercent":40}]`, lần 2 throw `HTTP 429` → `s.get('a')` = `{"windows":[],"status":"error"}` | Khi lỗi thì giữ `windows`/`credits`/`fetchedAt` của snapshot trước, chỉ đổi `status`. Thêm `message: redact(String(error.message)).slice(0, 200)`. Tốt nhất là tách `lastOk` khỏi trạng thái lỗi (ví dụ `UsageSnapshot.error?: { message?: string; at: number }`) để UI hiện số cũ cùng cảnh báo. Ghi `log.write` (đã redact) khi lỗi. Thêm unit test: ok → 429 thì vẫn còn windows cũ |
| MA2 | `src/core/usageService.ts:121-126`, `:193-196` | Refresh theo mốc reset không có giới hạn tần suất. Một mốc `t` được coi là mới khi `t > lastReset`, nhưng `lastReset` chỉ tiêu thụ các mốc có trong snapshot **trước**. Nếu provider trả `resetsAt` nằm trong quá khứ và thay đổi qua mỗi lần gọi (lệch đồng hồ, server tính lại mốc cho một cửa sổ đã hết hạn, parser lỗi), mỗi response lại tạo một mốc "mới quá hạn" và fetch được gọi ngay. Kết quả là vòng lặp chỉ bị chặn bởi độ trễ của fetch. Điều này vi phạm §8.2 "không lặp vô hạn", và ở endpoint thật thì dẫn tới 429 hoặc bị chặn | Script `/tmp/rev12/loop.ts`, fetch trả `resetsAt: Date.now() - 1000` và mất 5ms → **190 lần fetch trong 1 giây** | Chỉ kích hoạt reset cho mốc rơi vào sau thời điểm **bắt đầu** request trước: lưu `startedAt` vào `Cached` và thay `lastReset` bằng `resetTimes(snapshot).filter(t => t > cached.startedAt)`. Mốc đã quá hạn từ lúc gửi request không thể là "reset mới" nên không bao giờ lặp; reset xảy ra trong lúc đang fetch vẫn được kiểm lại đúng một lần. Thêm sàn tối thiểu (`due >= checkedAt + 60_000`) để phòng thủ. Thêm test với mốc trôi trong quá khứ, đếm số fetch |
| MA3 | `src/extension.ts:16-24`; `src/core/paths.ts:9-11`; `src/core/accountStore.ts:19-21`, `:46`; `src/core/usageService.ts:63-64` | `activate` gọi `homeRoot()`, `AccountStore.open()` và `new UsageService()` mà không bắt lỗi. Bất kỳ lỗi nào trong ba bước này làm activate reject. Khi đó không lệnh nào được đăng ký ("command not found"), sidebar trống, và người dùng không thấy thông báo nào. Các trường hợp kích hoạt: setting `homeRoot` là `~`, `~\.agent-accounts` (cách gõ phổ biến trên Windows), `$HOME/...` hoặc đường dẫn tương đối; downgrade extension sau khi bản mới đã ghi `version: 2`; **một** account hỏng (label rỗng) làm hỏng cả store; cache usage sai shape | `/tmp/rev12/act.ts` → `homeRoot("~")`, `homeRoot("~\\.agent-accounts")`, `homeRoot("$HOME/.agent-accounts")` đều THROW. `AccountStore.open({version:2})` → THROW `Phiên bản chưa hỗ trợ`. Store chứa 1 account label `" "` → THROW `Dữ liệu tài khoản không hợp lệ`. Cache `{broken:true}` → THROW `saved is not iterable` | Bọc phần khởi tạo trong try/catch. Khi lỗi thì vẫn đăng ký sidebar và lệnh ở chế độ hạn chế, hiện `showErrorMessage` kèm nút "Mở cài đặt". `homeRoot` chấp nhận `~`, `~\` (và cân nhắc `${env:HOME}`). Store: với version tương lai thì vào chế độ chỉ đọc, không ghi đè; account hỏng thì bỏ qua từng mục, giữ bản thô dưới key `agentAccounts.v1.quarantine`, không ném lỗi cho cả store. Cache usage: `Array.isArray` và kiểm từng phần tử, sai thì bỏ |

### Minor

| ID | file:line | Vấn đề | Bằng chứng | Đề xuất sửa |
|---|---|---|---|---|
| mi1 | `src/core/terminalManager.ts:19-21`; `test/unit/terminalManager.test.ts:18-23` | PowerShell: `& 'exe' '…'` an toàn ở tầng shell (`$()`, backtick, `;`, `\|` đều literal, nháy cong U+2018–201B bị từ chối). Nhưng ở tầng truyền argv cho file thực thi, Windows PowerShell 5.1 (shell mặc định của VS Code trên Windows khi chưa cài pwsh) và pwsh < 7.3 ở chế độ Legacy làm **sai argv**: không escape `"` bên trong đối số, **bỏ hẳn** đối số rỗng `''`, và đường dẫn có khoảng trắng kết thúc bằng `\` thì thành `"C:\a b\"` khiến CRT nuốt dấu nháy. Test hiện chỉ so chuỗi đầu ra, nên nó đang ghim chính hành vi sai đó (`''` có trong chuỗi mong đợi) | Quote thử: `"dq"` → `& 'tool' '"dq"'`, `''` → `& 'tool' ''`, `C:\dir\` → `& 'tool' 'C:\dir\'`. Hành vi PowerShell 5.1 được tài liệu hoá ở about_Parsing / `$PSNativeCommandArgumentPassing` | Với PowerShell: từ chối đối số rỗng, đối số chứa `"`, và đối số có khoảng trắng kết thúc bằng `\` (giống cách cmd đang từ chối `%`/`!`), hoặc escape theo quy tắc CRT cho chế độ legacy. Thêm job CI `windows-latest` chạy round-trip thật qua `powershell.exe`, `pwsh`, `cmd.exe` bằng một script Node in `process.argv` |
| mi2 | `src/core/terminalManager.ts:6-10` | `shellKind` coi mọi shell không nhận ra là POSIX. Trường hợp `pwsh-preview` (tên binary của bản preview) bị quote kiểu POSIX trong PowerShell: đối số chứa `'` mở được đường injection (`'x'\''; calc; '…` thì `\` là bareword còn `''` là chuỗi rỗng). fish hiểu `\\` và `\'` bên trong nháy đơn nên đối số có backslash bị đổi. nu không nối được `'a'\''b'`. tcsh mở rộng `!` ngay cả trong nháy đơn | `/tmp/rev12/quote.ts`: `pwsh-preview → posix`, `/usr/bin/fish → posix`, `/usr/bin/nu → posix`, `/bin/tcsh → posix` | Nhận diện `pwsh-preview` và `pwsh*` là PowerShell. Thêm nhánh fish (escape `\` và `'` bên trong nháy đơn). Với shell lạ (nu, tcsh, xonsh, …) thì không `sendText`: dùng `shellIntegration.executeCommand(executable, args)` nếu có (VS Code tự quote theo shell), không có thì báo lỗi rõ ràng |
| mi3 | `src/core/terminalManager.ts:103-104` | Nhánh `shellIntegration.executeCommand` là code chết. Ngay sau `createTerminal`, `terminal.shellIntegration` luôn là `undefined`, nên luôn rơi xuống `sendText`. Hệ quả: mất lợi thế quote của VS Code và mất sự kiện kết thúc lệnh (cần cho việc đọc identity sau login) | Suite GUI của tôi trên VS Code 1.151.1: `shellIntegrationImmediately: false`, `shellIntegrationLater: true` (sau khoảng 3s) | Chờ `window.onDidChangeTerminalShellIntegration` cho đúng terminal, timeout khoảng 3s, rồi gọi `executeCommand(argv[0], argv.slice(1))` (API 1.93, có trong `@types/vscode` 1.95). Hết hạn thì mới `sendText(quoteArgv(...))` |
| mi4 | `src/core/exec.ts:31-34` | Windows: `spawn(file, args, { shell: false })` không chạy được shim `.cmd`/`.bat`. Bản npm của `claude` và `codex` trên Windows là `claude.cmd`/`codex.cmd`. libuv chỉ dò `.com`/`.exe`, nên gọi `claude` sẽ ra `ENOENT` (CLI bị báo "chưa cài" dù đã cài). Gọi thẳng `claude.cmd` thì Node ≥ 20.12.2 ném `EINVAL` (CVE-2024-27980), mà VS Code 1.95 chạy Node 20.18. Phải xử lý trước Phase 3/4 vì `detectCli`, `readIdentity` và `codex app-server` đều đi qua `exec` | Đọc code. Hành vi Node theo security release 04/2024 | `detectCli` phân giải đường dẫn đầy đủ theo `PATHEXT`. Gặp `.cmd` thì ưu tiên tìm binary gốc (`codex` npm có exe native trong `vendor/`, `claude` có bản native installer), nếu không có thì chạy qua `cmd.exe /d /s /c` với đúng quy tắc quote/từ chối của `quoteArgv(…, 'cmd')`. Map `EINVAL` thành thông báo rõ ràng |
| mi5 | `src/core/paths.ts:56`, `:72`, `:75` | Nguồn cấu hình là symlink thì bị từ chối: `~/.codex/config.toml`, `~/.claude/settings.json`/`CLAUDE.md`/`skills`, và thư mục cha `~/.config`. Đây là bố cục rất phổ biến khi dùng dotfiles (stow, chezmoi, home-manager). Từ chối không tăng bảo mật, vì link đích vẫn trỏ tới chính đường dẫn nguồn. PLAN §3.2 chỉ yêu cầu "nguồn đọc được và không rỗng". Ngoài ra `mirrorCodexConfig` ném cùng một lỗi cho cả trường hợp **không có** `config.toml` (cài mới, rất thường gặp), nên adapter sẽ cảnh báo sai | Đọc code. `test/unit/paths.test.ts:19-20` đang khẳng định hành vi từ chối | Đọc nguồn bằng `stat` (đi theo link) thay cho `lstat`, chỉ chặn khi `realpath` của nguồn trùng file credential trong danh sách cấm (§3.1). Vẫn giữ `lstat` cho đích (không ghi xuyên link, đúng như hiện tại). `ENOENT` của nguồn trả `false`/`'missing'` thay vì throw |
| mi6 | `src/core/log.ts:10` | `redact` có độ phức tạp bậc hai với chuỗi nhiều dấu `.`/`-`: `\b[\w.-]*(?:token…)` quét lại từ mỗi word boundary. Hàm chạy đồng bộ trên thread của extension host (`Log.write` và `snapshotForCache`), nên một stderr hoặc message dài của CLI có thể chặn toàn bộ extension host | `/tmp/rev12/redact.ts`: `'a-'×2000` mất 18ms, `×8000` mất 231ms, **`×32000` (64KB) mất 3365ms**. Chuỗi thường `'ab '×32000` chỉ mất 1.9ms | Cắt input trước khi redact (ví dụ 4KB, message UI 200 ký tự). Đổi tiền tố thành `(?<![\w.-])[\w.-]*?(?:token\|…)` hoặc tách token theo khoảng trắng rồi so từng token. Thêm test thời gian với input 64KB |
| mi7 | `test/integration/suite.cjs:1-5`, `test/integration/run.mjs:8-13` | Integration test chỉ là kiểu "không ném lỗi": activate rồi gọi `openTerminal` mà không assert gì. Test chạy trên VS Code stable mới nhất (1.151.1), không phải mốc sàn `engines ^1.95.0`. Astra cũng không để lại bằng chứng nào cho tiêu chí GUI của Phase 1 (cùng group, reuse, `env:{X:null}`) | `pnpm test:integration` tải `vscode-linux-x64-1.151.1`. Tôi đã tự kiểm cơ chế ở mục 3.3 (đạt). Thử với `1.95.0` thì tải thất bại (`ENETUNREACH`) | Đưa các assert ở mục 3.3 vào suite: tìm group theo `TabInputTerminal` + `tab.label`, mở lần hai vào cùng `viewColumn`, terminal ghi marker `PASS` khi biến bị gỡ. Thêm `version: process.env.VSCODE_VERSION ?? '1.95.0'` và chạy cả `stable` |
| mi8 | `src/core/terminalManager.ts:84-87`; `src/core/exec.ts:32`; `src/core/types.ts:39-41` | Ngữ nghĩa env giữa adapter và core chưa rõ, sẽ gây lỗi khi viết adapter. (1) `{...adapter.env(account), ...accountEnv(account)}`: core ghi đè adapter, rồi riêng agy lại bị xoá `HOME`/`XDG_*`, nên `adapter.env` thực chất chỉ dùng được cho terminal và không cho thấy env của tiến trình. (2) `exec` mặc định `env = {}`, nghĩa là kế thừa nguyên `process.env`, gồm cả `CLAUDE_CONFIG_DIR`/`CODEX_HOME` của Orca có thật trên máy này (phase-0 V17). Một adapter quên truyền env sẽ đọc nhầm login. (3) Nhánh A của agy dùng `launchArgs = ['env', …, 'agy']`, mà Windows không có `env`. (4) `detectCli()` không nhận `AbortSignal`, nên không huỷ được khi deactivate | Đọc code. `accountEnv(account, 'process')` có sẵn nhưng chưa có call site nào ngoài test | Đổi thành `ProviderAdapter.env(account, target: 'shell' \| 'process')` hoặc bỏ hẳn, để core sở hữu danh sách gỡ còn adapter chỉ trả phần bổ sung. Bắt buộc truyền env cho `exec`, hoặc tạo wrapper `execFor(account, file, args, signal)` luôn áp `accountEnv(account, 'process')`. Ghi vào PLAN §3.3: nhánh A chỉ áp dụng cho POSIX, Windows dùng `& { $env:HOME=…; agy }` hoặc chưa hỗ trợ. Thêm `signal` cho `detectCli` |
| mi9 | `src/core/accountStore.ts:37-95`; `src/core/terminalManager.ts:49-117`; `src/core/usageService.ts:93-96`, `:132-146`; `src/extension.ts:20-22`, `:53` | Thiếu các hook Phase 3–6 sẽ cần. `AccountStore` không có `onDidChange`, nên UsageService/sidebar không biết add/remove (`schedule()` chỉ được gọi khi đổi focus hoặc config). `TerminalManager` không phát sự kiện thay đổi (§6.1 cần số terminal mỗi account). UsageService không phát `loading` khi job bắt đầu. Đóng terminal login chỉ refresh usage, chưa đọc lại identity (Phase 3: "login → sidebar hiện email/plan"). "Làm mới tất cả" với provider chưa đăng ký thì gặp `providers.get(...)!` → TypeError → `error` + backoff thay vì `cli_missing` | Đọc code | Thêm `onDidChange` cho store và terminal manager, rồi nối với `usage.schedule()`. Thêm `UsageService.isLoading(id)` hoặc phát snapshot `loading`. Callback đóng terminal (và sự kiện `onDidEndTerminalShellExecution` của lệnh login) gọi `readIdentity` rồi `store.update(id, {identity})`. Ở `fetch` trả `cli_missing` khi chưa có adapter |

### Nit

| ID | file:line | Vấn đề | Đề xuất |
|---|---|---|---|
| n1 | `src/ui/sidebarProvider.ts:22` | Tên biến cảnh báo được chèn vào HTML mà không escape. Hiện tại an toàn vì `inheritedOverrides` chỉ trả về key khớp (không phân biệt hoa thường) với danh sách `[A-Z_]` cố định, nhưng đó là bất biến ngầm | Escape giống chuỗi `empty`, hoặc chuyển cảnh báo qua message `state` sang Preact |
| n2 | `package.json:32`, `:40-43` | Keybinding `ctrl+escape` chỉ hoạt động khi sidebar đang focus (`focusedView == agentAccounts.sidebar`), nên gần như vô dụng, dù đúng là không xung đột với Claude Code (bên đó dùng `editorTextFocus`, `terminalFocus`, … và `alt+y` trên Windows). Nút `editor/title` hiện trên mọi editor | Thêm điều kiện `terminalFocus && agentAccounts.ownTerminalFocused` (context key đặt khi terminal đang active là của extension), và ghi trong README cách đổi phím. Thêm `when` cho `editor/title`, ví dụ `agentAccounts.hasAccounts` |
| n3 | `src/core/accountStore.ts:43-47` | Comment ghi "v0 … thứ tự mặc định theo vị trí", nhưng code sort theo `a.order`. Nếu thiếu `order` thì so sánh ra NaN và thứ tự phụ thuộc engine. v0 chưa từng được phát hành, nên đây là migration giả định | Dùng `(a.order ?? index)`, hoặc bỏ v0 và giữ khung migration cho v1→v2 |
| n4 | `src/core/env.ts` (mới), `package.json:11` | Hai quyết định chưa có trong PLAN: tách `env.ts` (§5 chưa liệt kê) và `untrustedWorkspaces.supported: false` (extension bị tắt hẳn ở Restricted Mode) | Cập nhật PLAN §5. Ghi quyết định về Restricted Mode vào §2 (hoặc chọn `"limited"`, chỉ cho xem usage) |
| n5 | `.vscode/tasks.json:4-5` | Task `type: process` với `pnpm`: trên Windows `pnpm` là `pnpm.cmd`, nên F5 có thể không build được | Dùng `"type": "shell"` hoặc `"type": "npm"` |
| n6 | `src/core/paths.ts:84` | Khi Windows từ chối symlink, file được copy đúng một lần (`wx`) và không bao giờ cập nhật, nên `settings.json` của account dần lệch khỏi bản gốc | Ghi rõ trong UI/README, hoặc copy lại mỗi lần `prepareHome` nếu nguồn mới hơn (vẫn ghi qua file tạm + rename) |
| n7 | `src/core/env.ts:10-11`, `:21` | System default của agy cũng gỡ `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` (đúng theo bảng §2). Biến này chỉ đổi nơi lưu token, không đổi danh tính. Người dùng nào cố ý đặt nó cho login mặc định (máy không có Secret Service) sẽ thấy System default báo chưa đăng nhập | Chủ dự án xác nhận ở PLAN §2: chỉ gỡ biến này cho account cô lập, giữ nguyên cho System default |

## 3. Kết quả các lệnh kiểm tra

Tất cả chạy trên máy dev: Node v26.13.1, pnpm 12.25.1. Có `DISPLAY=:0` và `/usr/bin/xvfb-run`. Lệnh VS Code chạy với `env -u CLAUDE_CONFIG_DIR -u CODEX_HOME`, `HOME` là thư mục tạm, `--user-data-dir`/`--extensions-dir` tạm. Tôi không đọc hay ghi `~/.claude*`, `~/.codex`, `~/.config/orca`, keyring, và không login, logout hay refresh token nào. Script thử nghiệm nằm ở `/tmp/rev12`, ngoài repo.

### 3.1. Lệnh của dự án

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | Đạt (`tsc --noEmit`, không lỗi) |
| `pnpm lint` | Đạt (`eslint .`, không cảnh báo) |
| `pnpm test` | Đạt: 5 file, **30/30 test**, 1.01s |
| `pnpm build` | Đạt: `dist/extension.cjs` 14.3kb, `dist/webview/main.js` 10.8kb, `main.css` 25.7kb, `codicon-*.ttf` 78.3kb |
| `xvfb-run -a pnpm test:integration` | Đạt (exit 0, 108s) trên **VS Code 1.151.1** (stable do `@vscode/test-electron` tự tải). Suite chỉ activate và gọi lệnh, không có assert (mi7) |
| `runTests({version:'1.95.0'})` (thử ở mốc engine sàn) | **Không chạy được**: tải VS Code thất bại `read ENETUNREACH` sau 3 lần thử. Thư mục tải dở đã xoá |

### 3.2. Quote argv (`/tmp/rev12/quote.ts`, bundle esbuild, gọi `quoteArgv` thật)

- **POSIX** (round-trip thật qua `/bin/bash -c` và `/bin/dash -c`, kết quả so bằng `printf '%s\0'`): **26/26 chuỗi khớp** với đầu vào. Các chuỗi đã thử: `$(touch PWNED)`, `` `touch PWNED` ``, `a; touch PWNED`, `it's`, `"dq"`, `%PATH%`, `!!`, `!VAR!`, `a & touch …`, `a | touch …`, `tiếng Việt 🚀 NBSP`, U+202E, `*`, `~`, `$HOME`, `${IFS}`, `C:\dir\`, `\`, `'`, `''`, `-e`, `--%`, `’smart`, `＇fullwidth`, `#comment`, `{a,b}`. Không có file `PWNED` nào được tạo. `\t`, `\n`, `\r`, `\0`, ESC bị từ chối (có chủ đích, `\p{Cc}`). Ký tự định dạng Unicode như U+202E (đảo chiều hiển thị) vẫn được cho qua. Ký tự này không gây injection, chỉ gây nhầm lẫn khi hiển thị.
- **PowerShell** (chỉ phân tích, máy không có pwsh): mọi metachar nằm trong nháy đơn, `'` được nhân đôi, nháy cong U+2018–201B bị từ chối, nháy toàn chiều rộng U+FF07 không phải nháy của PowerShell nên an toàn. Vấn đề còn lại nằm ở tầng truyền argv trên Windows PowerShell 5.1 (mi1).
- **cmd** (phân tích, không chạy: `wine cmd` không phải tham chiếu tin cậy): `a"b` cho ra `"a"\^""b"`. cmd thấy `^"` là nháy đã escape nên không đảo trạng thái nháy, các vùng `"…"` vẫn che `& | < > ^`. CRT nhận `"a"\""b"` và trả về `a"b`. Tôi đã kiểm tay các trường hợp `"dq"`, `a""b`, `a\"b`, `x\`, đều đúng. `%`, `!` (kể cả `--%`) bị từ chối, nháy trong `argv[0]` bị từ chối.

### 3.3. Tiêu chí GUI Phase 1 (suite riêng `/tmp/rev12/gui/suite.cjs`, VS Code 1.151.1, xvfb)

Suite gọi trực tiếp `createTerminal` với đúng option mà `extension.ts` dùng, rồi chạy đúng thuật toán `tabGroups` của §6.2:

| Kiểm tra | Kết quả |
|---|---|
| Có editor ở cột 1, mở terminal `Beside` | Terminal vào group `viewColumn 2`. `tab.label` = `"Claude · a"` (trùng `name`), `input instanceof TabInputTerminal` |
| Focus về cột 1, mở terminal thứ hai bằng cột tìm được | Cả hai tab nằm trong group 2. Thuật toán §6.2 đúng |
| Focus đang ở group phải mà mở `Beside` | Sinh ra group 3. Điều này xác nhận vì sao cần dò group trước, và code đang làm đúng |
| `env: { AGENT_ACCOUNTS_TEST: null }`, biến được đặt ở extension host | Marker ghi `PASS`, biến đã bị gỡ trong terminal |
| `terminal.shellIntegration` ngay sau khi tạo / sau khoảng 3s | `undefined` / có (mi3) |

Phần reuse do code tự quản lý (`owners`). Unit test `terminalManager.test.ts:67-99` đã phủ đúng: mở đồng thời chỉ launch một lần, mở lại thì focus, đóng tab thì gỡ khỏi map.

### 3.4. Mô phỏng UsageService và activate

| Script | Kết quả |
|---|---|
| `loop.ts`: `resetsAt = Date.now() - 1000` mỗi lần fetch, fetch mất 5ms | 190 fetch/giây (MA2) |
| `loop.ts`: ok → throw 429 | Snapshot còn lại `windows: []`, không có message (MA1) |
| `act.ts`: các setting và state hỏng | Mọi trường hợp đều throw đồng bộ trong `activate` (MA3) |
| `redact.ts`: chuỗi 64KB `a-a-…` | 3365ms (mi6). Lộ một số mẫu: `Cookie: session=…`, `"key": "…"`, `token X` (có dấu cách), `ghp_…`. Các mẫu này hiện chưa xuất hiện trong luồng của dự án nên không tính là finding. Nên bổ sung khi có adapter |

## 4. Checklist §8

| Nhóm | Mục | Đánh giá |
|---|---|---|
| Bảo mật | Token không vào log, globalState, webview, lỗi | Đạt ở phạm vi Phase 2. `snapshotForCache` lọc theo whitelist và redact message (test `usageService.test.ts:157-171`). Lỗi `exec` chỉ có `ENOENT`/`Timeout`/`Aborted`, không có argv (`exec.test.ts:55-58`). Rủi ro hiệu năng của `redact` ở mi6 |
| | CSP, nonce, `localResourceRoots`, innerHTML | Đạt: `default-src 'none'`, `script-src 'nonce-…'` (24 byte ngẫu nhiên), style/font chỉ từ `cspSource`, roots chỉ gồm `dist/webview` và `media`. Webview dùng `textContent` và Preact. Một chỗ chèn HTML an toàn theo bất biến ngầm (n1) |
| | Không shell injection | Đạt với POSIX/cmd. PowerShell an toàn ở tầng shell nhưng sai argv ở 5.1 (mi1). Nhận diện shell còn lỗ (mi2). Label chỉ dùng làm tên terminal, không vào lệnh (đã kiểm bằng label `$(exit)` trong test) |
| | Home `0700`, symlink không trỏ credential | Đạt: `prepareDirectory` từ chối thư mục là symlink và `chmod 0700`. File copy có mode `0600`. Danh sách cho phép không có `.credentials.json`/`projects`/`history`. Đích không ghi xuyên link. Phần quá chặt với nguồn ở mi5 |
| | Gỡ env theo §2, System default gỡ biến kế thừa | Đạt: đúng 6/4/5 biến theo bảng. Mọi account gỡ `CLAUDE_CONFIG_DIR`/`CLAUDE_SECURESTORAGE_CONFIG_DIR`/`CODEX_HOME`. Windows xử lý không phân biệt hoa thường. Đã kiểm `null` gỡ được biến trong VS Code thật (3.3). Nguy cơ adapter quên env ở mi8. Câu hỏi PLAN ở n7 |
| Đúng đắn | Backoff 1→2→4→…→30, refresh tay bỏ qua backoff | Đạt (test 49-78). Mất dữ liệu khi lỗi (MA1) |
| | Poll chỉ khi focus, focus lại mà dữ liệu > 5 phút thì refresh, tối thiểu 3 phút | Đạt (test 27-47, 99-115) |
| | Đồng thời ≤ 2, timeout 15s, abort | Đạt (test 80-97). Slot được giải phóng khi timeout kể cả khi adapter bỏ qua signal. Adapter bắt buộc phải truyền `signal` vào `exec` |
| | Refresh một lần khi qua `resetsAt`, không lặp vô hạn | Đạt với mốc cố định (test 117-140, 173-186). **Không đạt** với mốc trôi trong quá khứ (MA2) |
| | Migration store | Có khung v0→v1, từ chối ghi đè version tương lai, lọc field lạ (test 34-52). Phản ứng khi lỗi quá mạnh tay (MA3). Ghi chú v0 ở n3 |
| Tài nguyên | Disposable, timer | Đạt: `log`, `usage`, `manager`, listener và provider đều nằm trong `context.subscriptions`. `UsageService.dispose` xoá timer và abort job (test kiểm `getTimerCount() == 0`) |
| | Kill cây process khi abort/timeout/deactivate | Đạt: POSIX dùng `detached` + `kill(-pid, SIGKILL)`, Windows dùng `taskkill /T /F`. Test xác nhận tiến trình cháu bị dừng (`exec.test.ts:29-42`). Deactivate đi qua abort của UsageService. `detectCli` chưa có signal (mi8) |
| Đa nền tảng | Windows path, junction/copy | Có fallback `junction` cho thư mục và copy cho file khi gặp `EPERM`/`EACCES` (chưa kiểm được trên Windows). Shim `.cmd` ở mi4. Copy không bao giờ cập nhật ở n6. `~\` trong `homeRoot` ở MA3 |
| | `extensionKind` | `["workspace"]`, đạt |
| Manifest | contributes, activationEvents | Đủ viewsContainers/views/commands/menus/keybindings/configuration theo §6. activationEvents có `onView` và `onCommand` (thừa nhưng vô hại kể từ 1.74) |
| | keybinding `when` | Không xung đột với Claude Code, nhưng phạm vi quá hẹp (n2) |
| | engines/types | `engines.vscode ^1.95.0`, `@types/vscode ~1.95.0`, khớp nhau. Mọi API dùng đều có từ trước 1.95 (`shellIntegration` 1.93, `tabGroups` 1.67, `l10n` 1.73) và typecheck với types 1.95 đều đạt |
| | Dependency §10 | Runtime chỉ có `preact` và `@vscode/codicons`. Dev đúng danh sách §10 |
| Kiểm thử | Bắt bug thật, không tautology | Phần lớn tốt: round-trip POSIX thật, kill tiến trình cháu thật, fake timer cho backoff/focus/concurrency, cache whitelist. Điểm yếu: test PowerShell/cmd chỉ ghim chuỗi (mi1); integration test không assert (mi7); thiếu test cho MA1 và MA2 |

## 5. Đánh giá các lệch PLAN Astra tự khai

| Lệch | Đánh giá | Ghi chú |
|---|---|---|
| Thêm `@types/node`, `typescript-eslint` | **Chấp nhận**. PLAN §10 đã có sẵn hai mục này từ commit `021eeeb` (dòng 262) nên thực ra không còn là lệch | `@types/node ^20.17` khớp Node 20 của VS Code 1.95, chọn đúng. `ts.configs.recommended` bật `no-explicit-any` ở mức error, đúng §10 |
| Tách `src/core/env.ts` | **Chấp nhận**. Gom danh sách gỡ biến, `inheritedOverrides` và `processEnv` vào một chỗ là hợp lý | Cập nhật PLAN §5 (n4). Ranh giới giữa `accountEnv` và `adapter.env` cần làm rõ trước Phase 3 (mi8) |
| Refresh một lần khi qua `resetsAt` đặt trong UsageService | **Chấp nhận**. PLAN §6.1 vốn đã giao việc này cho UsageService ("kể cả khi sidebar đóng"), webview chỉ đếm ngược | Phải sửa MA2 |
| cmd từ chối đối số chứa `%`/`!` | **Chấp nhận**. Trong cmd tương tác, `%` không escape tin cậy được bên trong nháy, và `!` phụ thuộc delayed expansion, nên từ chối là phương án an toàn nhất | Cần hiện lỗi cho người dùng (hiện tại là lỗi lệnh chung chung) và ghi trong README: đường dẫn home hoặc username Windows chứa `%`/`!` thì phải dùng PowerShell. Nên áp nguyên tắc "từ chối khi không chắc" tương tự cho PowerShell 5.1 (mi1) |

## 6. Việc áp dụng 13 mục ở phase-0 §7 vào PLAN

Cả 13 mục đã được áp dụng đủ và đúng. Tôi đối chiếu từng mục với `docs/PLAN.md` hiện tại:

| # | Mục | PLAN hiện tại | Đánh giá |
|---|---|---|---|
| 1 | §2 System default gỡ biến | Dòng 43 | Đủ |
| 2 | §2 biến gỡ bỏ | Dòng 44 + bảng 46-50. Mở rộng cho cả System default, chỉ nêu tên biến, có thêm `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` | Đủ. Câu hỏi ở n7 |
| 3 | §3.1 Login, Keychain (`-a "$USER"`), `expiresAt`, 401, cổng M1 + `User-Agent` | Dòng 56-65 | Đủ |
| 4 | §3.2 NDJSON, `refreshToken:false`, bỏ message không có `id`, -32600/-32603, reject khi child exit, giây ×1000, cấm `--startup-sign-out` | Dòng 67-75 | Đủ (có thêm "quota cần mạng") |
| 5 | §3.3 bản 1.6.1, schema JSON, nhánh A chỉ cho tiến trình agy, `server stop`, M3 | Dòng 78-86 | Đủ |
| 6 | §4 `usedPercent?`, `remainingAmount`, `disabled`, ghi chú `resetsAt`, `env: Record<string, string \| null>` | §4. `src/core/types.ts` khớp từng ký tự | Đủ |
| 7 | §5 tên fixture | Dòng 169 | Đủ |
| 8 | §6.2 `tabGroups`/`TabInputTerminal`/`isTransient`/fallback | Dòng 190 | Đủ. Tôi đã kiểm cơ chế ở 3.3 |
| 9 | §7 Phase 0, 1, 3, 5 | Bảng phase | Đủ |
| 10 | §8.2 chiều % | §8.2 | Đủ |
| 11 | §8.1 env, `refreshToken`, `--startup-sign-out` | §8.1 | Đủ |
| 12 | §9 rủi ro HOME agy | §9 | Đủ |
| 13 | §12 Phase 0 không pnpm/commit | §12 | Đủ |

**`test/fixtures/README.md`**: nguồn ghi đúng.

- `agy-usage-public.json` **trùng khớp từng byte JSON** (cả `jq -S` lẫn thứ tự key) với output đăng trên Google AI Developers Forum (topic 208451, CLI 1.5.22 macOS, tải qua Discourse API). Đã giữ `response`, `usage`, `duration_seconds`, `description` và id gốc, nên m1/m2 của phase-0 đã xử lý xong.
- Các trường định danh trong fixture thật (`email`, `orgId`, `orgName`, `storedLoginOrganizationUuid`, `configDirectory`, `projectsDirectory`, `loginExpiresAt`, `accountId`, `request_id`, `accessToken`) đều là `<redacted>` hoặc `null`.
- Các tham chiếu mục (§2.1–§4.3) đều có trong `docs/spikes.md`.
- Danh sách "chưa có" ở cuối README trung thực: chưa có 200 thật, chưa có 429. Như vậy M1 vẫn chặn Phase 3.

## 7. API core cho Phase 3–6: cần sửa trước khi viết adapter

1. **UsageService**: sửa MA1 (giữ số liệu cũ khi lỗi, có message) và MA2 (mốc reset tính theo `startedAt`). Cân nhắc thêm `retryAfterMs?` vào kết quả fetch để 429 có `Retry-After` thì dùng giá trị đó thay cho 1→30 phút.
2. **Env**: làm rõ `ProviderAdapter.env` (shell hay process), bắt buộc truyền env cho `exec` hoặc dùng wrapper theo account, và chốt cách chạy agy nhánh A trên Windows (mi8).
3. **exec trên Windows**: xử lý shim `.cmd` trước khi viết `detectCli` (mi4).
4. **Sự kiện**: thêm `AccountStore.onDidChange`, `TerminalManager.onDidChange`, trạng thái loading, và đọc identity sau khi login xong (mi9). Thiếu các hook này thì tiêu chí Phase 3 "sidebar hiện email/plan sau login" không đạt được.
5. **Terminal**: chờ shell integration rồi dùng `executeCommand(executable, args)` (mi3). Sửa `shellKind` (mi2) và giới hạn đối số cho PowerShell 5.1 (mi1).
6. **paths**: phân biệt nguồn không tồn tại với lỗi thật, và đi theo symlink khi đọc nguồn (mi5). `mirrorCodexConfig` cần trả trạng thái để adapter Codex chọn giữa "không làm gì" và "cảnh báo + giữ bản cũ" như §3.2.
7. **Activate**: chế độ hạn chế khi state hoặc setting hỏng (MA3), để các lệnh Phase 6 (xoá hoặc sửa account) vẫn dùng được khi có dữ liệu xấu.

`ProviderAdapter`, `UsageSnapshot`, `UsageWindow` và `Account` đã khớp §4 và đủ biểu diễn mọi case trong fixture: % đã dùng, chỉ có số lượng, `disabled`, reset null, credits. Chưa cần đổi shape, chỉ cần bổ sung như các mục 1 và 4.
