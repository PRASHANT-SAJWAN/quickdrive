#!/usr/bin/env bash
# Gapline for macOS (also works on Linux).
# Double-click this file in Finder, or run ./start-mac.command in Terminal.
# Serves the game at http://localhost:8090 and opens it in your browser.
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is needed. Install it from https://www.python.org/downloads/macos/ or run: xcode-select --install"
  read -r -p "Press Enter to close." _
  exit 1
fi
PORT="${PORT:-8090}"
( sleep 1; open "http://localhost:$PORT" 2>/dev/null || xdg-open "http://localhost:$PORT" 2>/dev/null ) &
echo "Gapline is running at http://localhost:$PORT  (Ctrl+C to stop)"
python3 -m http.server "$PORT" --bind 127.0.0.1
