# MFT

Middleware Node.js pour le **Midi Fighter Twister**. Il ajoute des panneaux virtuels et des séquenceurs de gestes au contrôleur, sans modifier son firmware.

Le Twister envoie seulement ses rotations (mode relatif) et ses clics. MFT interprète ces messages, pilote les LED et envoie le résultat vers d'autres ports MIDI. Il démarre tout seul quand on branche le Twister et s'arrête quand on le débranche.

## Installation (macOS)

```sh
npm run setup        # config, LaunchAgent qui lance MFT au branchement du Twister
npm run remove       # désinstallation (la config est conservée)
npm run doctor       # vérifie l'installation si le Twister ne déclenche plus MFT
```

Aucun droit root n'est nécessaire. MFT est lancé par un **LaunchAgent** (`~/Library/LaunchAgents/com.MFT.plist`), donc dans votre session : c'est là que vit le serveur MIDI de macOS. Le plist est généré à l'installation à partir du modèle `scripts/com.MFT.agent.plist`. Relancez `npm run setup` si vous déplacez le dossier du projet ou si vous modifiez ce modèle.

Pour le lancer à la main : `npm start` (ou `MFT_LOG_LEVEL=debug npm start` pour voir tous les messages MIDI).
Une seule instance tourne à la fois. Si MFT tourne déjà, par exemple lancé par le LaunchAgent au branchement du Twister, la seconde s'arrête aussitôt en indiquant comment arrêter la première. Le verrou est le fichier `MFT.pid` du dossier de config ; s'il est resté après un plantage, il est ignoré.
Logs du LaunchAgent : `~/Library/Logs/MFT/MFT.stdout` et `MFT.stderr`, lisibles aussi dans l'app Console.

Le Twister doit être configuré avec `config/base.mfs` (Midi Fighter Utility) : encodeurs en mode relatif `Enc 3FH/41H`.

## Configuration

`~/Library/Application Support/MFT/conf.json` (ou le dossier indiqué par `MFT_CONFIG_DIR`). Modèle : `config/conf.json`. Pour l'ouvrir : `open ~/Library/Application\ Support/MFT`.

La config n'est plus dans `~/Documents` : macOS protège ce dossier, et le démon lancé au branchement n'a pas le droit de le lire.
Toutes les clés sont facultatives sauf `PANNELS`. Une erreur dans le fichier est signalée au démarrage, avec la clé en cause.

| Clé | Défaut | Rôle |
|---|---|---|
| `MIDI_DEVICE_NAME` | `"Midi Fighter Twister"` | port MIDI du Twister |
| `START_DELAY` / `WATCHDOG_INTERVAL` | `1000` | ms |
| `LOG_LEVEL` | `"info"` | `error`, `warn`, `info`, `debug` |
| `DISPLAY_INTERVAL` | `10` | ms minimum entre deux valeurs d'anneau envoyées au Twister, par encodeur (`0` = sans limite). N'affecte pas la sortie MIDI |
| `OSC_ENABLED` | `true` | interrupteur général de l'OSC |
| `OSC_OUT_ENABLED`, `OSC_OUT_HOST`, `OSC_OUT_PORT` | `true`, `"127.0.0.1"`, `3001` | envoi des valeurs du Twister : adresse IP et port de la machine qui reçoit |
| `OSC_IN_ENABLED`, `OSC_IN_HOST`, `OSC_IN_PORT` | `true`, `"127.0.0.1"`, `3000` | réception (pilotage des LED). `"127.0.0.1"` : depuis ce Mac seulement ; `"0.0.0.0"` : depuis le réseau |
| `BUTTON` | `{ DEBOUNCE: 15, DOUBLE_CLICK_DELAY: 250, LONG_PRESS_DELAY: 500 }` | ms |
| `SIDE_BUTTONS` | `{ "9": "PREV_PANNEL", "12": "NEXT_PANNEL", "10": "RESET" }` | boutons latéraux (CC canal 3) |
| `PANNELS` | — | liste de `{ type, midiDeviceName, midiChannel, COLOR: [r, g, b] }` |

Chaque panneau envoie ses encodeurs en CC 1 à 16 sur `midiChannel`, vers le port `midiDeviceName`. Plusieurs panneaux peuvent partager un port.

Si l'appareil n'est pas branché, MFT crée un port virtuel du même nom. Chaque seconde, il vérifie la liste des ports et bascule tout seul :
- un appareil branché après coup reçoit les messages à la place du port virtuel ;
- un appareil débranché est remplacé par un port virtuel.

À chaque bascule, la dernière valeur de chaque CC est renvoyée, pour que l'appareil se retrouve tout de suite dans l'état des encodeurs. Le nom doit correspondre exactement à celui que macOS affiche ; `npm run monitor` liste les ports.

## Panneaux

**RegularPannel** : 16 encodeurs simples. Un double-clic remet l'encodeur à 0.

**SequencerPannel** : chaque rangée suit le schéma `[Séquenceur, Contrôle, Contrôle, Séquenceur]`.

- Séquenceur, à l'arrêt ou en pause :
  - maintenir et tourner (au moins 3 crans) : enregistre une nouvelle boucle, qui démarre au relâchement ;
  - tourner : change la valeur à la main.
