#!/usr/bin/env bash
set -euo pipefail

if [[ $# -eq 0 ]]; then
  echo "Usage: $(basename "$0") <user@host>"
  echo "  e.g. $(basename "$0") dave@farthings.me"
  exit 1
fi

REMOTE="$1"
DEST="/apps/racemaster"

# downloads/ is the public web-app link; app-releases/ is what the phones' self-update fetches
# through the authenticated /api/app/* routes (see server/routes/app-updates.js).
for d in downloads app-releases; do
  SRC="$(dirname "$0")/../$d/"
  if [[ ! -d "$SRC" ]]; then echo "No local $d/ directory, skipping it."; continue; fi
  echo "Ensuring ${REMOTE}:${DEST}/$d exists..."
  ssh "$REMOTE" "sudo mkdir -p ${DEST}/$d"
  echo "Deploying $d to ${REMOTE}:${DEST}/$d..."
  rsync -av --rsync-path="sudo rsync" "$SRC" "${REMOTE}:${DEST}/$d/"
done

echo "Done."