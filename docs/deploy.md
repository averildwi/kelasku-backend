# Deploy pipeline

```
push ke main
   ▼
CI (ci.yml)            npm ci → prisma generate → build → test → dist-artifact.tgz
   ▼ artifact
Deploy (deploy.yml)    ambil artifact dari CI run → scp → ssh
   ▼
server                 ekstrak → [npm ci kalau lock berubah] → [migrate]
                       → tukar dist → pm2 restart → /health
                       ▼ gagal? rollback otomatis ke dist sebelumnya
```

Prinsipnya: **build sekali di CI, server hanya memasang hasilnya.** Server tidak pernah menjalankan `nest build`.

## 0. Domain

| Domain | Peran | Status |
|---|---|---|
| `kelasku.averildwi.cv` | **utama** (custom domain Altare → port 26904) | aktif, cert s/d 13 Mar 2027 |
| `everil-api.go.altare.global` | cadangan / rollback | aktif |
| `kelas-ku.averil.tech` | alias kedua (opsional) | belum didaftarkan |

Catatan yang mudah bikin rusak:

- Record `_cf-custom-hostname.kelasku.averildwi.cv` (TXT) **jangan dihapus** — itu validasi Cloudflare for SaaS yang dipakai Altare untuk menerbitkan/memperpanjang sertifikat. Altare hanya menampilkan CNAME di UI, tapi TXT-nya tetap wajib ada.
- CNAME harus **DNS only / grey cloud**, jangan diproksikan lagi (edge Altare sudah di belakang Cloudflare).
- Nginx tidak perlu diubah untuk domain baru: routing memakai `map $http_x_forwarded_host`, dan edge menulis domain asli di sana.
- HTTP belum di-redirect ke HTTPS. Untuk API tidak fatal; aktifkan "Always use HTTPS" di pengaturan domain kalau ingin rapat.

## 1. Secrets yang harus diisi

GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Isi |
|---|---|
| `DEPLOY_HOST` | `sg-sgp01.altare.global` |
| `DEPLOY_PORT` | `25568` |
| `DEPLOY_USER` | `root` |
| `DEPLOY_KEY` | isi lengkap private key (baris `-----BEGIN OPENSSH PRIVATE KEY-----` sampai `-----END…`) |

Kunci ini **khusus CI** dan sudah dipasang di `authorized_keys` server dengan opsi `restrict`
(tanpa port-forwarding, tanpa agent-forwarding, tanpa pty). Jangan pakai `id_ed25519` pribadimu.

Kalau `DEPLOY_HOST` belum diisi, job Deploy tidak gagal — ia hanya menulis notice dan berhenti,
supaya repo tidak dipenuhi tanda silang merah.

## 2. Kapan deploy berjalan

| Trigger | Perilaku |
|---|---|
| CI sukses di `main` | deploy otomatis |
| Actions → Deploy → **Run workflow** | manual, bisa pilih `run_id` dan `migrate` |
| CI gagal | tidak deploy (job di-skip) |

Ingin manual saja? Hapus blok `workflow_run:` di `.github/workflows/deploy.yml`.

**Saat presentasi**, matikan auto-deploy sementara: Settings → Actions → General,
atau ubah trigger jadi `workflow_dispatch` saja, atau push ke branch lain.

## 3. Migrasi database

Defaultnya **tidak** dijalankan otomatis. Kalau ada perubahan `prisma/migrations`, jalankan manual:

```
Actions → Deploy → Run workflow → migrate: true
```

Urutannya: migrasi dulu, baru `dist` ditukar dan app di-restart. Kalau migrasi gagal,
deploy dibatalkan dan versi lama tetap jalan.

## 4. Rollback

Otomatis: kalau `/health` tidak balas `200` + `"database":"up"` dalam 60 detik, server
mengembalikan `dist` sebelumnya lalu restart lagi.

Manual (dari laptop):

```bash
DEPLOY_HOST=sg-sgp01.altare.global DEPLOY_PORT=25568 DEPLOY_USER=root \
DEPLOY_KEY_FILE=~/.ssh/kelasku-deploy \
bash scripts/deploy.sh sandbox --rollback
```

Atau lewat Actions → Deploy → Run workflow dengan `run_id` dari CI run lama (deploy ulang versi itu,
bukan restore file).

## 5. Yang terjadi di server

| Path | Isi |
|---|---|
| `/srv/kelasku-backend` | app + `.env` (tidak pernah disentuh deploy) |
| `/srv/kelasku-backend/dist` | hasil build aktif |
| `/srv/kelasku-backend/.deploy/previous-dist` | backup untuk rollback |
| `/srv/kelasku-backend/.deploy/deploy.log` | log setiap deploy |
| `/srv/kelasku-backend/RELEASE` | `<sha> <timestamp>` versi yang aktif |

`node_modules` hanya di-`npm ci` ulang kalau `package-lock.json` berubah
(sekaligus aman untuk `prisma migrate`, karena prisma CLI tetap ada).

## 6. Menambah server lain

Tambahkan `deploy/targets/<nama>.sh` (lihat `deploy/targets/README.md`), lalu:

1. buat GitHub Environment `<nama>` dengan 4 secrets yang sama,
2. tambahkan `<nama>` ke `options:` input `target` di `deploy.yml`.

CI dan artifact tidak berubah — target baru hanya mengganti cara restart di server.

## 7. Troubleshooting

| Gejala | Cek |
|---|---|
| `Permission denied (publickey)` | public key ada di `/root/.ssh/authorized_keys`? secret `DEPLOY_KEY` utuh? |
| `artifact tidak valid` | CI mem-build dari `dist/src/main.js`? lihat `nest-cli.json` |
| health gagal terus | `pm2 logs kelasku-api --lines 50`, `.deploy/deploy.log` |
| deploy "sukses" tapi versi lama | cek `/health` `version` dan isi `RELEASE` |
| `npm ci` gagal | lockfile tidak sinkron dengan `package.json` — perbaiki di lokal, push ulang |

Catatan: `npm run lint` sengaja belum masuk CI karena script-nya memakai `--fix`.
Kalau mau dijadikan gate, tambahkan `npx eslint "src/**/*.ts"` (tanpa `--fix`) sebagai step terpisah.
