#!/bin/bash
# MFT - désinstallation (macOS). La configuration ~/Library/Application Support/MFT est conservée.

launchctl bootout "gui/$(id -u)/com.MFT.program" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/com.MFT.plist"
pkill -f "$(cd "$(dirname "$0")/.." && pwd)/src/index.js" 2>/dev/null
echo "✓ désinstallé (configuration conservée dans ~/Library/Application Support/MFT)"
