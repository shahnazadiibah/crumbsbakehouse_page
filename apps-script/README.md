# Crumbs Bakehouse on Google Apps Script

The customer side of the bakery app (link hub, menu & pricelist, pre-order
form with QRIS payment and the WhatsApp confirmation) running on Google
Apps Script, with a Google Sheet as the database. No Supabase and no
Netlify needed for the pages or the orders.

**Admin:** an owner-only page at `.../exec?page=admin` with the same tabs as the
old site: Orders, Baking Guide, Inventory, COGS, Menu & Pricelist and Finance.
See "The admin page" below.

## Files

Paste these into the Apps Script editor. File type matters: `.gs` files are
**Script** files, `.html` files are **HTML** files. In the editor, name them
without the extension (`Code`, `style`, ...).

| File | Type | What it is |
| --- | --- | --- |
| `Code.gs` | Script | Pages, business rules, order saving |
| `Setup.gs` | Script | Creates the sheets and fills in your current menu |
| `Admin.gs` | Script | The admin page's login and order editing |
| `AdminData.gs` | Script | Inventory, recipes, menu, finance, dates and notes for the admin tabs |
| `HeaderImage.gs` | Script | The built-in header photo (a long line of text, that is normal) |
| `style.html` | HTML | Shared styling |
| `links.html` | HTML | The link hub page |
| `pricelist.html` | HTML | The menu & pricelist page |
| `order.html` | HTML | The pre-order form |
| `admin.html` | HTML | The admin page (login, tabs, Orders tab) |
| `admin-tabs.html` | HTML | The other admin tabs |
| `appsscript.json` | manifest | Optional, see step 3 |

## Step by step

### 1. Make the Google Sheet

1. Go to <https://sheets.google.com> and create a **blank spreadsheet**.
2. Name it "Crumbs Bakehouse".

### 2. Open the script editor

In the sheet: **Extensions > Apps Script**. A new tab opens with a project
that has one file, `Code.gs`. Rename the project (top left) to "Crumbs Bakehouse".

### 3. Set the time zone (important)

**Project Settings** (gear icon, left) > **Time zone**: pick **(GMT+07:00) Jakarta**.
The 2-day order cut-off is calculated in Jakarta time, and order timestamps use it.

*(Optional shortcut: tick "Show appsscript.json manifest file in editor",
open `appsscript.json` and paste in the contents of the file from this folder
instead. That sets the time zone and the public-access setting in one go.)*

### 4. Add the files

For each `.gs` file: click **+** next to Files > **Script**, name it (no
extension), paste the contents. For `Code.gs`, replace what is already there.

For each `.html` file: click **+** > **HTML**, name it (`style`, `links`,
`pricelist`, `order`, `admin`, `admin-tabs`), select everything in the new file, paste the contents.

You should end up with 11 files: `Code`, `Setup`, `Admin`, `AdminData`, `HeaderImage`, `style`,
`links`, `pricelist`, `order`, `admin`, `admin-tabs`. Press **Ctrl/Cmd + S** to save.

### 5. Run the setup once

1. In the editor toolbar, choose the function **`setupSheets`** from the dropdown, click **Run**.
2. Google asks for permission ("Authorization required"). Click **Review permissions**,
   pick your Google account, **Advanced > Go to Crumbs Bakehouse (unsafe)**, **Allow**.
   (It says "unsafe" only because you wrote the script yourself and Google has not reviewed it.)
3. Open the sheet tab again. You now have five sheets, already filled in:
   `menu_items`, `delivery_zones`, `open_batch_dates`, `settings`, `orders`.
4. Open **View > Logs** (or the Execution log) and check the report. It should say
   6 menu items, 5 delivery options, a number of orderable dates, and show your WhatsApp
   number and QRIS link.

Running `setupSheets` again later is safe: it never overwrites data you already have.

### 6. Check the settings sheet

- `whatsapp_number`: digits only, international format (already set to your number).
- `qris_image_url`: currently points at the QRIS image that is already hosted for the
  old site. See "Move the images off Supabase" below to host it yourself.
- `header_image_url`: leave blank to use the built-in header photo.

### 7. Deploy it as a web app

