# Mesh · New House

Mesh (the app for the New House mess): meals, bazar, payments, who-pays-whom and history, on your PC and every housemate's phone.

**The Google Sheet stays the main record.** Everything typed in the app is written straight into the sheet (same cells you'd type into), and anything you change in the sheet shows up in the app within about 20 seconds, or at once with the refresh button. The sheet's own formulas do all the maths, so the app and the sheet can never disagree.

- Server: Node + TypeScript, no npm packages. Talks to Google with a service-account key.
- App: React + TypeScript (Vite).
- Logins: each person has their own. Passwords are stored hashed on your PC (`data/`), never in the sheet.
- Backups: a full copy of the sheet is saved to `backups/` every day; the last 30 are kept.

## Who can do what

| | Member | Admin |
|---|---|---|
| See every month, bill, payment | ✓ | ✓ |
| Change **own** meals (open month) | ✓ | everyone's, any month |
| Add bazar trips (open month) | ✓ | any month, and edit a day |
| Add **own** payments (open month) | ✓ | anyone's, edit and delete |
| Add bazar items | ✓ | and delete |
| Dues, bills paid out, rates, members, new month, logins, backups, activity log | | ✓ |

The **open month** is the newest month tab in the sheet (e.g. "December 2026"). Start a new month only when it actually begins, because members can then no longer change the previous one.

---

## Install with one command (any device)

**Windows** (PowerShell):

```powershell
irm https://raw.githubusercontent.com/fr4gout/mesh/main/install.ps1 | iex
```

**macOS / Linux / Android (Termux)**:

```bash
curl -fsSL https://raw.githubusercontent.com/fr4gout/mesh/main/install.sh | bash
```

It installs Node.js and Git if they are missing, downloads Mesh to `~/mesh`, builds it and starts it.
Run the same command again later to update. Start it afterwards with **New House.bat** (Windows) or `~/mesh/start.sh`.

If the repo is private, the one-line command can't fetch the script. Clone first, then run it inside the folder:

```bash
git clone https://github.com/fr4gout/mesh && cd mesh
./install.sh        # macOS / Linux
.\install.ps1      # Windows PowerShell
```

A new install has no Google key or users yet; the browser shows the setup wizard. To move an existing
install, copy `config.json`, `google-key.json` and the `data` folder into the new `mesh` folder.

## Start it (one click)

1. **Unzip** the folder somewhere permanent, like `Documents\new-house-ledger`. Don't run it from inside the zip.
2. **Double-click `New House.bat`.**
   - The first time, it installs Node.js if needed (then double-click again), installs the app (about 1 minute) and puts a **New House** shortcut with the house icon on your Desktop.
   - It starts the app and opens <http://localhost:8080> in your browser.
3. The browser shows **3 steps** to connect your Google Sheet: the sheet link is already filled in, you make a free Google key and drop the `.json` file on the page, then share the sheet with the email it shows. The page explains each click.
4. Create your admin login (`nabil`), then in **Admin → People & logins** add **OHI** as Admin and everyone else as Member.

From then on just double-click the **New House** shortcut on your Desktop. Keep its small window open while people use the app (closing it stops the app).

> The Google key is like a password for your sheet. It's saved as `google-key.json` on your PC only and is in `.gitignore`, so it never goes to GitHub.

To update later: close the Mesh window, unzip the new version over this folder (your `config.json`, `google-key.json`, `data/` and `backups/` are not in the zip, so they stay), and open it again. It rebuilds itself. If you cloned it with Git, `Update.bat` does the same.

## Phones

1. Right-click **`allow-firewall.bat` → Run as administrator** (once).
2. In Windows *Settings → Network → Wi-Fi → your network*, set it to **Private**.
3. On a phone on the same Wi-Fi, open the address shown in **Admin → Phones & backups** (like `http://192.168.0.105:8080`).
4. Browser menu → **Add to Home Screen** to open it like an app.

The PC must be on with New House running. To start it with Windows: press `Win + R`, type `shell:startup`, and copy the Desktop **New House** shortcut into that folder.

Tip: give the PC a fixed address in your router (DHCP reservation) so the phone link never changes.

---

## Live sync

Every open phone and PC keeps a live link to the app (the green **Live** dot). The app checks the sheet's last-edit time every few seconds, so a change typed straight into Google Sheets shows up everywhere in about 5 seconds, with a small "Updated from the Google Sheet" note. Changes made in the app show on everyone else's screen at once. If the Google Drive API isn't enabled, it still works by comparing the sheet's contents, just a little slower.

## Working with the sheet

- Keep the sheet's layout: the app finds everything by its labels (**Amount, Date, Shopper(s), Name/Category, Budget, WHO PAYS WHOM…**) and month tabs named like **`December 2026`**. Adding rows of data or editing numbers is fine; renaming those labels is not.
- **Bazar** added in the app is added to that day's cell the way you write it: `=4548-260+130+50` becomes `=4548-260+130+50+(200+35)`.
- **Payments** go into *Payments Log*. Type **Bazar** feeds "Bazar Payments", type **House Bill** feeds "Already Paid".
- **New month**: *Admin → House settings → Start month* copies the **TEMPLATE** tab, names it like `January 2027` and fills the dates. Members and rates come from the *Settings* tab.
- Older tabs (Aug–Nov 2026) keep their own typed numbers; the app shows them as they are.

## Updating the app

Double-click `Update.bat`, then close and reopen New House. Your logins (`data/`), key and backups are untouched.

## If something goes wrong

| What you see | Fix |
|---|---|
| Page says “This site can't be reached” | New House isn't running. Double-click the Desktop shortcut (or `New House.bat`) and keep its window open. |
| "Google refused access" | Share the sheet with the `client_email` from `google-key.json` as **Editor**. |
| "Google sign-in failed" | The key file is wrong or was deleted in Google Cloud. Make a new JSON key (step 2.4). |
| Phone can't open the link | Same Wi-Fi? Ran `allow-firewall.bat`? Network set to Private? Is the New House window still open? |
| "Can't find the daily log in …" | A label in that month tab was renamed. Put **Amount** / **Date** back. |
| Forgot a password | An admin resets it in *Admin → People*. If the only admin forgot: stop the app, delete `data/ledger.db`, start again and set up the logins again (the sheet is not affected). |
| Need an old version of the sheet | Open the matching file in `backups/`, or use *File → Version history* in Google Sheets. |

## For developers

- `npm run dev`: Vite dev server on :5173, proxying `/api` to the running server on :8080.
- `npm run check`: type-checks server and client.
- `test/mock-google.ts`: a stand-in Sheets API for testing without a key (`NHL_CONFIG` points the server at a test config).
