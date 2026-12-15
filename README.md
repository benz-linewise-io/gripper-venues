# Gripper Venues (Guava / Grape)

A LINE LIFF app, which also works on a laptop, for recording and mapping venue leads for Project Guava and Project Grape.
Staff add and update venues. A venue approver reviews each new venue or change, and on approval the app writes it into the **Leads master** sheet.
Version **0.1.0**. See CHANGELOG.md.

- **Frontend:** this repo's root folder on GitHub Pages (`index.html`, `app.js`, `app.css`, `i18n.js`, `config.js`, `mock.js`). Vanilla JavaScript, Leaflet 1.9.4 with OpenStreetMap tiles, and the LINE LIFF SDK v2.
- **Backend:** `apps-script/`. A **standalone** Apps Script project deployed as a web app. Sheet editors can't see or change the code.
- **Data:** two Google Sheets created by `setup()`:
  - **DB**: venues, tasks and changes. Shared with the ops team (edit).
  - **ADMIN**: staff registry, config, audit log and health. App owner only.
- **Demo:** open `index.html?mock=1`. It uses invented data and sends nothing.
  - Add `&as=staff` to see the staff view, `&as=new` for a first-time user, and `&client=1` to simulate opening it inside LINE.

## How it works
```
Phone (LINE) / laptop (Chrome)
  └─ liff.init → LINE login → ID token (kept in memory only)
  └─ POST text/plain JSON {action, idToken, …} ──► Apps Script web app (Execute as owner, access: Anyone)
                                                     ├─ verifies the token with api.line.me/oauth2/v2.1/verify
                                                     ├─ checks ADMIN/Users: status=active, roles, projects
                                                     ├─ DB sheet (venues, tasks, changes)
                                                     └─ Leads master: written ONLY when an approver approves
Every 15 min: syncJob   → copies the master into DB, reads GPS from Maps links, records health
Daily 02:00:  backupJob → copies DB and ADMIN to the backup folder (keeps 14 days), deletes old idempotency rows
```
The web app has to allow "Anyone", because LINE users have no Google account. Security comes from the checks above, which run on **every** call.

## Roles
| Role | Can |
|---|---|
| staff | See venues for their projects; add and update venues |
| user_approver (supervisors) | Approve or disable staff (staff role only) |
| venue_approver (venue owner + one backup) | Approve or reject venues and changes. This is the only path that writes to the master |
| admin (app owner) | Everything, including granting approver roles and running a manual sync |

A first sign-in creates an **access request**. That person sees no venue data until a user approver activates them in 📋 Review.

## Source of truth
| Field | Owner | Written to the master? |
|---|---|---|
| Venue ID, name TH/EN, City, Projects, Industry, Environment type, Status, Venue contact, Address, Google Maps | **Leads master** | Only on approval. The approver sees a comparison of old and new values first |
| Task types, Example tasks | Leads master | On approval, **append only**: nothing is ever removed |
| Notes | Leads master | On approval, **append only**, as a line starting `[App date nickname]` |
| Projects | Leads master | The app sets Guava, Grape and Rose (all Project Gripper). Choosing **All** writes every project in Config: "Grape, Guava, Rose". Tags a user isn't allowed to change are always kept |
| Lead (our side) | Leads master | Set to the submitter's nickname for new venues |
| GPS (lat, lng, source, accuracy, time, verified) | **App** (DB/Venues) | No. A Google Maps link is proposed if the master has none |
| Venue tasks (project, type, name, posture, movement, spot) | **App** (DB/VenueTasks) | Only the type and name are appended, as above |
| Task catalog | **App** (DB/TaskCatalog) | No |
| Approval status (pending_new, approved, rejected) | **App** | No. This is separate from the operational Status |
| Formula columns (Total payment, Days, Max operator-hours) | Master formulas | **Never written.** New rows copy formulas, formatting and validation from the row above |

The app's own copy of master fields is refreshed every 15 minutes. Proposed changes live in DB/Changes until someone approves or rejects them.

