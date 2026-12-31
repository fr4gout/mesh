# Mesh · New House

Mesh is the app for the New House mess: meals, bazar, payments, who-pays-whom and history, on your PC and every housemate's phone.

**The Google Sheet stays the main record.** Everything typed in the app is written straight into the sheet (the same cells you'd type into), and anything you change in the sheet shows up in the app within about 5 seconds. The sheet's own formulas do all the maths, so the app and the sheet never disagree.

**How it works:** one PC at home runs Mesh (the "server"). Everyone else, phones and other PCs, just opens it in a browser over the home Wi-Fi. Nothing needs installing on the phones.

## 1. Install on the PC (one command)

Open **PowerShell** (Start → type `PowerShell` → Enter) and paste:

```powershell
irm https://raw.githubusercontent.com/fr4gout/mesh/main/install.ps1 | iex
```

It does everything by itself:

1. Installs **Node.js** and **Git** if they're missing.
2. Downloads Mesh to **`C:\Users\<you>\mesh`** (open it with `Win + R` → `%USERPROFILE%\mesh`).
3. Installs and builds the app (about a minute).
4. Makes a **Mesh** shortcut on your **Desktop** and in the **Start menu** (Start → Mesh), plus **Update Mesh**.
5. Opens the firewall so phones can connect. Windows asks once: click **Yes**.
6. Starts Mesh and opens <http://localhost:8080>.

On **macOS / Linux** use `curl -fsSL https://raw.githubusercontent.com/fr4gout/mesh/main/install.sh | bash` instead. It adds Mesh to the apps menu (Linux) or a `Mesh.command` on the Desktop (Mac). Start it any time with `~/mesh/start.sh`.

## 2. First start: connect Google and make logins

The browser shows **3 steps**:

1. The sheet link is already filled in.
2. Upload your Google key, the `.json` file from Google Cloud → *IAM & Admin → Service accounts → your account → Keys → Add key → Create new key → JSON*.
3. Share the Google Sheet with the email the page shows, as **Editor**.

Then create your admin login, and in **Admin → People & logins** add **OHI** as Admin and everyone else as Member, each linked to their name in the sheet.

> **Keep these 3 things safe** in `%USERPROFILE%\mesh`: `google-key.json` (the key), `config.json` (settings) and the `data` folder (everyone's logins). They are never sent to GitHub. Copy them to a USB drive or private Drive folder now and then. If the folder is lost, copy them back and everything works as before.

## 3. Open it every day

Double-click **Mesh** on the Desktop (or Start → Mesh). A small black window opens. **Keep it open** while people use the app, because closing it stops Mesh for everyone.

To start Mesh with Windows automatically: `Win + R` → `shell:startup` → copy the Desktop **Mesh** shortcut into that folder.

## 4. Phones and other devices (network setup)

Phones and other laptops don't install anything. They open the PC's address in a browser.

**Find the address.** The black Mesh window shows it:

```
On this PC:     http://localhost:8080
On phones (same Wi-Fi): http://192.168.0.103:8080
```

It's also in **Admin → Phones & backups**. `localhost` only works on the PC itself, so phones need the `192.168…` one.

**On each phone:**

1. Connect to the **same Wi-Fi / router** as the PC (not mobile data, not a guest Wi-Fi). Turn off any VPN on the phone.
2. Type the address exactly, starting with `http://` (not https) and ending with `:8080`.
3. Log in with the username and password the admin made for you. Usernames ignore capital letters, but passwords don't.
4. Browser menu → **Add to Home screen**, so it opens like an app.

**Firewall command (run once on every PC that runs Mesh).** Start → type `PowerShell` → right-click **Windows PowerShell** → **Run as administrator** → paste all of it → Enter:

```powershell
Get-NetFirewallRule -DisplayName 'Mesh*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName 'Mesh 8080' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8080 -Profile Any
New-NetFirewallRule -DisplayName 'Mesh Node' -Direction Inbound -Action Allow -Program (Get-Command node).Source -Profile Any
Get-NetFirewallRule -Direction Inbound -Action Block -ErrorAction SilentlyContinue | Where-Object DisplayName -like '*Node.js*' | Remove-NetFirewallRule
Get-NetConnectionProfile | Where-Object { $_.InterfaceAlias -notmatch 'VPN|Radmin|ZeroTier|Tailscale|Hamachi|vEthernet' } | Set-NetConnectionProfile -NetworkCategory Private
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -match '^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))' } | ForEach-Object { "Phones open: http://$($_.IPAddress):8080" }
```

The last line prints the address to type on the phone. Then close Mesh and open it again.

**Logins belong to each PC.** Accounts live in the `data` folder of the PC that runs Mesh. On a new PC either copy `data` (and `google-key.json`, `config.json`) from the old one, or make the accounts again in **Admin → People & logins**. Otherwise phones get "Wrong username or password".

**If a phone can't open it**, check these in order:

| Check | How |
|---|---|
| Mesh is running | The black Mesh window is open on the PC, and <http://localhost:8080> works on the PC. |
| Firewall is open | Double-click **`allow-firewall.bat`** in the mesh folder and click **Yes**. It adds the rules, removes old rules that block Node.js, and sets your home network to Private. Safe to run again. |
| Right address | Use the `192.168.x.x` (or `10.x.x.x`) address, not one from a VPN like Radmin VPN (`26.x.x.x`). |
| Same network | On the phone: Wi-Fi settings → your network → IP address should start the same as the PC's (e.g. `192.168.0.`). If not, the phone is on a different router or a guest network. |
| Router isolation | Some routers block Wi-Fi devices from reaching wired PCs ("AP isolation" / "client isolation"). Turn it off in the router's wireless settings. |

**Keep the address the same:** the router can give the PC a new address after a restart. In your router's settings, add a **DHCP reservation** (also called *Address reservation* or *Static lease*) for the PC so it always gets e.g. `192.168.0.103`.

## 5. Updating

When there's a new version on GitHub, either:

- Start menu → **Mesh → Update Mesh**, or
- run the install command again: `irm https://raw.githubusercontent.com/fr4gout/mesh/main/install.ps1 | iex`

It downloads the newest code, stops the running Mesh, rebuilds and starts it again. Your key, settings, logins and backups are never touched. Phones don't need anything: they get the new version the next time they open or refresh the page.

**Publishing your own changes** (from the PC where you edit the code):

```powershell
cd $HOME\mesh
git add -A
git commit -m "What I changed"
git push
```

Then run **Update Mesh** on the PC that runs Mesh.

## 6. Moving Mesh to another PC

1. Run the install command on the new PC.
2. Close Mesh there, and copy `google-key.json`, `config.json` and the `data` folder from the old PC's `mesh` folder into the new one.
3. Start Mesh again, then run `allow-firewall.bat` once. Phones need the new PC's address.

## 7. Hosting online (your Azure VM)

Puts Mesh on the internet with HTTPS so it works on mobile data, not just home Wi-Fi. One command from this PC does everything: installs Node and Caddy on the VM, copies the app, builds it, sets up HTTPS, runs it as a service that restarts by itself, and copies your logins, photos, history, Google key and sheet link.

Works on a **Windows Server** VM (2019 or newer) or an **Ubuntu** VM; `Deploy` detects which.

**Before the first deploy (once, in the Azure portal):**
1. Note the VM's **public IP** and admin **user name** (Overview page).
2. **Networking → Add inbound port rule**: allow **22** (SSH), **80** and **443** (HTTP and HTTPS).
3. **Windows VM only: turn on SSH.** In the portal open the VM → **Operations → Run command → RunPowerShellScript**, paste this and press Run (takes a minute or two):
   ```
   Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
   Set-Service sshd -StartupType Automatic; Start-Service sshd
   if (-not (Get-NetFirewallRule -Name sshd -ErrorAction SilentlyContinue)) { New-NetFirewallRule -Name sshd -DisplayName 'OpenSSH Server' -Protocol TCP -LocalPort 22 -Action Allow -Direction Inbound }
   ```
   You log in with the VM's admin user name and password.
4. Ubuntu with a key file: note where the `.pem` is.

**Deploy (in the mesh folder, Command Prompt or PowerShell):**
```
Deploy azureuser@20.10.30.40
```
It asks for the VM password if you don't use a key.
With a key file: `Deploy azureuser@20.10.30.40 -Key C:\Users\nabil\.ssh\mesh-vm.pem`

It prints the address when done, like `https://20-10-30-40.sslip.io` (a free name that points at your VM's IP, with a real HTTPS certificate). Open it on any phone.

**Own domain instead** (e.g. `mesh.synclabscript.dev`): add a DNS **A record** for `mesh` pointing at the VM's IP, then
```
Deploy -Domain mesh.synclabscript.dev
```

**Or deploy on the VM itself** (Remote Desktop, no SSH needed):
1. On the VM, get the code: `git clone https://github.com/fr4gout/mesh` (or in the browser, logged in to GitHub: Code → Download ZIP, then extract).
2. Close Mesh on your PC, then copy `data\`, `config.json` and `google-key.json` from the PC's mesh folder into the VM's mesh folder (copy and paste works over Remote Desktop). Or use a full backup file with `-Restore`.
3. Open PowerShell **as administrator** in that folder and run `.\Deploy.bat here -Domain mesh.synclabscript.dev`
4. Later updates on the VM: `git pull` (or a fresh ZIP), then `.\Deploy.bat here`. Your data stays in `C:\Mesh\var`.

**Already using a Cloudflare Tunnel on the VM?** (cloudflared running, your site's DNS records show type "Tunnel".) Then skip Caddy and ports 80/443: in Cloudflare Zero Trust → Networks → Tunnels → your tunnel → Published application routes, add `mesh` . `yourdomain` → HTTP `localhost:<port Deploy printed>`, and deploy with `-Tunnel` once (it is remembered; `-Caddy` switches back).

**Update after changes:** just run `Deploy`. It remembers the server and only updates the code; data on the server is kept.

**Copy this PC's data over the server's again:** `Deploy -PushData` (the server's old data is kept in a dated folder on the VM).

After moving online: print the **login cards** again (Admin → Login cards), since they now point at the online address. Stop the copy on your PC so both don't run at once; the server is now the one in charge.

On a **Windows** VM: everything is in `C:\Mesh` (data in `C:\Mesh\var`, log in `C:\Mesh\logs\mesh.log`). Mesh uses its own private Node in `C:\Mesh\runtime` and the first free port from 8080 to 8099, so other apps on the VM (a website, a Discord bot) are not touched. Mesh runs as the startup task "Mesh" and HTTPS as the service "Mesh HTTPS (Caddy)"; both start with the VM and restart themselves. Restart Mesh: `Stop-ScheduledTask Mesh; Start-ScheduledTask Mesh`.

On an **Ubuntu** VM: logs `sudo journalctl -u mesh -f`, restart `sudo systemctl restart mesh`. Data lives in `/var/lib/mesh`, the code in `/opt/mesh/app`.

## 8. Backups and moving to another server

**What is where**
- The meals, bazar, rent and payments are in the **Google Sheet**: Google keeps them safe, nothing to do.
- Everything else (logins, change history, requests, photos, profile photos, login cards, the sheet link and the Google key) is in a **full backup**, one `mesh-full-<date>.tgz` file.

**Automatic backups to your Google Drive (set up once)**
Admin → Phones & backups → **Backup to Google Drive**, follow the 4 steps (copy a small script into script.google.com, deploy it, paste its link). From then on Mesh sends a full backup every day to **My Drive / Mesh Backups / year / month** and keeps the newest 30 (both changeable). The card shows the last backup and any error; **Back up now** sends one immediately. The server also keeps its own copy of the last 7 days.

You can also press **Download full backup** any time.

**The VM is gone or broken: move to a new one (about 10 minutes)**
1. Make a new VM in Azure (Windows Server or Ubuntu), open ports 22, 80 and 443, and on Windows turn on SSH (section 7).
2. Download the newest `mesh-full-....tgz` from Google Drive → Mesh Backups.
3. In the mesh folder on your PC:
   ```
   Deploy newadmin@NEW_VM_IP -Restore C:\Users\nabil\Downloads\mesh-full-2026-12-02_0300.tgz
   ```
4. **Own domain:** change its DNS A record to the new VM's IP. Everyone's logins, phones and printed login cards keep working, and backups to Drive carry on by themselves.
   **No domain (sslip.io):** the address changes to the new IP; send everyone the new link and print new login cards.

Tip: use your own domain (e.g. `mesh.synclabscript.dev`) from the start. Then moving servers is invisible to the house.

## Everyday features

- **Lunch and dinner:** the home screen has + and − for your own lunch and dinner today and tomorrow, and an "I'm out tomorrow" button. Lunch closes at 12 midnight the night before, dinner at 5:00 pm the same day (Bangladesh time; change it in Admin → House settings). Lunch on the 1st stays open until 10:00 am. After closing only admins can change that meal. The sheet still gets one total per day; Mesh remembers the split.
- **Meal approval:** a member's meals wait on the **Approvals** page until an admin approves or rejects them, one by one or all at once. If nobody does, they approve themselves at closing time.
- **Khala's count:** lunch and dinner for today and tomorrow, like "5 approved, 1 waiting", then one final number after closing.
- **Bazar approval:** a member's bazar trip is not in the sheet or the totals until an admin approves it. This never happens by itself; admins are reminded at 10 am and 8 pm.
- **Bazar money:** the Meals page shows what is left, paid in, spent, and what is still waiting for approval.
- **Notifications:** the bell lists what happened. Tap **Allow notifications** once on each phone or computer to also get them when Mesh is closed. This needs the https:// address. On iPhone (iOS 16.4 or newer), add Mesh to the Home Screen first and allow them from there.
- **Reminders:** a banner when a meal you haven't chosen closes within three hours, when your bill is due in the last days of the month, and when bazar is running over last month's pace.
- **Bazar turns:** a rota of who goes next. It moves on by itself when a trip goes into the sheet; you can swap your turn on the Bazar page.
- **Slip photos:** add a photo of the bazar slip when adding a trip, or later on any trip. Photos are kept on the PC in `data/photos`.
- **I paid OHI:** members send the amount and bKash/Nagad transaction ID (or Cash). The manager taps "Got it, confirm" and it goes into the sheet's Payments Log.
- **Guests:** on Meals, add guest meals to a host, for lunch or dinner. They wait for approval like the host's own meals and are added to the host's own count, so the host pays.
- **Share summary:** on Settle up, one button makes an image of everyone's bill to send in the group.
- **Close month:** admins close a month after settling. Nobody can change it until it is reopened; members can still send fix requests.
- **Fix requests:** members ask for corrections; admins accept or deny. Accepted meal fixes are written to the sheet.
- **Change history:** My account shows every change that touched your numbers and who made it.

## Who can do what

| | Member | Admin |
|---|---|---|
| See every month, bill, payment | ✓ | ✓ |
| Change **own** meals before closing time | ✓, after approval | everyone's, any month |
| Add bazar trips (open month) | ✓, after approval | any month, and edit a day |
| Approve meals and bazar | | ✓ |
| Add **own** payments (open month) | ✓ | anyone's, edit and delete |
| Add bazar items | ✓ | and delete |
| Dues, bills paid out, rates, members, new month, logins, backups, activity log | | ✓ |

The **open month** is the newest month tab in the sheet (e.g. "December 2026"). Start a new month only when it actually begins, because members can then no longer change the previous one.

---

## Live sync

Every open phone and PC keeps a live link to the app (the green **Live** dot). The app checks the sheet's last-edit time every few seconds, so a change typed straight into Google Sheets shows up everywhere in about 5 seconds, with a small "Updated from the Google Sheet" note. Changes made in the app show on everyone else's screen at once. If the Google Drive API isn't enabled, it still works by comparing the sheet's contents, just a little slower.

## Working with the sheet

- Keep the sheet's layout: the app finds everything by its labels (**Amount, Date, Shopper(s), Name/Category, Budget, WHO PAYS WHOM…**) and month tabs named like **`December 2026`**. Adding rows of data or editing numbers is fine; renaming those labels is not.
- **Bazar** added in the app is added to that day's cell the way you write it: `=4548-260+130+50` becomes `=4548-260+130+50+(200+35)`.
- **Payments** go into *Payments Log*. Type **Bazar** feeds "Bazar Payments", type **House Bill** feeds "Already Paid".
- **New month**: *Admin → House settings → Start month* copies the **TEMPLATE** tab, names it like `January 2027` and fills the dates. Members and rates come from the *Settings* tab.
- Older tabs (Aug–Nov 2026) keep their own typed numbers; the app shows them as they are.

## If something goes wrong

| What you see | Fix |
|---|---|
| "This site can't be reached" on the PC | Mesh isn't running. Double-click the **Mesh** shortcut and keep its window open. |
| Phone can't open it | Follow the checklist in section 4. |
| "Google not connected yet: No Google key" | `google-key.json` is missing from the mesh folder. Copy it back, or upload a new key in the browser page (section 2). |
| "Google refused access" | Share the sheet with the `client_email` from `google-key.json` as **Editor**. |
| "Google sign-in failed" | The key was deleted in Google Cloud. Make a new JSON key and upload it in **Admin → Google**. |
| "Wrong username or password" | Check the phone didn't add a space. If the logins were lost with the `data` folder, the admin makes them again. |
| Forgot the admin password | Close Mesh, open PowerShell in the mesh folder and run `npm run reset-password -- nabil NewPassword123`, then start Mesh and log in with it. If that login doesn't exist, it's created as an admin. The sheet isn't affected. |
| "Can't find the daily log in …" | A label in that month tab was renamed. Put **Amount** / **Date** back. |
| Update says "Could not update" | You changed files in the folder. Run `git checkout .` in the mesh folder, then update again. |
| Need an old version of the sheet | Open the matching file in `backups/`, or use *File → Version history* in Google Sheets. |

## For developers

- `npm run dev`: Vite dev server on :5173, proxying `/api` to the running server on :8080.
- `npm run check`: type-checks server and client.
- `npm test`: approvals, closing times and notifications, against a pretend Google Sheet.
- `npm run demo`: a pretend house on http://localhost:8099 to click around safely; it never touches your sheet or data.
- `test/mock-google.ts`: a stand-in Sheets API for testing without a key (`NHL_CONFIG` points the server at a test config).
