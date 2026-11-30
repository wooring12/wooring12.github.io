#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
hugo --minify --gc
echo "Built static site into $(pwd)/public"
