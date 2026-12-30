#!/usr/bin/env bash
# Exercise the real packager with unrelated drafts and stale binaries present.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p editors/vscode/{bin/linux-x64,examples}
scratch=()
trap 'rm -f -- "${scratch[@]}"' EXIT
for pattern in private-XXXXXX.py bin/old-XXXXXX bin/linux-x64/heme-python-lsp-XXXXXX examples/draft-XXXXXX.py; do
  file=$(mktemp "editors/vscode/$pattern")
  scratch+=("$file")
  if [[ $pattern == bin/* ]]; then
    printf '\0unused binary\0' > "$file"
    chmod +x "$file"
  else
    printf '# Private local draft\n' > "$file"
  fi
done

scripts/package.sh
archive=dist/heme-python-linux-x64.vsix
# Check the complete application payload, including VSCE's generated paths.
# Production dependencies come from the clean, locked npm install.
members=$(unzip -Z1 "$archive" | grep -v '^extension/node_modules/' | LC_ALL=C sort)
if ! diff -u - <(printf '%s\n' "$members") <<'CONTENTS'
[Content_Types].xml
extension.vsixmanifest
extension/LICENSE.txt
extension/bin/linux-x64/heme-python-lsp
extension/examples/greeter.py
extension/extension.cjs
extension/package.json
extension/package.nls.ja.json
extension/package.nls.json
extension/readme.md
CONTENTS
then
  echo "Unexpected VSIX contents. Removing the generated archive." >&2
  rm -f -- "$archive"
  exit 1
fi
unzip -p "$archive" extension/bin/linux-x64/heme-python-lsp | cmp heme-python-lsp -
unzip -p "$archive" extension/examples/greeter.py | cmp examples/greeter.py -
echo "Heme Python VSIX includes only the expected application files"
