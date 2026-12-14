# InvoiceGen – Feature and Functionality List

A GST invoice, quotation, payments, purchases and expenses web app that runs entirely in the browser. It has **no server and no external database or API**: data is kept in CSV files (plus a pictures folder and a settings file) in a folder on your computer, read and written through the browser's File System Access API. A few settings are also cached in the browser's local storage.

Companion files: `TEST-REPORT.md` (test results and the list of known bugs).

---

## 1. Technology and storage

| Item | Detail |
|---|---|
| App type | Single-page web app: `app.html`, `app.js`, `i18n.js`, `folder-data.js`, `backup-crypto.js`, `auto-backup.js`, `eway.js`, `gstr3b.js`, `style.css`, plus `payments.js`, `statement.js`, `creditnotes.js`, `purchases.js` and `expenses.js` (loaded by `app.html`); `index.html` is the guide page |
| Libraries | **All stored locally** in `lib/`: Bootstrap 5.3.3, qrcode-generator 1.4.4, html2pdf.js 0.10.1, JSZip 3.10.1 (versions and licences in `lib/THIRD-PARTY.md`). **Fonts** (Inter, Noto Sans Devanagari) are stored in `fonts/`. Keep `lib/` and `fonts/` next to `index.html`. |
| Database | CSV files in the data folder: `customers.csv`, `items.csv`, `seller.csv`, `bank.csv`, `terms.csv`, `invoices.csv` (invoices, quotations, drafts, credit notes and cancelled invoices), `payments.csv` (payments received), `suppliers.csv`, `purchases.csv` (purchase bills, their payments and debit notes), `supplies.csv` (challans) and `expenses.csv`. A folder from an older version gets the missing files, empty, when it is connected |
| Also in the database folder | `images/` (logo and signature picture files, each stored once), `app-settings.json` (template, numbering, language and backup-reminder settings), and, after the first clean-up of an older database, `invoices.before-image-cleanup.csv` and `seller.before-image-cleanup.csv` (safety copies that can be deleted later) |
| File access | File System Access API (Chrome / Edge). The chosen folder is remembered in the browser (IndexedDB) and re-connected on the next visit when permission allows |
| Browser storage (localStorage) | Current invoice in progress, template settings, numbering settings, language, backup reminder settings (a cache of what is also kept in `app-settings.json`) |
| Offline | Works fully offline (tested with the network blocked). Only the customer WhatsApp button (`wa.me` link) needs internet. |
| Browser | Latest Chrome or Edge recommended (needed for folder access) |

---

## 2. Navigation, layout and look

- **Left menu** (dark sidebar) with sections: Workspace, Customer & Item Management, Buying & Spending, Settings. **Reports & GST** is a menu that opens to Reports and GST Return. **Purchases & Expenses** (under Buying & Spending) is a menu that opens to Purchase Bills, Suppliers and Expenses; it opens by itself when one of its pages is shown.
- Pages: **Generate Invoice**, **View All Invoices**, **Reports**, **Customer Details**, **Item Details**, **Purchase Bills**, **Suppliers**, **Expenses**, **Business & Invoice Setup** (one menu item, one page with four tabs: Seller Info, Invoice Details, Bank & UPI, Terms & Conditions; the signature is part of Seller Info), **Invoice Templates**, **Backup & Restore**, **Trash**.
- **Drawers**: adding and editing open a drawer from the right. A drawer opened from another drawer sits on top of it (narrower, so the first one shows behind it); **Esc** closes only the top one.
- **Database button** at the bottom of the sidebar: green "Connected" or red "Not connected", with an upward dropdown to *Connect Database* and *Disconnect Database*.
- **Language box** in the top right of the header, on every page (English / हिन्दी).
- **Invoice toolbar** (Generate Invoice): Price Mode, Copies to Print, a divider, then the **Quotation** switch, plus New Invoice, Preview and Invoice Actions. From 768px to 991px wide, Price Mode, Copies and Paper share one row with their labels on top, and the buttons sit below.
- **Responsive**: the sidebar becomes a slide-in menu below 992px.
  - **Phone (up to 767px)**: item cards and a total bar; Discount and Round off total on one line; **Watermark** and **Bank, signature & terms** are full-width bars that open a section below them.
  - **768px to 1200px**: the invoice sheet fits the screen, with each item on two labelled lines; Part paid details on one line (the figures take a second line when customer credit is used and space is short). View All Invoices stacks the row actions so the table fits; Reports show their tabs in two rows of four and their cards two by two.
- **One look for every dropdown**: every dropdown box, the Invoice Actions menu, the customer and item search lists and the discount suggestions use the same white list with rounded corners, a soft shadow, a blue highlight for the selected row and a light-blue hover. Keyboard use works (Space / Enter / F4 to open, arrows, Enter, Esc). Phones and tablets keep their own native picker. The Qty picker in the invoice table and the dark Database menu keep their own look.
- **Notifications (toasts)**: messages such as "3 items set to 40% GST and saved to items.csv." appear as a toast at the top right: **green** for success, **red** for errors, **dark** for information. Each closes by itself after 5 seconds, can be closed with ×, and pauses while the mouse is over it.
- Consistent theme: one success green (`#15803d`) and one danger red (`#dc2626`) across the app; dark table headers matching the sidebar; clickable table headers with sort arrows.

---

## 3. Database (CSV) connection

- **Welcome window** (first visit): offers to set up a business, try the sample data or choose an existing data folder. It can be closed with ✕ or Esc; the Welcome bar on Generate Invoice opens it again.
- **Database lock window**: whenever the database is not connected, a window with the title "Connect your database to continue" covers the app. It has no close button and cannot be dismissed with Esc or by clicking outside. It explains why and has one **Connect Database** button. It closes by itself as soon as the database is connected, and comes back if the database is disconnected. (If the browser cannot open folders, it says to use Chrome or Edge.)
- **Connect Database**: choose the `csv` folder; the app connects all six files together and validates each one. The button first tries the folder used last time (asking for permission) and only then opens the folder picker. A wrong folder keeps the lock open with a clear message.
- **Auto-reconnect** on the next visit when the browser still holds permission; the lock appears only if that fails.
- **Disconnect Database** with a confirmation dialog (files are not modified).
- Every create, edit and delete on customers, items, profiles and invoices is written straight back to the matching CSV file.
- **When the folder is connected** the app also: reads the pictures folder, moves pictures out of older invoice and seller files (one time, with safety copies), and syncs `app-settings.json`.

---

## 4. Generate Invoice (main page)

### 4.1 Invoice sheet (editable on screen, identical when printed)
- Live editable invoice with: seller block with logo, invoice details, customer (bill-to), shipping address, items table, totals, amount in words, bank details with UPI QR, signature, terms and footer.
- **Price Mode**: *GST added on top of rate* or *GST includes in rate*.
- **Copies to Print**: 1, 2 or 3 copies, labelled *Original for Recipient*, *Duplicate for Transporter*, *Triplicate for Supplier*.
- **Round off total** option with the round-off amount shown.
- **Place of Supply** and seller state decide the tax split automatically: **CGST + SGST** (same state) or **IGST** (other state).
- Tax grouped by rate (for example GST 5% and GST 18% lines) plus Taxable Amount and Total.
- **Amount in words** in Indian numbering (crore, lakh, thousand) and rupees / paise ("One Rupee" for 1).
- **Dates** use the computer's own date (Indian time), not UTC.

### 4.2 Customer section
- Searchable customer picker fed from Customer Details (inactive customers are hidden).
- **Edit** a customer for this invoice only (the customer CSV is not changed), **Clear**, **Add Customer** for a one-off customer.
- Shipping address: *same as billing* switch, or separate shipping address, phone and email.
- The customer's GSTIN is always shown when the customer has one (customer block, ship-to line, receipt layout, PDF, share picture, preview). Rule 46(d) and 49(d) make it compulsory, so the old **Show GSTIN** tick box was removed on 10 December 2026.

### 4.3 Items table
- Searchable item picker fed from Item Details. A new row starts with **quantity 1**; picking an item sets quantity 1 if it was empty and keeps a quantity you already typed. A row with only the default quantity (no name, HSN, rate or discount) is not counted in the totals.
- **Custom Item +** is the first row of the item list and stays pinned at the top while the list scrolls. Clicking it keeps you on the invoice and opens that row: a plain **item name** box, **HSN/SAC**, **Rate**, **Value** (type the taxable value and the rate is worked out), **Qty and unit**, and **GST %**. Tax and total follow what you enter. A small ▾ arrow on the name box turns the row back into a list row. Several custom rows can exist together; they are saved with the invoice and print normally. Nothing is added to Item Details.
- **Locked fields**: for an item picked from the list, **HSN/SAC, Rate, Value and GST %** all come from Item Details and are locked (grey, "Auto" placeholder); only custom rows unlock them. An older row whose name is not in Item Details also counts as custom, so old drafts remain editable. To use a different rate, choose Custom Item or change the rate in Item Details.
- **Quantity and unit picker**: quantities 1 to 100, a custom quantity, and units (Nos, Kg, Gm, Litre, Metre, Sq. metre, Box, Packet, Set, Pair, Dozen).
- **GST % per line**: 0, 5, 18 and 40 (the 2025 reform slabs). Old 12% and 28% are still accepted on older items and invoices.
- A per-item discount cannot exceed the line amount (a yellow note appears if it was limited); negative rates or quantities are treated as 0.
- Per line: taxable value, tax amount with the CGST/SGST or IGST label, and line total.
- **Add Row** adds a row, opens its item list at once and puts the cursor in the search box, so you can type or pick straight away. **Delete row** asks for confirmation. Long item names wrap onto continuation lines in print.

