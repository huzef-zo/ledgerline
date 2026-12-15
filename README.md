# Ledgerline

A private, offline-first PWA for tracking money and time on your phone.

- **Encrypted vault** — AES-GCM-256 with a PBKDF2-SHA256 key (600,000 rounds). IndexedDB stores only ciphertext; the key never leaves memory.
- **Money** — expenses (26 categories), income (7), transfers between accounts. Amounts stored as integer minor units.
- **Time** — 10 activities, a timer that survives reloads and backgrounding, plus manual logging.
- **Safe by default** — auto-lock on idle and in background, 6-second undo on destructive actions, 2-second hold to delete everything, no `alert/confirm/prompt`, user text only via `textContent`.
- **Reports** — on-device CSV (UTF-8 BOM, formula-injection-safe) and PDF export. No libraries, no network.
- **Zero dependencies** — pure HTML + CSS + vanilla JS. Five files, one folder, no build step, no runtime requests.

## Files

`index.html` · `styles.css` · `app.js` · `manifest.json` · `sw.js`

## Run locally

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

## Deploy (GitHub Pages)

Settings → Pages → Source: `main` / root. Then install from the browser menu ("Add to Home Screen").

## Security note

If you forget the passphrase, the data cannot be recovered — there is no reset and no cloud backup. Use Profile → Export encrypted backup for a portable copy.
