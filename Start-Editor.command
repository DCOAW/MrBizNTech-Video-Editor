#!/bin/bash
# Finder may start in the home directory with a minimal PATH.
set -e
cd "$(dirname "$0")"
mode=${1:-start}
case "$mode" in
  start|--check|--no-open|--dev|--setup) ;;
  -h|--help)
    echo "Usage: ./Start-Editor.command [--check | --no-open | --dev | --setup]"
    echo "Default opens the editor. --setup reinstalls production dependencies with npm ci before starting."
    exit 0 ;;
  *) echo "Unknown option. Run ./Start-Editor.command --help." >&2; exit 2 ;;
esac

export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"
for bin in /usr/local/opt/ffmpeg-full/bin /opt/homebrew/opt/ffmpeg-full/bin; do
  if [[ -x "$bin/ffmpeg" && -x "$bin/ffprobe" ]]; then
    export PATH="$bin:$PATH"
    break
  fi
done
if [[ -x "$HOME/.herk-whisper/bin/whisper" ]]; then
  export PATH="$HOME/.herk-whisper/bin:$PATH"
fi

if ! command -v npm >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null; then
  echo "Install Node.js 22 or newer with npm, then reopen the launcher." >&2
  exit 1
fi
if [[ "$mode" == --setup ]]; then
  npm ci --omit=dev
fi
if ! command -v whisper >/dev/null; then
  echo "Optional Whisper unavailable. Manual captions and SRT / WebVTT import still work."
fi
echo "Checking local tools. If the Series renderer is missing, run ./Start-Editor.command --setup."
npm run editor:check
case "$mode" in
  --check) exit 0 ;;
  --no-open) exec npm run editor ;;
  --dev) exec npm run dev ;;
  *) exec npm start ;;
esac
