#!/bin/bash
# MFT - installation (macOS)
#   - copie la configuration dans ~/Documents/MFT (sans écraser une config existante)
#   - installe la commande /usr/local/bin/MFT
#   - installe le démon launchd qui lance MFT au branchement du Twister
# Usage : npm run setup   (ou ./scripts/install.sh)

set -e
REPO="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$EUID" -ne 0 ]; then
	CONF_DIR="$HOME/Documents/MFT"
	echo "→ dossier de configuration : $CONF_DIR"
	mkdir -p "$CONF_DIR"
	for f in conf.json base.mfs; do
		if [ -e "$CONF_DIR/$f" ]; then
			echo "  $f existe déjà : conservé (modèle dans $REPO/config/$f)"
		else
			cp "$REPO/config/$f" "$CONF_DIR/$f"
			echo "  $f copié"
		fi
	done

	echo "→ dépendances"
	(cd "$REPO" && npm install --omit=dev --ignore-scripts)

	exec sudo "$0" "$@"
fi

echo "→ commande /usr/local/bin/MFT"
chmod 755 "$REPO/src/index.js"
mkdir -p /usr/local/bin
ln -sfn "$REPO/src/index.js" /usr/local/bin/MFT
ln -sfn "$REPO/scripts/mac-device-connect-daemon/xpc_set_event_stream_handler" /usr/local/bin/xpc_set_event_stream_handler

echo "→ démon launchd"
PLIST=/Library/LaunchDaemons/com.MFT.plist
launchctl unload "$PLIST" 2>/dev/null || true
ln -sfn "$REPO/scripts/mac-device-connect-daemon/com.MFT.plist" "$PLIST"
chown -h root:wheel "$PLIST"
launchctl load "$PLIST"

echo "✓ installé. Logs : /tmp/MFT.stdout et /tmp/MFT.stderr"
