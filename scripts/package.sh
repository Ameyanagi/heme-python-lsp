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
npm ci --prefix editors/vscode --ignore-scripts --no-audit --no-fund
cd editors/vscode
node_modules/.bin/vsce package --target linux-x64 --skip-license \
  --out ../../dist/heme-python-linux-x64.vsix
