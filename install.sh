#!/usr/bin/env bash
# Mesh - one-command setup for macOS, Linux and Android (Termux).
#   curl -fsSL https://raw.githubusercontent.com/fr4gout/mesh/main/install.sh | bash
# Run it again any time to update. Your config.json, google-key.json and data/ are never touched.
set -euo pipefail
REPO="https://github.com/fr4gout/mesh.git"
DIR="${MESH_DIR:-$HOME/mesh}"

say()  { printf '\n  \033[1;32m>\033[0m %s\n' "$1"; }
fail() { printf '\n  \033[1;31mx\033[0m %s\n' "$1"; exit 1; }
node_ok() { command -v node >/dev/null 2>&1 && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; }
sudo_() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }

printf '\n  \033[1;36mMesh - New House setup\033[0m\n'

if ! command -v git >/dev/null 2>&1; then
  say "Installing Git..."
  if [ -n "${PREFIX:-}" ] && command -v pkg >/dev/null 2>&1; then pkg install -y git
  elif command -v brew >/dev/null 2>&1; then brew install git
  elif command -v apt-get >/dev/null 2>&1; then sudo_ apt-get update -y && sudo_ apt-get install -y git curl
  elif command -v dnf >/dev/null 2>&1; then sudo_ dnf install -y git
  elif command -v pacman >/dev/null 2>&1; then sudo_ pacman -S --noconfirm git
  else fail "Please install Git, then run this again."; fi
fi

if ! node_ok; then
  say "Installing Node.js..."
  if [ -n "${PREFIX:-}" ] && command -v pkg >/dev/null 2>&1; then pkg install -y nodejs
  elif command -v brew >/dev/null 2>&1; then brew install node
  else
    export NVM_DIR="$HOME/.nvm"
    [ -s "$NVM_DIR/nvm.sh" ] || curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
    # shellcheck disable=SC1091
    . "$NVM_DIR/nvm.sh"; nvm install 24; nvm alias default 24
  fi
  node_ok || fail "Node.js 22.13 or newer is needed. Install it from https://nodejs.org and run this again."
fi

# Already inside a Mesh folder? Use it. Otherwise download or update ~/mesh.
HERE="$(pwd)"
if [ -f "$HERE/server/index.ts" ] && [ -f "$HERE/package.json" ]; then DIR="$HERE"
elif [ -d "$DIR/.git" ]; then say "Updating $DIR"
else say "Downloading Mesh to $DIR (sign in to GitHub if asked)"; git clone "$REPO" "$DIR" || fail "Download failed. Check you can open github.com/fr4gout/mesh."; fi
cd "$DIR"
if [ -d .git ]; then
  say "Getting the newest version..."
  git pull --ff-only || fail "Could not update. If you changed files here, undo them (git checkout .) and run this again."
fi
# Stop a running Mesh so the new version starts cleanly.
pkill -f "server/index.ts" 2>/dev/null && say "Stopped the running Mesh." || true

[ -f config.json ] || cp config.example.json config.json
say "Installing packages (about a minute)..."
npm install --no-audit --no-fund || fail "npm install failed. Check your internet."
say "Building the app..."
npm run build || fail "Build failed."
cp scripts/build-id.txt client/dist/build-id.txt
chmod +x start.sh

# Shortcuts: an app-menu entry on Linux, a double-click file on the Mac desktop.
if [ "$(uname)" = Darwin ]; then
  printf '#!/bin/bash\nexec "%s/start.sh"\n' "$DIR" > "$HOME/Desktop/Mesh.command" && chmod +x "$HOME/Desktop/Mesh.command" && say "Made Mesh.command on your Desktop."
elif [ -d "$HOME/.local/share" ] && [ -z "${PREFIX:-}" ]; then
  mkdir -p "$HOME/.local/share/applications"
  cat > "$HOME/.local/share/applications/mesh.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Mesh
Comment=New House expenses
Exec=$DIR/start.sh
Icon=$DIR/client/public/icon-512.png
Terminal=true
Categories=Office;
DESK
  [ -d "$HOME/Desktop" ] && cp "$HOME/.local/share/applications/mesh.desktop" "$HOME/Desktop/" && chmod +x "$HOME/Desktop/mesh.desktop"
  say "Added Mesh to your apps menu."
fi

say "Done. Mesh is in $DIR. Start it any time with:  $DIR/start.sh"
say "To update later, run the same install command again."
say "Starting Mesh..."
exec ./start.sh
