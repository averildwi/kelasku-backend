# Deploy targets

Script di folder ini **dijalankan di server**, bukan di runner CI.
`scripts/deploy.sh` mengirim script ini + artifact ke server, lalu mengeksekusinya.

## Kontrak

```
<target>.sh <sha> [--migrate]   # deploy
<target>.sh --rollback          # kembalikan versi sebelumnya
```

Input yang dijamin tersedia:

| Item | Lokasi |
|---|---|
| Artifact tarball | `/tmp/kelasku-dist-<sha>.tar.gz` |
| Isi artifact | `dist/`, `prisma/`, `package.json`, `package-lock.json`, `RELEASE` |
| Env yang sudah diset runner | `APP_DIR`, `PM2_APP`, `HEALTH_URL` (opsional, semua target punya default) |

Tarball diekstrak dengan `-C <stage> .`, jadi path di dalamnya berawalan `./dist/…`.

## Aturan yang harus dipatuhi setiap target

1. **Jangan build di server.** Artifact sudah berisi `dist/` hasil build CI.
2. **Tukar `dist` secara atomik** (`mv`), jangan menimpa isinya langsung.
3. **Selalu punya backup** dan rollback otomatis kalau health check gagal.
4. **Migrasi sebelum restart**, dan batalkan deploy kalau migrasi gagal.
5. **Health check yang sebenarnya**, bukan `pm2 status` (PM2 bilang `online` walau app crash-loop).

## Menambah target baru

Copy `sandbox.sh` → `vps.sh`, lalu ganti:

| Bagian | Sandbox | VPS biasa |
|---|---|---|
| Restart | `pm2 restart` | `systemctl restart kelasku-api` |
| Autosave | `pm2 save` | tidak perlu |
| Path app | `/srv/kelasku-backend` | `/opt/kelasku-backend` |

Lalu tambahkan `vps` ke `options:` pada input `target` di `.github/workflows/deploy.yml`
dan buat GitHub Environment `vps` berisi secrets `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_KEY`.
Workflow tidak perlu diubah selain itu.
