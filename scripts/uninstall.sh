#!/bin/bash
# MFT - désinstallation (macOS). La configuration ~/Documents/MFT est conservée.

if [ "$EUID" -ne 0 ]; then
	exec sudo "$0" "$@"
fi

launchctl unload /Library/LaunchDaemons/com.MFT.plist 2>/dev/null
rm -f /usr/local/bin/MFT
rm -f /usr/local/bin/xpc_set_event_stream_handler
rm -f /Library/LaunchDaemons/com.MFT.plist
killall MFT 2>/dev/null
echo "✓ désinstallé (configuration conservée dans ~/Documents/MFT)"
