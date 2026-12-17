# PulsaKu

Website jualan pulsa dan paket data statis. Pelanggan memilih produk, mengisi nomor tujuan, membayar lewat QRIS, mengunggah bukti transfer, lalu mengirim order lewat WhatsApp.

## Menjalankan lokal

```bash
python3 -m http.server 8080
```

Lalu buka `http://localhost:8080`.

## Deploy

Site ini adalah HTML/CSS/JS statis tanpa build step. Vercel dan GitHub Pages dapat langsung menyajikan folder root.

- `index.html`, `style.css`, `app.js`
- `assets/qris-jualan.jpg` — QRIS pembayaran
- `.nojekyll` — menonaktifkan Jekyll di GitHub Pages

Harga di `app.js` masih contoh; sesuaikan `PRICE_MAP` sebelum dipakai.
