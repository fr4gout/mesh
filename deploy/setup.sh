#!/usr/bin/env bash
# Mesh - server setup for an Ubuntu/Debian VM (Azure, or any other cloud).
# deploy.ps1 copies the app here and runs this; you never run it by hand.
# Safe to run again: it updates the app and keeps your data, logins, photos and Google key.
#
#   sudo bash setup.sh --bundle /tmp/mesh-bundle.tgz [--domain mesh.example.com] [--push-data]
set -euo pipefail

BUNDLE=/tmp/mesh-bundle.tgz
DOMAIN=""
PUSH_DATA=0
while [ $# -gt 0 ]; do
  case "$1" in
    --bundle) BUNDLE="$2"; shift 2 ;;
    --domain) DOMAIN="$2"; shift 2 ;;
    --push-data) PUSH_DATA=1; shift ;;
    *) echo "Unknown option $1"; exit 1 ;;
  esac
done

APP=/opt/mesh/app            # the code, replaced on every deploy
VAR=/var/lib/mesh            # everything that must survive: config, key, data, backups
CONF=$VAR/config.json
say()  { printf '\n  \033[1;32m>\033[0m %s\n' "$1"; }
warn() { printf '\n  \033[1;33m!\033[0m %s\n' "$1"; }
fail() { printf '\n  \033[1;31mx\033[0m %s\n' "$1"; exit 1; }

[ "$(id -u)" = 0 ] || fail "Run with sudo."
[ -f "$BUNDLE" ] || fail "No app bundle at $BUNDLE"
command -v apt-get >/dev/null || fail "This script needs Ubuntu or Debian."
export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------- packages
node_ok() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; }
if ! node_ok || ! command -v caddy >/dev/null; then
  say "Installing system packages (first time only, 1-3 minutes)..."
  apt-get update -y -qq
  apt-get install -y -qq curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https tar >/dev/null
fi
if ! node_ok; then
  say "Installing Node.js 22..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
  node_ok || fail "Node.js install failed."
fi
if ! command -v caddy >/dev/null; then
  say "Installing Caddy (HTTPS)..."
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y -qq && apt-get install -y -qq caddy >/dev/null
fi

# Small VMs (1 GB) run out of memory while building: add swap once.
if [ "$(free -m | awk '/^Mem:/{print $2}')" -lt 1800 ] && ! swapon --show | grep -q .; then
  say "Adding 2 GB swap (small VM)..."
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ---------------------------------------------------------------- user + folders
id mesh >/dev/null 2>&1 || useradd --system --home-dir /opt/mesh --shell /usr/sbin/nologin mesh
mkdir -p /opt/mesh "$VAR/data" "$VAR/backups" && chown mesh:mesh /opt/mesh

# ---------------------------------------------------------------- domain
if [ -z "$DOMAIN" ]; then
  [ -f "$VAR/domain" ] && DOMAIN="$(cat "$VAR/domain")"
fi
if [ -z "$DOMAIN" ]; then
  IP="$(curl -fsS -m 5 -H Metadata:true 'http://169.254.169.254/metadata/instance/network/interface/0/ipv4/ipAddress/0/publicIpAddress?api-version=2021-02-01&format=text' 2>/dev/null || true)"
  [ -n "$IP" ] || IP="$(curl -fsS -m 8 https://api.ipify.org 2>/dev/null || true)"
  [ -n "$IP" ] || fail "Could not find this VM's public IP. Run deploy again with -Domain your.domain"
  DOMAIN="${IP//./-}.sslip.io"
fi
echo "$DOMAIN" > "$VAR/domain"
URL="https://$DOMAIN"

# ---------------------------------------------------------------- unpack + build
say "Unpacking the app..."
STAGE=$(mktemp -d)
tar -xzf "$BUNDLE" -C "$STAGE"
rm -rf "$APP.new" && mv "$STAGE/app" "$APP.new"
# keep node_modules from the last deploy so npm only fetches what changed
[ -d "$APP/node_modules" ] && [ ! -d "$APP.new/node_modules" ] && cp -a "$APP/node_modules" "$APP.new/node_modules"
chown -R mesh:mesh "$APP.new"
say "Installing packages and building (1-3 minutes)..."
NPM_I="install"; [ -f "$APP.new/package-lock.json" ] && NPM_I="ci"
( cd "$APP.new" && sudo -u mesh -H npm $NPM_I --no-audit --no-fund --loglevel=error && sudo -u mesh -H npm run build --silent ) || fail "Build failed. Your running app was not changed."

