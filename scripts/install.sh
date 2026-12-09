#!/bin/bash
# MFT - installation (macOS), sans droits root.
#   - copie la configuration dans ~/Library/Application Support/MFT (sans écraser
#     une config existante ; reprend celle de l'ancien emplacement ~/Documents/MFT)
#   - installe le LaunchAgent qui lance MFT au branchement du Twister
#   - supprime l'ancien LaunchDaemon s'il existe (mot de passe demandé une seule fois)
# Usage : npm run setup   (ou ./scripts/install.sh)
# À relancer si le dossier du projet est déplacé ou si le modèle scripts/com.MFT.agent.plist change.

set -e
REPO="$(cd "$(dirname "$0")/.." && pwd)"
LABEL=com.MFT.program
AGENT="$HOME/Library/LaunchAgents/com.MFT.plist"
LOGS="$HOME/Library/Logs/MFT"
DOMAIN="gui/$(id -u)"

if [ "$EUID" -eq 0 ]; then
	echo "Ne lancez pas ce script avec sudo : MFT s'installe pour votre utilisateur." >&2
	exit 1
fi

echo "→ configuration : $HOME/Library/Application Support/MFT"
CONF_DIR="$HOME/Library/Application Support/MFT"
OLD_DIR="$HOME/Documents/MFT" # ancien emplacement, illisible pour le démon
mkdir -p "$CONF_DIR"
for f in conf.json base.mfs; do
	if [ -e "$CONF_DIR/$f" ]; then
		echo "  $f existe déjà : conservé (modèle dans $REPO/config/$f)"
	elif [ -e "$OLD_DIR/$f" ]; then
		cp "$OLD_DIR/$f" "$CONF_DIR/$f"
		echo "  $f repris de $OLD_DIR"
	else
		cp "$REPO/config/$f" "$CONF_DIR/$f"
		echo "  $f copié depuis le modèle"
	fi
done

echo "→ dépendances"
(cd "$REPO" && npm install --omit=dev --ignore-scripts)
chmod 755 "$REPO/src/index.js" "$REPO/scripts/mac-device-connect-daemon/xpc_set_event_stream_handler"

if [ -e /Library/LaunchDaemons/com.MFT.plist ] || [ -L /usr/local/bin/MFT ] || [ -L /usr/local/bin/xpc_set_event_stream_handler ]; then
	echo "→ suppression de l'ancien LaunchDaemon (mot de passe administrateur, une seule fois)"
	sudo launchctl bootout "system/$LABEL" 2>/dev/null || sudo launchctl unload /Library/LaunchDaemons/com.MFT.plist 2>/dev/null || true
	sudo rm -f /Library/LaunchDaemons/com.MFT.plist /usr/local/bin/MFT /usr/local/bin/xpc_set_event_stream_handler
fi

echo "→ LaunchAgent : $AGENT"
mkdir -p "$(dirname "$AGENT")" "$LOGS"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
sed -e "s|__REPO__|$REPO|g" -e "s|__LOGS__|$LOGS|g" \
	"$REPO/scripts/com.MFT.agent.plist" > "$AGENT"
plutil -lint "$AGENT" >/dev/null
launchctl bootstrap "$DOMAIN" "$AGENT"

echo
bash "$REPO/scripts/doctor.sh"
