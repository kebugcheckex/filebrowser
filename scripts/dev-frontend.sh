#!/usr/bin/env bash
set -euo pipefail

# Usage: ./scripts/dev-frontend.sh
#
# Runs the React UI's Vite dev server (hot reload) on all interfaces, so it
# can be opened from other devices on the LAN. /api is proxied to the backend
# started by ./scripts/dev-backend.sh in another terminal.
#
# Environment:
#   FB_BACKEND_PORT  backend port on 127.0.0.1 (default 18091)
#   FB_VITE_PORT     Vite dev server port (default 5181)
if [ "$#" -gt 0 ]; then
  printf 'Usage: %s\n' "$0" >&2
  exit 2
fi

backend_port=${FB_BACKEND_PORT:-18091}
vite_port=${FB_VITE_PORT:-5181}
repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repo_root/frontend-react"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "Missing required command: pnpm" >&2
  exit 1
fi

if (exec 3<>"/dev/tcp/127.0.0.1/$vite_port") 2>/dev/null; then
  printf 'Port %s is already in use. Set FB_VITE_PORT.\n' "$vite_port" >&2
  exit 1
fi
if ! (exec 3<>"/dev/tcp/127.0.0.1/$backend_port") 2>/dev/null; then
  printf 'Warning: no backend on 127.0.0.1:%s yet. Start ./scripts/dev-backend.sh.\n' \
    "$backend_port" >&2
fi

if [ ! -d node_modules ]; then
  echo "Installing React UI dependencies..."
  pnpm install --frozen-lockfile
fi

# The address of the interface that holds the default route (no packet is
# sent); Vite lists the other addresses as "Network".
lan_ip=$(ip route get 1.1.1.1 2>/dev/null |
  awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }')
[ -n "$lan_ip" ] || lan_ip=$(ipconfig getifaddr en0 2>/dev/null || true)
echo "React UI: http://${lan_ip:-<lan-ip>}:$vite_port/ (API on 127.0.0.1:$backend_port)"

# Vite itself rather than `pnpm exec`, whose wrapper outlives Vite on Ctrl-C.
FB_BACKEND="127.0.0.1:$backend_port" \
  exec ./node_modules/.bin/vite dev --host --port "$vite_port" --strictPort \
  --clearScreen false
