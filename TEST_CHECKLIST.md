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


## Grape attendance (0.5.0, Phase 1) — 15 Dec 2026
Automated: `node tests/attend.test.js` (22 backend tests) · `python3 tests/attend_ui.py <leaflet-dist> <out>` (73 UI checks at 375×667, 390×844, 360×740, fake camera) · regression: backend.test 31/31, core.test 14/14, ui_smoke 107/107.

| # | Test | Status |
|---|---|---|
| A1 | Linking needs consent; one LINE account per DC; linking activates the account | Pass (sim) |
| A2 | Only grape_lead/admin see lead data, link, manual entry, close-for-them | Pass (sim) |
| A3 | Practice classified on the server (date, venue, switch); switch never reclassifies official rows | Pass (sim) |
| A4 | One open session; wrong check-in replaced with audit; start time kept | Pass (sim) |
| A5 | Flags: >200 m, poor GPS, no GPS, clock skew vs offline delay, kit used by two DCs, no start time, venue without GPS | Pass (sim) |
| A6 | Duplicate submits / retries create one record and one photo | Pass (sim) |
| A7 | EOD validation (hours 0–16, SD integer, damaged needs note, not before check-in, own session only) | Pass (sim) |
| A8 | 20 DCs submit + every phone retries once → 20 sessions | Pass (sim; mock lock is sequential — real parallel timing to measure on the test deployment) |
| A9 | Server errors on attendance actions logged to ATT/Errors; client camera errors logged | Pass (sim) |
| A10 | In-app camera only, stamped JPEG ≤ 200 KB, no file picker | Pass (sim UI, fake camera) |
| A11 | Offline: saved on phone, survives closing the app, sent when back online | Pass (sim UI) |
| A12 | Nothing off screen at 375 / 390 / 360 px (all attendance screens) | Pass (sim UI) |
| A13 | Real iPhone inside LINE: camera permission, GPS, check-in, EOD | **Not tested** (orientation 16 Dec) |
| A14 | Real Android inside LINE: same | **Not tested** |
| A15 | Expired LINE login during offline recovery (renew, then send) | Logic only — not tested on a device |
| A16 | Real Apps Script timing (check-in with photo, 20 at once) | **Not tested** — measure on the test deployment |
