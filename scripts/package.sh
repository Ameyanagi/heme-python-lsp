#!/usr/bin/env bash
# Local VSIX only. Always package the freshly built native server.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(uname -s) != Linux || $(uname -m) != x86_64 ]]; then
  echo "Build this Linux x64 VSIX on Linux x86-64." >&2
  exit 1
fi
scripts/build.sh
mkdir -p dist
install -Dm755 heme-python-lsp editors/vscode/bin/linux-x64/heme-python-lsp
install -Dm644 examples/greeter.py editors/vscode/examples/greeter.py
npm ci --prefix editors/vscode --ignore-scripts --no-audit --no-fund
# VS Code exposes this text in the extension details. Keep the two
# original-code licenses distinct from upstream notices.
license_file="$PWD/editors/vscode/LICENSE.txt"
if [[ -e "$license_file" ]]; then
  echo "A generated license file is already present" >&2
  exit 1
fi
trap 'rm -f "$license_file"' EXIT
{
  printf '%s\n\n' "SPDX-License-Identifier: MIT OR Apache-2.0" \
    "Original code is available under either of the following licenses, at your option."
  cat LICENSE-MIT LICENSE-APACHE
  printf '\n\n'
  cat THIRD-PARTY-NOTICES.md
} > "$license_file"
cd editors/vscode
node_modules/.bin/vsce package --target linux-x64 \
  --out ../../dist/heme-python-linux-x64.vsix
