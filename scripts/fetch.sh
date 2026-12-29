#!/usr/bin/env bash
# Blood 0.0.26 creates a local receipt before it can fetch in frozen mode.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .blood
saved=$(mktemp .blood/package.lock.XXXXXX)
trap 'rm -f "$saved"' EXIT
cp package.lock "$saved"
blood pkg fetch
diff -u "$saved" package.lock
blood pkg fetch --frozen
