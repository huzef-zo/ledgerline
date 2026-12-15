# ledgerline

Private, offline-first tracker for **money and time** — a single-user PWA with no backend, no accounts and no analytics. Everything is encrypted on your device.

- **Encrypted vault** — AES-GCM-256, key derived from your passphrase with PBKDF2-SHA-256 (600,000 rounds). IndexedDB stores ciphertext only; the key lives in memory and auto-locks on idle or in background.
- **Money** — expenses (26 categories), income (7), transfers between accounts. Amounts are stored as integer minor units; default currency ETB, 16 currencies built in.
- **Time** — 10 activities, a timer that survives reloads and backgrounding, plus manual logging.
- **Safe interactions** — no `alert/confirm/prompt`; bottom-sheet confirmations and toasts instead. Destructive actions get a 6-second undo; delete-all needs a 2-second hold.
- **Reports & exports** — on-device CSV (UTF-8 BOM, formula-injection-safe) and PDF, generated with zero libraries and zero network.
- **Zero dependencies** — pure HTML + CSS + vanilla JS. Five files, one folder, no build step, no runtime requests.

## Files

```
index.html   app shell + strict CSP (connect-src 'none')
styles.css   dark ink theme, no frameworks
app.js       all logic: crypto, screens, reports, exports
manifest.json installable PWA metadata
sw.js        cache-only service worker (VERSION: ledgerline-v1.0.0)
```

## Run locally

Serve over HTTP(S) — service workers do not work from `file://`:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

## Deploy (GitHub Pages)

Settings → Pages → Source: `main` / root. Then open the site on your phone and use the browser menu → "Add to Home Screen".

## Security note

If you forget the passphrase, the data cannot be recovered — there is no reset and no cloud backup. Use Profile → Export encrypted backup for a portable, still-encrypted copy.