## Data schema
**DB sheet**
- **Venues:** `uuid` (permanent), `master_id` (Venue ID, empty until approved), `master_tab`, `name_th`, `name_en`, `region`, `projects` (guava,grape), `industry`, `environment_type`, `task_types`, `example_tasks`, `op_status`, `approval_status`, `pending_change`, `lead`, `contact`, `address`, `maps_url`, `notes`, `lat`, `lng`, `gps_source` (gps/link/map/manual), `gps_accuracy_m`, `gps_at`, `gps_by`, `gps_verified`, `link_state`, `link_attempts`, `link_checked_url`, `in_master`, `master_synced_at`, `created_by`, `created_at`, `updated_by`, `updated_at`, `version`
- **VenueTasks:** `uuid`, `venue_uuid`, `project`, `task_type`, `task_name`, `catalog_uuid`, `posture`, `movement`, `spot`, `active`, plus created/updated fields and `version`
- **TaskCatalog:** `uuid`, `task_type`, `name`, `name_norm` (used to prevent duplicates), `projects`, `active`, `created_by`, `created_at`
- **Changes:** `uuid`, `submission_id`, `venue_uuid`, `kind` (new/update), `proposed_json`, `base_json` (the values the proposer saw, used for conflict checks), `status` (pending/approving/approved/failed/rejected), `decision_reason`, `target_master_id`, `target_tab`, `attempts`, `error`, `created_by`, `created_at`, `decided_by`, `decided_at`, `version`

**ADMIN sheet**
- **Users:** `line_user_id`, `display_name`, `nickname`, `roles`, `projects`, `status` (requested/active/disabled), `requested_at`, `decided_by`, `decided_at`, `last_seen_at`, `notes`
- **Config:** each key holds a JSON value: `projects`, `taskTypes`, `statuses`, `environmentTypes`, `defaultStatus`, `master`, `staleAfterMin`, `hereRadiusM`, `duplicateRadiusM`, `verifiedAccuracyM`, `backupKeep`
- **RegionMap:** all 77 provinces (TH/EN), each with a master tab and Venue ID prefix. Bangkok and its neighbouring provinces → Bangkok tab, BKK-. Ubon → UBON, UBN-. Sakon Nakhon → SNO, SKN-. Every other province → an "Other provinces" tab, OTH-. That tab is added to the master once with `addOtherProvincesTab()`, with the venue owner's OK; until then, approvals for those provinces show a clear message
- **Audit:** ts, actor (LINE user ID), action, entity, id, before, after, outcome. Contains no tokens
- **Submissions:** idempotency keys, kept 30 days
- **Health:** last_sync_ok, sync_error, pending counts, last_error, last_backup_ok

All timestamps are ISO 8601 in Asia/Bangkok time (+07:00). All columns are plain text, so Sheets never auto-converts a value.

## Reliability rules
- **No duplicate saves:** each entry gets a `submissionId` (a UUID) before it's sent. Retries and double taps reuse it, and the server returns the first result instead of saving again.
- **Success only after confirmation:** the app says "saved" only after the server answers. If the network drops mid-send, the app asks `submissionStatus` before showing anything.
- **LINE posts only after the save:** a post to the group is attempted after the save is confirmed. If posting fails, the venue stays saved and the app offers Retry and Copy.
- **Drafts are kept:** unsent entries stay in this device's localStorage and are restored on reopen. They never contain the token.
- **Version checks:**
  - Saving an update with a stale `baseVersion` returns a conflict, and the form reloads the latest data.
  - Approving checks the master again for manual edits since the proposal. Overwriting them needs an explicit confirmation.
- **Safe approval retries:** the Venue ID is reserved before the row is written. A retry after a half-finished approval finds the row it already wrote and reuses it.
- **Master safety:**
  - If the master's columns change, sync and approvals stop, Health shows the error, and the last good data stays.
  - A venue missing from the master is flagged `in_master = FALSE`, never deleted.
- **Input checks:**
  - All input is validated on the server.
  - Text starting with `= + - @` is stored as plain text, which blocks formula injection.
  - Only https links are accepted.
  - Maps short links are followed only on Google hosts, with at most 5 redirects and 3 tries per link. A link that fails is never re-tried until it changes.

