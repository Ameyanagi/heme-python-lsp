#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export BLOOD_NO_VERDICT_CACHE=1
scripts/fetch.sh
blood check --frozen
blood lint --frozen
blood test --frozen --engine native
blood test --frozen --engine vm
blood test --frozen --release
blood test --frozen --release --tag property --seeds 128
blood test --frozen --engine vm --tag property --fuzz 128
blood build --frozen --release pythonls.main -o heme-python-lsp
