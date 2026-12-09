/*----------------------------------------*\
  MFT - Display.js
  Les LED physiques du Midi Fighter Twister.

  Un seul Display existe ; chaque panneau a ses propres Pixel (état
  virtuel), et seul le panneau actif écrit dans le Display.

  La valeur de l'anneau est envoyée au plus une fois toutes les
  ringInterval ms par encodeur (10 ms par défaut) : un séquenceur rapide
  peut produire des centaines de valeurs par seconde, inutile d'inonder le
  Twister. La dernière valeur est toujours envoyée (au plus ringInterval ms
  plus tard), l'anneau finit donc toujours à la bonne position. Couleurs et
  animations restent immédiates. Ne concerne que l'affichage : la sortie
  MIDI vers les instruments n'est pas limitée.

  Implémentation MIDI du Twister (entrée MIDI, numéro = encodeur 0..15) :
    canal 0 : valeur de l'anneau (0..127)
    canal 1 : couleur RGB (0 = couleur inactive, 1..126 = teinte, 127 = couleur active)
    canal 2 : animations
               RGB     : 0 aucune, 1-8 strobe, 9-16 pulse, 17-47 luminosité, 127 arc-en-ciel
               anneau  : 48 aucune, 49-56 strobe, 57-64 pulse, 65-95 luminosité
\*----------------------------------------*/

import Enum from "./Enum.js";
import { clock as defaultClock } from "../common/Clock.js";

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
  /**
   * @param output (channel, number, value) => void  ou un objet avec sendCC
   * @param options { clock, ringInterval } ; ringInterval = 0 : pas de limite
   */
  constructor(output, { clock = defaultClock, ringInterval = 10 } = {}) {
    this._send = typeof output === "function" ? output : (c, n, v) => output.sendCC(c, n, v);
    this.clock = clock;
    this.ringInterval = ringInterval;
    this._ringAnimated = new Set(); // encodeurs dont l'anneau est animé
    this._ring = new Map(); // encodeur -> { last, pending, timer }
  }

  _writeRing(knob, value) {
    if (this.ringInterval <= 0) {
      this._send(CHANNEL[SLOT.RING], knob, value);
      return;
    }
    let state = this._ring.get(knob);
    if (!state) this._ring.set(knob, (state = { last: -Infinity, pending: null, timer: null }));
    if (state.timer) {
      state.pending = value; // une valeur partira à la fin de l'intervalle : on la remplace
      return;
    }
    const elapsed = this.clock.now() - state.last;
    if (elapsed >= this.ringInterval) {
      state.last = this.clock.now();
      this._send(CHANNEL[SLOT.RING], knob, value);
      return;
    }
    state.pending = value;
    state.timer = this.clock.after(this.ringInterval - elapsed, () => {
      state.timer = null;
      const pending = state.pending;
      state.pending = null;
      if (pending === null) return;
      state.last = this.clock.now();
      this._send(CHANNEL[SLOT.RING], knob, pending);
    });
  }

  /** Arrête les envois différés (fermeture). */
  dispose() {
    this._ring.forEach((state) => state.timer?.stop());
    this._ring.clear();
  }

  write(knob, slot, value) {
    if (slot === SLOT.RING) {
      this._writeRing(knob, value);
      return;
    }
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
