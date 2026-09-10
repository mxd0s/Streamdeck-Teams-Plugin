#!/bin/bash
# Double-click in Finder to open the macOS privacy panes Teams Live needs.
set -euo pipefail

osascript <<'APPLESCRIPT'
display dialog "Teams Live needs two macOS permissions:

1) AUTOMATION
   System Settings → Privacy & Security → Automation
   → find “Elgato Stream Deck” (or “node”)
   → enable “System Events”

2) ACCESSIBILITY
   Privacy & Security → Accessibility
   → enable “Elgato Stream Deck”

Then quit Stream Deck completely (Cmd+Q) and reopen it.

The settings panes will open next." buttons {"OK"} default button 1 with title "Teams Live — Permissions"
APPLESCRIPT

open "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation" || true
sleep 1
open "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility" || true

echo ""
echo "Enable Automation → System Events for Stream Deck, then restart Stream Deck."
read -r -p "Press Enter to close…"
