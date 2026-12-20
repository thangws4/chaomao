# Review T2 · Tabs, header, footer

Ngày 2026-12-21 · Reviewer: Claude Opus 5.5 · Đối tượng: `git diff 1f50163..37be149`, gồm `9b4fcc8` (sửa review T1) và `37be149` (Phase T2), kèm `docs/bench-terminal-t2.md`. Đối chiếu PLAN-terminal-ui §3.1, §3.2, §3.4, §3.5, §3.6, checklist PLAN §8 và tiêu chí C2, C5–C8 của [review T0](terminal-t0.md#3-hiệu-năng-đánh-giá-và-tiêu-chí-cho-t1).

## Kết luận

**Đạt có điều kiện, có thể sang T3.** Không có blocker.

- N1–N6 và các mục cấu trúc "trước T2" của review T1 đều đã sửa. Reviewer đã chạy lại từng mục (bảng 1).
- Typecheck, lint, unit test, build và integration xanh trên 1.95.0 và 1.151.1.
- C6–C8 đạt trên tab thật ở cả hai bản. Không thấy phiên dài chậm dần hay giữ bộ nhớ sau GC.
- Tab strip, header, footer, đổi tài khoản, khởi động lại, mở native, xoá tài khoản, khôi phục sau reload và restart, serializer đều chạy đúng như integration mô tả.

Còn một **major** về đo C2. Phần gom dòng lặp ở renderer gần như không bao giờ được bật trong sản phẩm, nhưng bench lại đo đúng nhánh có bật. Vì vậy số C2 trong `bench-terminal-t2.md` thấp hơn đường đi thật của sản phẩm (#1).

Có một **minor**: nút ■ giết luôn shell sau 1,5 s khi CLI chết vì SIGINT, dù CLI đã dừng (#2). Ngoài ra còn ba nit.

| Mức | Số lượng |
|---|---:|
| blocker | 0 |
| major | 1 (#1, phải chốt trước khi đóng C2 ở T3) |
| minor | 1 |
| nit | 3 |

## 1. Xác minh sửa lỗi T1

| # T1 | Trạng thái | Bằng chứng của reviewer |
|---|---|---|
| N1 · C6 vượt 20 MiB/tab | **Đã sửa** | Thiết kế mới chỉ giữ xterm cho tab đang chọn, tab ẩn ghi vào headless phía host. Reviewer chạy `REPEAT=1 LOADS=hidden` (5 tab thật qua `SessionManager`/`Panel`/entry webview sản phẩm, GC qua CDP). Kết quả C6 3,5 s / 15 s / sau GC: **16,1 / 13,2 / 8,0** MiB/tab trên 1.95.0 và **19,3 / 13,9 / 7,2** trên 1.151.1. Cả hai dưới 20. Số của Astra (16,3/13,5/8,2 và 19,1/12,8/7,3) tái lập được. |
| N2 · double fork thoát khỏi `killPty` | **Đã sửa** | `descendants` đọc `environ` của mọi tiến trình cùng uid nằm ngoài session của shell, tìm marker riêng của PTY, vẫn loại trừ `sharedServer` (`src/terminalPanel/processTree.ts:36-73`). CLI giả trong integration tạo `setsid -f sh -c 'trap "" HUP TERM; sleep 90 & …; exit'`. Sau khi đóng panel, `double-pid` đã chết (`test/integration/suite.cjs:59,71`). PASS trên cả hai bản. |
| N3 · SIGKILL ngay, mất lịch sử shell | **Đã sửa** | Trình tự mới: TERM cho job, HUP cho shell, chờ tối đa 1 s, quét lại rồi KILL phần còn sót (`processTree.ts:82-91`). Integration chạy bash `-i` với `HISTFILE` tạm, đóng panel bằng xác nhận, rồi assert lịch sử có `ROUND-TRIP` (`suite.cjs:72`). PASS cả hai bản. Job bỏ qua HUP/TERM (double fork trong integration) vẫn bị KILL ở lần quét lại. CLI bỏ qua INT (case `force-stop`) vẫn được dọn sau timeout. |
| N4 · phiên dài, C5 | **Đã sửa phần trôi theo lượt**. C2 tuyệt đối vẫn chưa đạt (mục 4) | Reviewer chạy 4 bộ `LOADS=yes,yes,yes` trên 1.95.0 và 1 bộ trên stable. Không có xu hướng chậm dần: 29,0→29,3→34,1 · 30,0→27,9→27,5 · 27,6→28,4→28,5 · 29,4→29,9→29,7 s, stable 30,3→30,2→30,1 s. Renderer sau GC: −3,6…19,1 MiB, nên không giữ bộ nhớ qua các lần tạo lại xterm. Đỉnh renderer stable 148,8–166,1 MiB, dưới 250. |
| N5 · canvas WebGL thừa | **Đã sửa** | Khi lỗi, `mount` gỡ `.xterm-link-layer` (`webview/screen.ts:44-47`). Integration ép `renderer: dom` nên không đi qua nhánh này. Reviewer kiểm riêng trên stable với `renderer: auto` và `--disable-gpu`: `getContext("webgl2")` = null, `#terminal canvas` = `[]`, 0 vi phạm CSP, 0 lỗi webview. |
| N6 · `printf` marker vào lịch sử | **Đã sửa phần lịch sử** | Lệnh có khoảng trắng đầu. Integration assert `HISTFILE` không chứa `633;D` (`suite.cjs:73`). Lệnh vẫn hiện trên màn hình là quyết định có chủ đích (PLAN §7). Xem thêm nhận xét bố cục ở mục 5. |
| §5.1 Protocol | Đã làm | `valid(m, active, tabs)`: action theo tập tab đang mở, input/ack/resize theo `{tab, epoch}` của tab đang hiện (`src/terminalPanel/protocol.ts:48-65`). Có thêm `model` (tabs, header, collapsed), `select/close/new/restart/native/switch/interrupt/toggle`. |
| §5.2 ID tab ổn định, epoch riêng | Đã làm | `Channel {tab, epoch}`. Unit test chặn ACK/resize/input của epoch cũ, kể cả khi chọn lại cùng tab (`test/unit/terminalState.test.ts:39-49`). |
| §5.3 SessionManager nhiều tab | Đã làm | `Map<key, Tab>`, `count(id)` cho sidebar, reuse focus tab, `launch` mở tab mới, `close(id)` đóng mọi tab của tài khoản, header lấy từ `UsageService`. |
| §5.4 Webview, ACK tab ẩn | Đã làm | Webview chỉ dựng một xterm. Khi đổi tab, host `detach()` đặt `sent = 0` và bỏ ACK chờ (`src/terminalPanel/flow.ts:81-87`), nên **PTY của tab ẩn không bị treo**. Bằng chứng: C7 ghi đồng thời 20 MiB vào 5 PTY lúc panel ẩn (4 trong 5 là tab không được chọn), assert đủ byte trên cả hai bản. Có unit test "ẩn tab đang pause". Ctrl+PageUp/Down bắt ở capture phase (`webview/terminal.ts:82-88`), integration dùng phím thật qua `xdotool`. |
| §5.5 Footer, trạng thái CLI | Đã làm, có giới hạn | Marker `OSC 633;D;<mã>`, phiên bản từ `detectCli`. Giới hạn xem #2. |
| §5.6 Serializer | Đã làm | Chỉ lưu `{references: sha256(id)[], active}` và đọc được state T1. Unit test và integration `serialized` (2 tab "đã kết thúc", đúng tab đang chọn, header vẫn thu gọn). |
| §5.7 Vòng đời | Đã làm | `Session.interrupt()`. `remove()` dừng song song. Xoá tài khoản gọi `panel.close(id)` trước (`src/accountCommands.ts:101`), có integration `remove-default`. |
| §5.8 Replay mode thiếu | **Chưa làm** | DECSCUSR, DECSTBM, `?12`, `?1005`/`?1015`, soft reset `CSI ! p` vẫn chưa được phát lại hay theo dõi. T1 ghi là điều kiện "nếu thử TUI thật", nên chuyển sang T3. |
| §5.9 Bench | Đã làm, có vấn đề phương pháp | `benchTabs.ts` dùng tab thật, có GC, phiên dài, trung vị và max. Riêng C2 đo sai nhánh (#1). |
| §5.10 HTML panel, CSP | Đã làm | Có `#bar` và `#bottom`, CSP giữ nguyên chuỗi P7, không thêm `font-src`. |

## 2. Findings mới

| # | Mức | Vị trí | Bằng chứng | Đề xuất |
|---|---|---|---|---|
| 1 | **major** (cổng đo C2) | `webview/screen.ts:92`, `webview/terminal.ts:29`, `test/integration/benchView.ts:26`, `docs/bench-terminal-t2.md:12,19` | Cờ `plain` của `writer` bị tắt vĩnh viễn ở escape đầu tiên không phải SGR hay `?2004`. Trong sản phẩm, nó còn khởi tạo bằng `!m.snapshot.byteLength`, nên mọi lần gắn lại có snapshot đều tắt gom dòng. Prompt Ubuntu mặc định phát OSC 0 khi `TERM=xterm*` (`/etc/skel/.bashrc:69`). Marker `OSC 633;D` và mọi TUI cũng phát escape. Kết quả là gom dòng **gần như không bao giờ chạy cho người dùng thật**. Bench thì dùng `bash -c` không có prompt và `writer(term, ack)` với `plain = true` mặc định, đúng nhánh có gom. Đo trên cùng máy, cùng giờ, 1.95.0, 10.000 dòng: nhánh bench **27,5–30,0 s**; ép `plain = false` (đúng đường sản phẩm) **34,2 / 35,5 / 35,4 s**; mã T1 cùng tải **35,6–47,3 s**. Mức cải thiện 35,9 → 21,9 s ghi trong bench T2 vì thế thuộc về một nhánh mà người dùng không đi qua. Gom dòng cũng chỉ có lợi với dòng giống hệt nhau liên tiếp (kiểu `yes`), rất hiếm trong output thật. | (a) Đo C2 qua entry sản phẩm (`SessionManager` + `Panel` + `webview/terminal.ts`, như `benchTabs.ts` đã làm cho C6–C8) với shell tương tác có prompt, hoặc tối thiểu gọi `writer(term, ack, false)`. (b) Gỡ `compact` cùng timer 5 ms, vì không có lợi ở sản phẩm mà thêm khoảng 70 dòng logic phải giữ đúng. Nếu muốn giữ, phải biết trạng thái parser theo từng khối thay cho cờ dính và chứng minh lợi ích trên output thật. (c) Sửa `bench-terminal-t2.md` để không quy cải thiện C2 cho thay đổi này. Xem đề xuất ngưỡng ở mục 4. |
| 2 | minor | `src/terminalPanel/session.ts:84-89`, `src/terminalPanel/sessionManager.ts:62-68,227` | Trạng thái "CLI đã thoát" chỉ dựa vào `; printf '\033]633;D;%d\007' $?` chạy sau lệnh. Khi job foreground chết vì SIGINT, bash tương tác **bỏ phần còn lại của danh sách lệnh**. Reviewer kiểm bằng PTY Python: `sleep 30; printf …`, gửi SIGINT vào nhóm foreground, kết quả là marker không in và shell trở lại prompt. Trong panel thật (stable, CLI giả không trap INT): bấm ■ thì CLI dừng, prompt `bash-5.3$` hiện lại, nhưng 1,5 s sau timer `running()` vẫn true nên gọi `ended(130)` và kill cả shell. PID shell đã chết sau 3 s, tab chuyển "Đã kết thúc (130)" ([ảnh](terminal-t2/panel-ended.png)). PLAN §7 ghi rõ ý đồ là CLI thoát thì vẫn dùng được shell. Integration không bắt được lỗi này vì CLI giả `trap … exit 130` (thoát thường) hoặc bỏ qua INT. Hệ quả phụ: nếu CLI chết vì SIGINT theo đường khác, tab sẽ báo "Đang chạy" mãi, và bấm ■ lúc đó sẽ gửi `\x03` cho shell rồi kill nó. | Trong timer của `interrupt()` và khi nhận onData, đọc lại `ps -o tpgid= -p <shell>`. Nếu nhóm foreground đã là shell thì coi là CLI kết thúc: gọi `cliEnded(130)`, giữ shell, chỉ kill khi job foreground vẫn sống. Có thể phát marker từ `PROMPT_COMMAND`/`precmd`/`fish_prompt` thay vì nối sau lệnh. Thêm integration case CLI giả không trap INT. |
| 3 | nit | `src/terminalPanel/sessionManager.ts:89,211-216` | `count(id)` tính cả tab đã kết thúc hoặc khôi phục sau restart, nên sidebar hiện "1 terminal đang mở" cho "Cá nhân" dù PTY đã chết ([ảnh](terminal-t2/panel-ended.png), cột trái). ▶ với `reuseExisting` cũng focus tab đã chết thay vì mở phiên. | Chỉ đếm tab có `session`. Reuse ưu tiên tab còn sống. Nếu chỉ có tab đã chết thì khởi động lại tại chỗ (`replace`). |
| 4 | nit | `src/terminalPanel/sessionManager.ts:174-180,232-233` | ↻ trên tab đang chạy dùng chung hộp thoại "Đóng {0} phiên Agent Terminal đang chạy?" với nút "Đóng phiên". | Tách thông điệp và nút "Khởi động lại" cho trường hợp `replace`. |
| 5 | nit | `webview/terminal.css:11` | Ở bề rộng panel khoảng 540 px, ba tab đã tràn. Tab không co lại, thanh cuộn ngang luôn hiện dưới tab strip, tab thứ ba bị cắt ([ảnh](terminal-t2/panel-3-tabs-claude.png)). | Cho tab co lại với `max-width` và ellipsis như VS Code ("shrink"), ẩn scrollbar đến khi hover (`scrollbar-width:none` hoặc 3 px khi hover). |

Các điểm đã kiểm và **không** thấy lỗi:

- **Tab strip (§3.1).** Mỗi tab có icon provider, `Provider · label`, chấm trạng thái (đang chạy, đã thoát kèm mã, lỗi khi mã ≠ 0/130), nút ×, tooltip cwd, giờ bắt đầu và trạng thái. Middle-click qua `auxclick` có chặn autoscroll. `+` mở QuickPick chỉ gồm tài khoản có CLI. Ctrl+PageUp/Down vòng hai chiều. Đóng tab đang chạy thì hỏi (tắt được bằng `terminal.confirmClose`) rồi kill cây. Đóng tab cuối thì đóng panel.
- **Nhiều tab.** Cùng tài khoản: mỗi tab một marker và một PTY riêng (integration `shift`). Khác tài khoản: CLI giả kiểm env `isolated` và `default` lần lượt, thoát mã 4 nếu trộn. Ba tab cùng sống sau reload webview.
- **Header (§3.2).** Có label, badge plan, UsageBar v1 (%, đếm ngược, màu 80/100), chữ trạng thái khi không `ok`. Email ẩn khi `not_signed_in`. ⇄ mở QuickPick loại tài khoản hiện tại, tab mới cùng cwd. ↻ thay tab tại chỗ, giữ id và vị trí. ⧉ mở native cùng tài khoản và cwd (integration kiểm `creationOptions.cwd`). Thu gọn lưu ở `globalState`, giữ qua reload window. Focus panel hoặc đổi tab gọi `tabFocused`, có tôn trọng `isStale` và `Retry-After` (unit test).
- **Footer (§3.4).** Có cwd rút gọn, trạng thái ("· Shell đang chạy" khi CLI đã thoát), phiên bản CLI, nút "Mở terminal VS Code".
- **Vòng đời (§3.5).** CLI kết thúc (marker) hoặc PTY dừng đều gọi `usage.terminalClosed` (debounce 3 s, backoff ưu tiên). Deactivate dừng mọi tab. `checkProcesses` của harness không thấy tiến trình sót sau mỗi lượt integration, bench hay chụp ảnh.
- **Khôi phục.** "Reload Webviews" phát lại snapshot. Tab đã chết gửi lại `lastFrame`, chọn lại vẫn có nội dung vì ArrayBuffer không bị detach (reviewer kiểm khi chuyển tab qua lại). Restart VS Code khôi phục danh sách ở trạng thái "đã kết thúc" kèm nút Khởi động lại.
- **Fallback native.** Unit test chứng minh nạp node-pty lỗi thì chuyển sang native đúng cwd, cờ `--no-daemon` và env tài khoản, chỉ cảnh báo một lần. Shell `unknown` cũng fallback.
- **Bảo mật (§3.6).** CSP không đổi, 0 vi phạm. Webview chỉ nhận label, provider, cwd hiển thị, tham chiếu băm, phiên bản, email (đúng §3.2), usage. State webview chỉ có tham chiếu băm và chỉ số. Action phải có tab tồn tại. Input/ack/resize phải đúng `{tab, epoch}` đang hiện, input ≤ 65.536, resize trong 2–512 × 1–256.

## 3. Kết quả lệnh

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Xanh. Vitest 14 file, 134 pass, 1 skip (theo nền tảng). `dist/extension.cjs` 254,0 kB, `dist/webview/terminal.js` 414,5 kB, `terminal.css` 7,2 kB. |
| `xvfb-run -a pnpm test:integration` | `PASS 1.95.0` và `PASS 1.151.1` (activate · add · CLI recovery · openTerminal · reuse · Shift · panel tabs · reload · switch · Ctrl+P/Esc · echo · stty · cleanup · env · remove · simulated login · quota), 119 s. |
| Bench `REPEAT=1`, mỗi bản: `LOADS=yes,yes,yes LINES=10000` và `LOADS=hidden` | Bảng dưới. Máy dùng chung, load average **4,7–9,4 / 8 nhân** trong suốt các lượt đo (Brave, các VS Code khác). Log stable có lỗi `agentHost … Could not list installed MCP servers` của chính VS Code 1.151.1, không liên quan extension. |

**Phiên dài** (một lượt mỗi bản, các ô là lượt 1 / 2 / 3; RSS tính bằng MiB so với nền của lượt):

| Bản | C2 s | p95 echo (ms) | max echo (ms) | Backlog đỉnh | Renderer đỉnh | Renderer 15 s | Renderer sau GC | Host đỉnh | Host 15 s |
|---|---|---|---|---|---|---|---|---|---|
| 1.95.0 | 29,0 / 29,3 / 34,1 | 69,9 / 71,0 / 79,6 | **225,2** / 105,5 / 142,3 | 148.244 / 147.681 / 149.512 | 90,0 / 67,4 / 85,3 | **62,4** / 44,3 / **61,0** | 19,1 / −3,6 / 4,1 | 6,6 / 2,1 / 2,5 | 3,4 / 0,6 / −9,5 |
| 1.151.1 | 30,3 / 30,2 / 30,1 | 74,3 / 74,6 / 72,6 | 146,6 / 131,5 / 145,4 | 150.213 / 149.729 / 146.991 | 159,2 / 148,8 / 166,1 | 14,9 / 8,6 / 14,3 | 11,0 / 8,3 / 13,8 | 27,7 / 16,3 / 1,5 | −45,0 / 14,9 / −0,3 |

Tất cả các lượt thoát 0, đủ byte và ACK, backlog dưới 163.840.

- C2 thời gian **không đạt** ở cả hai bản (mục 4).
- Echo đạt theo trung vị. Một lượt max 225 ms vượt 150.
- C5 đỉnh đạt. Renderer 15 s trên 1.95.0 vượt 60 MiB ở 2/3 lượt, nhưng sau GC chỉ còn ≤ 19 MiB, tức là rác chưa thu chứ không phải bộ nhớ bị giữ.

**Tab thật · C6–C8** (`LOADS=hidden`, 5 tab, 10.000 dòng):

| Bản | C6 MiB/tab 3,5 s / 15 s / sau GC | C7 Δ host đỉnh | C8 replay |
|---|---|---:|---:|
| 1.95.0 | 16,1 / 13,2 / 8,0 | 31,6 MiB | 75,9 ms |
| 1.151.1 | 19,3 / 13,9 / 7,2 | 98,9 MiB | 50,3 ms |

- C6 đạt.
- C7 dưới ngân sách khoảng 129 MiB, đủ byte ở cả 5 luồng.
- C8 dưới 300 ms, giữ alt screen, chuột drag, phím ứng dụng, bracketed paste và lịch sử khi về shell.

## 4. Đánh giá C2 phiên dài

**Phép đo A/B của reviewer** (1.95.0, 10.000 dòng, `yes,yes,yes`, chạy xen kẽ trên cùng máy trong khoảng 40 phút, load 6,5–9,4). Các biến thể nằm trong bản sao `/tmp`, không sửa repo:

| Biến thể | C2 s (3 lượt) | p95 echo ms | max echo ms |
|---|---|---|---|
| Mã T1 (`1f50163`), lần 1 / lần 2 | 43,6 · 46,5 · 47,3 / 35,6 · 38,2 · 38,0 | 73–101 | 122–170 |
| Mã T2 như bench (gom dòng bật) | 30,0 · 27,9 · 27,5 / 27,6 · 28,4 · 28,5 / 29,4 · 29,9 · 29,7 | 65–73 | 84–140 |
| **T2, đường sản phẩm** (`plain = false`) | 34,2 · 35,5 · 35,4 | 72,5–80,3 | 114–136 |
| T2 gom dòng bật, watermark 512/128 Ki | 16,5 · 16,0 · 15,7 | **91–98** | 128–171 |
| T2 gom dòng bật, resume 96 Ki (pause 128 Ki) | 22,6 · 20,7 · 23,3 | 61–68 | 100–135 |
| T2 đường sản phẩm, resume 96 Ki | 35,1 · 36,2 · 35,9 | **87–90** | 124–157 |

**Nguyên nhân.**

1. **Chậm dần theo lượt không phải là vấn đề.** Không có xu hướng tăng ở bốn bộ đo, và renderer sau GC không giữ bộ nhớ. Con số 21,9 → 30,6 s của Astra trùng lúc tải máy tăng. Trên stable, 21,4 s của Astra so với 30,1–30,3 s của reviewer chỉ khác nhau về tải máy.
2. **Ngưỡng tuyệt đối 20 s không tái lập được trên máy dùng chung.** Cùng một mã T1, chỉ cách nhau vài phút, đã ra 35,6–47,3 s. Lúc review T1 (máy rảnh hơn), cũng mã đó ra 18,6–19,0 s.
3. **Đường sản phẩm bị giới hạn bởi việc parse trong renderer.** `yes | head -c 50M` cho khoảng 26 triệu dòng `y\r\n`. Mỗi dòng xterm.js phải xử lý một lần xuống dòng và cuộn. Host rẻ vì headless đã hoãn và bỏ đoạn đã cuộn khỏi buffer (T1). Bằng chứng: khi bỏ gom dòng, nới hysteresis không giúp gì (35 s) mà còn làm p95 vượt 80 ms.
4. **Trong nhánh bench (gom dòng bật), renderer gần như rảnh và nút cổ chai chuyển sang vòng ACK.** Pause ở 128 Ki và chỉ resume dưới 32 Ki, nên ống dẫn cạn ở mỗi chu kỳ. Nới watermark 4× giảm còn khoảng 16 s nhưng p95 lên 91–98 ms. Resume ở 96 Ki còn khoảng 22 s mà p95 vẫn giữ 61–68 ms.

**Có chấp nhận được không.** Với người dùng thì **chấp nhận được ở T2**:

- Độ trễ gõ phím trong lúc flood vẫn nằm trong ngưỡng ở đường sản phẩm (p95 72–80 ms, max ≤ 136 ms).
- Backlog bị chặn và không mất dữ liệu.
- 50 MB dòng ngắn liên tục là kịch bản cực đoan.

Nhưng **chưa thể đóng C2** vì hai lý do:

- Số công bố không đo đường sản phẩm (#1).
- Ngưỡng tuyệt đối phụ thuộc tải máy.

**Đề xuất cụ thể** (làm ở T3, trước khi đóng C2):

1. **Đo đúng đường.** C2 chạy qua entry sản phẩm, giống `benchTabs.ts`, có shell tương tác với prompt (PS1 có OSC 0 như Ubuntu). Ghi load average vào mỗi dòng kết quả.
2. **Đổi ngưỡng thời gian thành tương đối trong cùng phiên.** Trong cùng instance VS Code, chạy mốc tham chiếu ngay trước khi đo: terminal tích hợp của VS Code (`createTerminal` + `shellIntegration.executeCommand`, đo đến khi kết thúc) hoặc prototype T0. Tiêu chí: C2 ≤ 1,15 × mốc. Echo p95 ≤ 80 ms và max ≤ 150 ms vẫn giữ tuyệt đối, vì đây mới là điều người dùng cảm nhận.
3. **Gỡ gom dòng ở renderer và timer 5 ms** (#1). Nếu cần tăng thông lượng thật khi flood, cân nhắc **bỏ khung ở host**. Host đã có headless với trạng thái parser đầy đủ. Khi backlog đứng ở watermark quá N ms và không có input, ngừng đẩy luồng thô cho tab đó, gửi một snapshot mới (đúng cơ chế `attach()` đang dùng), rồi tiếp tục. Như vậy renderer chỉ parse khoảng scrollback + màn hình mỗi chu kỳ thay vì 26 triệu dòng. Cần đo C4 (ảnh khớp) và C8 cho cơ chế này.
4. **Không nới watermark** để chữa C2 vì p95 echo sẽ vượt 80 ms. Đổi resume sang 96 Ki chỉ có ích khi renderer không phải nút cổ chai. Chỉ nên làm sau đề xuất 3, kèm đo lại.

## 5. Ảnh panel và nhận xét bố cục

Chụp trên 1.151.1 qua Xvfb (`--ozone-platform=x11`, `--disable-gpu`, renderer `auto` nên rơi về DOM), cửa sổ 1440 × 900, HOME tạm. Dùng ba tài khoản giả lập với usage minh họa (Claude · Công việc Max 72/86 %, Codex · Dự án Team 34/100 %, Claude · Cá nhân Pro 12/41 %). CLI giả in khung kiểu TUI. Ảnh không có email hay dữ liệu thật. Đã đóng thanh Chat mặc định của stable để panel có chỗ.

- [Ba tab, chọn Claude](terminal-t2/panel-3-tabs-claude.png)
- [Ba tab, chọn Codex](terminal-t2/panel-3-tabs-codex.png)
- [Header thu gọn](terminal-t2/panel-collapsed.png)
- [Tab đã kết thúc sau ■](terminal-t2/panel-ended.png) (minh hoạ #2 và #3)

**So với ý đồ §1.**

- **Khớp.**
  - Panel "Agent Terminal" ở cột Beside, sidebar v1 bên trái giữ nguyên.
  - Tab nằm trong panel, có icon, `Provider · label`, chấm trạng thái, × và +.
  - Header có nút thu gọn, icon, label, badge plan, các nút ⇄ ↻ ⧉ ■ căn phải.
  - Mỗi cửa sổ usage một dòng gồm %, đếm ngược và mini bar màu theo ngưỡng (Tuần 100 % màu đỏ).
  - Footer gồm cwd, trạng thái, phiên bản CLI và liên kết "Mở terminal VS Code".
  - Trạng thái kết thúc có lớp phủ "Đã kết thúc (130) · Khởi động lại". Bố cục gọn, dùng màu theme VS Code và gần với Claude Code extension.
- **Khác hoặc chưa tốt.**
  1. **Dòng lệnh nội bộ hiện ở đầu mỗi tab:** `bash-5.3$  'claude'; printf '\033]633;D;%d\007' $?`. Claude Code extension chỉ cho thấy TUI, nên đây là chỗ lệch rõ nhất so với ý đồ. Astra chọn giữ lại có chủ đích, nên ghi vào danh sách T3.
  2. Tab strip luôn có thanh cuộn ngang, tab không co lại, tab thứ ba bị cắt (#5).
  3. Usage xếp dưới tên tài khoản thay vì cùng hàng như mockup. Ở bề rộng khoảng 540 px thì cách này hợp lý hơn.
  4. Chưa thấy email trong ảnh vì không có dữ liệu giả cho email. Bố cục khi có email cần xem lại ở T3.
  5. Ở lượt chụp đầu (renderer DOM, font Xvfb), dấu tiếng Việt chồng như "ể", "ế" bị vẽ lệch sang ô bên cạnh. Có thể do font fallback của Xvfb. Cần kiểm lại với font thật khi đồng bộ font ở T3.

## 6. Danh sách cho T3

1. Sửa #2: xác định CLI kết thúc qua nhóm foreground (`tpgid`) hoặc marker từ prompt hook. Thêm integration case CLI không trap INT.
2. Sửa #1 và đóng C2 theo mục 4: bench qua entry sản phẩm có prompt, mốc tham chiếu trong cùng phiên, gỡ hoặc thay gom dòng, ghi load average. Đánh giá thêm cơ chế bỏ khung ở host.
3. C5: chỉ số "sau 15 s" nên lấy sau GC, hoặc báo cả hai và lấy số sau GC làm tiêu chí.
4. Ẩn dòng lệnh nội bộ để giống Claude Code extension. Ví dụ chạy shell bằng `-l -i -c '<lệnh>; <marker>; exec <shell> -l -i'` (giữ rc, PATH, nvm) hoặc phát hiện kết thúc qua cây tiến trình. Phải giữ N6 (lệnh không vào lịch sử).
5. Replay: DECSCUSR, DECSTBM, `?12`, `?1005`/`?1015`, soft reset `CSI ! p` (từ T1 §5.8). Kiểm C8 với TUI Codex thật đang ở alt screen.
6. §3.3 đầy đủ:
   - theme và font từ `terminal.integrated.*`;
   - copy/paste, menu chuột phải;
   - link URL qua `openExternal` và `path:line` trong workspace hoặc cwd;
   - tìm kiếm, kéo thả;
   - danh sách phím chuyển cho VS Code cấu hình được (hiện cứng `p`, `b`, `` ` `` ở `webview/terminal.ts:49`);
   - Alt+K;
   - `screenReaderMode`.
7. A11y tab strip: phím mũi tên, Home/End, `aria-controls`. Chấm trạng thái cần `role="img"` hoặc text ẩn (`<i aria-label>` hiện không được đọc).
8. Nit #3–#5: đếm và reuse tab đã chết, hộp thoại khởi động lại, tab strip co và ẩn scrollback.
9. Ảnh 3 theme theo PLAN T3. Kiểm font thật cho tiếng Việt và ký tự như "✻" ở renderer DOM và WebGL.
10. Smoke TUI Codex thật (không gửi prompt): đổi tab khi TUI đang chạy, reload ở alt screen, ■ với Codex thật, đóng tab và kiểm `ps`.
11. Ghi vào README (T4): đóng tab hoặc panel sẽ dừng cả tiến trình nền khởi từ tab (`nohup`, `tmux`, `screen`, double fork). Đây là hành vi có chủ đích theo N2.

## 7. An toàn

- Không login/logout, không gửi prompt. Không chạy `claude` hay `codex` thật, không đọc hay sửa credential. Mọi lượt VS Code dùng HOME, user-data và extensions tạm do `host.mjs` tạo, với env thay thế hoàn toàn (không kế thừa `CLAUDE_CONFIG_DIR`/`CODEX_HOME` của Orca), Xvfb và `--ozone-platform=x11`. Không cài extension vào profile thật.
- Không tạo daemon Codex nào. Hai daemon 445863 và 445954 có từ trước vẫn còn và không bị đụng tới.
- Các thí nghiệm watermark và `plain` chạy trên bản sao `git archive` trong `/tmp`, không sửa repo. Đã xoá `/tmp/t2rev-*` (bản sao T1/T2, harness chụp ảnh, log). Không còn `/tmp/agent-host-*` nào: harness tự xoá sau mỗi lượt, và hai thư mục còn sót mà review T1 ghi nhận cũng không còn.
