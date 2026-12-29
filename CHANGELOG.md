# Changelog

## 0.7.20 / server 0.9.13 — internal staff choose to post
- Internal staff see "📢 โพสต์ในกลุ่ม" at check-in, EOD and EOD fix. Default off; on for supervisors (Bank). EOD follows the check-in's choice. DCs always post (no option).
- Sessions / EODs keep `posted` (TRUE/FALSE for internal, empty for DCs).
- 21:00 summary: internal staff count in the team total only for what they posted; never in the ranking. (Bank is internal: his posted days now count in the total.)
- Test fix: short-day test pinned to 18 Dec (date rot).

## 0.7.19 / server 0.9.12 — DCs fix their own EOD
- History row of today's sent EOD: "✏️ แก้ไข EOD (แก้ไขได้ถึง 23:59 น. ของวันนี้)" + fixes left. Form opens filled (hours, SD, kit, tasks + time per cycle, problems; Bank per camera). No short-day questions again.
- Up to 3 fixes, until 23:59 Bangkok of the EOD's day (Settings eodEditMax / eodEditUntil). Not after a lead fix. Server enforces.
- EOD row updated in place; first values kept in orig_json, edit_count / edited_at; Audit eod.self_edit. Camera hours and Task cycles rows of that EOD rewritten.
- Group: "✏️ แจ้งการแก้ไข EOD" with fix number, time and only what changed.

## 0.7.18 — wording
- "เพิ่มงานใหม่": พิมพ์เนื้องานตามที่ระบุใน task code ที่คุณปริ้นสำหรับ task stand (Benz). Client only.

## 0.7.17 / server 0.9.11 — type the task code
- "เพิ่มงานใหม่": DCs type the task code as printed (they have no platform access; copy-paste from the platform also failed for Bird). Any case, spaces or dashes are turned into the platform form (Packing pencil → packing_pencil, "A — B" → a__b) and shown before saving ("จะบันทึกเป็น: …"). Thai allowed. At least 3 characters.

## server 0.9.10 — footage → location by clip time
- A camera can visit two locations in one day (GR19/GR20: Winnergem morning, NSP afternoon). Task footage now goes to the visit (check-in → EOD) its first clip falls in, like the dashboard. Before, all of that day went to the last location. Server only.

## 0.7.16 / server 0.9.9 — DCs add new platform tasks from the EOD
- Under the task box: "เพิ่มงานใหม่จากแพลตฟอร์ม" (paste the exact platform name). Saved for everyone, put first in this location's list and picked in the empty row. Task list keeps who added it.
- Hint under the task box: tasks created today/yesterday may not be in the location list yet → "แสดงงานทั้งหมด", else add it.
- The add card is also in the work tab for every non-lead (leads: lead tab).

## 0.7.15 / server 0.9.8 — task list per location
- EOD dropdown shows only that location's tasks: its uploaded footage (pull "Task videos" × Camera hours, the dashboard's join) plus tasks DCs picked there, most filmed first. Last option "▾ แสดงงานทั้งหมด" opens the full list for a brand-new task. A location with no history shows the full list.
- Platform placeholders ("unknown") and test tasks (thtest…) are never offered.

