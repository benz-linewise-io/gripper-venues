# Test checklist (v0.1.0)

**Status key**
- **Pass (sim):** passed in the automated tests, which simulate Google Sheets, LINE and the browser.
- **Pass (device):** passed on real devices with real accounts.
- **Not tested:** must be done before 14 Dec.

Run the device tests on a **copy** of the Leads master.

| # | Test | Expected result | Status | Actual / notes |
|---|---|---|---|---|
| 1 | Forged ID token | Rejected (`auth`) | Pass (sim) | backend.test |
| 2 | Expired ID token | Rejected; the app re-logs in | Pass (sim) | Re-login itself not tested on a device |
| 3 | New LINE user | Access request only; no venue data or config | Pass (sim) | backend + UI |
| 4 | Disabled user | Blocked on the next call | Pass (sim) | Cache flushed at once; manual edits in the sheet apply within 30 s |
| 5 | Staff calls Review or approves | `forbidden` | Pass (sim) | |
| 6 | User approver grants an approver role | `forbidden` (admin only) | Pass (sim) | |
| 7 | Changing your own access | `forbidden` | Pass (sim) | |
| 8 | Double tap / network retry on Save | One record only (idempotent) | Pass (sim) | |
| 9 | Network drops after sending | App checks `submissionStatus` before saying "saved" | Pass (sim, logic) | Not tested on a device |
| 10 | Stale edit (someone saved first) | `conflict`; form reloads the latest data | Pass (sim) | |
| 11 | Master edited by hand after a proposal | Approval blocked; old vs new shown; overwrite needs confirmation | Pass (sim) | |
| 12 | Approve a new venue | Next ID (BKK-20), right tab, after the last ID row, formulas and format copied, Rose kept | Pass (sim) | **Verify on the master copy**: data validation and conditional formatting |
| 13 | Half-finished approval, then retry | Same Venue ID reused; no second row | Pass (sim) | |
| 14 | Same venue already typed into the master | `duplicate_master` warning; "add anyway" needs confirmation | Pass (sim, logic) | |
| 15 | Duplicate venue on submit (name, link or within 150 m) | Warning with candidates; nothing saved until confirmed | Pass (sim) | |
| 16 | Reject a new venue | Reason required; hidden from the map; kept for audit | Pass (sim) | |
| 17 | Province with no master tab mapped | Clear `config` error; nothing written | Pass (sim) | |
| 18 | Master column renamed | Sync and approvals stop; Health shows the error; last good data kept | Pass (sim) | |
| 19 | Master row deleted | Venue flagged "Not in Leads master", not deleted | Pass (sim) | |
| 20 | Formula injection (`=IMPORTXML…`) | Stored as text | Pass (sim) | |
| 21 | Maps short link | Coordinates extracted, marked unverified; non-Google host refused | Pass (sim) | **Real Google links not tested** (redirects can change) |
| 22 | Tokens never stored | No token in any sheet or log | Pass (sim) | |
| 23 | Project link (`?p=grape`) survives LINE login | Badge and default filter correct after login | Not tested | Handles `liff.state`; needs a device |
| 24 | iPhone inside LINE | Login, map, GPS, save, group post | Not tested | |
| 25 | Android inside LINE | Same as 24 | Not tested | |
| 26 | Desktop Chrome | LINE login (QR or email), map with list, form, review, Copy message | Pass (sim UI) | Real LINE login not tested |
| 27 | GPS denied or inaccurate | Clear message; paste-link and map-pin fallbacks | Partly | Denied path not automated |
| 28 | Opened from a 1:1 chat or outside a chat | Saves; no auto-post; Copy offered | Pass (sim UI) | |
| 29 | LINE post fails | Venue stays saved; Retry and Copy shown | Pass (logic) | Not forced on a device |
| 30 | Master unavailable during sync | `sync_error`; old data kept | Pass (sim, schema case) | Permission-loss case not tested |
| 31 | Two approvers at once | Lock and version check; second gets "already approved" or a conflict | Pass (sim, sequential) | True parallel calls not tested |
| 32 | Daily backup | Copies made; older ones trashed | Not tested | Needs Drive |
| 33 | Quotas under 50 users | No errors | Not tested | |