## Setup (test first, then production)
1. **Copy the Leads master.** In Drive, File → Make a copy. Use the copy for all testing.
2. **Create the Apps Script project.** Go to script.google.com → New project, named "Gripper Venues API" and owned by the app owner's company account. Paste every file in `apps-script/`. Turn on "Show appsscript.json" and paste that file too.
3. **Set Script Properties** (Project settings → Script properties):
   - `MASTER_ID`: the ID of the **copy**.
   - `LINE_CHANNEL_ID`: `2011743278`.
   - `BACKUP_FOLDER_ID`: a private Drive folder.
4. **Run `setup()`.** Run it once and accept the permissions. It creates the DB and ADMIN sheets, the tabs, the config and the triggers.
5. **Deploy the web app.** Deploy → New deployment → Web app: Execute as **Me**, Who has access **Anyone**. Copy the `/exec` URL.
6. **Create the LIFF app.** In LINE Developers → channel 2011743278 → LIFF → Add:
   - Size: Full.
   - Endpoint: `https://benz-linewise-io.github.io/gripper-venues/`.
   - Scopes: `openid`, `profile`, `chat_message.write`.
   - Copy the LIFF ID.
7. **Set up GitHub.** In the repo `benz-linewise-io/gripper-venues`, put the LIFF ID and `/exec` URL into `config.js`. Push, then Settings → Pages → Deploy from branch `main`, root folder.
8. **First sign-in.** Open `https://liff.line.me/<LIFF_ID>?p=all` and request access with your nickname. In the editor, run `makeAdmin('<your nickname>')`.
9. **Grant roles.** In 📋 Review, grant the venue owner `venue_approver` and `user_approver`, and grant supervisors `user_approver`.
10. **Share the DB sheet** with the ops team as editors. Every tab shows an "edit in the app" warning. **Don't share ADMIN.**
11. **Group links:**
    - Guava group: `https://liff.line.me/<LIFF_ID>?p=guava`
    - Grape group: `https://liff.line.me/<LIFF_ID>?p=grape`
    - Office and laptop: `…?p=all`
12. **Go live:** after the test checklist passes, change `MASTER_ID` to the real Leads master and run `syncJob` once. The owner account needs **edit** access to the real master.