## 0.7.14 / server 0.9.7 — task + time per cycle in the EOD
- EOD asks for at least one task (exact client platform names, shown readable; this location's tasks first) and its time per cycle (min + sec). "+ เพิ่มงาน" for more. No free text (Nene). Filled in from the last EOD at the same location.
- Supervisor: a task box under each team camera; "copy" also copies the tasks.
- Internal staff add new platform task names (paste the exact name) in the lead tab, or the work tab for internal staff who are not leads.
- Saved to ATT "Task cycles" (one row per task per EOD / per camera, room-aware). Task names = ATT "Task list" + the pull sheet's "Tasks" and "Task pipeline" tabs. The 1,000-cycle limit and overrides live in the dashboard.
- Older app versions without tasks are still accepted by the server.

## 0.7.13 / server 0.9.6 — room per team camera
- Supervisor EOD: each team camera has a room (Settings supRooms, default Ruam Saeng Silp 1 = WH-01, 2 = WH-02 with GR04–GR06). One check-in as before; Camera hours rows carry the camera's own venue. An older app version without the choice gets the default rooms.
- Shown only when the check-in venue is one of the rooms. Attendance, travel and group posts unchanged.

## 0.7.7 — instant check-in / EOD
- The group post goes out at once from the phone's data (~0.2 s) instead of after the server answers (~8 s). The server saves in the background; the app closes once it confirms. Server-only checks (exact distance etc.) still appear in the lead's review list (ต้องแก้). A rare server refusal after posting shows an error banner. Client only.

## 0.7.6 — supervisor posts again
- Bank (internal + SUP) check-in and EOD now post to the LINE chat the app was opened from (ร้านตามสั่ง), with the team-camera list. Other internal staff still never post. Client only.

## 0.8.3 — leaderboard week Mon–Sat, no one who left
- Weekly board = Monday–Saturday. On Sunday the staff post goes out only if someone worked (OT); its board shows the Mon–Sat just finished, Sunday hours in the "today" line only.
- People who left (HR Status Left / Resigned / Withdrawn, or past their Last day) are no longer ranked; their hours still count in the total.

## 0.8.2 — leads list privately (Gripper Venues Alert)
- The Vision Lab bot cannot stay in ร้านตามสั่ง (leaves at once, even with nothing forwarded to Mind). The 21:00 named list now goes as a private message from Gripper Venues Alert to every active grape_lead (Benz, Nene, Yu, Ann). Settings vlLeadsVia 'private' (default) | 'group'.
- The ✅ "nothing to check" line is not sent by default (saves the free plan's 300/month); vlLeadsOkMsg = true turns it on.
- Staff group posts (20:00 / 21:00) unchanged.

## 0.8.1 — keep Mind's bot out of the Grape groups
- Events from our two Grape groups (name contains vlStaffGroup / vlLeadsGroup) are no longer forwarded to Mind's script. Her bot left ร้านตามสั่ง as soon as it joined and greeted the staff group ("พิมพ์ สรุป"). All other events (her Guava groups, 1-on-1 chats, LINE Verify) are forwarded as before, byte-for-byte when none are ours.
- Only our two groups are saved (group name checked with LINE, cached 6 h).

## 0.8.0 — Vision Lab bot posts to the LINE groups (server only)
- **Shared bot:** the Vision Lab OA (Basic plan, Mind's provider) webhook points to our script; every event is forwarded unchanged to Mind's script first (VL_FORWARD_URL), so her Guava reminders keep working. Groups are saved when the bot joins, only after LINE confirms the bot is in them.
- **Token:** 15-min stateless token from channel ID + secret (VL_CHANNEL_ID / VL_CHANNEL_SECRET); Mind's long-lived token is not touched.
- **20:00 → staff group:** EOD reminder (no names), only if someone checked in without EOD.
- **21:00 → staff group:** today's filmed hours, check-in / EOD counts, full weekly leaderboard (Mon–today; supervisors counted in totals, not ranked).
- **21:00 → ร้านตามสั่ง:** named list: no check-in, no EOD, late, far from first venue; travel waiting for approval; link to the app. Nothing to check → one ✅ line.
- Each post once a day (1-min job, LINE retry key), never after 23:00. Settings: vlEnabled, vlRemindHm, vlPostHm, vlStopHm, vlStaffGroup, vlLeadsGroup. Editor helpers: vlPreview(), vlTestLeads().
- Off until the Script Properties are set and both groups are saved.

## 0.7.5 — no "late" at the 2nd venue
- Group check-in message at a DC's 2nd, 3rd… venue of the day no longer says "เข้างานสาย" (it was compared with the venue's 09:00 start). It shows "ร้านที่ 2 ของวัน" instead. Late is judged on the first venue only, as on the server (unchanged). Practice check-ins and a replaced check-in are not counted. Client only.

## 0.7.4 — OT from filmed hours, team-camera fixes, one-save review, small-screen fixes
- **OT rule (Benz, 17 Dec; recalculated from 17 Dec):** OT = filmed minutes over 5 h + 5 min for each full 25 min over (5 h 50 → 60 min). Filmed = sum of the day's EODs, lead-corrected hours count. Replaces "on site over 8 h = OT". Normal hours = on-site net up to 8 h (unchanged). Work day OT 1.5x; Sunday / holiday: normal 1x, OT 3x. Settings: otBasis (filmed | onsite), otBaseMin 300, otBlockMin 25, otBonusMin 5.
- **Fix a supervisor's team cameras:** in "แก้ชั่วโมงถ่าย / SD", supervisors are listed too; each team camera has hours / SD and a tick; untick = not used → removed from Camera hours (old values in Audit).
- **One save clears the row:** ให้ / ไม่ให้ค่าเดินทาง (one row or bulk) also offers "ปิดเรื่องอื่นของวันเดียวกันด้วย" (ticked): early leave etc. → รับทราบ, past end time → ตัดที่เวลาเลิก.
- iPhone: date / date-time fields (แก้ชั่วโมงถ่าย, แก้ค่าเดินทาง, บันทึกแทน, ปิดงานแทน) no longer run past the card.
- A field marked red clears as soon as it is changed (the DC picker stayed red after picking).
- Tests: lead tab with every section open + approvals tab checked at 320 px and 375 px.

## 0.7.3 — leads can correct hours / SD and override travel on any day
- **Fix filmed hours / SD (any lead):** ลงเวลา → หัวหน้า → "แก้ชั่วโมงถ่าย / SD": pick DC + date → each EOD shows what the DC sent; set new hours / SD + reason. The DC's numbers stay in filmed_hours / sd_cards; the correction goes to new columns fixed_hours / fixed_sd / fixed_by / fixed_at / fixed_reason; Camera hours follows; audited; DC history shows the fixed value.
- **Travel override on any day (Benz / Nene):** "แก้ค่าเดินทาง": pick DC + date → current status → allow / deny (reason) / clear. Works even after the day left the review queue.

## 0.7.2 — internal team code + covered buttons
- **Team code to join as internal:** one shared code, set or changed by an admin in Clock in → Lead (card "รหัสทีมงานภายใน"). Only a salted SHA-256 is kept in Script Properties; the code is never stored or logged in clear. 5 wrong tries per hour per LINE account, then blocked for an hour. No code set = nobody new can join. People already joined (Benz, Bank) are not asked.
- Approvals: the sticky save bar (and bulk bars) no longer cover the last card's buttons — the page gets room underneath.

## 0.7.1 — faster + a way out of every sheet
- **Late = no grace (Benz, 17 Dec):** start 09:00 → 09:00:59 on time, 09:01:00 late. Late loses travel, is flagged in review and shows ⚠️ in the group post. `lateAllowMin` is now whole minutes of grace (default and Settings value 0).
- Every sheet has ✕; tapping outside closes it, except sheets with typed input (EOD, reasons, close for). The confirm screen resets when closed.
- Check-in: the stamped photo uploads while the confirm screen is open; ยืนยัน only sends its id (falls back to sending the photo if needed). Measured before: 11 s on the phone.
- Lead decisions no longer rewrite Daily summary / Adecco hours in the request; a 1-minute trigger (attRecomputeJob) does it. Measured before: 13 s.
- Lead tab: lead data and review queue load at the same time; the last board shows at once from the phone. Users read once.
- keepWarm also warms attendance settings and venues. Run installSpeedTriggers once after deploy.

## 0.7.0 — internal clock-in + new name
- **Internal staff can clock in.** Any active app user who is not a DC (leads, runners, supervisors) taps "ลงเวลาสำหรับทีมงานภายใน" once and can then check in. No lead action and no consent tick are needed. The check-in is the same (GPS, live photo, EOD), and the kit is optional ("ไม่ใช้กล้อง").
- Internal records are saved in Sessions/EODs (DCs tab `type` = Internal, ID `INT-…`). They are **never** counted in Daily summary, Adecco hours, travel, absent or review, and they are **never posted to the DC group**. Leads see them on the board with a "ทีมงานภายใน" tag. The HR roster lists DCs only.
- A supervisor row (SUP) set to `type` = Internal (Bank) still reports team cameras in the EOD, and those go to Camera hours. It is no longer in the Daily summary.
- If a DC joins as internal by mistake, a lead can still link that LINE account to the DC row. The internal row is released (audited).
- Leads without a DC row now see the "ของฉัน" tab, so they can clock in.
- Lead board: the "ต้องตรวจ" chip now follows the review queue, so it clears after รับทราบ or a travel decision (it used to read the raw check-in flags and never cleared). A travel decision now shows on the review row ("ค่าเดินทาง: ได้").
- Snapshot times saved by Sheets as 1899 times (e.g. 09:17:56) are read back correctly (09:00).
- Rename: app title "Vision Lab Field App". Tab "ลงเวลา" / "Clock in", title "ลงเวลาเข้า-ออกงาน" / "Clock in / out".

## 0.6.0 — combined release (16 Dec review)
Everything open in one release: Phase 2 (hours, OT, travel allowance, review queue), the new group messages, the roster fixes, plus these fixes from the full review:
- Check-in lists **approved** Grape venues only. Pending venue leads (like the "TRUE" demo) can't be checked into.
- Hours and absence: test rows never count. People HR marks Not started / Resigned / Left / Withdrawn, or who have no start date or name, get no "absent" days. Days they did check in still count.
- Opened outside the group chat: the app offers LINE's share picker. If nothing gets posted, it says so honestly ("saved but not posted") instead of showing a plain "sent".
- Camera blocked twice: step-by-step iPhone and Android instructions, plus "ask your lead to enter it". Repeated identical errors are logged once per session.
- Check-in post also has a Ref. The "hours" line hides a missing end time instead of showing "?".
- Decisions recalculate once instead of twice (faster). Leftover link-card code is removed from the lead tab. The unlink link in the roster is less prominent.

## 0.5.11 — group messages
- Check-in and EOD posts are rewritten in Orange's structure, always in Thai. Each has the date, the DC with their ID, the venue ID and name, and the times. Check-in shows the start time with ✓ or late. EOD shows time on site, filmed hours, SD cards, camera and condition, tasks done, notes and a Ref.
- A **⚠️ ต้องตรวจ** section lists: late check-in (not on practice days), far from the venue with the distance, filmed hours more than time on site, and damaged kit. Flags come from the server's saved record, so they match the sheet.
- Server: the EOD record returns distance_m; the app config includes lateAllowMin and filmedLeewayMin.
## 0.5.10 (app only)
- Requests whose nickname doesn't match a Grape DC (e.g. Base, Bank) stay in the normal Waiting list too, so non-Grape staff can still be approved there.
## 0.5.10 (server)
- TEST rows in the DCs tab are always listed in the Grape DC list, so a spare LINE account (e.g. Bird) can be linked for testing.

## 0.5.9 — 2026-12-16 · one place to give access
- Review → Staff now opens with **Grape DCs**: one row per person in the HR sheet (Project Grape, managers excluded), showing their camera. For each row the lead picks that person's LINE request and taps Link, which also approves them. The request whose nickname matches is pre-selected. Grape requests are no longer repeated in the other-staff list.
- The assigned kit comes from the HR sheet's "Camera code" column (gr11 → GR11) on every HR sync. A DC can still pick another kit at check-in.
- Check in → Lead no longer has link cards or the DC list. It keeps today's board and the manual entry form.

## 0.5.8 — 2026-12-16
- EOD: filmed hours more than the time on site (check-in → EOD) plus 15 minutes (Settings `filmedLeewayMin`) → flag `filmed_over_span`. Still saved; it shows as ต้องตรวจ for leads.
- Second check-in of the day: if the DC already finished a venue today, a prompt asks before the camera opens, with stronger wording for the same venue.

## 0.5.7 — 2026-12-16 (server only)
- The Grape DC list skips managers (HR Team = Management; Settings `skipTeams`). Rows that are no longer Grape, were never linked and have no attendance are removed on the next HR sync. The TEST row is hidden from the lead screen unless it's linked.

## 0.5.6 — 2026-12-16 hotfix
- Every active user who opens the Grape link now gets the เข้างาน tab. Anyone not linked to a DC row yet sees "ask your lead to link you".
- Fix: staff already approved in the user list (projects = all) were missing from the lead's link list, so they could never be linked.
## 0.6.0 — Phase 2: hours, OT, travel allowance, review queue
- New `AttCalc.gs`. Every 15 minutes (syncJob) and after each lead decision, the server recalculates every official DC-day from projectStart and rewrites two tabs: **Daily summary** (one row per DC per day) and **Adecco hours** (per DC per Adecco period, 16th → 15th). Practice records never count.
- Hours: from max(first check-in, first venue start) to the final EOD, capped at the last venue's OT end, or its end time if there's no OT end. Time past the cap counts only after an approver approves it. Break: 1 h if the span is over 5 h. Mon–Sat: first 8 h normal, the rest OT 1.5x. Sunday and holidays (Settings `holidays`: 31 Dec, 1 Jan): first 8 h at 1x, the rest 3x.
- Travel allowance is judged on the first venue only. Lost when: late more than 1 min, any EOD missing, first check-in or first EOD over 200 m, first venue sent late offline or with a clock mismatch, or a missed workday. Pending when the first venue can't be checked (no start time, no GPS, manual entry). Leave and days off are N/A.
- Review queue in the lead tab. Leads tap OK on info items. Approvers (new role `grape_approver`: Benz, Nene) can approve extra OT, and give or refuse the travel allowance; a reason is required for both. Every decision goes to the Decisions tab and the Audit tab.
- Work schedule gets `work_end` and `ot_end` columns, read by header name, so column order doesn't matter. Each check-in now also records the venue's end and OT end times at that moment. DCs see the venue's hours on the check-in screen.
- Loading: no unstyled flash before app.css arrives.

## 0.5.5 (server) — 2026-12-15
- Work schedule stays current on its own: the 15-minute `syncJob` adds new Grape venues, fills a missing venue_id and refreshes venue names. It writes cell by cell and never touches `work_start`. (Before: only when a lead opened the lead tab.)
- `work_start` also accepts a Sheets time value, as a safety net. The sheet column is plain text with a 15-minute dropdown (05:00–22:00), strict.

## 0.5.3 (frontend) — 2026-12-15
- LINE's in-app browser kept old copies of the app files after an update, so phones could run a mix of old and new code (map first, tab jumping back). `index.html` now reads `version.json` (never cached) and loads every app file with `?v=<version>`. **Release step:** bump `version.json` together with `CLIENT_VERSION`.
- Fix: nothing was ever auto-posted to LINE. `canPost()` asked `liff.isApiAvailable('sendMessages')`, which LIFF does not support and answers false. Now: LIFF browser + opened from a chat (group / room / 1:1). This also turns on the venue form's automatic group post. If the app was not opened from a chat, ATT/Errors logs `client:post_skip` with the context type.

## 0.5.2 — 2026-12-15
- The check-in photo is posted to the LINE group with the summary. LINE only shows pictures from a public HTTPS link, so each check-in photo is set to "anyone with the link can view" (Settings `photoLinkPublic`, default true). If Google blocks public links, the text still posts and ATT/Errors logs `share_blocked`.
- A tab tapped while the app is still loading stays; sign-in and refresh no longer move you back to the map. A linked DC gets the check-in tab as soon as attendance data arrives.
- Map: automatic zooms no longer animate (leaving the map mid-animation threw an error).

## 0.5.1 — 2026-12-15 · fixes after the first phone test
- Check-in and check-out: the button shows a spinner while sending. After the server confirms, the summary is posted to the LINE group (from the DC's own LINE) and the app closes by itself. No signal: it stays saved on the phone, the app stays open, and the post goes out when it sends.
- Hours filmed is now picked as hours + minutes (two wheels, "รวม 6 ชม. 30 นาที"), also in the lead forms. No typing, no decimals.
- Grape link no longer flashes the map before the check-in tab (stale cache, sign-in renewal).
- Backend: dates read back from Sheets are compared as YYYY-MM-DD (Sheets turned them into dates, which broke "second venue" numbering and the lead's today board).

## 0.5.0 (frontend + backend) — 2026-12-15 · Grape attendance, Phase 1 (branch grape-attendance-phase1)
- New tab **🕘 เข้างาน** for linked Grape DCs and Grape leads (new role `grape_lead`). The Grape link (`?p=grape`) opens on it.
- **Check-in in 3 steps:** open → photo of the storefront in the app's own camera (no gallery) → confirm. The photo is stamped with name, kit, venue, time and GPS, shrunk on the phone (~30–200 KB). Start time = photo time.
- Nearest Grape venue suggested by GPS; two venues within 50 m (e.g. Ruam Saeng Silp 1/2) → the DC must pick. Over 200 m, poor/no GPS, clock skew (>5 min) and offline delay (>15 min) are flagged, never blocked.
- **One open venue at a time:** EOD (hours, tasks, SD count, kit OK/damaged + note, issues) closes it. Wrong check-in → "แก้ไข" replaces it; the old row is kept as `replaced`, the start time stays the original, audited.
- **Practice mode:** decided on the server (before 17 Dec, on 16 Dec, at True Digital Park, or the manual switch). Big banner, repeat sessions allowed, shown separately, never counted. The switch never reclassifies official rows.
- **Saved on the phone first** (outbox per LINE account): "บันทึกในเครื่องแล้ว" in ~50 ms, "ส่งแล้ว" only after the server confirms; retries on reopen / signal back. Tab badge counts unsent items.
- **Lead view:** today's board, link a LINE account to a DC (consent tick required; linking activates the account), kit and consent per DC, manual entry for camera/GPS/phone failures and "close for them" — reason required, audited.
- New restricted spreadsheet **Grape Attendance** (`setupAttendance()`): Settings, DCs (synced from the HR sheet, read-only), Sessions, EODs, Work schedule, Leave, Errors, Audit. Every record snapshots the venue start time and policy for Phase 2.
- Not in Phase 1: travel allowance, hours/OT, Needs-review queue, summary sheet, 22:00 alert + LINE OA, leads' post-summary button.

## 0.2.4 (frontend) + 0.2.3 (backend) — 2026-12-09
- Review tab split into 📍 สถานที่ / 👥 พนักงาน (badges show what's waiting), so neither list gets long.
- Staff list redesigned for many people: one compact row each, filters (รออนุมัติ / ใช้งานอยู่ / ระงับ / ทั้งหมด), name search when there are more than 6, "อนุมัติทุกคนที่รอ".
- Tap roles and actions for as many people as you like, then one "บันทึก N รายการ" button saves them all (new backend action decideUsers, one lock). Changed rows are highlighted; Cancel discards.
- Safety: nobody can remove their own admin role or disable themselves; the last active admin can't be removed or disabled.

## 0.2.3 (frontend + backend 0.2.2) — 2026-12-09
- 🔄 รีเฟรช button on the map: asks the server to re-read the Leads master now (new rows, new Google Maps links) instead of waiting for the 15-minute sync, then reloads. Any active user; throttled to once a minute for non-admins.

## 0.2.2 — 2026-12-09
- Fix: approving staff left the card in "waiting" with the approve button still showing. The list now redraws: the person moves to Active and a clear "✅ อนุมัติ <name> แล้ว · สิทธิ์: …" message shows.
- Role tick-boxes in plain Thai (อนุมัติสถานที่ / อนุมัติพนักงาน / แอดมิน (ทุกสิทธิ์)) with a hint; giving admin asks for confirmation.

## 0.2.1 — 2026-12-09
- Review decisions post to the LINE chat, like submissions: ✅ APPROVED / 📝 MORE INFO NEEDED (with the note and where to fix it) / ❌ NOT APPROVED (with the reason), tagging the sender by nickname. Posted automatically when the reviewer opened the app from the group; on a laptop the message is shown with a Copy button.

## 0.2.0 — 2026-12-09 (frontend + backend)
- **Duplicate check by phone number**: a new venue whose contact phone matches an existing venue is flagged ("same phone number"). Duplicate reasons are shown in plain Thai/English.
- **Storefront photo (optional)**: taken in the form, shrunk on the phone (≤1024 px JPEG), uploaded to a private Drive folder ("Gripper Venues photos"), viewable on the venue card and the review card. The LINE message says a photo is in the app.
- **"Mine" tab**: each staff member sees what they sent (last 60 days) and its status: waiting / more info needed / approved / not approved, with the reason.
- **"Ask for more info"** (reviewer): third choice next to approve/reject, with a note. The staff member sees it in Mine (badge) and at the top of the edit form, fixes and resends; the reviewer sees what was asked and that it was resent. Items waiting for staff are listed separately.
- **Call / LINE buttons** on the venue card and review card.
- **Follow-up date** on any venue (date + note), settable from the venue card or when approving. "Follow up" filter shows venues due within 7 days (overdue marked ⚠️).
- **Faster saving**: one sheet lookup per spreadsheet, header read together with data, audit rows written in one call, submission lookups by TextFinder. Sheet calls per new-venue save: 36 → 17. The form also warms the server when opened.
- **LINE push notifications (optional, off until set up)**: new/edited venue → venue approvers; approved / not approved / more info needed → the person who sent it. Needs a LINE Official Account (see README).
- New sheet columns are added automatically on first use (Venues: photo/follow-up; Changes: info note). No change to the Leads master.
- The frontend hides the new features until the backend reports them, so either side can go live first.
- Fixed: internal "_contributors" key no longer appears in the "Changed:" line of update messages.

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
