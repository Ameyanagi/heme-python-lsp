#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
scripts/fetch.sh
blood build --frozen --release pythonls.main -o heme-python-lsp