# ---------------------------------------------------------------- config, key and data
systemctl stop mesh 2>/dev/null || true
UP="$STAGE/upload"
if [ ! -f "$CONF" ] || [ "$PUSH_DATA" = 1 ]; then
  [ -f "$UP/config.json" ] && cp "$UP/config.json" "$CONF.from-pc" || echo '{}' > "$CONF.from-pc"
  [ -f "$CONF" ] || echo '{}' > "$CONF"
fi
# merge: sheet settings from the PC (first time or --push-data), server settings always
node -e '
  const fs = require("fs"), [conf, url] = process.argv.slice(1);
  const cur = JSON.parse(fs.readFileSync(conf, "utf8"));
  let pc = {}; try { pc = JSON.parse(fs.readFileSync(conf + ".from-pc", "utf8")); } catch {}
  const out = { backupDays: 30, ...cur, ...(pc.sheetId ? { sheetId: pc.sheetId } : {}), ...(pc.backupDays ? { backupDays: pc.backupDays } : {}),
    port: 8080, host: "127.0.0.1", trustProxy: true, publicUrl: url,
    dataDir: "/var/lib/mesh/data", keyFile: "/var/lib/mesh/google-key.json", backupDir: "/var/lib/mesh/backups" };
  if (!out.sheetId) out.sheetId = "";
  fs.writeFileSync(conf, JSON.stringify(out, null, 2));
' "$CONF" "$URL"
rm -f "$CONF.from-pc"

if [ -f "$UP/google-key.json" ] && { [ ! -f "$VAR/google-key.json" ] || [ "$PUSH_DATA" = 1 ]; }; then
  cp "$UP/google-key.json" "$VAR/google-key.json"; say "Google key copied from the PC."
fi
if [ -d "$UP/data" ] && { [ ! -f "$VAR/data/ledger.db" ] || [ "$PUSH_DATA" = 1 ]; }; then
  if [ -f "$VAR/data/ledger.db" ]; then
    KEEP="$VAR/data.before-$(date +%Y%m%d-%H%M%S)"; mv "$VAR/data" "$KEEP"; mkdir -p "$VAR/data"
    warn "Old server data kept in $KEEP"
  fi
  cp -a "$UP/data/." "$VAR/data/"
  rm -f "$VAR/data/ledger.db-wal" "$VAR/data/ledger.db-shm"
  say "Logins, photos and history copied from the PC."
fi
chown -R mesh:mesh "$VAR"; chmod 700 "$VAR"; chmod 600 "$CONF"; [ -f "$VAR/google-key.json" ] && chmod 600 "$VAR/google-key.json"

# ---------------------------------------------------------------- swap in the new code
rm -rf "$APP.old"; [ -d "$APP" ] && mv "$APP" "$APP.old"; mv "$APP.new" "$APP"; rm -rf "$STAGE"

# ---------------------------------------------------------------- service
cat > /etc/systemd/system/mesh.service <<UNIT
[Unit]
Description=Mesh (New House)
After=network-online.target
Wants=network-online.target

[Service]
User=mesh
Group=mesh
WorkingDirectory=$APP
Environment=NODE_ENV=production
Environment=NHL_CONFIG=$CONF
ExecStart=$(command -v node) --experimental-strip-types --disable-warning=ExperimentalWarning server/index.ts
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$VAR

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode zstd gzip
	request_body {
		max_size 20MB
	}
	reverse_proxy 127.0.0.1:8080 {
		flush_interval -1
	}
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy same-origin
		-Server
	}
}
CADDY

if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi

systemctl daemon-reload
systemctl enable --now mesh >/dev/null 2>&1
systemctl enable caddy >/dev/null 2>&1
systemctl reload caddy 2>/dev/null || systemctl restart caddy

# ---------------------------------------------------------------- check
say "Starting..."
ok=0
for _ in $(seq 1 20); do
  if curl -fsS -m 2 http://127.0.0.1:8080/api/status >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
[ "$ok" = 1 ] || { journalctl -u mesh -n 30 --no-pager; fail "Mesh did not start. The log is above."; }
rm -rf "$APP.old"

SETUP=$(curl -fsS http://127.0.0.1:8080/api/status | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(j.setup?"setup":j.google&&j.google.connected?"ok":"google")}catch{console.log("?")}})')

printf '\n  \033[1;32mMesh is online:\033[0m  %s\n' "$URL"
printf '  (HTTPS is set up by Caddy on the first visit; give it ~30 seconds.)\n'
[ "$SETUP" = "setup" ] && warn "No logins yet. Open $URL NOW and create the admin account: the first person to open it becomes admin."
[ "$SETUP" = "google" ] && warn "Google isn't connected on the server yet: log in as admin and finish Admin -> Google."
printf '\n  Logs:     sudo journalctl -u mesh -f\n  Restart:  sudo systemctl restart mesh\n\n'
