/*----------------------------------------*\
  MFT - Display.js
  Les LED physiques du Midi Fighter Twister.

  Un seul Display existe ; chaque panneau a ses propres Pixel (état
  virtuel), et seul le panneau actif écrit dans le Display.

  Implémentation MIDI du Twister (entrée MIDI, numéro = encodeur 0..15) :
    canal 0 : valeur de l'anneau (0..127)
    canal 1 : couleur RGB (0 = couleur inactive, 1..126 = teinte, 127 = couleur active)
    canal 2 : animations
               RGB     : 0 aucune, 1-8 strobe, 9-16 pulse, 17-47 luminosité, 127 arc-en-ciel
               anneau  : 48 aucune, 49-56 strobe, 57-64 pulse, 65-95 luminosité
\*----------------------------------------*/

import Enum from "./Enum.js";

export const SLOT = new Enum({
  RING: "ring",
  COLOR: "color",
  RGB_ANIMATION: "rgbAnimation",
  RING_ANIMATION: "ringAnimation",
});

export const CHANNEL = Object.freeze({
  [SLOT.RING]: 0,
  [SLOT.COLOR]: 1,
  [SLOT.RGB_ANIMATION]: 2,
  [SLOT.RING_ANIMATION]: 2,
});

export const RING_ANIMATION_NONE = 48;

export default class Display {
  /** @param send (channel, number, value) => void  ou un objet avec sendCC */
  constructor(output) {
    this._send = typeof output === "function" ? output : (c, n, v) => output.sendCC(c, n, v);
    this._ringAnimated = new Set(); // encodeurs dont l'anneau est animé
  }

  write(knob, slot, value) {
    if (slot === SLOT.RING_ANIMATION) {
      // On n'envoie "aucune animation d'anneau" que si une animation est en cours :
      // inutile d'envoyer 48 aux 16 encodeurs à chaque changement de panneau.
      if (value === RING_ANIMATION_NONE) {
        if (!this._ringAnimated.has(knob)) return;
        this._ringAnimated.delete(knob);
      } else {
        this._ringAnimated.add(knob);
      }
    }
    this._send(CHANNEL[slot], knob, value);
  }
}
