#!/usr/bin/env bash
# Pass a built VSIX or run with no arguments to package and test it from scratch.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# == 0 ]]; then scripts/package.sh; fi
vsix=${1:-dist/heme-python-linux-x64.vsix}
mkdir -p dist
profile=$(mktemp -d "$PWD/dist/editor-XXXXXX")
trap 'rm -rf "$profile"' EXIT
unzip -q "$vsix" -d "$profile/unpacked"
export HEME_PYTHON_EXTENSION="$profile/unpacked/extension"
export HEME_PYTHON_FIXTURE="$profile/greeter.py"
test -x "$HEME_PYTHON_EXTENSION/bin/linux-x64/heme-python-lsp"
cp examples/greeter.py "$HEME_PYTHON_FIXTURE"
export XDG_STATE_HOME="$profile/state"
export XDG_CACHE_HOME="$profile/cache"
# Xvfb may flush the Mesa shader cache after the editor exits.
export MESA_SHADER_CACHE_DISABLE=true
display=()
if [[ -z "${DISPLAY:-}" ]]; then display=(xvfb-run -a); fi
timeout 90s "${display[@]}" "${VSCODE_BIN:-code}" \
  --user-data-dir="$profile/user" --extensions-dir="$profile/extensions" \
  --disable-extensions --disable-telemetry --disable-gpu --disable-workspace-trust \
  --skip-welcome --skip-release-notes \
  --extensionDevelopmentPath="$HEME_PYTHON_EXTENSION" \
  --extensionTestsPath="$PWD/editors/vscode/test.cjs" 2>&1 | tee "$profile/test.log"
grep -q 'Heme Python passed VSIX' "$profile/test.log"
