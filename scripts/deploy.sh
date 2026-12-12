#!/usr/bin/env bash
# =============================================================================
# Deploy dari mesin lokal / runner CI. Script ini yang mengirim artifact ke server.
#
# Pemakaian:
#   DEPLOY_HOST=... DEPLOY_PORT=... DEPLOY_USER=root DEPLOY_KEY_FILE=~/.ssh/id_deploy \
#     scripts/deploy.sh sandbox <sha> <artifact.tgz>
#
#   scripts/deploy.sh sandbox --rollback        # kembalikan versi sebelumnya
#
# Env opsional:
#   RUN_MIGRATIONS=1   → jalankan prisma migrate deploy sebelum restart
# =============================================================================
set -euo pipefail

TARGET="${1:?pemakaian: deploy.sh <target> <sha|--rollback> <artifact.tgz>}"
SHA="${2:?pemakaian: deploy.sh <target> <sha|--rollback> <artifact.tgz>}"
ARTIFACT="${3:-}"

: "${DEPLOY_HOST:?DEPLOY_HOST belum diset}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_USER="${DEPLOY_USER:-root}"
DEPLOY_KEY_FILE="${DEPLOY_KEY_FILE:-}"

TARGET_SCRIPT="deploy/targets/$TARGET.sh"
[ -f "$TARGET_SCRIPT" ] || { echo "target tidak dikenal: $TARGET" >&2; exit 2; }

SSH=(ssh -p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20)
SCP=(scp -P "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20)
if [ -n "$DEPLOY_KEY_FILE" ]; then
  SSH+=(-i "$DEPLOY_KEY_FILE")
  SCP+=(-i "$DEPLOY_KEY_FILE")
fi

REMOTE_SCRIPT="/tmp/kelasku-$TARGET-deploy.sh"
REMOTE_ARTIFACT="/tmp/kelasku-dist-$SHA.tar.gz"

echo "→ kirim script target $TARGET"
"${SCP[@]}" "$TARGET_SCRIPT" "$DEPLOY_USER@$DEPLOY_HOST:$REMOTE_SCRIPT"

if [ "$SHA" = "--rollback" ]; then
  echo "→ rollback di $DEPLOY_USER@$DEPLOY_HOST"
  "${SSH[@]}" "$DEPLOY_USER@$DEPLOY_HOST" \
    "bash $REMOTE_SCRIPT --rollback; rc=\$?; rm -f $REMOTE_SCRIPT; exit \$rc"
  exit 0
fi

[ -f "$ARTIFACT" ] || { echo "artifact tidak ada: $ARTIFACT" >&2; exit 2; }

EXTRA=""
if [ "${RUN_MIGRATIONS:-0}" = "1" ]; then
  EXTRA="--migrate"
fi

echo "→ kirim artifact $(du -h "$ARTIFACT" | cut -f1) ke $DEPLOY_HOST"
"${SCP[@]}" "$ARTIFACT" "$DEPLOY_USER@$DEPLOY_HOST:$REMOTE_ARTIFACT"

echo "→ deploy $SHA"
"${SSH[@]}" "$DEPLOY_USER@$DEPLOY_HOST" \
  "if bash $REMOTE_SCRIPT $SHA $EXTRA; then rm -f $REMOTE_ARTIFACT $REMOTE_SCRIPT; else echo 'deploy gagal — artifact disimpan di $REMOTE_ARTIFACT' >&2; exit 1; fi"
