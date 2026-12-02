# Claw Tracker (phone web app)

Tracks sales, toys, the restaurant owner's share and a restock plan for the
Claw machine and Spiral machine at the samgyupsal place. Plain static files,
no build step, no server code. Works offline after the first open.

## Files
- `index.html` – the app page
- `app.js` – screens (Home, Add, Restock, History, Settings)
- `calc.js` – all money / inventory math
- `sync.js` – optional live sharing with the restaurant owner
- `styles.css`, `manifest.webmanifest`, `sw.js` (offline cache), `icons/`

## Locations
The app tracks several places, each with its own machines, prices, owner %,
periods, payouts and restock plan:

- **Samgyupsal (rename me)**: your original data (claw + spiral). Rename it in
  **Settings → Locations**.
- **Allen One Store**: claw only, ₱10/play, owner 20% of net, ₱30 per toy won,
  about 1 win per 15 plays. Starts with the Dec 1, 2026 load of 33 toys
  (8 Regular bear, 4 Care bear, 3 Fluffy ball, 4 Labubu, 4 Labubu box,
  6 Wonder egg, 2 Keromi, 2 Squish).

Use the location buttons at the top of **Home, Add, Restock and History**.
**🌐 All locations** on Home adds up sales, toy fees, net, owner shares and your
share across places. Each owner is still **paid per location** (Pay owner on
that location's card). Add screens save to the selected location; if "All" is
selected, the app asks which location first. History shows each entry's
location. Old data and old backup files are upgraded automatically: everything
becomes the first location and nothing is lost.

**More than one claw machine per location.** Settings → Locations →
"＋ Add claw machine". Each claw machine has its own name, price per play and
win rate (about 1 win every … plays), and its own sales, toys, stock counts and
restock plan. Pick the machine (Claw 1 / Claw 2 / Spiral) on the Add screens.
The location's owner is paid for all its machines together.

**2nd claw machine at Samgyupsal (Dec 2, 2026).** Home shows a card
"🆕 2nd claw machine at Samgyupsal". Tap **✅ Add it** to add *Claw machine 2*
(₱10 per play, 1 win per 15 plays) with its first load of 31 toys:
10 Regular bear, 3 Care bear, 4 Labubu box, 2 Kitty chain, 2 Keromi box,
2 Squish, 4 Gum drop, 4 King Joy. It only adds; nothing you entered is changed.
"Not now" hides the card; Settings still has a button to add it later.

**Toy fees per toy type.** Settings → Toy types & toy fees. Each toy can have
its own fee (Gum drop and King Joy start at ₱10). Blank = the location's claw
toy fee (₱30). Net = sales − the fee of every toy won; the owner gets their %
of that net. Estimates (before a stock count) use the estimated mix of toys.

Toy types are shared by all locations. "Surprise egg" and "Wonder egg" are
kept as separate types (the app has no alias feature); same for "Keromi box"
and "Keromi".

## Your data
Everything is saved **on your phone** (browser storage). Use **Settings → Export
backup** often (save the .json to Google Drive or send it to yourself), and
**Import backup** to restore it or move to a new phone. Clearing the browser
data or uninstalling deletes it. The backup also holds your share-link key, so
keep the file private.

## Share with the owner (live, no accounts)
**Settings → Share with owner (live) → Turn on live sharing.**

There is **one owner link**. It shows only the locations with
**Include in owner link** turned on (Settings → Locations): on for Samgyupsal,
**off for Allen One Store** by default, because each place has a different
owner. The owner view shows a section per included location, with its own
settle numbers. (Separate links per location could be added later.)

- The app makes a long random **Owner link** like
  `https://laarni-rgb.github.io/claw-tracker/#owner=claw-…&k=…`.
  Tap **Copy link** (or **Send…**) and send it to the restaurant owner.
- After every change you save, your phone sends the latest numbers (a couple of
  seconds later). No internet? It waits and sends when you are back online, or
  the next time you open the app. **Send numbers now** forces a send.
- The owner opens the link and sees a **read-only Owner view** ("Owner view -
  updates automatically"): owner share, claw and spiral sales, toy fees, net,
  your share, toys in the machine / won / left, past payouts and recent
  activity. It refreshes every 30 seconds and whenever he comes back to the
  page. It never shows sample data and never touches any Claw Tracker data
  saved in his own browser. Tip for the owner: bookmark the link (or "Add to
  Home screen" from the link itself).
- **Stop sharing** stops sending, clears the link from your phone and replaces
  the online copy with a "sharing stopped" note. Turning it on again makes a
  brand-new link.

**Privacy tradeoff:** the shared copy (all entries and settings) is stored on
the free public service [textdb.dev](https://textdb.dev) under the long random
link id. There is no password: **anyone who has the link can read it**, so only
send it to the owner. The service is free with no guarantees, so your phone
(plus your backups) stays the main copy. Each upload is signed with a key that
only your phone has; the link carries the matching public key, so if anyone
else writes to that spot, the Owner view refuses to show it ("could not be
verified"). Nothing about the link is stored in this repo.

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
