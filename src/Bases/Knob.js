/*----------------------------------------*\
  MFT - Knob.js
  Un encodeur du Twister : rotation + bouton + LED.
  Construit par composition (un Pixel et un Button à l'intérieur).

  Événements : "turn" (increment), et ceux du bouton :
               "press", "release", "longPress", "click", "doubleClick".

  Plusieurs écouteurs peuvent coexister. Pour les "modes" qui prennent
  la main sur l'encodeur à tour de rôle (Speeder / Orderer...), utiliser
  bind() qui renvoie une fonction pour se désabonner :

    const unbind = knob.bind({ turn: inc => ..., press: () => ... });
    ...
    unbind();
\*----------------------------------------*/

import { EventEmitter } from "node:events";
import Pixel from "./Pixel.js";
import Button from "./Button.js";

const BUTTON_EVENTS = ["press", "release", "longPress", "click", "doubleClick"];

// Canaux MIDI envoyés par le Twister
export const KNOB_CHANNEL = Object.freeze({ TURN: 0, BUTTON: 1 });

export default class Knob extends EventEmitter {
  constructor({ id, display, clock, button = {} }) {
    super();
    this._id = id;
    this.pixel = new Pixel({ id, display });
    this.button = new Button({ clock, ...button });
    BUTTON_EVENTS.forEach((name) => this.button.on(name, (...args) => this.emit(name, ...args)));
  }

  get id() {
    return this._id;
  }

  /** Message reçu du Twister pour cet encodeur. */
  handleMidi(channel, value) {
    if (channel === KNOB_CHANNEL.TURN) {
      // Mode relatif "Enc 3FH/41H" : 63 = -1, 65 = +1
      const increment = value - 64;
      if (increment !== 0) this.emit("turn", increment);
    } else if (channel === KNOB_CHANNEL.BUTTON) {
      this.button.update(value);
    }
  }

  bind(handlers) {
    const entries = Object.entries(handlers).filter(([, fn]) => typeof fn === "function");
    entries.forEach(([name, fn]) => this.on(name, fn));
    return () => entries.forEach(([name, fn]) => this.off(name, fn));
  }

  // --- Raccourcis vers le Pixel ---
  set enable(v) { this.pixel.enable = v; }
  get enable() { return this.pixel.enable; }
  set value(v) { this.pixel.value = v; }
  get value() { return this.pixel.value; }
  set color(v) { this.pixel.color = v; }
  get color() { return this.pixel.color; }
  set hue(v) { this.pixel.hue = v; }
  set colorIndex(v) { this.pixel.colorIndex = v; }
  get colorIndex() { return this.pixel.colorIndex; }
  lightOff() { this.pixel.lightOff(); }
  setRgbAnimation(type, amount) { this.pixel.setRgbAnimation(type, amount); }
  setRingAnimation(type, amount) { this.pixel.setRingAnimation(type, amount); }

  get pressed() {
    return this.button.pressed;
  }

  /** Arrête les minuteries du bouton (changement de panneau, arrêt). */
  reset() {
    this.button.reset();
  }
}
