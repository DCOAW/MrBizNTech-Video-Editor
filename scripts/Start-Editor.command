#!/bin/bash
set -e
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js 22 or newer, then reopen this launcher."
  echo "With Homebrew: brew install node ffmpeg"
  read -r -p "Press Return to close. "
  exit 1
fi
exec node editor/server.mjs --open
