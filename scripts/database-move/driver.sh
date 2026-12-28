#!/usr/bin/env bash
# Starts driver.mjs on the temporary machine. A file rather than `sh -c '…'`, because flyctl takes
# that -c for its own --config.
set -euo pipefail
cd /move
npm install --silent --no-save postgres@3.4.8
node driver.mjs