### 4.4 Invoice discount
- A **Discount** control in the row under the items table, beside "Round off total" (separated by a divider): a number box, a **% | ₹** switch, the result shown next to it (for example `= −₹300.00`), a ✕ clear button, and a dropdown of suggestions when you click the box (**5%, 10%, 15%, 20%** in % mode; **₹50, ₹100, ₹250, ₹500, ₹1,000** in ₹ mode). The box stays editable; totals update while you type.
- When ₹ is chosen, a second switch appears: **Before GST** (default) or **On final amount**.
  - *Before GST*: the rupees come off the taxable amount; GST is worked out on what is left. Example: ₹600 + 18% GST = ₹708 with ₹100 off gives taxable ₹500, GST ₹90, total **₹590**.
  - *On final amount*: the customer pays exactly that much less on the bill. The app works out the smaller pre-GST discount. Example: the same ₹100 gives discount before GST ₹84.75, taxable ₹515.25, GST ₹92.75, total **₹608.00**.
  - A percentage gives the same result either way.
- The discount is shared across the GST slabs in proportion to their taxable value, so every slab's CGST/SGST or IGST is correct. It works with tax-included pricing, round-off and a per-item discount.
- **On the invoice and print**: rows *Amount before discount*, *Discount (10%)* or *Discount (before GST)*, then *Taxable Amount*, the GST lines and *Total*. The amount in words follows the discounted total.
- A discount larger than the amount is limited (with a note). New Invoice clears it. Saved invoices, drafts and quotations keep their discount, and Convert to Invoice carries it over. "GST collected" and sales figures take the discount into account.

### 4.5 Invoice Actions menu
- **Save & Print**: saves the invoice, then opens the print dialog; a fresh invoice with the next number follows.
- **Save as Draft**: saves a draft with no number (see 4.6).
- Also on the toolbar: **New Invoice** (starts the next invoice), **Preview**, and **Reset Invoice** (back to demo data, with confirmation).
- Sharing is done from View All Invoices (section 8).

### 4.6 Saving rules and drafts
- A database must be connected to save.
- Saving an invoice number that already exists asks for confirmation before overriding a saved invoice.
- **A draft has no invoice number**, so it never uses one up. In View All Invoices it shows a **Draft** badge; opened on the sheet, the number box reads "Draft".
- When a draft is saved and printed from its window, it gets the **next free number and today's date** and moves to the **end** of the saved list.
- The same applies to **quotation drafts** (no QTN number until finalised).
- Saving the same draft again updates it instead of adding a copy. Drafts saved by older versions keep working and are numbered fresh when finalised.
- A storage-full warning (red bar) appears if the browser cannot keep the invoice in progress.

---

## 5. Quotations

- **Quotation switch** on the Generate Invoice page turns the sheet into a quotation.
- Title becomes **QUOTATION**; the details box shows *Quotation No*, *Quotation Date*, *Place of Supply* and **Valid Until** (default 15 days after the date, follows the date when it changes).
- Shipping address and payment QR are hidden; bank details, signature and terms stay.
- Footer reads "This is a quotation, not a tax invoice."; one copy only.
- Own number series **QTN/26-27/001**, restarting each April.
- Stored in `invoices.csv` with the status `quotation` and listed in a **Quotations** tab (drafts of quotations also appear there with a Draft badge). Quotations are **not counted as sales** anywhere (KPIs, customer history, item sales).
- **Edit Quotation**: reopens it on the Generate Invoice page; saving replaces the saved quotation.
- **Convert to Invoice**: copies customer, items and discount into a new tax invoice with the next invoice number and today's date; when that invoice is saved the quotation shows an **Invoiced** badge.

---

## 6. Invoice numbering by financial year

- Format **INV/YY-YY/NNN**, for example `INV/26-27/001`. The format is fixed: there is no prefix or auto-number setting and the invoice number box is read-only, so a user cannot make a number that GST rejects (longer than 16 characters, wrong characters, repeated or skipped).
- Financial year runs April to March; the count **restarts at 001 every April**.
- Starts at 3 digits (001). The prefix `INV/26-27/` is 10 characters and GST allows 16, so the count can reach 999,999 in a financial year.
- Next number = highest used in that financial year across saved invoices and a counter (kept in the browser and in `app-settings.json`), so a number is not reused after a deletion. **Drafts do not use numbers.**
- If the invoice date moves into another financial year, an auto-generated number moves with it.
- The *Invoice Details* page only shows the next number and explains the format (plus the "Reset invoice number (testing)" button while the test tools are on).
- A **testing reset button** "Reset invoice number (testing)" (hide it for production with `SHOW_TEST_TOOLS = false` in `app.js`).
- Also for testing, hidden by the same switch: **Clear browser data (testing)** in the **Database** menu. It removes this app's browser storage and the remembered data folder, then reloads as on a first visit. The data folder and its files are not changed.

---

## 7. Invoice Templates (5 layouts)

Each template changes only the **top** (company, invoice details, customer) and **bottom** (bank, QR, signature, terms); the items and totals table is the same in all.

| Template | Look |
|---|---|
| **Classic** (default) | Boxed header, logo beside company details, black by default |
| **Modern** | Coloured banner, invoice details as chips, card-style bank and signature |
| **Elegant** | Centred letterhead, framed details, bank / QR / signature in one row with terms below |
| **Minimal** | Airy, no boxes: thick accent bar on top, company on the left, a soft details card on the right, customer panels with a fading accent bar, three plain columns (bank, QR, signature) with terms underneath |
| **Corporate** | Two-tone header (company panel + details panel), joined bank / QR / signature strip |

- Templates page shows one card per template with a live preview; click a card to open a **side drawer** with the preview and options. Each card has a title, a short description and a full-width button (**Use this template**, or **Active template** on the current one); Classic carries a **Default** badge.
- **Options per template** (saved separately for each): accent colour (presets plus custom), text size (small / normal / large), logo position (left / right), **Compact layout**, and show or hide **company logo, bank details, UPI QR, signature, terms**.
- Accent colour themes lines, headings and light backgrounds in every template.
- **Compact** applies only to the printed invoice, the PDF and the previews, not to the entry screen.
- **Previews always use sample data**, never your real data, customers or catalogue.
- A saved invoice keeps the template and style it was made with.

---

## 8. View All Invoices

- Tabs: **Saved Invoices**, **Draft Invoices**, **Quotations**, **Credit Notes**, each with a count. Every table shows the newest first until you sort it.
- **Period filter**: All time, This month, Last month, This quarter, This financial year, Custom range.
- **KPI cards**: Total Invoiced, This Month's Sales (with change versus last month), Average Invoice Value, Top Customer.
- Search by invoice number or customer name; sortable columns; pagination with a rows-per-page choice.
- **Row buttons**, in this order: **View | Cancel (or Restore) | Share**. A numbered document is never deleted, so the number series has no gap (GST Rule 46). Cancelling asks for a **reason** and a note; restoring brings the document back; both are written into its history (date and reason), shown when you view it. A cancelled invoice or note looks cancelled (red row, CANCELLED tag) and shows **Restore** instead of Cancel. Quotations and drafts, which have no number yet, have **Delete** (to Trash). While the test tools are on (`SHOW_TEST_TOOLS` in `app.js`), a small testing-only 🗑 button also appears on numbered documents; it goes away when the switch is set to false for production.
- **Share** opens a window with the invoice as a **picture** (the whole invoice, even a long one) and a **Copy as image** button. After copying, paste it into the WhatsApp chat (or any app) with Ctrl+V. If the browser refuses to copy, the window says how to copy it by hand. The window shows a quotation the same way.
- **View** opens a side drawer with the full preview. Saved invoices can be printed there (**Print Invoice**); quotations get **Edit Quotation**, **Convert to Invoice** and **Print Quotation**; drafts get **Edit**, **Save Draft** and **Save & Print** (which numbers and finalises them).
- **Delete** (quotations and drafts only) removes a record with confirmation and moves it to Trash.
- **Payment column** on saved invoices: **Paid**, **Part paid** (with "₹X of ₹Y") or **Not paid**, a **Due in N days** or **Overdue · N days** tag, and **+ Record payment** while money is due. A filter shows only paid, part paid, not paid or overdue invoices, and a **Money Owed** card shows the total due (click it to filter). See section 12.

---

## 9. Printing, PDF and sharing

- **Print** uses the browser print dialog with a dedicated print layout (borders, colours and logo preserved, on-screen controls hidden).
- Used for **Save & Print**, **Print Invoice** in the invoice window and **Print Quotation**.
- **Share as picture**: the PNG of an invoice is drawn in the browser (html2pdf.js / html2canvas). Pictures from the app's own folder (the demo logo and signature) are skipped when the app is opened from a file, because the browser locks the picture; your uploaded logo and signature are included.
- **WhatsApp**: customer-level WhatsApp buttons (Customer Details) open a chat with a message; phone numbers get +91 for 10-digit numbers. There is no automatic attachment: the app uses no WhatsApp API.

---

## 10. Customer Details

