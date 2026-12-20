#!/usr/bin/env bash
# Người dùng tự chạy trong terminal Linux. Không chuyển hướng phiên login vào log.
set -euo pipefail
umask 077
[[ -t 0 && -t 1 && -t 2 ]] || { echo 'Cần terminal tương tác.' >&2; exit 1; }
for cmd in agy jq dbus-run-session gnome-keyring-daemon busctl sha256sum timeout; do
  command -v "$cmd" >/dev/null || { echo "Thiếu $cmd" >&2; exit 1; }
done
agyb=$(type -P agy)
[[ $agyb == /* ]] || exit 1
root=$(mktemp -d /tmp/agy-check.XXXXXXXX)
base_env() {
  local d=$1
  shift
  env -i PATH="$PATH" TERM="${TERM:-vt100}" LANG="${LANG:-C.UTF-8}" TMPDIR="$d" \
    HOME="$d" XDG_CONFIG_HOME="$d/.config" XDG_DATA_HOME="$d/.local/share" \
    XDG_CACHE_HOME="$d/.cache" XDG_STATE_HOME="$d/.local/state" \
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 "$@"
}
# Chỉ so sánh dấu vân tay trong bộ nhớ. SearchItems trả đường dẫn đối tượng,
# không mở khóa hay đọc secret. Kiểm cả tập item để không phụ thuộc tên của agy.
default_fingerprint() {
  (
    shopt -s nullglob dotglob
    for file in "$HOME"/.gemini/antigravity-cli/antigravity-oauth-token* \
        "${XDG_CONFIG_HOME:-$HOME/.config}"/antigravity/*; do
      stat -c '%n %s %y %i' -- "$file" || exit 1
      if [[ -f $file && ! -L $file ]]; then sha256sum < "$file" || exit 1; fi
    done
    busctl --user --auto-start=no --timeout=5 call org.freedesktop.secrets /org/freedesktop/secrets \
      org.freedesktop.Secret.Service SearchItems 'a{ss}' 0 || exit 1
  ) 2>/dev/null | sha256sum
}
cleanup() {
  local rc=$? after h
  trap - EXIT
  for h in "$root"/a "$root"/b "$root"/k/home; do
    if [[ -d $h ]]; then
      base_env "$h" DBUS_SESSION_BUS_ADDRESS="unix:path=$root/no-bus" \
        timeout 15 "$agyb" --log-file /dev/null server stop >/dev/null 2>&1 || true
    fi
  done
  rm -r -- "$root"
  if [[ -n ${before:-} ]]; then
    if after=$(default_fingerprint) && [[ $after == "$before" ]]; then
      echo 'Tệp mặc định và danh sách item Secret Service không đổi.'
    else
      echo 'Không xác nhận được trạng thái mặc định.' >&2
      rc=1
    fi
  fi
  if (( rc != 0 )); then echo 'Kiểm chứng thất bại. Giữ tài khoản cô lập ở trạng thái tắt.' >&2; fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
mkdir -p "$root/a" "$root/b" "$root/k/home" "$root/k/run"
chmod 700 "$root/k/run"

# Các hàm sau chạy lại trong phiên D-Bus riêng.
check_status() {
  local expected=$1 code=0
  shift
  "$@" login --status >/dev/null 2>&1 || code=$?
  echo "Trạng thái = $code (cần $expected)"
  [[ $code == "$expected" ]]
}
check_files() {
  local d=$1 found=false file
  while IFS= read -r -d '' file; do
    [[ $file == "$d"/.gemini/antigravity-cli/* && -f $file && ! -L $file ]] || return 1
    found=true
  done < <(find "$d" -iname '*token*' -print0)
  echo "Tệp phiên nằm trong home thử = $found"
  [[ $found == true ]]
}
check_usage() {
  "$@" usage --json 2>/dev/null | jq -e '
    select(.status=="SUCCESS" and .command.name=="usage") |
    [.command.data.groups[].buckets[]? |
      {remaining_fraction: (.remaining_fraction | numbers? // null),
       remaining_amount: (.remaining_amount | numbers? // null)}] |
    select(length > 0)' 2>/dev/null
}
no_bus() {
  local d="$root/$1"
  shift
  base_env "$d" DBUS_SESSION_BUS_ADDRESS="unix:path=$d/no-bus" "$agyb" --log-file /dev/null "$@"
}
with_bus() {
  set -euo pipefail
  [[ -n $DBUS_SESSION_BUS_ADDRESS ]]
  printf throwaway | gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1
  sleep 1
  local kr="$HOME/.local/share/keyrings/login.keyring" start
  [[ -f $kr && ! -L $kr ]]
  [[ $(busctl --user get-property org.freedesktop.secrets /org/freedesktop/secrets/collection/login org.freedesktop.Secret.Collection Locked) == 'b false' ]]
  start=$(sha256sum "$kr")
  local -a cli=("$AGYB" --log-file /dev/null)
  check_status 1 "${cli[@]}"
  "${cli[@]}" login --no-browser
  check_status 0 "${cli[@]}"
  check_usage "${cli[@]}"
  check_files "$HOME"
  if [[ $(sha256sum "$kr") != "$start" ]]; then
    echo 'Keyring tạm đã bị ghi. Không bật cô lập.' >&2
    return 1
  fi
  echo 'Keyring tạm không đổi.'
}

before=$(default_fingerprint) || { echo 'Không kiểm tra được metadata mặc định. Cần Secret Service đang chạy.' >&2; exit 1; }
cd "$root"
echo '1. Không D-Bus. Chọn tài khoản thử khác phiên mặc định.'
check_status 1 no_bus a
no_bus a login --no-browser
check_status 0 no_bus a
check_usage no_bus a
check_status 1 no_bus b
check_files "$root/a"
echo '2. D-Bus với keyring dùng một lần. Chọn lại tài khoản thử.'
base_env "$root/k/home" XDG_RUNTIME_DIR="$root/k/run" AGYB="$agyb" \
  dbus-run-session -- bash -c "$(declare -f check_status check_files check_usage with_bus); with_bus"
echo 'Hãy đối chiếu các số hạn mức với tài khoản thử và kiểm tra phiên mặc định.'
