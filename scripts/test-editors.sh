#!/usr/bin/env bash
# Install and test a VSIX in an empty profile. Only the test driver gets
# development privileges. The application must work under Restricted Mode.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# == 0 ]]; then scripts/package.sh; fi
vsix=${1:-dist/heme-python-linux-x64.vsix}
mkdir -p dist
profile=$(mktemp -d "$PWD/dist/editor-XXXXXX")
trap 'rm -rf "$profile"' EXIT
mkdir -p "$profile"/{extensions,driver,examples,user/User}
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
export HEME_PYTHON_FIXTURE="$profile/examples/greeter.py"
cp examples/greeter.py "$HEME_PYTHON_FIXTURE"
export XDG_STATE_HOME="$profile/state"
export XDG_CACHE_HOME="$profile/cache"
export MESA_SHADER_CACHE_DISABLE=true
display=()
if [[ -z "${DISPLAY:-}" ]]; then display=(xvfb-run -a); fi
cat >"$profile/driver/package.json" <<'JSON'
{"name":"heme-python-test-host","publisher":"heme-local","version":"0.0.0","engines":{"vscode":"^1.91.0"}}
JSON
cat >"$profile/user/User/settings.json" <<'JSON'
{"chat.disableAIFeatures":true,"extensions.autoUpdate":false,"update.mode":"none","telemetry.telemetryLevel":"off"}
JSON
cli=$editor
if [[ -x "$(dirname "$editor")/bin/code" ]]; then cli="$(dirname "$editor")/bin/code"; fi
timeout 45s "${VSCODE_CLI:-$cli}" \
  --user-data-dir="$profile/user" --extensions-dir="$profile/extensions" \
  --install-extension "$vsix" --disable-telemetry </dev/null
installed=("$profile"/extensions/heme-local.heme-python-*)
export HEME_PYTHON_EXTENSION="${installed[0]}"
test -x "$HEME_PYTHON_EXTENSION/bin/linux-x64/heme-python-lsp"
grep -Fq 'MIT OR Apache-2.0' "$HEME_PYTHON_EXTENSION/LICENSE.txt"
timeout 90s "${display[@]}" "$editor" \
  --user-data-dir="$profile/user" --extensions-dir="$profile/extensions" \
  --disable-telemetry --disable-gpu --skip-welcome --skip-release-notes \
  --extensionDevelopmentPath="$profile/driver" \
  --extensionTestsPath="$PWD/editors/vscode/test.cjs" "$profile/examples" \
  </dev/null 2>&1 | tee "$profile/test.log"
grep -q 'Heme Python passed VSIX' "$profile/test.log" || {
  echo "VS Code exited without the Python test result. Check VSCODE_BIN ($editor)." >&2
  exit 1
}
