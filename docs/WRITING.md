# Writing guide (UI copy)

How every word in Business Suite is written: labels, buttons, messages, empty screens, receipts. Plan §5.12; `RULES.md` §5 has the short version. English is written first. The other languages (`ur`, `ur-roman`, `ps`) translate the English, so get the English right.

## Who reads it
A shopkeeper or cashier who may be using software for the first time. They read quickly, often with a customer waiting. They don't know accounting or computer words.

## Tone
- **Plain, short and polite.** Write like a helpful shop assistant: "Scan or add at least one item first." Avoid system-speak like "Validation failed: items[] is empty."
- **Calm.** Use no exclamation marks, except in "Thank you for your business!" on receipts. Never blame the user.
- **Confident.** Say what will happen ("Clear sale"), not "Are you sure you want to…?"

## Words
- Use the shop's words, not ours. Write "bill", not "invoice document"; "they owe you", not "receivable"; "stock", not "inventory level".
- Name one thing one way everywhere. Use the glossary below; if a word isn't there, add it before using it.
- **Numbers and money:**
  - Write money in figures: `formatMoney` gives "Rs 1,260.00", always with two decimals (only cash note buttons use `{ whole: true }`: "Rs 1,000"). Never write "PKR" or "Rs." with a dot, and never hand-format money.
  - Counts are figures too: "3 items", not "three items".
- **Plurals:** use i18next plural keys (`_one` / `_other`). Don't write "item(s)".
- **No technical words in shop screens:** sync, database, IPC, error codes, IDs, null. Technical details go behind "Technical details" in `ErrorState`.

## Capitals
- **Sentence case everywhere:** "Add payment method", "Keyboard shortcuts", "Current sale".
- Capitals only for names: "Panadol 500mg", "Meezan Bank", "FBR", "NTN", "PIN", "WhatsApp".
- Keys: F1–F10, Esc, Enter.

## Buttons and links
- **A verb, then the object:** "Add item", "Complete sale", "Hold this bill", "Start shift". Avoid vague labels like "OK", "Submit" or "Yes".
- **The button says the result**, matching the screen's title: a "Clear this sale?" dialog has "Clear sale", not "Confirm".
- **Cancel** in dialogs is `common:cancel` ("Back"). It goes back and changes nothing.
- **Shortcut hints** sit inside the button as a `Kbd`: "Pay Rs 590 [F9]". Don't write them in brackets inside the text.
- **Destructive actions** use the danger tone and name what is lost: "Void expense", "Clear sale".

## Messages
**Errors say what happened and what to do next**, in one or two short sentences:

| Instead of | Write |
|---|---|
| "Failed to fetch items." | "Couldn't load your items. Scanning barcodes still works. Try loading the items again." |
| "Invalid discount." | "The discount can't be more than the bill." |
| "Permission denied." | "You don't have permission to give discounts or change prices. Ask the owner." |

**Other kinds of message:**
- **Success:** a toast saying what was done, with Undo when it can be undone: "Bill of Rs 1,260.00 held [Undo]". Don't say "Success!" without detail.
- **Warnings that don't block:** say the fact and let the user continue: "This price is below the item's cost."
- **Empty screens** have a title, one sentence on what to do, and the action button. For example, "No items yet" / "Add your first item to start selling." / [Add item].
- **Loading:** show skeletons, not "Loading…" text. If words are needed: "Searching…".

## Forms
- **Labels are nouns:** "Sale price", "Reorder level". Hints say what the field is for or give an example: "e.g. 1 Carton = 12 Piece".
- **Placeholders show an example** ("e.g. Chai Cup"). Never use them as the label.
- **Field errors** appear under the field and say how to fix it: "Enter a full mobile number, e.g. 0300-1234567."

## Glossary
| Use | Meaning | Don't use |
|---|---|---|
| Bill | A sale document (the POS and New Sale both make bills) | Invoice (except on the printed A4 "INVOICE" heading), order, ticket |
| Khata | A customer's or supplier's running account | Ledger, account receivable |
| You Gave / You Got | Money or goods given to, or received from, a party | Debit / Credit |
| They owe you / You owe them | The khata balance | Receivable / Payable |
| Walk-in Customer | A sale with no customer chosen | Cash customer, guest |
| Hold / Held bills | A parked bill to come back to | Park, suspend, open ticket |
| Void | Cancel a saved document; it stays visible as voided | Delete (documents are never deleted) |
| Return / Exchange credit | Goods taken back; the refund kept for the next bill | Credit memo, store credit |
| Stock | How many are in the shop | Inventory, quantity on hand |
| Reorder level | The stock level at which an item counts as low | Minimum stock alert, par level |
| Shift | A cashier's session at the till, with cash counts | Session, register period |
| Favourites | Items pinned to the first tab of the register | Quick keys, hot keys |
| Cash In Hand | The till's cash account | Petty cash, cash drawer (the drawer is the hardware) |

## Before you merge
- [ ] **All four locale files:** every new key is in all four. Non-English values may copy the English until translated.
- [ ] **This guide:** the copy follows it, including the glossary terms.
- [ ] **Error messages:** each one, read aloud, tells a shopkeeper what to do next.