- Customer directory stored in `customers.csv` (name, address, phone, email, GSTIN, active).
- **Add**, **edit**, **delete**, and **import from another CSV** (duplicates are skipped); **download a CSV template**. A **Show CSV import / Hide CSV import** button sits in the top right of the "Add a customer" card and opens the import section inside that card.
- **KPI cards**: Total Customers, Active Customers, Top Customer, New This Month, Inactive Customers, Missing Details.
- **Filters**: All, Active, Inactive, Billed in last 90 days, Not billed in 90+ days, New this month, Missing phone / GSTIN; search; sorting; pagination.
- **Bulk actions** on selected customers: Share on WhatsApp (one chat at a time with a template message using `{name}` and `{business}`), Export selected to CSV, Mark active / inactive, Delete.
- **Customer detail drawer** (click a name): contact details, billing summary (total billed, GST collected, invoice count, first and last invoice), invoice history (drafts show a Draft badge), top items bought, quick **WhatsApp** and **Call** buttons, **Edit**, and **New invoice for this customer**.
- GSTIN format validation.
- **Money Owed** column: what each customer still has to pay, with how many invoices are overdue, and a **Statement** link (section 12).
- The CSV template has the same columns as the table and one example row.

---

## 11. Item Details

- Item catalogue stored in `items.csv` (name, HSN/SAC, rate, unit, GST, purchase price / cost, active, price history).
- **Add**, **edit**, **delete**, **import from another CSV**, **download a CSV template** (the **Show CSV import** button sits in the "Add an item" card).
- **Validation**: HSN/SAC must be numbers only with 4, 6 or 8 digits; **6 or 8 digits when you say last year's turnover was above ₹5 crore** (section 22). The hint under the HSN box says which applies. Rate and GST rate checks.
- **Duplicate warning** when a new item name looks the same as, or similar to, an existing item.
- **Price history** recorded automatically when a rate changes.
- **Purchase price and margin** per item.
- **Active / Inactive** switch (inactive items are hidden from the invoice picker).
- **KPI cards**: Total Items, Best Seller, Top Revenue Item, Not Sold (90 days), Missing Details.
- **Filters**: All, Active, Inactive, Sold, Not sold (90 days), Missing / invalid HSN or rate, Possible duplicates, Old GST rate (12% / 28%); search; sorting; pagination.
- **Bulk actions**: Set GST %, Mark active / inactive, Delete.
- **Item detail drawer**: rate, GST, cost and margin, sales statistics, recent invoices, price history.
- New items appear at the top of the table.
- Prices use the same three names everywhere (table, drawers, CSV): **Purchase price**, **Retail price**, **Wholesale price**.
- The CSV template has the same columns as the table and one example row. On import, a unit or GST rate the app does not know is reported (with the row) instead of being changed silently; common spellings such as "pcs" or "18 %" are understood.
- Stock also moves with purchases: a purchase bill or challan adds stock, a debit note (goods returned to a supplier) takes it off, and a credit note for returned goods puts it back.

---

## 12. Payments, due dates and customer statements

