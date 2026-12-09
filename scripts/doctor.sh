#!/bin/bash
# MFT - diagnostic de l'installation (macOS). Usage : npm run doctor
REPO="$(cd "$(dirname "$0")/.." && pwd)"
LABEL=com.MFT.program
AGENT="$HOME/Library/LaunchAgents/com.MFT.plist"
LOGS="$HOME/Library/Logs/MFT"
ok() { echo "  ✓ $1"; }
ko() { echo "  ✗ $1"; PROBLEM=1; }
PROBLEM=0

echo "Programme"
NODE="$(head -1 "$REPO/src/index.js" | sed 's/^#!//')"
if [ -x "$NODE" ]; then
	ok "Node : $NODE ($("$NODE" -v))"
else
	ko "Node introuvable à $NODE (première ligne de src/index.js). Node est ici : $(command -v node || echo '?')"
fi
[ -x "$REPO/src/index.js" ] && ok "src/index.js exécutable" || ko "src/index.js non exécutable : lancez npm run setup"
HANDLER="$REPO/scripts/mac-device-connect-daemon/xpc_set_event_stream_handler"
[ -x "$HANDLER" ] && ok "xpc_set_event_stream_handler exécutable" || ko "$HANDLER non exécutable"

echo "Configuration"
CONF="$HOME/Library/Application Support/MFT/conf.json"
[ -r "$CONF" ] && ok "$CONF" || ko "$CONF absent ou illisible : lancez npm run setup"
[ -e "$HOME/Documents/MFT/conf.json" ] && echo "  (l'ancien ~/Documents/MFT/conf.json n'est plus lu : éditez celui ci-dessus)"

echo "LaunchAgent"
if [ -f "$AGENT" ]; then
	ok "$AGENT"
	SCRIPT="$(plutil -extract ProgramArguments.1 raw "$AGENT" 2>/dev/null)"
	[ "$SCRIPT" = "$REPO/src/index.js" ] && ok "lance $SCRIPT" || ko "lance $SCRIPT au lieu de $REPO/src/index.js (dossier déplacé ?) : lancez npm run setup"
else
	ko "$AGENT absent : lancez npm run setup"
fi
if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then
	ok "chargé ($LABEL)"
else
	ko "non chargé : lancez npm run setup"
fi
[ -e /Library/LaunchDaemons/com.MFT.plist ] && ko "l'ancien LaunchDaemon est encore là : lancez npm run setup pour le supprimer"
pgrep -f "$REPO/src/index.js" >/dev/null && ok "MFT tourne en ce moment (pid $(pgrep -f "$REPO/src/index.js" | tr '\n' ' '))" || echo "  · MFT ne tourne pas en ce moment"

echo "Dernières lignes des logs ($LOGS)"
for f in MFT.stderr MFT.stdout; do
	if [ -s "$LOGS/$f" ]; then echo "  $f :"; tail -n 6 "$LOGS/$f" | sed 's/^/    /'; fi
done

echo
[ "$PROBLEM" = 0 ] && echo "Tout est en ordre : branchez le Twister." || echo "Corrigez les points ✗ ci-dessus."
