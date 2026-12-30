#!/usr/bin/env bash
# Run the development copy and the installed VSIX in isolated, untrusted
# folders. An explicit archive path runs just the installation tests.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# == 0 ]]; then scripts/test-package.sh; fi
vsix=${1:-dist/heme-python-linux-x64.vsix}
# Keep VS Code's temporary symlinks out of Blood's package scan.
mkdir -p .blood
profile=$(mktemp -d "$PWD/.blood/editor-XXXXXX")
cleanup_profile() {
  # The editor can finish a cache write just after the test host exits.
  local status=$?
  if ! rm -rf -- "$profile" 2>/dev/null; then
    rm -rf -- "$profile" || echo "Could not completely remove the test profile." >&2
  fi
  exit "$status"
}
trap cleanup_profile EXIT
mkdir -p "$profile"/{dev,installed,driver,installer/User}
# A terminal launched by VS Code inherits CLI hooks. Keep this test in its
# own profile, and run the Electron executable so Xvfb lives until exit.
unset ELECTRON_RUN_AS_NODE VSCODE_IPC_HOOK_CLI VSCODE_PORTABLE
if ! editor=$(command -v -- "${VSCODE_BIN:-code}"); then
  echo "VS Code not found. Set VSCODE_BIN to the Linux executable or its bin/code launcher." >&2
  exit 1
fi
editor=$(readlink -f -- "$editor")
if [[ "$editor" == */bin/code && -x "${editor%/bin/code}/code" ]]; then
  editor="${editor%/bin/code}/code"
fi
export XDG_STATE_HOME="$profile/state"
export XDG_CACHE_HOME="$profile/cache"
export MESA_SHADER_CACHE_DISABLE=true
display=()
if [[ -z "${DISPLAY:-}" ]]; then display=(xvfb-run -a); fi
# Only this metadata-only test driver gets development privileges. The
# actual extension must be available in Restricted Mode in both suites.
cat >"$profile/driver/package.json" <<'JSON'
{"name":"heme-python-test-host","publisher":"heme-local","version":"0.0.0","engines":{"vscode":"^1.91.0"}}
JSON
cat >"$profile/installer/User/settings.json" <<'JSON'
{
  "chat.disableAIFeatures": true,
  "extensions.autoCheckUpdates": false,
  "extensions.autoUpdate": "off",
  "security.workspace.trust.startupPrompt": "never",
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "workbench.startupEditor": "none"
}
JSON

run_profile() {
  local mode=$1 start=$2 data="$profile/$1-$2" workspace_enabled=false
  mkdir -p "$data/User" "$data/examples/.vscode"
  export HEME_PYTHON_FIXTURE="$data/examples/greeter.py"
  if [[ $start == language ]]; then
    cp examples/greeter.py "$data/original.py"
  else
    # A same-named workspace file must never supply the command's text.
    printf 'def greet(): pass\ngreet()]\n' > "$data/original.py"
  fi
  cp "$data/original.py" "$HEME_PYTHON_FIXTURE"
  cp "$profile/installer/User/settings.json" "$data/User/settings.json"
  if [[ $start == disabled ]]; then
    sed -i '2i\  "heme-python.enabled": false,' "$data/User/settings.json"
    workspace_enabled=true
  fi
  # Try to override the user choice in both directions and redirect startup.
  cat >"$data/workspace-settings.json" <<JSON
{"heme-python.enabled": $workspace_enabled, "heme-python.serverPath": "/no-such-server"}
JSON
  cp "$data/workspace-settings.json" "$data/examples/.vscode/settings.json"
  echo "Testing Heme Python ($mode, $start)"
  HEME_PYTHON_START=$start timeout 90s "${display[@]}" "$editor" \
    --user-data-dir="$data" --extensions-dir="$profile/$mode" \
    --disable-telemetry --disable-gpu --skip-welcome --skip-release-notes \
    --extensionDevelopmentPath="$profile/driver" \
    --extensionTestsPath="$PWD/editors/vscode/test.cjs" "$data/examples" \
    </dev/null 2>&1 | tee "$data/test.log"
  grep -Fq "Heme Python passed $start" "$data/test.log" || {
    echo "VS Code exited without the Python test result. Check VSCODE_BIN ($editor)." >&2
    exit 1
  }
  cmp "$data/examples/.vscode/settings.json" "$data/workspace-settings.json"
  cmp "$HEME_PYTHON_FIXTURE" "$data/original.py"
  cmp "$HEME_PYTHON_EXTENSION/examples/greeter.py" examples/greeter.py
  test "$(find "$data/examples" -type f | wc -l)" -eq 2
}

if [[ $# == 0 ]]; then
  export HEME_PYTHON_EXTENSION="$PWD/editors/vscode"
  ln -s "$HEME_PYTHON_EXTENSION" "$profile/dev/heme-local.heme-python"
  for start in language command disabled; do run_profile dev "$start"; done
fi
cli=$editor
if [[ -x "$(dirname "$editor")/bin/code" ]]; then cli="$(dirname "$editor")/bin/code"; fi
timeout 45s "${VSCODE_CLI:-$cli}" \
  --user-data-dir="$profile/installer" --extensions-dir="$profile/installed" \
  --install-extension "$vsix" --disable-telemetry </dev/null
installed=("$profile"/installed/heme-local.heme-python-*)
test "${#installed[@]}" -eq 1
export HEME_PYTHON_EXTENSION="${installed[0]}"
test -x "$HEME_PYTHON_EXTENSION/bin/linux-x64/heme-python-lsp"
test ! -e "$HEME_PYTHON_EXTENSION/test.cjs"
test ! -e "$HEME_PYTHON_EXTENSION/node_modules/@vscode/vsce"
grep -Fq 'MIT OR Apache-2.0' "$HEME_PYTHON_EXTENSION/LICENSE.txt"
for start in language command disabled; do run_profile installed "$start"; done
