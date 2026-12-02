#!/usr/bin/env bash
# Starts Mesh on macOS / Linux / Termux. Keep this terminal open while people use the app.
cd "$(dirname "$0")"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null
[ -f config.json ] || cp config.example.json config.json
if [ ! -d node_modules/vite ] || ! cmp -s scripts/build-id.txt client/dist/build-id.txt; then
  echo "  Updating the app screens..."
  npm install --no-audit --no-fund >/dev/null && npm run build && cp scripts/build-id.txt client/dist/build-id.txt || exit 1
fi
PORT=$(node -p "require('./config.json').port || 8080")
( sleep 3; URL="http://localhost:$PORT"
  if command -v open >/dev/null 2>&1; then open "$URL"
  elif command -v xdg-open >/dev/null 2>&1 && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then xdg-open "$URL"
  elif command -v termux-open-url >/dev/null 2>&1; then termux-open-url "$URL"; fi ) >/dev/null 2>&1 &
exec node --experimental-strip-types --disable-warning=ExperimentalWarning server/index.ts
