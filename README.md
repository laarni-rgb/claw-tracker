# Claw Tracker (phone web app)

Tracks sales, toys, the restaurant owner's share and a restock plan for the
Claw machine and Spiral machine at the samgyupsal place. Plain static files,
no build step, no server code. Works offline after the first open.

## Files
- `index.html` – the app page
- `app.js` – screens (Home, Add, Restock, History, Settings)
- `calc.js` – all money / inventory math
- `styles.css`, `manifest.webmanifest`, `sw.js` (offline cache), `icons/`

## Your data
Everything is saved **only on your phone** (browser storage). Nothing is sent
anywhere. Use **Settings → Export backup** often (save the .json to Google
Drive or send it to yourself), and **Import backup** to restore it or move to
a new phone. Clearing the browser data or uninstalling deletes it.

## Put it online (free, pick one)
The app must be served over **https** to install it and work offline.

- **Netlify Drop:** go to https://app.netlify.com/drop and drag the
  `claw-app` folder (or the zip) onto the page. You get a link like
  `https://something.netlify.app`.
- **GitHub Pages:** create a repo, upload these files to the root, then
  Settings → Pages → Deploy from branch → `main` / root. Link:
  `https://<user>.github.io/<repo>/`.
- **Vercel:** `npx vercel` inside the folder (choose "Other", no build
  command, output directory `.`), or import the repo on vercel.com.

All paths are relative, so it works from a sub-folder too.

## Open it on your phone
1. Open the link in **Chrome (Android)** or **Safari (iPhone)**.
2. Android: menu ⋮ → **Add to Home screen / Install app**.
   iPhone: Share button → **Add to Home Screen**.
3. Open it from the home-screen icon. It works without internet.

Tip: data is tied to the link. Always open the same link (or the installed
icon), or your entries won't show. Use Export / Import to move data.

## Updating the app
After changing files, bump `VERSION` in `sw.js` so phones pick up the new
version (close and reopen the app once).

## Try it on a computer
`python3 -m http.server 8000` in this folder, then open http://localhost:8000
