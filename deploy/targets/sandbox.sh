#!/usr/bin/env bash
# =============================================================================
# Deploy yang dijalankan DI SERVER (dikirim oleh scripts/deploy.sh).
# Jangan dijalankan manual kecuali untuk rollback.
#
# Pemakaian:
#   sandbox.sh <sha> [--migrate]     # pasang artifact /tmp/kelasku-dist-<sha>.tar.gz
#   sandbox.sh --rollback            # kembalikan dist sebelumnya
#
# Env yang bisa dioverride:
#   APP_DIR=/srv/kelasku-backend  PM2_APP=kelasku-api  HEALTH_URL=http://127.0.0.1:3000/health
# =============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/srv/kelasku-backend}"
PM2_APP="${PM2_APP:-kelasku-api}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/health}"

STATE_DIR="$APP_DIR/.deploy"
STAGE="$STATE_DIR/staging"
PREV="$STATE_DIR/previous-dist"
LOG="$STATE_DIR/deploy.log"

log() { printf '[%s] %s\n' "$(date -u +%H:%M:%SZ)" "$*" | tee -a "$LOG"; }

health_ok() {
  local tries="$1" i code
  for i in $(seq 1 "$tries"); do
    code=$(curl -sS -m 5 -o /tmp/kelasku-health.json -w '%{http_code}' "$HEALTH_URL" 2>/dev/null || true)
    if [ "$code" = "200" ] && grep -q '"database":"up"' /tmp/kelasku-health.json 2>/dev/null; then
      log "health OK setelah ${i} percobaan"
      return 0
    fi
    sleep 2
  done
  log "health GAGAL (http=${code:-none}): $(head -c 200 /tmp/kelasku-health.json 2>/dev/null)"
  return 1
}

restart_app() {
  pm2 restart "$PM2_APP" --update-env >/dev/null
}

do_rollback() {
  log "ROLLBACK ke dist sebelumnya"
  if [ ! -d "$PREV" ]; then
    log "tidak ada backup dist — rollback tidak mungkin"
    return 1
  fi
  rm -rf "$APP_DIR/dist.broken"
  [ -d "$APP_DIR/dist" ] && mv "$APP_DIR/dist" "$APP_DIR/dist.broken"
  mv "$PREV" "$APP_DIR/dist"
  restart_app
  if health_ok 20; then
    log "ROLLBACK OK (versi lama jalan lagi)"
    return 0
  fi
  log "PERINGATAN: rollback juga tidak sehat — cek: pm2 logs $PM2_APP"
  return 1
}

# --- guard -------------------------------------------------------------------
[ -d "$APP_DIR/.git" ] || { echo "APP_DIR tidak valid: $APP_DIR" >&2; exit 2; }
pm2 describe "$PM2_APP" >/dev/null 2>&1 || { echo "PM2 app '$PM2_APP' tidak ada — jalankan setup awal dulu" >&2; exit 2; }
mkdir -p "$STATE_DIR"

if [ "${1:-}" = "--rollback" ]; then
  do_rollback
  exit $?
fi

SHA="${1:?pemakaian: sandbox.sh <sha> [--migrate]}"
shift
MIGRATE=0
for arg in "$@"; do
  [ "$arg" = "--migrate" ] && MIGRATE=1
done
ARTIFACT="${ARTIFACT:-/tmp/kelasku-dist-$SHA.tar.gz}"

# --- validasi artifact -------------------------------------------------------
[ -f "$ARTIFACT" ] || { log "artifact tidak ada: $ARTIFACT"; exit 2; }
tar -tzf "$ARTIFACT" > "$STATE_DIR/artifact-list.txt"
grep -qx './dist/src/main.js' "$STATE_DIR/artifact-list.txt" \
  || { log "artifact tidak valid: ./dist/src/main.js tidak ditemukan"; exit 2; }

log "mulai deploy $SHA (migrate=$MIGRATE)"

rm -rf "$STAGE"
mkdir -p "$STAGE"
tar -xzf "$ARTIFACT" -C "$STAGE"

# --- dependencies: hanya kalau lockfile berubah ------------------------------
NEW_LOCK_SUM=$(sha256sum "$STAGE/package-lock.json" | awk '{print $1}')
OLD_LOCK_SUM=$(sha256sum "$APP_DIR/package-lock.json" 2>/dev/null | awk '{print $1}' || true)

cp "$STAGE/package.json" "$APP_DIR/package.json"
cp "$STAGE/package-lock.json" "$APP_DIR/package-lock.json"

if [ "$NEW_LOCK_SUM" != "$OLD_LOCK_SUM" ]; then
  log "package-lock berubah → npm ci (full, supaya prisma CLI tetap tersedia)"
  if ! ( cd "$APP_DIR" && npm ci --no-audit --no-fund ) >> "$LOG" 2>&1; then
    log "npm ci GAGAL — deploy dibatalkan, dist lama tidak disentuh"
    rm -rf "$STAGE"
    exit 3
  fi
else
  log "package-lock sama → lewati npm ci"
fi

# --- migrasi (opsional, sebelum dist diganti) --------------------------------
if [ "$MIGRATE" = "1" ]; then
  log "prisma migrate deploy"
  if ! ( cd "$APP_DIR" && ./node_modules/.bin/prisma migrate deploy ) >> "$LOG" 2>&1; then
    log "MIGRASI GAGAL — dist lama tetap dipakai, deploy dibatalkan"
    rm -rf "$STAGE"
    exit 4
  fi
fi

# --- tukar dist (atomik) -----------------------------------------------------
rm -rf "$PREV" "$APP_DIR/dist.broken"
[ -d "$APP_DIR/dist" ] && mv "$APP_DIR/dist" "$PREV"
mv "$STAGE/dist" "$APP_DIR/dist"
if [ -d "$STAGE/prisma" ]; then
  cp -a "$STAGE/prisma/." "$APP_DIR/prisma/"
fi

log "restart $PM2_APP"
restart_app

if health_ok 30; then
  printf '%s %s\n' "$SHA" "$(date -u +%FT%TZ)" > "$APP_DIR/RELEASE"
  pm2 save >/dev/null 2>&1 || true
  rm -rf "$STAGE"
  log "DEPLOY OK $SHA"
  exit 0
fi

do_rollback
exit 1
