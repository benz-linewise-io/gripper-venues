# Changelog

## 0.1.9 — 2026-12-09
- Venue contact: name and phone number are required for new venues; LINE ID stays optional. When editing an existing venue they are required only if the contact is changed, so older venues without a contact can still get quick updates (e.g. GPS).

## 0.1.8 — 2026-12-09
- Tutorial: the finger now taps the project, then moves to the province.
- Tutorial: the approver-only "Review tab" step is replaced, for everyone, by "authorized personnel review and validate what you send — you don't need to check it yourself".
- Venue contact person: new section with owner/person in charge, phone number (format checked) and LINE ID. Saved in the master's existing "Venue contact" column as "Name · Tel 08x · LINE id" (no master column change). Old free-text contacts are split into name/phone automatically when edited; the phone is tappable on the venue card.

## 0.1.7 — 2026-12-09
- App left open: the LINE sign-in (about 1 hour) is renewed quietly a few minutes before it runs out, never while someone is typing. The app comes back to the same screen and the typed form is restored. If renewal fails twice it stops and shows a clear message instead of looping.
- Map data refreshes when you come back to the app and every 5 minutes while it is open (not while filling the form).

## 0.1.6 — 2026-12-09
- Save now opens a "check before sending" sheet: a preview of the LINE message plus a note that it posts to the group automatically and can be edited later.
- While saving, a full-screen progress view shows the step, a seconds counter, and a "still working" note after 15 seconds.
- The LINE message posts right after the save; the map refreshes afterwards in the background (the wait before posting is shorter). The LINE post gives up after 12 seconds and offers retry/copy.

## 0.1.5 — 2026-12-08
- Thai text revised by the team; app name "Gripper Venues" in both languages.
- Form: essentials first (name, project, province, GPS, tasks); paste-link/pin and optional fields folded away; no duplicate title.
- Map refits after data loads unless the user moved it; "My location" is the first filter pill; wider search on phones (sign-out on desktop only).
- GPS wording: "ได้รับพิกัดแล้ว" when captured, "บันทึกพิกัดแล้ว" only after the server saved it.
- Edit conflict: everything typed is kept, and the other person's changes are listed before saving again.
- Sign-up wait text no longer promises approval on the first day.

## 0.1.4 — 2026-12-08
- Map screen redone in the Orange layout: slim green bar (project picker, search, TH|EN, help), one thin row of filter pills, fixed map, and only the list scrolls. Compact numbered cards that open in place; numbered pins match the list.
- Picking a province, project, status, task type or search zooms the map to those venues ("Show all" button too).
- Big TH | EN switch in the top bar.
- First-login animated walkthrough (6 steps, TH/EN, approvers get an extra Review step); "?" replays it.
- Fix: province list now refreshes when venue data arrives.

## 0.1.3 — 2026-12-08
- GPS from Maps links that hold only a place name (maps.app.goo.gl, share.google): the place text is geocoded with the built-in Apps Script geocoder; venues with an address but no link are geocoded too. Area-level results are rejected; all such pins are marked unverified.

## 0.1.2 — 2026-12-08
- No per-person project limit: staff request access with a nickname only; approved staff see all Gripper venues and tag any project per venue. Group links still set the default filter.

## 0.1.1 — 2026-12-08
- "All" now means every Project Gripper project (Guava, Grape, Rose). Rose added to Config.
- All 77 provinces can be approved: provinces outside Bangkok area / Ubon / Sakon go to an "Other provinces" master tab with OTH- IDs (`addOtherProvincesTab()`).
- Staff approvers set per deployment (no names in code).
- LINE post ends with a configurable plain-text reviewer name (LIFF can't send real mentions).

## 0.1.0 — 2026-12-08 (first draft, for review)
- Map and nearby list (Leaflet) with search, filters, "you are here?", straight-line distances and a no-GPS list.
- Add or update a venue: GPS from the phone, a Maps link or a map pin; projects Guava, Grape or All; task checklist per project (posture, movement, spot); drafts kept on the device; duplicate warning.
- Saves confirmed by the server, with idempotent retries; the LINE group post is sent only after the save is confirmed; Copy message as a fallback on any device.
- Review: approve or reject venues against the Leads master (old vs new values, conflict check, safe retry, formulas and Rose kept); approve or disable staff.
- Staff registry with roles; every call checks the LINE token and the registry on the server.
- 15-minute master sync, Maps link resolver, health record, daily backup.
- Laptop layout, which removes the phone-only block from the Orange pages. TH/EN.
