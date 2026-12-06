# Radar Nusantara

Konsol radar laut dan udara untuk kawasan Tanjung Priok, Jakarta. Dibuat sebagai
demo edukasi: satu layar penuh, sweep berulang, kapal dan pesawat bergerak,
detail kontak, dan filter.

**Situs:** https://ergus457.github.io

## Cara kerja

- `index.html`, `css/style.css`, `js/app.js` — aplikasi statis tanpa build step.
  Radar digambar di `<canvas>`; matematika proyeksi ada di `js/geo.js`.
- Kapal **disimulasikan** (AIS publik butuh API key, jadi tidak dipakai).
- Pesawat memakai **snapshot ADS-B** dari [adsb.lol](https://adsb.lol). Snapshot
  disegarkan oleh GitHub Actions tiap 30 menit, lalu situs di-deploy ulang.
  Kalau snapshot lebih tua dari 2 jam, tampilan jatuh ke mode simulasi.
- Data snapshot ada di `data/aircraft.json`. `scripts/fetch-aircraft.mjs`
  mengambil radius 100 NM di sekitar pusat radar.

## Menjalankan lokal

Karena memakai ES module dan `fetch`, jalankan lewat server statis:

```sh
npx serve .
# atau
python3 -m http.server 8080
```

Lalu buka `http://localhost:8080`.

## Tes

```sh
node --test
```

## Deploy

Setiap push ke `main` dan setiap jadwal 30 menit menjalankan
`.github/workflows/pages.yml`: ambil snapshot ADS-B, susun `_site`, lalu push
ke branch `gh-pages`. GitHub Pages menyajikan branch itu.

## Batasan

Demo edukasi, **bukan untuk navigasi**. Posisi kapal tidak nyata; posisi pesawat
adalah snapshot yang bisa tertunda. Jangan dipakai untuk keputusan operasional.
