#!/bin/sh
# Builds apps-script/dist/Code.gs: all backend files in one file, to paste into the Apps Script editor.
cd "$(dirname "$0")/.." || exit 1
for f in Core Db Auth Main Venues Master Approvals Sync Maps Admin Setup Attend AttCalc Bot Transport Verified Tasks EodEdit; do grep -v "^if (typeof module !== .undefined.) module.exports = CORE;$" apps-script/$f.gs; done > apps-script/dist/Code.gs
cp apps-script/appsscript.json apps-script/dist/appsscript.json
