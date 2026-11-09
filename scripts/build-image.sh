#!/bin/sh
set -eu

# Usage: ./scripts/build-image.sh [image-name]
# Tags: <image-name>:latest and <image-name>:<short-commit>[-dirty]
if [ "$#" -gt 1 ]; then
  printf 'Usage: %s [image-name]\n' "$0" >&2
  exit 2
fi

image_name=${1:-kebugcheck/filebrowser}
repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repo_root"

for command in git task go pnpm docker; do
  if ! command -v "$command" >/dev/null 2>&1; then
    printf 'Required command not found: %s\n' "$command" >&2
    exit 1
  fi
done

commit=$(git rev-parse --short HEAD)
working_tree=$(git status --porcelain --untracked-files=normal)
if [ -n "$working_tree" ]; then
  commit="${commit}-dirty"
fi

CGO_ENABLED=0 GOOS=linux task build
docker build --tag "${image_name}:latest" --tag "${image_name}:${commit}" .

printf 'Built %s:latest and %s:%s\n' "$image_name" "$image_name" "$commit"