- **Record payment** drawer (from the payment badge or **+ Record payment** in View All Invoices): amount, date, mode (**Cash, UPI, Bank transfer, Cheque, Card, Other**), reference number and note. Several part payments per invoice; each can be deleted. The last mode used is offered next time. Payments are kept in `payments.csv`.
- An invoice saved as Paid by an older version counts as paid on its date.
- **Due date** per invoice: **Due in N days** shortly before it, **Overdue · N days** after it.
- **Customer statement** (from **Statement** in Customer Details or in the Receivables report): every invoice, payment, credit note and refund for one customer with a running balance, for a chosen period (this month, last month, this quarter, this or last financial year, all time, custom). Opening balance, invoiced, received, credit notes and balance due at the top. **Download PDF** and **Share PDF** (on a phone the PDF is shared directly; on a computer it is downloaded and WhatsApp opens with a message to the customer's number).
- **Receivables** report: total owed, overdue, due in 7 days, an ageing chart (not yet due, 1–30, 31–60, 61–90, over 90 days late) and who owes the most.

---

## 13. Credit notes and cancelled invoices

- A **credit note** (`CN/26-27/001`, its own series) is issued against a saved invoice: **goods returned**, **rate difference / discount after sale**, or **other adjustment**, with a reason. It lists the invoice's items with what can still be credited.
- **Goods returned** go back into stock.
- If the invoice was already paid, the money is either **refunded** (date, mode, reference) or **kept as the customer's credit**. The credit is offered on the customer's next invoice (**Use it on this invoice**, ticked by default) and can also be used as the payment mode **Customer credit**.
- Credit notes are taken off sales, GST and profit in every report, appear in the customer statement and have a PDF like an invoice.
- A **debit note** (`DN/26-27/001`) is the opposite: it is issued against a saved invoice to **add** to it (a rate that was too low, an extra item or quantity that was not billed, or another correction). It is money only (no stock moves), can be made for any amount, and raises the invoice's balance due. It is numbered in the same DN series as debit notes to suppliers, is added to sales and GST in the reports, is in the customer statement, goes to GSTR-1 (Table 9B, note type D) and has its own **Debit Notes** tab and **Debit note** button in View. An invoice that has debit notes cannot be cancelled.
- **Cancel a credit or debit note**: a note made by mistake is cancelled, not deleted. It keeps its number, shows **CANCELLED**, and counts nowhere (reports, GSTR-1 where it is listed as a cancelled document, customer statement; goods it put back in stock are taken out again). It can be restored. A credit note with a refund paid, or whose customer credit was already used on another invoice, cannot be cancelled.
- **Checks when a GST tax invoice is saved (Rule 46)**: the invoice number must be at most 16 characters and use only letters, numbers, / and -; and the customer's name and billing address are required when the invoice total is ₹50,000 or more to a customer without a GSTIN, or whenever the customer has a GSTIN. A failing invoice is not saved (and takes no number); the message says what to fix. Bills without GST, quotations and drafts are not checked.
- **Filed months**: on the GST Return page tick **I have filed this month** (or quarter). Documents dated in that period are then locked: an invoice cannot be cancelled, restored, changed or saved with such a date, and a credit or debit note cannot be dated in it, cancelled or restored. The message points to a credit or debit note in an open month. Untick it to open the month again. The choice is kept in the data folder with the GST Return settings.
- **Cancel invoice**: an invoice that should not have been issued is kept with a **Cancelled** stamp (never deleted, so the number series has no gap); its stock comes back and it is left out of sales. **Restore invoice** brings it back.
- Saving over a saved invoice asks first and offers **Make a credit note instead**. An invoice that has credit notes cannot be changed or cancelled (make another credit note instead), and the number of a cancelled invoice or a credit note cannot be reused.

---

## 14. Purchases, suppliers, challans and returns

**Suppliers** (`suppliers.csv`): name, GSTIN (checked), phone, email, address, state. Add, edit, delete (blocked while the supplier has bills or challans), CSV import with a template. Summary cards: suppliers, total purchases, you owe, top supplier.

**Purchase Bills page**, with cards for total purchases, this month, **GST paid (ITC)** and **You Owe** (click to filter), and three tabs:
- **Bills**: bill no., supplier, date and due date, GST, total, payment status, balance. Search (also by item), supplier and status filters.
  - **+ Bill (billed now)**: goods that came with the supplier's bill. Lines with item, HSN, quantity, rate before GST and GST; CGST+SGST or IGST from the supplier's state. Saving adds the quantities to stock (only for items in Item Details) and can update the purchase price. Paid / Part paid / Not paid when it is entered.
  - A line whose item is not in Item Details offers **+ Add as a new item** (the item drawer opens with the line filled in); **Edit item** on a linked line.
  - **+ Pay** records payments to the supplier; **Return** records goods sent back (debit note).
  - Editing a bill moves stock by the difference; a change that would take stock below zero is refused.
- **Not billed (challans)**: deliveries waiting for a final bill (a Not billed / Billed / All filter shows the others).
- **Items bought**: each item per supplier with times bought, total quantity, last rate and date.

**Challans** (`supplies.csv`), for a supplier who delivers several times and bills at month end:
- **+ Challan (bill later)**: challan no., date, items with rates. Stock goes up at once. An advance can be paid when it comes or later (**+ Pay in advance**).
- **Supplier drawer** (click a supplier's name anywhere on the page): cards (not billed yet, paid in advance, you owe, last supply), final bills, and one section per challan with its items (the newest unbilled one open, billed ones closed). Unbilled challans are ticked.
- **Make final bill**: one bill from the ticked challans; the same item at the same rate is added up. Quantities are locked (they come from the challans), rates and GST can be checked against the supplier's bill, and extra lines (transport) can be added; an extra line is marked "not on any challan, so stock is not added". The final bill does not add stock again. Advances on the challans count as paid. Deleting the final bill makes its challans unbilled again.
- The challan no. and bill no. are filled in with the next number of that supplier's series (BE/C-152 → BE/C-153, BE/3290 → BE/3291; CH-001 / BILL-001 for the first) and can be typed over. The same number twice for one supplier is refused.
- **Send to the supplier (PDF)**: a **challan summary** of the ticked challans (each with its items, then all items together, total, advance, still to pay) and a **statement of account** (bills, challans not billed yet, payments, debit notes and the balance you owe, for a chosen period). Download or share like the customer statement.

**Debit notes** (goods returned to a supplier, `DN/26-27/001`), kept with the bill:
- The bill's lines with how many can still go back; date and reason (damaged, wrong item, more than ordered, quality, expired, other).
- Saving takes the quantities off stock, lowers what you owe on the bill and lowers the GST credit.
- If more was paid than the goods kept: **they gave the money back** (date, mode, reference), **take it off another unpaid bill** of the same supplier, or **not yet** (the bill shows "Supplier owes you" with **Record refund**: amount, date, mode and reference, in full or in parts; a refund recorded there can be deleted).
- Each debit note has a PDF for the supplier. Deleting one puts the stock back and removes its refund or moved amount; a refund recorded on it later has to be deleted first. A payment cannot be deleted if more money would then have come back than was paid. A bill with debit notes cannot be deleted, or edited below the quantity returned.

---

## 15. Expenses

- Running costs that are not stock for sale, in `expenses.csv`: date, category (Rent, Electricity, Salaries & wages, Transport & delivery, Phone & internet, Repairs & maintenance and more, or your own), amount paid, paid to, mode and reference, note.
- **GST bill**: tick it and choose the rate; the app works out the GST inside the amount (CGST+SGST or IGST from the supplier's GSTIN). With the supplier's GSTIN the GST counts as credit (ITC); without it, it is part of the cost.
- Cards: this month (compared with last month), this financial year, GST credit, biggest category this month. **Spending by category** cards on one line (All first, then each category with its amount and share, biggest first; click to filter). With more than seven categories the smallest are behind a **+ N more** card. On narrower screens the cards wrap. Period filter, search, sorting, a total row.

---

## 16. Reports

- **Period** for every report except Receivables: all time, this month, last month, this quarter, this financial year, custom.
- **Sales**: by customer, item or month, a monthly or yearly revenue chart, top 5 customers and items.
- **Profit & loss**: sales before GST − cost of the goods sold (quantity sold × purchase price) − expenses by category = net profit, with a "where the money went" chart. Stock is a cost when it is sold, not when it is bought; the note shows what was bought in the period and warns about items without a purchase price.
- **GST to pay**: GST collected on sales (after credit notes) − GST credit on purchase bills (less debit notes) and on expenses, by month, and for the whole period by CGST, SGST and IGST. A minus figure is credit carried forward. Bills from suppliers without a GSTIN are shown as GST you cannot claim.
- **GST by rate**, **Profit by item**, **Day book**, **Party-wise** (click a customer for their invoices) and **Receivables** (section 12).
- **GST Return page** (its own page next to Reports, with a tab for each return), tab **GSTR-1** (help preparing the return; nothing is sent anywhere):
  - Monthly or quarterly (QRMP) period; the period just finished is chosen first. A GSTIN picker appears when invoices carry more than one business GSTIN. A "turnover above ₹5 crore" tick asks for 6-digit HSN and allows monthly filing only.
  - **Problems to fix or check**, with a View button: business or customer GSTIN missing or invalid, place of supply missing, invoice numbers over 16 characters or with other characters than letters, numbers, / and -, repeated numbers, HSN missing or too short, **an HSN/SAC code that is not in the GST HSN list** (10 December; the official list in `hsn-codes.js`, loaded the first time the page is opened and the page draws again when it arrives; the problem names the invoice and item and gives up to three of the closest real codes, for example 110310 gives 110311, 110313, 110319; a saved numbered invoice cannot be edited, so the message says to correct the code in Item Details and cancel and make the invoice again, or ask the accountant; after the invoice is cancelled its problem is gone), units without a GST unit code, credit notes whose invoice is missing, missing numbers in a series.
  - **0% items** are marked once as nil-rated, exempt or non-GST (kept in `app-settings.json`).
  - **Sections:** B2B (table 4), B2C Large (5: other state, no GSTIN, over ₹1 lakh; ₹2.5 lakh before August 2024), B2C Small (7, net of its credit notes), credit notes registered and unregistered (9B), nil-rated / exempt / non-GST (8), HSN summary for B2B and B2C (12), documents issued (13). Drafts and quotations are left out; cancelled invoices are only counted in table 13.
  - **Downloads:** a ZIP of CSV files with the columns of the GST Returns Offline Tool's own files (release 3.2.4): `b2b,sez,de`, `b2cl`, `b2cs`, `cdnr`, `cdnur`, `exemp`, `hsn(b2b)`, `hsn(b2c)`, `docs` (only sections with figures), with a READ-ME of the steps; and an Excel file for the accountant (summary, problems, one sheet per section). The app does not create the JSON upload file; the GST tool does.
  - Not covered: exports, SEZ, reverse charge, e-commerce sales, advances, amendments to earlier returns.
- **GSTR-3B tab** (10 December; `gstr3b.js`, a second tab on the GST Return page beside GSTR-1; **sales side only**). On the portal, GSTR-3B is filled in from the filed GSTR-1 (tables 3.1(a), (b), (c), (e), 3.1.1 and 3.2) and from GSTR-2B (3.1(d) and the credit in table 4), so the tab is a **check sheet**, not a return: it works out what the user's own invoices say and puts a box beside each figure for the number the portal shows, with the difference (the typed numbers are kept only while the page is open and are never saved). Same month or quarter and GSTIN pickers as GSTR-1; a note under the title says it is an estimate to confirm with a chartered accountant.
  - **Table 3.1:** (a) outward taxable supplies (sales taxed above 0%, to registered and unregistered buyers, less credit notes, plus debit notes), (c) nil-rated and exempt (from the marks made in GSTR-1 table 8), (e) non-GST outward supplies; each with IGST, CGST and SGST, added up from the same rounded rows as the GSTR-1 files, which is how the portal adds them. 0% sales not yet marked are shown in a red notice and left out.
  - **Table 3.2:** inter-state sales to buyers without a GSTIN by place of supply (taxable value and IGST: large and small B2C, with credit notes). Supplies to composition taxpayers and UIN holders are not shown because the app cannot tell them from other registered buyers.
  - **Checks on the page:** the 3.1 totals must agree with the GSTR-1 totals to within Rs 1 (a green line, or a red "do not rely on this page"); a red notice with a button when GSTR-1 for the month still has problems; the filed-month and quarterly (PMT-06) notes.
  - **Not covered (a table says so on the page):** 3.1(b) exports and SEZ, 3.1(d) reverse charge, 3.1.1 marketplace supplies, table 4 credit, table 5, tables 6.1 and 6.2. **Download:** one Excel file for the accountant with a "Read me" sheet (the estimate wording and the date the rules were last checked), 3.1, 3.2 and Not covered, with the typed portal figures and differences; the file name has no GSTIN or amounts.
  - The rules to confirm with a chartered accountant, for GSTR-1, GSTR-3B and the rules already in the app, are in `docs/CA-RULES-TO-CONFIRM.txt`. The credit side (table 4) is not to be built before the CA answers item E1.
- Every report downloads as **CSV**, **Excel** or **PDF**.

---

## 17. Business & Invoice Setup

- **First-time setup wizard** (Seller, Bank & UPI, Signature, Terms) when the app is opened with no data.
- **Seller Info**: business name, GSTIN (validated), your GSTIN is always printed on invoices, statements and supplier documents (Rule 46(a) makes it compulsory, so the old "Show my GSTIN" tick was removed on 10 December 2026; an old `show_gstin` column in `seller.csv` is ignored); the list shows a coloured label under every seller's name (blue GST, amber No tax, green Own tax with its name); saved in `seller.csv` as `show_gstin`; an invoice keeps the choice it was made with), address, mobile, email, state, logo upload. Multiple seller profiles with *Use / Edit / Delete*, CSV import and template, stored in `seller.csv`. The "Show CSV import" button is in the top right of the "Add a seller profile" card.
- **Bank & UPI**: bank, account number, IFSC (validated), branch, UPI ID, option to include the invoice total in the UPI QR. Multiple profiles, stored in `bank.csv`. **Terms & Conditions**: named sets of terms, stored in `terms.csv`. Both have the same CSV import button.
- **Tax type rules for a seller with a GSTIN** (10 December 2026): "My own tax or fee" is refused when a GSTIN is entered (a registered seller must charge GST on a tax invoice). "No tax" shows a note: use it only if everything you sell is exempt. The No tax sales of a seller who has a GSTIN (not a composition seller) are now included in GSTR-1, in the exempt / nil-rated table (Table 8) and the HSN table; the items must be marked nil-rated, exempt or non-GST like any 0% item. Composition sellers and sellers with no GSTIN stay out of GSTR-1.
- **Rule 46(p) and Rule 48 on the tax invoice** (10 December 2026): every GST tax invoice prints a **Reverse Charge: No** row under Place of Supply (the app does not yet support sales where the buyer pays the tax on reverse charge). Copies follow Rule 48: a goods invoice prints up to 3 copies (Original for Recipient, Duplicate for Transporter, Triplicate for Supplier); an invoice where every item has a SAC (code starting 99) is a services invoice and prints only 2 (Original for Recipient, Duplicate for Supplier), and the third copy is switched off in the copies box. A mixed goods and services bill keeps the 3 goods copies until the accountant confirms the labels.
- **Nil return, Table 13 and credit note deadline** (10 December 2026): (1) a past month or quarter with no documents says that a nil GSTR-1 (and a nil GSTR-3B on the GSTR-3B tab) must still be filed, with the usual due date and a pointer to the portal; (2) the GSTR-1 "Documents issued" section (Table 13) is marked compulsory since the May 2025 return, invoices, credit notes and debit notes already have their own rows, and the missing-number warning now asks the user to check each number was really spoiled or never issued; (3) the credit note screen shows the last date for the note (30 November after the end of the financial year of the invoice, section 34(2)), turns red when the note is dated after it, and asks "Save anyway?" before saving; GSTR-1 also lists such a credit note as "Check". The deadline ignores the earlier annual-return date, which the app cannot know. Debit notes have no deadline.
- **Five more rule fixes** (10 December 2026):
  - **Edit log (Rule 56)**: every time invoices, notes, customers, items, suppliers, purchase bills, stock-ins, expenses, payments or seller, bank and terms profiles are saved, the app compares the old and new records and adds one row per added, edited or deleted record to `audit-log.csv` in the data folder (time, record type, action, record, what changed, old value, new value). Rows are only added, never changed or removed; a backup restore adds a "Restored" row instead of replacing the log; the file goes into the backup ZIP. A failure to write the log never stops a save. There is no screen for it yet.
  - **Blocked credit (section 17(5))**: purchase bills and expenses with GST have a tick "Credit not allowed" (food, outdoor catering, cars up to 13 seats, club fees, health and beauty, building for yourself, personal use). A ticked bill gives no GST credit in the reports; saved as `credit_blocked` in `purchases.csv` and `expenses.csv`.
  - **Credit is not automatic**: "GST Credit (ITC)" is now "GST credit (estimate)", "GST Paid (ITC)" is "GST paid on purchases (estimate)" and the "GST to pay" report is "Estimated GST position". Its note says credit needs the supplier's return and the bill in GSTR-2B, and that blocked credit, reversals, reverse charge and interest are not worked out. The line "the total to pay stays the same" was replaced: CGST credit cannot pay SGST.
  - **E-way bill value**: for the limit, exempt (0%) lines of a mixed invoice are left out of the value (Rule 138, Explanation 2); an invoice that is all 0% keeps its full value. The notice mentions state limits, exempt goods and inter-state job work; the "below the limit" note says the transporter makes the bill for inter-state goods in one vehicle above the limit. The limit stays Rs 50,000 everywhere (some states allow more inside the state; the app does not use those unverified limits).
  - **Credit note to a buyer without a GSTIN**: the note screen asks whether the GST was given back to the buyer (required). "No" shows a warning and GSTR-1 lists the note as "Check". The answer is kept in the invoice's note details (`taxReturned`).
- **Four rules checked against the sources and applied** (10 December 2026; the follow-up research is in `docs/research/followup-titles-utgst-pan-rates.txt`):
  - **Bill titles**: the law (Rules 46, 49) prescribes the particulars of a tax invoice and bill of supply, NOT a heading, so a title such as "Cash memo" is not itself illegal. The app now prints **BILL OF SUPPLY** for every seller with a GSTIN who is not on GST (section 31(3)(c), Rule 49) and for composition sellers (Rule 5 words); a seller without a GSTIN may use BILL or Cash memo but never "Tax Invoice" (section 32), and the seller form refuses that title. A GST invoice still prints TAX INVOICE.
  - **UTGST**: Chandigarh (04), Dadra & Nagar Haveli and Daman & Diu (26), Lakshadweep (31), Andaman & Nicobar (35), Ladakh (38) and Other Territory (97) print "CGST + UTGST" instead of "CGST + SGST" on an intra-territory sale (UTGST Act s.1(2), 2(8)); Delhi, Puducherry and Jammu & Kashmir keep SGST; a sale between two different territories is IGST. The GST-by-rate report column is "SGST / UTGST".
  - **Turnover question**: asks for ALL sales (taxable, exempt, nil-rated, exports, without GST) across ALL GST registrations under the same PAN (section 2(6)). A new tick records "above Rs 5 crore in an earlier year since 2017-18", which keeps the e-invoicing warning on even if last year was lower.
  - **Rates**: the item and invoice GST lists now include the special goods rates 3% (gold, silver, jewellery), 1.5% (other diamonds), 0.25% (rough diamonds, precious stones) and 0.1% (sales to a registered merchant exporter), labelled "special", beside 0, 5, 18 and 40. 12% and 28% stay "old rate" for existing data only. The e-way bill portal rate list gained 1 and 1.5. The HSN rate chart note says changes after 31 March 2026 may be missing.
- **Credit note print and old rates** (10 December 2026): (1) a credit or debit note to a buyer without a GSTIN now prints the delivery address and the state name and code (Rule 53(1A)); (2) an invoice has an **Old rate (before 22 Sep 2025)** tick beside the price list (GST sellers only). Ticked, 12% and 28% can be chosen for that invoice (section 14: the rate follows the time of supply, so a supply or advance before 22 Sep 2025 can keep the old rate); the tick is saved with the invoice. Not built, on purpose: a Yes answer for reverse charge (it changes how tax is worked out and reported, so a half version could misreport), GSTR-2B matching (needs a real GSTR-2B file to build against) and a state table of e-way limits (no verified source beyond West Bengal).
- **Purchase register for the GSTR-2B Matching Offline Tool** (10 December 2026): on the Purchase Bills page, a "Check your bills against GSTR-2B" box makes an Excel file for a chosen month or quarter in the exact template of the government's tool (`lib/PurchaseRegister_Template_v2.4.xlsx`, copied from the tool's zip; the app fills its "Purchase Register" sheet: your GSTIN, the financial year and period, then supplier GSTIN, name, type B2B, document type Invoice, number, date as DD/MM/YYYY, taxable value, IGST, CGST, SGST). Purchase bills and expense bills with a supplier GSTIN and a bill number are included; bills without a GSTIN or with a number the tool would refuse (over 16 characters or odd characters) are listed as left out. The user imports the file in the tool next to the GSTR-2B JSON downloaded from the portal; InvoiceGen never sees the GSTR-2B file. Not tested inside the tool yet: the file imports correctly only if the tool accepts it (try one month and report the tool's message). Supplier credit notes are not included.
- **Dashboard** (10 December 2026, `dashboard.js`): the first item of the left menu, in nine sections. (1) **Today**: invoices made, sales, money received by mode, money paid out. (2) **This month**: sales, GST collected, purchases, expenses, estimated profit and GST position. Sections 1 and 2 each have a **Show** dropdown (Today, This week, This month, Last 3 months, Last 6 months, Last 12 months; the first starts on Today and the second on This month every time the app is opened; a choice lasts only while the app stays open). Each period is compared with the one before it over the same number of days (this month so far against the same days of last month), so a half-finished month is not shown as a fall. (3) **Needs your attention**: overdue and soon-due invoices, overdue and this-week supplier bills, recent invoices that may need an e-way bill, GSTR-1 problems for the month just ended, drafts, open quotations and low stock, each with a button. (4) **Money to collect and to pay**: two matching cards, each with its own period dropdown (the same periods plus All time, starting on This month) that filters by the invoice or bill date; unpaid amounts from before the chosen period are not hidden silently: a note gives the amount with a "Show all time" link; each a big total, a three-part bar (on time / late up to 60 days / late over 60 days for customers; overdue / due this week / later for suppliers) and the five that matter most; the full six-way lateness split stays in the Receivables report. (5) **Due dates**: GSTR-1 and GSTR-3B for the month just ended and the current one (usually the 11th and 20th; quarterly filers the 13th and the 22nd or 24th by state), with days left; composition sellers see the CMP-08 and GSTR-4 dates; the page says dates can change. (6) **Sales and purchases**: a bar chart (plain HTML, no chart library) with its own period dropdown (this week and this month give one bar per day, last 3, 6 and 12 months one bar per month; starts on Last 6 months), and the top 5 customers and items with a shared dropdown (this month, 3, 6, 12 months, this financial year, all time; starts on this financial year). (7) **Recent invoices and payments**: the last 5 of each, with a View button. (8) **Data and backup** (a Quick actions section was built and then removed at the owner's request): data folder status, the last backup, and **automatic backup** shown as Off (with a Turn on link), On and working (how often, the last copy, the folder, whether it is locked), or On but waiting (password needed, folder permission needed, a copy is due, or the last problem): whether the data folder is connected, the backup status and date, automatic copies, and record counts. Order on the page: Today, This month, Needs your attention, Money to collect and to pay, Recent invoices and payments, Sales and purchases, Due dates, Data and backup. Sales, GST, purchase, expense, profit and top-customer figures come from the Reports code itself (`window.dashboardBridge` in app.js), so Reports and the Dashboard always agree. Look (redesigned the same day): the Dashboard page has no big white parent card; each section is its own card on the page background. A card is a title and date, a period dropdown (the same plain select, with the same "Period" label, as Reports and View All Invoices), then plain figures separated by thin lines (no boxes inside boxes); the main figure (Sales) is larger. Changes are small green or red chips with arrows (for costs a fall is green), and the comparison is said once at the bottom of the card, not on every figure. The attention list: each row has a coloured count badge (red urgent, amber soon, blue FYI), a bold title, one muted line of detail and an "Open →" link; it shows five rows and scrolls for the rest, and an empty list shows a green "nothing needs your attention" line. On a phone the figures go two to a row. A section that fails shows a warning and does not stop the others. The app opens on the Dashboard straight away for everyone: a new business sees it empty with the welcome window on top (and, after closing it, the blue "Welcome! Set up your business..." banner with Set up my business and Try sample data at the top of the Dashboard, as on Generate Invoice; a folder with data but no business name shows "Add your business details" instead), and once the data folder is loaded the Dashboard is drawn again with the real figures (only if the user is still on it).
- **Left menu** (10 December 2026): the brand at the top and the Database / Business Setup buttons at the bottom stay in place; only the menu between them scrolls (a thin scrollbar appears when the window is short or the menu grows). Works the same in the phone menu.
- **GST Return tabs** (10 December 2026, `gstr-more.js`): the page now has eight tabs: GSTR-1 (built), GSTR-3B (sales-side check sheet), **GSTR-2B check** (the purchase register export for the government's Matching tool, also on Purchase Bills), and "coming soon" pages for **IFF**, **CMP-08**, **GSTR-4**, **GSTR-9** (later) and **GST registers**. Each page, including GSTR-1 (Built) and GSTR-3B (Partly built), starts with a card that says what the return is, who files it and what InvoiceGen will do, with a status label. **The GSTR-2B check is hidden for now** (flag `GSTR2B_VISIBLE` in `gstr-more.js`): its tab says "soon" and shows only the info card; the purchase register export (also on Purchase Bills) is built and comes back by switching the flag to true. GSTR-3B (flag `GSTR3B_VISIBLE`) is shown again from 12 December 2026. Order of work: regular and quarterly filers first (GSTR-2B check test, IFF, registers), then composition sellers (CMP-08, GSTR-4), then GSTR-9.
- **One table look** (10 December 2026): the tables on Reports, the GST Return tabs (GSTR-1 sections, GSTR-3B, Not covered yet) and the GST position report now look like the list pages (Invoices, Customers, Purchases): dark header with small white capitals, roomy striped rows with a hover highlight, right-aligned numbers and bold total rows. Content and downloads are unchanged; on a phone the tables still turn into cards.
- **Sample data folder updated for the rule changes** (10 December 2026, `sample-data/InvoiceGen-sample-data.zip`): Green Valley Foods and Metro Supplies no longer have a GSTIN (a seller with a GSTIN cannot use its own fee); the two old 12% items are now correct (LED Bulb 18%, Notebook / exercise books 0%) and every invoice, draft, purchase bill and challan using them was worked out again, with the invoice and bill that were paid in full still paid in full; the LED Bulb's HSN is now 853952 (853950 is not in the official list); `purchases.csv` and `expenses.csv` have the new `credit_blocked` column and one expense (a staff lunch) is marked as blocked credit; the README inside the zip describes all this. The GSTR-1 check on the sample now shows no HSN problems; the "0% items are not marked" notice stays, because that choice is made by the user.
- **Composition scheme** (a fourth *Tax type*, saved in `seller.csv` as `composition`): works like No tax with a GSTIN (a bill of supply with GSTIN, HSN/SAC and the customer's GSTIN, no GST anywhere, hidden from GST reports and GSTR-1) and in addition: the title is fixed to BILL OF SUPPLY, the line "Composition taxable person, not eligible to collect tax on supplies" is printed above the items (also on the receipt layout, in Hindi when the document is in Hindi), the seller form refuses it without a GSTIN, a sale whose place of supply is another state is blocked at save (and warned about on the invoice) because CGST Act Section 10(2)(b) bars composition sellers from inter-state sales, and the GST Return page says composition sellers file CMP-08 and GSTR-4 instead (the app does not prepare them).
- **Tax type** (per seller profile, in the same drawer): **GST** (the default: a tax invoice with GSTIN, HSN and CGST / SGST / IGST), **No tax** (a plain bill or bill of supply), or **My own tax or fee** with a name you type (for example Mandi fee). The bill title is your choice for the last two (BILL, CASH MEMO, BILL OF SUPPLY…; saved in `seller.csv` as `tax_type`, `tax_name` and `bill_title`). For No tax and My own tax the invoice and bill: use the title and "Bill No / Bill Date"; leave out place of supply and the CGST / SGST / IGST lines, and for My own tax also HSN/SAC, your GSTIN and the customer's GSTIN. A No tax bill from a seller who entered a GSTIN is a bill of supply: it prints your GSTIN, an HSN/SAC column and the customer's GSTIN (CGST Rule 49 asks for them), and warns on screen about items without an HSN; without a GSTIN it is a plain bill with none of these (Item Details then shows HSN/SAC for such a seller); hide the Price Mode setting (always "added on top"); and, for My own tax, show a fee % per item (from Item Details, or typed on a custom row) and one "Mandi fee 1%" line per rate in the totals, with no CGST / SGST split. The item forms (Add and Edit) ask for every tax your seller profiles use (GST % with HSN/SAC, and the fee %, named after your tax), so an item is filled in once and works under every seller; the item list and detail drawer show only the one of the active seller (GST %, or the fee %, or neither for No tax). HSN/SAC is required only while the active seller is on GST. items.csv has a `fee` column. Each invoice keeps the tax type it was made with. GST reports, GST to pay and GSTR-1 hide themselves for these sellers and never count such bills. Switching the seller (Use) switches the tax type. New units: Quintal, Tonne, Bag, Crate, Bunch.
- **Signature**: signature image upload and the name shown below it.
- **Logo and signature pictures** are checked and **shrunk to at most 500 pixels** when uploaded (non-images and files over 10 MB are refused).
- **Invoice Details**: invoice number (read-only, section 6), dates, place of supply, and the **Last year's turnover** question (GST sellers; section 22).
- The active profile in each group feeds every new invoice.

---

## 18. Languages (English and Hindi)

- **English** is the default; **Hindi (हिन्दी)** is available from the **Language** box in the header.
- One setting changes both the **app screens** (menus, buttons, tables, forms, placeholders, messages) and the **printed invoice or quotation** (labels, dates, state names, and the amount in words, for example "नौ सौ सत्तानवे रुपये और पचास पैसे केवल।").
- The language is saved inside each invoice, so a Hindi invoice always prints in Hindi; older invoices stay English. Opening a saved quotation to edit or convert switches the app to the language it was written in.
- Your own data (names, addresses, item names) is never translated.
- The language is also kept in `app-settings.json`. Devanagari font loaded for correct display; more languages can be added through `i18n.js`.

---

## 19. Backup and Restore

- **Page layout**: the blue note *Keep your records for 72 months* at the very top; then a status card (green *Up to date*, amber *Backup due*, red *No backup yet*, with the last backup date, the tick *Protect the backup with a password* and, under it, the **Download backup (ZIP)** button; the content uses the full width of the card); the wide card *Automatic copy to another folder* (see below); then *Restore from a backup* (a drop box for the backup file and three short steps) on the left, with *Backup reminder* and *Look inside a locked backup* stacked on the right so both columns end together (while automatic backup is on the reminder card is hidden and *Restore* sits beside *Look inside a locked backup*); and the *Sample data* strip at the bottom. "Backup due" means older than the reminder interval (7 days while automatic backup is on, 30 days when the reminder is off). On a phone the cards stack and the buttons are full width.
- **Download backup (ZIP)**: one ZIP with all the CSV files (including payments, suppliers, purchases, challans and expenses), the picture files (`images/`) and the template and numbering settings; file name like `invoice-backup-2026-11-14-1822.zip`. Works offline.
- **Password-protected backup** (optional): tick **Protect the backup with a password** on the Backup & Restore page (the tick is remembered, the password is not). Downloading then asks for a password twice (an eye button in each box shows or hides what is typed; as soon as something is typed in the first box and it is shorter than 8 characters, a red "Use at least 8 characters." appears under it and goes away at 8; a warning says a forgotten password cannot be recovered) and saves a **`.igbackup`** file instead of a ZIP. The lock is AES-256-GCM from the browser's Web Crypto with a key made from the password by PBKDF2-SHA256 (600,000 rounds, random salt and IV for every file; code in `backup-crypto.js`). The file header is covered by the check value too, so a changed file is refused. Right after locking, the app opens the file again with the password to make sure it is good; if that fails nothing is saved. The **Back up now** button on the reminder banner asks for the password the same way. Only InvoiceGen can open a `.igbackup` file (it is not a ZIP). **If the password is forgotten nobody can open the backup.** Only the backup file is protected: the CSV files in the data folder stay plain.
- **Automatic copy to another folder** (`auto-backup.js`): the card *Automatic copy to another folder* has a top row (icon, title with a status label, and the **On / Off switch** with its words "Automatic backup is on / off"). Off, it shows the explanation. On, it shows two panels side by side, always fully visible: *Backup folder* (folder name, last copy, messages, **Copy now** or **Allow access** / **Enter password**, **Change folder**, **Remove folder**) and *Kind of copies* (two tiles, then "Save a copy" and "Keep the newest"), and the notes underneath; on a phone the panels stack. It starts **Off** ("Automatic backup is on / off"). Switching on with no folder shows the set-up (kind of copies and **Choose backup folder**); switching **off** pauses everything (no copies, no notices, the session password is forgotten) but keeps the chosen folder and settings, and switching on again catches up at once when a copy is due; **Remove folder** forgets the folder and switches off. The user picks a folder once (a pen drive, an external disk, or a OneDrive / Google Drive folder on the computer); it is remembered in the browser next to the data folder. The data folder itself, or a folder inside it, is refused. The first copy is saved at once. After that, while the app is open, a check runs at start and every minute: when the last copy is older than the chosen interval (**every day**, 3, 7, 15 or 30 days) a new `invoice-backup-auto-YYYY-MM-DD-HHMM.zip` (or `.igbackup` when the password lock is on) is written, read back to check its size, and the folder is trimmed to the newest **5, 10 or 20** copies; only files with that name pattern are ever deleted. A copy counts as a backup, so the reminder banner rests. **Copy now** and **Change folder** are on the card, and a pill shows Off, Needs a folder, On, Needs permission, Waiting for password or Problem. After the browser was closed it asks permission again: a banner at the top says "allow access to the folder" with an **Allow access** button (a click is needed, the browser does not allow it silently). A pen drive that is not plugged in gives a clear message and no copy; the copy waits while a restore runs; nothing runs for the sample data or without a connected database. **Kind of copies** is chosen on this card when the folder is chosen and can be changed there: **Normal copies** (no password, fully automatic) or **Locked copies** (a `.igbackup` file; the password is asked once each time the app is opened). It is a choice of its own, apart from the manual *Protect the backup with a password* tick, because a pen drive that is carried around needs different protection than a downloaded file. The app never opens a window by itself: when a locked copy is due and the password is not known yet, a yellow notice at the top says *Automatic backup is waiting for your password* with **Enter password** and **Skip this time** (skip means no more notices until the app is opened again), and the card shows *Waiting for password*. The password is kept in memory only and never saved; switching to Normal forgets it. Settings (on/off, normal or locked, interval, copies kept, last copy, folder name) are in `app-settings.json`; the folder itself is only in the browser, so a new browser asks to choose it again. Needs Chrome or Edge on a computer.
- **Look inside a locked backup**: the card *Look inside a locked backup* has an **Unlock a backup…** button. The user picks a `.igbackup` file and types its password (a wrong one keeps the window open); the app saves a plain ZIP named `…-unlocked.zip` with the CSV files inside, and shows what it holds (for example "5 customers, 21 items, 16 invoices") and when the backup was made. The data in the app and the data folder are not changed, and no database has to be connected. A `.zip` file is refused with a clear message. The unlocked ZIP has no password; the page says to keep it safe and delete it when done. It restores like any ZIP.
- **Restore from a backup**: a locked backup is recognised by its header and asks for the password in a window that stays open on a wrong password; Esc or Cancel changes nothing. The safety copy is locked too when the backup was locked (with the same password) or when the tick is on (it asks for a password first). Plain `.zip` backups still restore as before. Then it validates every file first (nothing is changed if any is invalid), asks for confirmation, then:
  - checks that every file can be written and remembers exactly what each holds now;
  - downloads a **safety copy** of the current data;
  - puts the picture files back, writes the CSV files, reads each back and compares it;
  - if anything fails, **the files already written are put back** (and a message names any that could not be);
  - reloads the data without a page refresh.
- **Numbering is never copied from a backup.** The counters can only go up: the next number follows the highest number used in the backup, your current invoices or your current counter. The confirm dialog shows both highest numbers and the next invoice number. The numbering format is fixed (INV/YY-YY/NNN), so there is no prefix or auto-number setting to keep.
- A checkbox **"Also restore my template settings"** (ticked by default) controls whether template settings come from the backup.
- An older backup that still has pictures inside its CSV files is cleaned up after restoring.
- **72-month record rule**: the *Backup & Restore* page has a card "Keep your records for 72 months" (GST Section 36: records are kept 72 months after the annual return due date; keep a copy on a pen drive or cloud drive too), and the reminder banner repeats it. The reminder is on by default (every 7 days) and a note suggests keeping it on.
- **Backup reminder and automatic backup**: while automatic backup is on with a folder chosen, the reminder card is hidden and the reminder works quietly as a safety net at a fixed 7 days (the user's own choice is kept for when automatic backup is off, and a reminder set to Off is overridden by the safety net while automatic backup is on). Its banner then says *Automatic backup has not saved a copy for N days. Check the backup folder, or back up now.* The status card uses the same 7 days.
- **Backup reminder** banner when the last backup is older than a chosen interval (Off, 3, 7, 14 or 30 days; default 7) with *Back up now* and *Remind me tomorrow*. The reminder settings and last backup date are kept in `app-settings.json`, so they survive clearing the browser.
- Last backup date shown on the page.

---

## 20. Pictures and settings in the database folder

- **Pictures stored once**: logo and signature are saved as files in `csv/images/<fingerprint>.<png|jpg|…>`. `invoices.csv` and `seller.csv` keep only a short reference (`asset:…`), so the file size stays small (in a test, 5 invoices went from 820 KB to 8 KB). An older invoice still prints the logo it was made with. The browser's copy of your current invoice keeps real pictures, so it does not depend on the folder.
- **One-time clean-up** of an existing database when it is first connected (or when an older backup is restored), with safety copies and a message about the sizes.
- If the pictures folder cannot be written, pictures simply stay inside the data (nothing is lost).
- **`app-settings.json`** holds the default template and colours, numbering counters, language, and the backup reminder. It is rewritten shortly after any of them changes. When the database is connected, the newer of the browser's settings and the folder's settings wins; counters only go up. A broken file is ignored and rewritten.

---

## 21. Data and security notes

- All data stays on the user's computer; nothing is sent to any server by the app.
- CSV files are the only database, so regular backups are important.
- A backup can be locked with a password (section 19); the data files in the folder are not encrypted.
- Nothing is fetched from the internet. All libraries and fonts are local; only the WhatsApp link opens an online page.
- Ordinary text fields are escaped before being drawn; the logo and signature values are escaped too.
- WhatsApp opens with message text only; no WhatsApp API is used.

---

## 22. GST compliance checks and notices

These are the GST rules the app follows or warns about. They come from the CGST Act and Rules and the GST Council notifications as read from published and secondary sources; a chartered accountant should confirm them. The app helps; it is not a filing system.

| Rule | What the app does |
|---|---|
| **Serial numbers, no deletion** (Rule 46) | A saved, numbered invoice or note is never deleted. It is **cancelled** (reason and note, written to its history) and can be **restored**. Only drafts and quotations can be deleted. Section 8. |
| **Credit and debit notes** (Section 34) | Credit notes (money back, goods returned) and **debit notes** (extra amount) are made against a saved invoice, are counted in reports, the customer statement and GSTR-1, and can be cancelled and restored. An invoice with notes cannot be cancelled or saved over. Section 13. |
| **Invoice number** (Rule 46) | At most 16 characters, only letters, numbers, / and -. The format is fixed to `INV/YY-YY/NNN` and the box is read-only, so a wrong number cannot be typed. Section 6. |
| **Buyer details on an invoice** (Rule 46) | A GST tax invoice is not saved without the customer's name and billing address when the customer has a GSTIN, or when the total is ₹50,000 or more to a customer without a GSTIN. State comes from the place-of-supply check. The failing invoice takes no number. Section 13. |
| **Filed months** | On the GST Return page the user ticks "I have filed this month (or quarter)". Documents dated in that period are locked against cancelling, restoring, changing or dating a note in it. Section 13. |
| **HSN digits by turnover** (Notification 78/2020) | The app asks "Was your turnover in the last financial year above ₹5 crore?" at first-time setup (business details step) and keeps the answer on the *Invoice Details* tab; it is the same setting as the tick on the GST Return page. **No**: 4, 6 or 8 digits. **Yes**: 6 or 8 digits: the HSN hint in Item Details says so, a short code cannot be saved, old short codes show as Invalid, a GST invoice with a short HSN is not saved (the message names the item) and GSTR-1 reports it. "Yes" also allows monthly filing only. |
| **E-invoicing (IRN)** | Not supported. When the answer above is "Yes", a yellow notice (turnover card, GST Return page, and a one-time pop-up) says plainly that GST then needs each invoice to a registered business reported to the government e-invoice portal for an IRN, that InvoiceGen cannot do it, and to use the portal or an accountant. |
| **E-way bill** (Rule 138) | InvoiceGen cannot make an e-way bill (it is made on the government portal). It shows a notice on a goods invoice above the limit, lists such invoices in an E-way Bills tab, keeps the details and the 12-digit number on the invoice, prints it, and writes the portal's bulk-upload file. Section 23. |
| **Composition scheme** (Sections 10, 31; Rule 49) | A fourth Tax type. The bill is a BILL OF SUPPLY with "Composition taxable person, not eligible to collect tax on supplies", no GST, GSTIN required; a sale to another state is blocked; the GST Return page says CMP-08 and GSTR-4 apply (not prepared by the app). Section 17. |
| **Bill of supply** (Rule 49) | A No tax seller who has a GSTIN prints it with HSN/SAC and the customer's GSTIN. Section 17. |
| **Keeping records for 72 months** (Section 36) | The Backup & Restore page and the reminder banner say records must be kept 72 months (6 years) and to keep a copy on a pen drive or cloud drive; so does the Help answer on backups. The reminder is on by default (every 7 days). Section 19. |
| **GSTR-1 help** | Prepares the return's tables and CSV files for the GST Offline Tool and checks for problems; nothing is filed or sent. Section 16. |

**Data protection:** the optional password lock on backup files is built (section 19). Not built: an app PIN or lock screen, encryption of the data folder (use Windows BitLocker), a privacy notice, and a rule for deleting a customer's details while invoices must be kept 72 months.

**Not covered (the app says so where it matters):** e-invoice IRN and QR, dynamic QR, reverse charge field on the invoice, receipt vouchers for advances, export / SEZ wording and LUT, making an e-way bill from inside the app (see section 23 for what is covered), GSTR-3B and 2B, CMP-08 and GSTR-4, amendments to earlier returns.

**Still to confirm with a CA:** the HSN digit rule for B2C sales by sellers up to ₹5 crore (the app asks for 4 digits on every GST item, which may be stricter than the law); the proviso that lets small sellers leave the digit count off the invoice; the e-invoicing turnover test (it applies once turnover has gone above the limit in any year since 2017-18); credit and debit notes for composition sellers; the wording and the inter-state block for composition sellers.

---

## 23. E-way bill help

An e-way bill is made on the government's e-way bill portal. InvoiceGen cannot sign in there or send anything to it (that needs an approved provider and a server, which fits the later sign-in version). What it does, all on the user's own computer (`eway.js`):

- **Notice.** On a GST invoice with goods whose value is more than the limit (default ₹50,000, the rule says value above it; a setting kept in `app-settings.json`; the window says the limit differs in some states), a yellow note says the invoice *may* need an e-way bill, with an **E-way bill details** button. It does not show for quotations, drafts, cancelled invoices and notes, sellers without a GSTIN, or an invoice whose lines are all services (code starting 99). The app never states a limit, validity or exemption as fact.
- **Details window** (button *E-way bill* in the invoice's View drawer, or the notice button while making the invoice): the places and pincodes (filled from the addresses where they end in a pincode), the transport (mode, distance, vehicle number and type, transporter ID and name, transport document for rail / air / ship), a table of the goods, a **Copy the details** button, a link to open the portal, and **Download file for the portal**. A live box lists what is still needed and what to check.
- **Saving the result.** Fields for the 12-digit e-way bill number and its date, with a line under them: type the number the portal gave you (the app cannot check it), and keep the portal's printout or PDF with the invoice because the driver needs both. For a saved invoice this writes only the `eway` block of the invoice's snapshot (never its contents), adds a history line ("E-way bill, Number …"), and is allowed even in a filed month because it changes no tax. The View button then shows *E-way bill ✓*. A new invoice starts without e-way details.
- **Printed line.** Once the number is saved, `E-way bill no : 291012345678, Dated : 6 Dec 2026, Vehicle No : UP14AB1234` (the labels in bold) prints in the title row at the top (between "TAX INVOICE" and "ORIGINAL FOR RECIPIENT" on the classic layout, as the first line above the header on the other layouts, and under the customer on the receipt size), in the invoice's language.
- **File for the portal** (the portal's bulk upload: *E-way Bill > Generate Bulk*). Built from the portal's own definition, *EWB JSON attributes, version 1.1.1026* (downloaded from the portal's Bulk Generation Tools page): `{ "version": "1.0.1118", "billLists": [ … ] }`, fields in the sample's order. Outward supply, tax invoice (`INV`) or bill of supply (`BIL`), the buyer's GSTIN or `URP`, state codes from the seller's state and the place of supply, taxable value, CGST / SGST (intra-state) or IGST, the invoice value (the round-off goes in "other charges" so the parts add up), the goods lines with the invoice discount shared out, the app's units changed to the portal's unit codes (a crate has none, so it is sent as `OTH`), and the transport details. Names and addresses are cleaned of characters the portal does not accept (for example `&` becomes `AND`). A line with a service code is left out.
- **What stops the file:** a missing GSTIN, pincode, distance, or vehicle number / transporter ID (road), a vehicle number in the wrong shape, an invoice number over 16 characters, an item without HSN or quantity, an invoice dated in the future.
- **What only warns:** an HSN that is not 4 or 8 digits (the portal's sheet says "4 digits or 8 digits"; our items use 6, so the app warns and offers **Send only the first 4 digits for an HSN code that has 6 digits**, to be used only if the portal refuses 6-digit codes; check one bill first), a GST rate the portal's own rate table does not list (for example 40%), a service line left out, a name that was cleaned.
- **E-way Bills tab** (9 December; it replaced the *E-way bill file* pop-up). In View All Invoices, a tab right after *Saved Invoices*, shown only for a business that charges GST; its number is the invoices that still need an e-way bill in the chosen period. It lists saved invoices with goods from a seller with a GSTIN: invoice no., customer, total, the e-way status, date, and **Details** / **View** buttons. The status is *Done · number*, *Below the limit*, *Ready for the file*, or *Details missing* with the first missing thing underneath (the title lists them all). A drop-down shows *Needs an e-way bill* (the default: more than the limit, no number yet), *Done*, or *Below the limit (may still need one)*, which carries a note that invoices going in one vehicle together may add up to more than the limit; the search box and the period filter work as on the other tabs. Tick the *ready* rows and press **Download file for the portal** (one file; the ticks clear afterwards). **Details** opens the same details window, and saving it returns to this tab. Cancelled invoices, drafts, quotations, credit and debit notes are not listed.
- **Hindi** for every text; the window fits a phone.

Not covered: signing in to the portal or generating the bill from inside the app, consolidated e-way bills, vehicle or transporter updates, e-way bills for delivery challans or goods moved without an invoice, export / import, and multi-vehicle consignments.

---

## 24. HSN code list with GST rate suggestions (in the item form)

- **Where.** In the HSN/SAC box of the Add an item form and the Edit item details form (GST sellers). There is no separate search box: everything is in the list that drops down under the box.
- **A list while you type in the HSN box.** Type 2 or more digits (or a product name) straight into the HSN/SAC box and a list of the portal's official codes drops down under it: the code, its description and the rate from the rate chart. With 2 or 3 digits it lists the headings that start with them (847 gives 8470, 8471 ...); with a heading it lists the heading and the codes just below it (8471 gives 8471, 847130, 847141 ...); an 8-digit code with the words "Other" shows the line above it ("Personal computer — Portable automatic data processing machines ..."). A code that does not exist falls back to the nearest one ("No code starts with 84719999. These are the codes under 84719"). Service codes (SAC, 681 of them) are listed too. Click a row, or use the arrow keys and Enter. Esc closes only the list.
- **What you type.** An HSN code (2 digits or more) or a product name such as laptop, shoes or ghee. A built-in list of everyday names (about 120 groups, over 400 words) points a name to its heading, because the portal's words are legal ("Automatic data processing machines"); the codes and rates always come from the two data files.
- **Codes with more than one rate.** When the chart gives a code more than one rate (loose rice Nil and packed rice 5%; clothes up to and above Rs 2,500), picking it fills the HSN box and the same list changes to the chart's rows for that code, with the conditions in words, so the right row can be picked (click, or arrow keys and Enter). The GST % is set from the row picked.
- **Picking a code.** The code goes into the HSN box (a longer code typed by hand, such as 84713010 under heading 8471, is kept). When the chart gives one rate for it, the GST % is set (if the rate is in the app's list: 0, 5, 18, 40). When no row of the chart names the code, 18% (the chart's catch-all) is set and the row is marked with a *. A service code sets only the HSN/SAC box. The rates 3%, 0.25% and 1.5% are not in the app's list, so the app says so and changes nothing. When nothing fits, the list says "No code found".
- **Where the data is.** Two files. `hsn-codes.js` is the portal's own directory (HSN_SAC.xlsx, the "HSN Directory in Excel Format" from Services > User Services > Search HSN Code, downloaded 7 December 2026): 21,933 goods codes and 681 service codes, descriptions only changed from capital letters to sentence case. It is about 1.4 MB, so it loads only the first time the HSN box is used (then it is kept for offline use). `hsn-rates.js` has the 1,368 rate rows from the consolidated GST rate chart of goods (effective 22 September 2025, amended up to 31 March 2026; CBIC Notifications 9/2025 and 10/2025-Central Tax (Rate), compiled by a State GST department; the chart says it is for reference only). The directory has no rates, so a code's rate is found by matching it to the chart's headings. The old 28% pan masala and tobacco rows are left out because the chart replaces them with 40% from 1 February 2026.
- **Limits.** It is a suggestion, not advice: rates change by notification, the app has to be updated for a new chart, and a CA should confirm the final rate. Rates are matched to a code by the chart's headings, so a condition such as "other than ..." is not read by the app. Services (SAC) have codes but no rates in this goods chart.
- **Updating.** Download the directory again from the portal and rebuild `hsn-codes.js`; replace the rows in `hsn-rates.js` and the date in `HSN_RATE_CHART_DATE` when a new chart is out; raise the version in `sw.js`.

## 25. Known limits and open items

Fixed since the first test report: formulas in exported CSV cells (cells starting with `=`, `+`, `-` or `@` get a leading apostrophe), negative totals and the Hindi crash (discounts are limited and amount in words handles any value), the UTC date problem (the app uses the Indian date), the storage-full warning and logo size limit, large invoice files (pictures stored once), logo/signature injection, backup restore rollback, restore settings warning, backup date lost with browser data, and offline backup. See `TEST-REPORT.md` for the full list.

Still open (from the test report):
- One bad row in `invoices.csv` can block the whole database from connecting.
- Each save rewrites the whole CSV file from memory, so a second browser tab or Excel editing the same files can be overwritten.
- Quotations use their own fixed series, `QTN/YY-YY/NNN`.
- A blank ₹0 invoice can be saved; the "Page 1 / 1" footer is fixed text; the Minimal template prints on 2 pages where others print on 1 for a few items.
- Very large catalogues (thousands of items) make the invoice sheet heavy.
- Some long messages and pop-up dialogs stay in English when the language is Hindi.
- Automatic backup copies are saved only while the app is open (a web app cannot run when closed); with Locked copies the password is typed once each time the app is opened by design; the browser asks permission for the backup folder again after it was closed. Testing used browser-private folders: a real USB drive, a real unplug and Chrome's real permission prompt after a restart are not yet tested. The restore confirmation is a plain browser pop-up whose text stays in English.
- Needs a Chromium browser (Chrome or Edge) for folder access; no user login or multi-user access; one browser profile and one CSV folder per business. (Planned, not built: sign-in and subscription, with the business data staying on the user's computer or in their own Google Drive.)
- Not built, on the list: reverse charge field, receipt voucher for advances, export / SEZ wording, extra charges (freight, packing), taxes and fees report, farmer bill, GSTR-3B / 2B help.
- The GST rules in section 22 were taken from published notifications and secondary sources. A chartered accountant should confirm them before real users rely on the app. The GSTR-1 files were tried in the real GST Offline Tool V3.2.4 on 9 December: all seven sections were accepted and the totals matched; the tool did not write its JSON file on the test computer (see TEST-REPORT.md), the credit and debit note sections were not covered by the month tried, and the JSON file has not been uploaded to the portal.
- Testing so far was done in headless Chrome and on screen sizes, not on a real phone or printer (see `TEST-REPORT.md`).
- Expenses are recorded as paid; there is no list of unpaid bills for expenses.
- Profit & loss uses today's purchase price from Item Details for the cost of goods sold, not the price on the day each item was bought.
- GST to pay is a guide for the GST return, not a filed return: it does not apply the IGST-first order of using credit, reverse charge or other adjustments.
