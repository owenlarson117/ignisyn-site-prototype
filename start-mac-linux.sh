#!/bin/sh
# Starts the Ignisyn site preview on http://localhost:8080 and opens the browser.
# Run from Terminal in this folder:  sh start-mac-linux.sh   (Ctrl+C to stop)
cd "$(dirname "$0")" || exit 1
PORT=8080
URL="http://localhost:$PORT/"

if command -v python3 >/dev/null 2>&1; then PY=python3
elif command -v python >/dev/null 2>&1; then PY=python
else
  echo "Python 3 is needed to run the preview. On a Mac, run: xcode-select --install"
  exit 1
fi

( sleep 1
  if command -v open >/dev/null 2>&1; then open "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"
  fi ) &

echo ""
echo "  Ignisyn site preview is running at $URL"
echo "  Press Ctrl+C to stop."
echo ""
exec "$PY" -m http.server "$PORT" --bind 127.0.0.1
