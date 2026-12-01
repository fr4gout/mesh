# New House Ledger

The house khata as an app: meals, bazar, payments, who-pays-whom and history, on your PC and every housemate's phone.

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

## Set up (once, about 15 minutes)

### 1. Get the code and install

You need **Node.js 22.6 or newer** (Node 24 recommended) and Git.

```bat
git clone https://github.com/fr4gout/new-house-ledger.git
cd new-house-ledger
copy config.example.json config.json
npm install
npm run build
```

`config.json` already has your sheet's ID (`1GjRhKd-utRQ605ixI-UAfm6yfJUEpLyWjBraGPIkksY`). Change `sheetId` if you ever use another sheet: it's the long code in the sheet's link between `/d/` and `/edit`.

### 2. Make the Google key (free)

1. Open <https://console.cloud.google.com/> with your Google account and create a project, e.g. **new-house**.
2. **APIs & Services → Library**: enable **Google Sheets API**, then enable **Google Drive API** (used only for the daily backup).
3. **APIs & Services → Credentials → Create credentials → Service account**. Name it `house-app`, then click **Done** (no roles needed).
4. Open the new service account → **Keys → Add key → Create new key → JSON**. A file downloads.
5. Rename it to **`google-key.json`** and put it in the `new-house-ledger` folder.
6. Open `google-key.json` in Notepad and copy the `client_email` (looks like `house-app@new-house.iam.gserviceaccount.com`).
7. Open your **New House** Google Sheet → **Share** → paste that email → **Editor** → untick *Notify* → **Share**.

> `google-key.json` is a password for your sheet. It is in `.gitignore`, so it never goes to GitHub. Don't send it to anyone.

### 3. Start it

Double-click **`start.bat`** (or run `npm start`). The window shows:

```
New House Ledger is running
On this PC:     http://localhost:8080
On phones (same Wi-Fi): http://192.168.0.105:8080
Connected to the sheet: 5 month tabs, newest is December 2026
```

Open <http://localhost:8080>. The first screen creates the **first admin** (you: username `nabil`, name in sheet `Nabil`).

Then **Admin → People & logins**:
- add **OHI** as **Admin** (name in sheet: `OHI`)
- add each housemate as **Member** and link their name in the sheet

Tell each person their username and first password; the app makes them pick their own on first login.

### 4. Phones

1. Right-click **`allow-firewall.bat` → Run as administrator** (once).
2. In Windows *Settings → Network → Wi-Fi → your network*, set it to **Private**.
3. On a phone on the same Wi-Fi, open the address shown in **Admin → Phones & backups** (like `http://192.168.0.105:8080`).
4. Browser menu → **Add to Home Screen** to open it like an app.

The PC must be on with `start.bat` running. To start it with Windows: press `Win + R`, type `shell:startup`, and put a shortcut to `start.bat` in that folder.

Tip: give the PC a fixed address in your router (DHCP reservation) so the phone link never changes.

---

## Working with the sheet

- Keep the sheet's layout: the app finds everything by its labels (**Amount, Date, Shopper(s), Name/Category, Budget, WHO PAYS WHOM…**) and month tabs named like **`December 2026`**. Adding rows of data or editing numbers is fine; renaming those labels is not.
- **Bazar** added in the app is added to that day's cell the way you write it: `=4548-260+130+50` becomes `=4548-260+130+50+(200+35)`.
- **Payments** go into *Payments Log*. Type **Bazar** feeds "Bazar Payments", type **House Bill** feeds "Already Paid".
- **New month**: *Admin → House settings → Start month* copies the **TEMPLATE** tab, names it like `January 2027` and fills the dates. Members and rates come from the *Settings* tab.
- Older tabs (Aug–Nov 2026) keep their own typed numbers; the app shows them as they are.

## Updating the app

```bat
git pull
npm install
npm run build
```
then restart `start.bat`. Your logins (`data/`), key and backups are untouched.

## If something goes wrong

| What you see | Fix |
|---|---|
| "Google refused access" | Share the sheet with the `client_email` from `google-key.json` as **Editor**. |
| "Google sign-in failed" | The key file is wrong or was deleted in Google Cloud. Make a new JSON key (step 2.4). |
| Phone can't open the link | Same Wi-Fi? Ran `allow-firewall.bat`? Network set to Private? Is `start.bat` still open? |
| "Can't find the daily log in …" | A label in that month tab was renamed. Put **Amount** / **Date** back. |
| Forgot a password | An admin resets it in *Admin → People*. If the only admin forgot: stop the app, delete `data/ledger.db`, start again and set up the logins again (the sheet is not affected). |
| Need an old version of the sheet | Open the matching file in `backups/`, or use *File → Version history* in Google Sheets. |

## For developers

- `npm run dev`: Vite dev server on :5173, proxying `/api` to the running server on :8080.
- `npm run check`: type-checks server and client.
- `test/mock-google.ts`: a stand-in Sheets API for testing without a key (`NHL_CONFIG` points the server at a test config).
