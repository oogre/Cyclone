# MFT

Middleware Node.js pour le **Midi Fighter Twister**. Il ajoute des panneaux virtuels et des séquenceurs de gestes au contrôleur, sans modifier son firmware.

Le Twister envoie seulement ses rotations (mode relatif) et ses clics. MFT interprète ces messages, pilote les LED et envoie le résultat vers d'autres ports MIDI. Il démarre tout seul quand on branche le Twister et s'arrête quand on le débranche.

## Installation (macOS)

```sh
npm run setup        # config dans ~/Documents/MFT, commande MFT, démon launchd
npm run remove       # désinstallation (la config est conservée)
```

Pour le lancer à la main : `npm start` (ou `MFT_LOG_LEVEL=debug npm start` pour voir tous les messages MIDI).
Logs du démon : `/tmp/MFT.stdout`, `/tmp/MFT.stderr`.

Le Twister doit être configuré avec `config/base.mfs` (Midi Fighter Utility) : encodeurs en mode relatif `Enc 3FH/41H`.

## Configuration

`~/Documents/MFT/conf.json` (ou le dossier indiqué par `MFT_CONFIG_DIR`). Modèle : `config/conf.json`.
Toutes les clés sont facultatives sauf `PANNELS`. Une erreur dans le fichier est signalée au démarrage, avec la clé en cause.

| Clé | Défaut | Rôle |
|---|---|---|
| `MIDI_DEVICE_NAME` | `"Midi Fighter Twister"` | port MIDI du Twister |
| `START_DELAY` / `WATCHDOG_INTERVAL` | `1000` | ms |
| `LOG_LEVEL` | `"info"` | `error`, `warn`, `info`, `debug` |
| `OSC_ENABLED`, `OSC_IN_PORT`, `OSC_OUT_PORT` | `true`, `3000`, `3001` | OSC |
| `BUTTON` | `{ DEBOUNCE: 15, DOUBLE_CLICK_DELAY: 250, LONG_PRESS_DELAY: 500 }` | ms |
| `SIDE_BUTTONS` | `{ "9": "PREV_PANNEL", "12": "NEXT_PANNEL", "10": "RESET" }` | boutons latéraux (CC canal 3) |
| `PANNELS` | — | liste de `{ type, midiDeviceName, midiChannel, COLOR: [r, g, b] }` |

Chaque panneau envoie ses encodeurs en CC 1 à 16 sur `midiChannel`, vers le port `midiDeviceName`. Si ce port n'existe pas, MFT crée un port virtuel du même nom. Plusieurs panneaux peuvent partager un port.

## Panneaux

**RegularPannel** : 16 encodeurs simples. Un double-clic remet l'encodeur à 0.

**SequencerPannel** : chaque rangée suit le schéma `[Séquenceur, Contrôle, Contrôle, Séquenceur]`.

- Séquenceur :
  - maintenir et tourner (au moins 3 crans) : enregistre un geste, qui boucle au relâchement. En dessous de 3 crans, l'appui compte comme un clic ;
  - clic : pause ou lecture ;
  - double-clic : arrête et efface.
- Contrôle :
  - tourner : vitesse (de ×8 plus lent à ×8 plus rapide) ;
  - maintenir et tourner : ordre de lecture (normal, inversé, ping-pong, aléatoire).

## OSC

`<p>` est un numéro de panneau ou `current` (le panneau affiché), `<k>` un numéro d'encodeur (0 à 15).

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

Toute la gestion du temps passe par `common/Clock.js`. Les pas sont planifiés sur une horloge absolue et peuvent être annulés immédiatement.

## Tests

```sh
npm test
```

Les tests utilisent une horloge simulée et un faux périphérique MIDI : le Twister n'a pas besoin d'être branché.
