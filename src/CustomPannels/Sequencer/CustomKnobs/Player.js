/*----------------------------------------*\
  MFT - Player.js
  Rejoue en boucle un enregistrement, dans l'ordre et à la vitesse choisis.
  Basé sur Clock : pas de dérive, arrêt immédiat, et un changement de
  vitesse s'applique aussi au pas en cours.
\*----------------------------------------*/

import { ANIMATION } from "../../../Bases/Pixel.js";
import { sigmoid, lerp } from "../../../common/tools.js";

// 3/7 dans la plage "pulse" (9..16) donne la valeur 12, comme la version précédente.
const PLAYING_PULSE = 3 / 7;

/** Position du Speeder (0..127, 64 = normal) -> multiplicateur des durées (8 = 8x plus lent). */
export const speedToTimeScale = (value) => {
  const cursor = sigmoid((value / 127) * 12 - 6) * 2 - 1;
  const curve = Math.abs(cursor ** 3);
  return cursor > 0 ? lerp(1, 0.125, curve) : lerp(1, 8, curve);
};

export default class Player {
  constructor({ knob, out, clock }) {
    this.knob = knob;
    this.out = out;
    this.clock = clock;
    this.color = [0, 255, 255];
    this.steps = []; // [{ value, duration }] dans l'ordre d'enregistrement
    this.sequence = []; // steps réordonnés selon this._order
    this.index = 0;
    this.timeScale = 1;
    this._order = null;
    this._loop = null;
  }

  get isEmpty() {
    return this.steps.length === 0;
  }

  get playing() {
    return !!this._loop?.running;
  }

  load({ events, endTime }) {
    this.steps = events.map((event, i) => ({
      value: event.value,
      duration: Math.max(0, (i + 1 < events.length ? events[i + 1].time : endTime) - event.time),
    }));
    this.index = 0;
    this._develop();
  }

  clear() {
    this._loop?.stop();
    this._loop = null;
    this.steps = [];
    this.sequence = [];
    this.index = 0;
  }

  _develop() {
    this.sequence = this._order ? this._order.develop(this.steps) : [...this.steps];
    this.index = this.sequence.length ? this.index % this.sequence.length : 0;
  }

  set order(order) {
    this._order = order;
    if (!this.isEmpty) this._develop();
  }

  set speed(value) {
    const timeScale = speedToTimeScale(value);
    const ratio = timeScale / this.timeScale;
    this.timeScale = timeScale;
    this._loop?.rescale(ratio);
  }

  activate() {
    this.knob.color = this.color;
    this.knob.setRgbAnimation(ANIMATION.PULSE, PLAYING_PULSE);
    if (this.isEmpty) return;
    this._loop?.stop();
    this._loop = this.clock.loop(() => {
      if (!this.sequence.length) return null;
      const step = this.sequence[this.index];
      this.index = (this.index + 1) % this.sequence.length;
      this.knob.value = step.value;
      this.out(this.knob.id, step.value);
      return step.duration * this.timeScale;
    });
  }

  deactivate() {
    this._loop?.stop();
    this._loop = null;
    this.knob.setRgbAnimation(ANIMATION.NONE);
  }
}
