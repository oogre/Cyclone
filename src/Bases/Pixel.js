/*----------------------------------------*\
  MFT - Pixel.js
  État lumineux d'un encodeur (anneau + LED RGB) dans un panneau.

  Le Pixel garde toujours son état. Il ne l'écrit dans le Display que
  s'il est actif (panneau affiché) ; à l'activation, il renvoie tout
  son état pour restaurer l'affichage.

    pixel.value = 0..127                 anneau
    pixel.color = [r, g, b]              couleur (0..255)
    pixel.hue   = 0..1                   teinte directe
    pixel.lightOff() / colorIndex = 0   couleur inactive (éteinte avec base.mfs)
    pixel.setRgbAnimation(ANIMATION.PULSE, 0.5)
    pixel.setRingAnimation(ANIMATION.STROBE, 1)
\*----------------------------------------*/

import Enum from "./Enum.js";
import { SLOT, RING_ANIMATION_NONE } from "./Display.js";
import { RGB2HUE, lerp, toMidi, isNumber } from "../common/tools.js";

export const ANIMATION = new Enum({
  NONE: "none",
  STROBE: "strobe",
  PULSE: "pulse",
  BRIGHTNESS: "brightness",
  RAINBOW: "rainbow", // LED RGB uniquement
});

// [min, max] des valeurs MIDI de chaque animation ; amount 0..1 choisit dans la plage
const RGB_RANGES = {
  [ANIMATION.NONE]: [0, 0],
  [ANIMATION.STROBE]: [1, 8],
  [ANIMATION.PULSE]: [9, 16],
  [ANIMATION.BRIGHTNESS]: [17, 47],
  [ANIMATION.RAINBOW]: [127, 127],
};
const RING_RANGES = {
  [ANIMATION.NONE]: [RING_ANIMATION_NONE, RING_ANIMATION_NONE],
  [ANIMATION.STROBE]: [49, 56],
  [ANIMATION.PULSE]: [57, 64],
  [ANIMATION.BRIGHTNESS]: [65, 95],
};

const animationValue = (ranges, type, amount, where) => {
  const range = ranges[type];
  if (!range) throw new Error(`${where} : animation "${type}" inconnue (${Object.keys(ranges).join(", ")})`);
  return toMidi(lerp(range[0], range[1], isNumber(amount) ? amount : 1));
};

export default class Pixel {
  constructor({ id, display }) {
    this._id = id;
    this._display = display;
    this._active = false;
    this.state = {
      [SLOT.COLOR]: 0,
      [SLOT.RGB_ANIMATION]: 0,
      [SLOT.RING_ANIMATION]: RING_ANIMATION_NONE,
      [SLOT.RING]: 0,
    };
    this._rgb = null;
  }

  get id() {
    return this._id;
  }

  _set(slot, value) {
    this.state[slot] = value;
    if (this._active) this._display.write(this._id, slot, value);
  }

  /** Renvoie tout l'état au Display. Ordre : couleur avant animation (doc du Twister). */
  flush() {
    for (const slot of [SLOT.COLOR, SLOT.RGB_ANIMATION, SLOT.RING_ANIMATION, SLOT.RING])
      this._display.write(this._id, slot, this.state[slot]);
  }

  set enable(value) {
    this._active = !!value;
    if (this._active) this.flush();
  }

  get enable() {
    return this._active;
  }

  set value(value) {
    this._set(SLOT.RING, toMidi(value));
  }

  get value() {
    return this.state[SLOT.RING];
  }

  /** Valeur brute de couleur du Twister (0..127). */
  set colorIndex(value) {
    this._rgb = null;
    this._set(SLOT.COLOR, toMidi(value));
  }

  get colorIndex() {
    return this.state[SLOT.COLOR];
  }

  /** Teinte 0..1, convertie vers l'échelle 1..126 du Twister. */
  set hue(value) {
    this._rgb = null;
    this._set(SLOT.COLOR, toMidi(lerp(1, 126, value)));
  }

  set color(rgb) {
    if (!Array.isArray(rgb) || rgb.length < 3) return;
    const [red, green, blue] = rgb;
    // Rouge et bleu inversés pour correspondre à l'échelle de couleur du Twister
    // (réglage empirique repris de la version précédente).
    this.hue = RGB2HUE(blue, green, red) / 360;
    this._rgb = [red, green, blue];
  }

  /** Dernière couleur RGB demandée (null si la couleur a été fixée autrement). */
  get color() {
    return this._rgb ? [...this._rgb] : null;
  }

  lightOff() {
    this.colorIndex = 0;
  }

  setRgbAnimation(type = ANIMATION.NONE, amount = 1) {
    this._set(SLOT.RGB_ANIMATION, animationValue(RGB_RANGES, type, amount, "animation RGB"));
  }

  setRingAnimation(type = ANIMATION.NONE, amount = 1) {
    this._set(SLOT.RING_ANIMATION, animationValue(RING_RANGES, type, amount, "animation d'anneau"));
  }
}