1. Top right: **Deploy > New deployment**.
2. Click the gear next to "Select type" > **Web app**.
3. **Execute as: Me.**  **Who has access: Anyone.**
   (Customers must not need a Google login. If "Anyone" is missing, your Google
   Workspace admin has blocked it, use a normal @gmail.com account instead.)
4. Click **Deploy**, and copy the **Web app URL** (ends in `/exec`).

That URL is your link hub. The other pages are the same URL plus a suffix:

- `.../exec` the link hub
- `.../exec?page=pricelist` menu & pricelist
- `.../exec?page=order` the order form

### 8. Test it before sharing (5 minutes)

1. Open the `.../exec?page=order` URL, add an item, fill in the form, place an order.
2. Check the `orders` sheet: a new row should appear (row 2) with the right total.
3. Press **Copy** on the amount, and **Send via WhatsApp** (it should open WhatsApp with the message).
4. Check the QRIS image shows.
5. Delete the test row from the `orders` sheet.

### 9. Updating the code later

After you change any code, you must publish a new version or the live URL keeps
serving the old one: **Deploy > Manage deployments > pencil icon > Version: New
version > Deploy.** The URL stays the same.

## Managing the menu, dates and delivery options

Everything is edited in the sheet. Changes show on the site within about a
minute (pages are cached for 60 seconds). To see a change instantly, run the
`clearCache` function from the editor.

- **Change a price or text:** edit the cell in `menu_items`.
- **Discount:** type a percentage (e.g. `15`) in `discount_percent`. The pricelist and order form show the old price struck through, and customers are charged the discounted price.
- **Hide an item:** untick `active`.
- **Add an item:** add a row. `name`, `price` and `active` (type `TRUE`) are required. `id` can stay blank. Row order is the order on the order form, `sort_order` is the order on the pricelist.
- **Open or close order dates:** add or delete rows in `open_batch_dates` (format `2026-12-19`). Setup opened every Saturday and Sunday for the next 8 weeks, add more whenever you like. A date is only orderable until 2 days before it (Jakarta time).
- **Delivery options:** edit `delivery_zones`. The rules read the **name**, so keep these words in the right options: `Sameday` (shows the 6 to 8 hrs note), `confirm` (fee is confirmed on WhatsApp), `Self Pick Up` / `Self Order` (ask for a pick-up time), `whole cake` (Instant Car is the delivery option for whole cakes). An item whose name contains `whole` is treated as a whole cake.

## The admin page

Open `.../exec?page=admin`. Don't link to it anywhere public.

**Set the password first (one time):** in the editor, **Project Settings** (gear) >
**Script properties** > **Add script property**, name `ADMIN_PASSWORD`, value = a long
password you choose > **Save**. The password is never in the code. After 5 wrong
attempts the login is locked for 5 minutes. A login lasts up to 6 hours (or until you
press Log out).

The tabs:

- **Orders:** pre-order dates calendar (click a date to open or close it), + Add order
  (for phone/WhatsApp orders), the orders table below, and a notepad.
- **Baking Guide:** item totals and ingredients needed for the selected date(s), per
  product family, with the baking notes and a "recipe portion" calculator.
- **Inventory:** stock, needed for batch and to buy, for ingredients and packaging, plus a notepad.
- **COGS:** cost per menu item and margin (price editable), and the ingredient and
  packaging recipe editors (edit names, brand, remark, cost, unit; add new items).
- **Menu & Pricelist:** name, price, discount, size, description, allergens, photo link.
  Changes show on the public pages right away.
- **Finance:** close a batch (records revenue from paid orders, costs and profit, and
  deducts the stock used), and the batch history with totals.

The admin data lives in the sheets `ingredients`, `recipes`, `packaging_items`,
`packaging_recipes`, `batch_history` and `admin_notes`. If you set up before these
existed, run `setupSheets` once more: it adds the missing sheets and leaves the rest alone.

On the Orders tab:

- Pick a delivery date (or All dates) and see the item totals, revenue and unpaid count.
- Tick **paid**, set **status**, move an order to another date.
- Edit icon: change item quantities, remove or add items, recipient details and notes.
  Totals are recalculated, and items already on the order keep the price they were ordered at.