- Séquenceur, pendant la lecture (overdub) :
  - maintenir et tourner : punch-in. Les valeurs sont remplacées sur place, là où on les entend, tant qu'on maintient. L'encodeur passe au rouge ;
  - tourner : décale toute la boucle vers le haut ou le bas, modulo 128 (127 + 1 = 0) : la forme du mouvement est gardée, rien n'est écrasé contre 0 ou 127. L'encodeur passe à l'orange.
- Séquenceur, à tout moment :
  - clic : lecture ou pause ;
  - double-clic : arrête et efface la boucle ;
  - annuler : maintenir l'encodeur de contrôle et faire un clic court sur le séquenceur. L'annulation part au relâchement du séquenceur et touche la dernière modification (overdub, décalage ou nouvel enregistrement). Sans boucle, l'annulation ne fait rien ; le double-clic efface donc définitivement. Chaque clic suivant, le contrôle toujours maintenu, annule un niveau de plus, jusqu'à 32. La LED clignote brièvement à chaque annulation.
- En dessous de 3 crans, un appui compte comme un clic : les crans parasites sont ignorés.
- Contrôle :
  - tourner : vitesse (de ×8 plus lent à ×8 plus rapide) ;
  - maintenir et tourner : ordre de lecture (normal, inversé, ping-pong, aléatoire). La position part du milieu du mode en cours, et il faut 16 crans pour atteindre le bord de la zone et changer de mode. La valeur saute alors au milieu du mode atteint, si bien que chaque changement, dans un sens comme dans l'autre, demande 16 crans.

## OSC

### Envoi

MFT envoie vers `OSC_OUT_HOST:OSC_OUT_PORT`. `<p>` est le numéro du panneau, `<k>` celui de l'encodeur (0 à 15). Les valeurs sont des entiers de 0 à 127.

```
/pannel/<p>/knob/<k>/value      v        chaque valeur envoyée en MIDI : encodeurs, boucles jouées, contrôles
/pannel/<p>/knob/<k>/turn       inc      cran de rotation (+1 / -1)
/pannel/<p>/knob/<k>/press | release | click | doubleclick | longpress
/pannel/<p>/knob/<k>/state      s        séquenceur : stop | record | play | pause | punch | offset
/pannel/<p>/knob/<k>/order      o        séquenceur : NORMAL | REVERSE | PING_PONG | RANDOM
/pannel/<p>/knob/<k>/speed      v        séquenceur : vitesse (64 = normale)
/pannel/current                 p type   panneau affiché (au démarrage et à chaque changement)
```

Les boucles d'un panneau qui n'est pas affiché continuent d'envoyer leurs valeurs. Les gestes ne concernent que le panneau affiché.

### Réception (pilotage des LED)

Par défaut, MFT n'écoute que les messages venant de ce Mac. `<p>` peut aussi valoir `current` (le panneau affiché). Ces messages ne pilotent que l'affichage, jamais le MIDI.

```
/pannel/<p>/knob/<k>/value       v          anneau 0..127
/pannel/<p>/knob/<k>/color       r g b      0..255
/pannel/<p>/knob/<k>/hue         h          0..1
/pannel/<p>/knob/<k>/off
/pannel/<p>/knob/<k>/rgb/<anim>  [0..1]     none | strobe | pulse | brightness | rainbow
/pannel/<p>/knob/<k>/ring/<anim> [0..1]     none | strobe | pulse | brightness
```

## Architecture

```
src/
  index.js                 point d'entrée
  MidiFighterTwister.js    routage MIDI, panneaux, boutons latéraux, OSC, watchdog
  common/                  config, logger, MidiTools (ports partagés), Clock (ordonnanceur), tools
  Bases/                   Button, Pixel, Display, Knob, Pannel, OSCHelper, Enum
  CustomPannels/           RegularPannel, Sequencer/
```

Pour créer un panneau, il suffit d'hériter de `Bases/Pannel.js`, de brancher des comportements sur `this.knobs` puis d'exporter la classe dans `CustomPannels/index.js` :

```js
knob.bind({ turn: inc => ..., press: () => ..., click: () => ..., doubleClick: () => ... });
knob.value = 64; knob.color = [255, 0, 0]; knob.setRgbAnimation("pulse", 0.5);
this.out(knob.id, value);   // CC knob.id + 1 sur le canal du panneau
```

Événements des encodeurs :

- `turn` : rotation ;
- `press` et `release` : appui et relâchement, immédiats ;
- `longPress` : déclenché pendant l'appui ;
- `click` : clic simple, confirmé après le délai de double-clic ;
- `doubleClick` : double-clic.

`knob.button.swallowClick()`, appelé pendant un appui, empêche cet appui de produire `click` ou `doubleClick`. C'est utile pour les gestes combinés entre deux encodeurs.

Toute la gestion du temps passe par `common/Clock.js`. Les pas sont planifiés sur une horloge absolue et peuvent être annulés immédiatement.

Les erreurs restent locales (`common/guard.js`). Une erreur dans le traitement d'un message MIDI ou OSC ne fait échouer que ce message ; une boucle en erreur s'arrête seule, et les autres continuent. Chaque erreur est consignée dans `~/Library/Logs/MFT/MFT.stderr`, avec la pile d'appels complète à la première occurrence. Un dernier filet attrape ce qui passerait quand même. Seul un plantage natif de la librairie MIDI ne peut pas être rattrapé.

## Tests

```sh
npm test
```

Les tests utilisent une horloge simulée et un faux périphérique MIDI : le Twister n'a pas besoin d'être branché.
