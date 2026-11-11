#!/usr/bin/env bash
set -euo pipefail

# Usage: ./scripts/dev-backend.sh [data-dir]
#
# Builds and runs the Go backend on 127.0.0.1 for frontend development. Run
# ./scripts/dev-frontend.sh in a second terminal; Vite proxies /api to this
# server, so the backend itself is not exposed to the LAN.
#
# data-dir holds the database and the built binary (default: $FB_DEV_DIR or
# ~/fb-dev). On the first run the backend creates the user "admin" and logs
# its random password.
#
# Environment:
#   FB_ROOT          directory the UI browses (default: <data-dir>/files)
#   FB_BACKEND_PORT  port on 127.0.0.1 (default 18091)
if [ "$#" -gt 1 ]; then
  printf 'Usage: %s [data-dir]\n' "$0" >&2
  exit 2
fi

data_dir=${1:-${FB_DEV_DIR:-$HOME/fb-dev}}
backend_port=${FB_BACKEND_PORT:-18091}
repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

if ! command -v go >/dev/null 2>&1; then
  echo "Missing required command: go" >&2
  exit 1
fi

mkdir -p "$data_dir"
data_dir=$(cd -- "$data_dir" && pwd)
root=${FB_ROOT:-$data_dir/files}
mkdir -p "$root"
root=$(cd -- "$root" && pwd)

# A database or root inside the checkout would serve and modify the sources.
for dir in "$data_dir" "$root"; do
  case "$dir/" in
    "$repo_root"/*)
      printf '%s is inside the repository. Use a directory outside %s.\n' \
        "$dir" "$repo_root" >&2
      exit 1
      ;;
  esac
done

if (exec 3<>"/dev/tcp/127.0.0.1/$backend_port") 2>/dev/null; then
  printf 'Port %s is already in use. Set FB_BACKEND_PORT.\n' "$backend_port" >&2
  exit 1
fi

cd "$repo_root"
echo "Building the backend..."
backend_bin="$data_dir/filebrowser-dev"
go build -o "$backend_bin" .

echo "Database: $data_dir/filebrowser.db"
echo "Root:     $root"
echo "Backend:  http://127.0.0.1:$backend_port"
echo "Start the UI with: FB_BACKEND_PORT=$backend_port ./scripts/dev-frontend.sh"
echo

exec "$backend_bin" -a 127.0.0.1 -p "$backend_port" \
  -d "$data_dir/filebrowser.db" -r "$root"