## Release, rollback and recovery
- **Frontend:** bump `CLIENT_VERSION` **and** `version.json` (phones load app files with `?v=` from version.json, so LINE's browser never runs stale code). **Rollback** with `git revert` and push; Pages republishes in about a minute. Data is untouched.
- **Backend:** Deploy → Manage deployments → Edit → New version. **Rollback** with Manage deployments → Edit → pick the previous version. The URL stays the same and all sheet data is kept.
- **Restoring data:** daily copies are in the backup folder. To restore one tab, copy its rows from the backup into DB or ADMIN. Don't replace whole files, or the IDs change.
- **Leads master mistakes:** use the master's own Version history. Every write is in ADMIN/Audit with before and after values.
- **Stopping all writes to the master at once:** set the Script Property `MASTER_ID` to an empty sheet copy, or remove the `venue_approver` role from everyone.

## Troubleshooting
| Symptom | Check |
|---|---|
| "Data may be out of date" | ADMIN/Health `sync_error`. Usually a renamed column in the master; restore the header name |
| Approve says "No master tab/prefix" | Fill `master_tab` and `id_prefix` for that province in ADMIN/RegionMap |
| A staff member sees nothing | ADMIN/Users: status `active` and at least one project |
| Not posted to LINE | The page was opened outside a LINE chat, or on a laptop. Use Copy message |
| Login loop on a laptop | Third-party cookies or popups are blocked. Allow access.line.me |
| "Server is busy" | Many saves at the same moment. The app keeps the entry, so tap Try again |

## Staff onboarding (one minute)
1. Tap the link in your project's LINE group → enter your nickname → **Request access**.
2. Your supervisor approves you in 📋 Review. Then tap **Check again**.
3. **🗺️ Map:** search, see nearby venues, get directions. At a venue, tap **I'm at this venue — save GPS**.
4. **📍 Add / update:** name → project → province → **Use my current location** (standing at the venue) → add tasks (type, task, standing or sitting, stationary or moving around) → **Save**. The app posts to the group automatically.

## Known limitations
- `liff.sendMessages` only works inside a LINE chat. On a laptop the app shows Copy message instead.
- LIFF can't send a real @mention (LINE supports only plain text messages there). The post can end with a plain-text name, set by Config `reviewerMention`, but this doesn't notify anyone. Approvers see the count on the 📋 Review tab.
- Some `share.google` links can't be read automatically. Those venues show "No GPS yet" until someone captures GPS on site.
- Sheets as a database suit around 50 staff and a few thousand venues. Saves are serialised with a lock.
- OpenStreetMap tiles are a free community service with a fair-use policy. This light internal use is within it.
- Removing a task in the app doesn't remove it from the master's Task types or Example tasks. Edit those by hand if needed.
- A Content-Security-Policy header isn't set yet, because it first has to be tested with LINE login on real devices. This is P1.

## Personal data
- **ADMIN/Users** holds LINE user IDs, display names and nicknames. Access: app owner only.
- **Audit** keeps actor IDs. Suggested retention: 1 year, then delete rows older than that.
- **Submissions** rows are deleted after 30 days.
- Venue contacts are business contacts and live in DB, like the master.

## Tests
- `node tests/core.test.js`: validation, injection guard, link safety, Projects merge, ID generation, duplicate detection.
- `node tests/backend.test.js`: the full backend against simulated Google services and a copy of the master's layout.
- `python3 tests/ui_smoke.py <leaflet-dist-dir> <screenshots-dir>`: the UI in demo mode, on phone and desktop.
- See `TEST_CHECKLIST.md` for the release checklist and current status.


## LINE notifications (optional)
Pushes to approvers (new/edited venue) and to the sender (approved / not approved / more info needed).
1. In LINE Developers, under the **same provider** as the LIFF login channel, create a LINE Official Account and enable the Messaging API (so user IDs match).
2. Issue a long-lived **channel access token** and save it in Apps Script → Project Settings → Script Properties as `LINE_MSG_TOKEN`. Never put it in the sheets or in GitHub.
3. Ask approvers and staff to add the Official Account as a friend (LINE only delivers pushes to friends).
Without `LINE_MSG_TOKEN` nothing is sent and nothing else changes. Delivery failures are recorded in ADMIN → Health (`last_notify_error`).

## Storefront photos
Saved in a private Drive folder "Gripper Venues photos" (created on first upload, ID in Script Property `PHOTO_FOLDER_ID`). The app shows them only to signed-in staff who can see the venue. They are not written to the Leads master.


## Grape attendance (0.5.0, Phase 1)
Tab **🕘 เข้างาน**, shown to linked Grape DCs and Grape leads (role `grape_lead`). Spec: Project Grape › `claude/grape-attendance-eod-spec.md`.

**Setup (test first):**
1. Make a **copy** of the HR employee sheet (tab "All TH Employees"). Script Property `EMP_ID` = the copy's ID.
2. Paste `apps-script/dist/Code.gs`, run `setupAttendance()`. It creates **Grape Attendance (restricted)** and sets `ATT_ID`. Share it only with Benz, Nene, Yu, Ann.
3. Photos go to a private Drive folder "Grape Attendance photos (restricted)" (`ATT_PHOTO_FOLDER_ID`), owner-only. Practice photos are named `practice_*`; `attPrunePhotos()` deletes them after 7 days.
4. Give leads the role **หัวหน้า Grape (เข้างาน)** in 📋 อนุมัติ › พนักงาน (admin only).
5. Deploy a new version. The frontend shows the tab only when the backend reports the `attend` feature.

**Settings tab (JSON values):** `projectStart`, `practiceDates`, `practiceForce`, `practiceVenues` (True Digital Park, start 09:00, 400 m), `kits` (GR01–GR20), `gpsRadiusM` 200, `branchPickM` 50, `gpsPoorAccM` 100, `clockSkewMin` 5, `offlineFlagMin` 15, `lateAllowMin` 1, `lateFlagMin` 15, break/OT values for Phase 2. Changes apply within 5 minutes; each record keeps the values it was saved with.

**Venue start times:** Nene types them in Grape Attendance › **Work schedule** (`venue_uuid`, `work_start` HH:MM). Not written to the Leads master.

**Known limits:** camera access inside LINE on iPhone depends on the LINE app/iOS version (help screen + lead manual entry if blocked). The outbox only sends while the app is open. Practice and official use the same screens; the server decides which is which.