- Invoice icon: copies the invoice text. Bin icon: deletes the order.
- **Print delivery labels**: 10 labels per A4 page for the selected date.
- **Export to Excel (CSV)**: downloads the selected orders.

Orders you typed into the sheet by hand show up too, but their items can only be edited in the sheet.
After changing code, redeploy a new version (step 9).

## Managing orders in the sheet

Every order is a new row in the `orders` sheet.

- Tick **paid** when the payment arrives, and set **status** to `Done` when delivered.
- To move an order to another date, edit `batch_date` (type it like `2026-12-26`).
- To fix an address or recipient, edit the cell directly.
- `items` is the readable order, `items_json` is the same thing for the computer, leave it alone.
- Never insert a column or rename a header, the script finds columns by position and name.

## Move the images off Supabase (recommended)

The menu photos and the QRIS image are still loaded from your Supabase
project. Free Supabase projects pause when unused, and a paused project means
broken images. To host them on Google Drive instead:

1. Upload the image to Google Drive. Right-click > **Share** > General access: **Anyone with the link**.
2. Copy the link. It looks like `https://drive.google.com/file/d/FILE_ID/view`.
3. Paste this into the sheet cell (`image_url` in `menu_items`, or `qris_image_url` in `settings`):
   `https://lh3.googleusercontent.com/d/FILE_ID`
   If the image does not appear, use `https://drive.google.com/uc?export=view&id=FILE_ID` instead.

Use the compressed photos in the `photos/` folder next to this file, not the
originals. The originals are 1 to 2 MB each (1080 px wide, about 9 MB in total) but are
shown at about 130 px, which makes the pricelist slow on a phone. The compressed
copies are 600 px wide and 60 to 146 KB each (about 570 KB in total), still sharp on a
retina phone. The file names match the item: `tres_leches_whole.jpg`,
`tres_leches_slice.jpg`, `carrot_cake_whole.jpg`, `carrot_cake_cup.jpg`,
`banana_bread_loaf.jpg`, `banana_bread_slice.jpg`.

Do not compress the QRIS image: it must stay sharp enough to scan, and it only loads
after an order is placed.

## Things to know

- **No custom domain.** The address is a long `script.google.com/macros/s/.../exec` link. Put it behind a QR code, a link in your bio, or a short-link service.
- **Speed.** The first load after a quiet period can take 1 to 3 seconds while Google wakes the script. After that it is quick, and menu data is cached for 60 seconds.
- **Limits.** Each script run is capped at 6 minutes and 30 can run at once (an order takes well under a second). The script makes no calls to outside services, so the daily outbound-call quota does not apply. Google's quota table lists no per-day cap on page views, but Apps Script is built for small tools, not heavy traffic.
- **Downloads in the sandbox.** Google shows the page inside a frame. If the "Download QR code" button does nothing on someone's phone, the page tells them to press and hold the QR code to save it.
- **Customer text is treated as plain text** in the sheet (a name that starts with `=` cannot become a formula).
- **Who owns it.** Orders are written as the Google account that deployed the script. If you ever remove that account, the app stops.

## The public website (GitHub Pages)

Instagram's in-app browser shows Apps Script pages as a blank page. So the
customer pages are also published as a plain website from the `docs/` folder
of this repo, on GitHub Pages. That site loads the menu from, and sends orders
to, the Apps Script web app (`?api=site` and `doPost` in `Code.gs`). The admin
page stays on Apps Script.

- Pages: `index.html` (link hub), `menu.html`, `order.html`.
- `docs/` is generated: after changing `links.html`, `pricelist.html`, `order.html`
  or `style.html`, run `node apps-script/build-site.mjs` from the repo root, then commit and push.
- The Apps Script URL is set at the top of `build-site.mjs`. Keep redeploying as a new
  version of the same deployment so it never changes.
- Turn it on once: GitHub repo > **Settings > Pages** > Source: **Deploy from a branch**,
  Branch: `main`, folder: `/docs` > **Save**. The site appears at
  `https://shahnazadiibah.github.io/crumbsbakehouse_page/` after a minute or two.
