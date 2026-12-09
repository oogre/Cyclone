/*----------------------------------------*\
  MFT - Player.js
  Rejoue une boucle (Loop) dans l'ordre et à la vitesse choisis.

  Basé sur Clock : pas de dérive, arrêt immédiat, et un changement de
  vitesse s'applique aussi au pas en cours.

  Le Player sait à tout instant où il en est dans le temps de la boucle
  d'origine (position()), quel que soit l'ordre ou la vitesse : c'est ce
  qui permet d'écrire un overdub là où on l'entend. Après une modification
  de la boucle, refresh() reprend la lecture au même endroit.
\*----------------------------------------*/

import { ANIMATION } from "../../../Bases/Pixel.js";
import { sigmoid, lerp, constrain } from "../../../common/tools.js";
import Loop from "./Loop.js";

// 3/7 dans la plage "pulse" (9..16) donne la valeur 12, comme la version précédente.
export const PLAYING_PULSE = 3 / 7;

/** Position du Speeder (0..127, 64 = normal) -> multiplicateur des durées (8 = 8x plus lent). */
export const speedToTimeScale = (value) => {
  const cursor = sigmoid((value / 127) * 12 - 6) * 2 - 1;
  const curve = Math.abs(cursor ** 3);
  return cursor > 0 ? lerp(1, 0.125, curve) : lerp(1, 8, curve);
};

export default class Player {
  constructor({ knob, out, clock, onStep = () => {} }) {
    this.knob = knob;
    this.out = out;
    this.clock = clock;
    this.onStep = onStep; // appelé à chaque nouveau pas joué
    this.color = [0, 255, 255];
    this.loop = new Loop();
    this.sequence = []; // pas de la boucle réordonnés selon l'ordre choisi
    this.index = 0; // prochain pas à jouer
    this.timeScale = 1;
    this.muted = false; // pendant un punch-in, la boucle avance sans sortir de valeur
    this._order = null;
    this._clockLoop = null;
    this._current = null; // pas en cours : { step, fStart, tStart, duration }
  }

  get isEmpty() {
    return this.loop.isEmpty;
  }

  get playing() {
    return !!this._clockLoop?.running;
  }

  /** Paliers de la boucle d'origine (ordre d'enregistrement). */
  get steps() {
    return this.loop.steps;
  }

  load(take) {
    this.loop.load(take);
    this.index = 0;
    this._current = null;
    this._develop();
    if (this.playing) this._start(0, 0);
  }

  clear() {
    this._stop();
    this.loop.clear();
    this.sequence = [];
    this.index = 0;
  }

  _develop() {
    const steps = this.loop.steps;
    this.sequence = this._order ? this._order.develop(steps) : steps.map((s) => ({ ...s, reverse: false }));
    this.index = this.sequence.length ? this.index % this.sequence.length : 0;
  }

  set order(order) {
    this._order = order;
    if (!this.isEmpty) this.refresh();
  }

  set speed(value) {
    const timeScale = speedToTimeScale(value);
    const ratio = timeScale / this.timeScale;
    this.timeScale = timeScale;
    if (this._current && this.playing) {
      // le reste du pas en cours est raccourci / allongé
      const t = this.clock.now();
      const f = this._fraction(t);
      this._current = {
        ...this._current,
        fStart: f,
        tStart: t,
        duration: Math.max(0, this._current.tStart + this._current.duration - t) * ratio,
      };
    }
    this._clockLoop?.rescale(ratio);
  }

  /** Avancement (0..1) dans le pas en cours. */
  _fraction(t = this.clock.now()) {
    const c = this._current;
    if (!c) return 0;
    const progress = c.duration > 0 ? constrain(0, 1, (t - c.tStart) / c.duration) : 1;
    return c.fStart + (1 - c.fStart) * progress;
  }

  /** Position actuelle : { step, index } avec index en échantillons de la boucle d'origine. */
  position() {
    const c = this._current;
    if (!c) return null;
    const { step } = c;
    const f = this._fraction();
    const span = step.end - step.start;
    const index = step.reverse ? step.end - f * span : step.start + f * span;
    return { step, index: constrain(step.start, step.end - 1, Math.floor(index)) };
  }

  /** Valeur jouée en ce moment (décalage compris). */
  get outputValue() {
    return this._current ? this.loop.output(this._current.step.value) : this.knob.value;
  }

  /** Renvoie tout de suite la valeur en cours (après un changement de décalage). */
  refreshOutput() {
    if (!this._current || this.muted) return;
    this._emit(this.loop.output(this._current.step.value));
  }

  /**
   * À appeler après une modification de la boucle (overdub, annulation,
   * ordre) : recalcule les pas et reprend au même endroit de la boucle.
   */
  refresh() {
    const position = this.position();
    this._develop();
    if (!this.sequence.length) {
      this._stop();
      return;
    }
    if (position) this._seek(position.index);
  }

  _seek(sampleIndex) {
    const n = this.sequence.length;
    // on cherche le pas qui contient cet échantillon, à partir du pas en cours
    const from = (this.index - 1 + n) % n;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % n;
      const step = this.sequence[i];
      if (sampleIndex >= step.start && sampleIndex < step.end) {
        const span = step.end - step.start;
        const f = step.reverse ? (step.end - sampleIndex) / span : (sampleIndex - step.start) / span;
        if (this.playing) this._start(i, constrain(0, 0.999, f));
        else this.index = i;
        return;
      }
    }
  }

  _emit(value) {
    this.knob.value = value;
    this.out(this.knob.id, value);
  }

  _start(index, fraction) {
    this._clockLoop?.stop();
    this.index = index;
    let first = fraction;
    this._clockLoop = this.clock.loop((t) => {
      if (!this.sequence.length) return null;
      const step = this.sequence[this.index];
      this.index = (this.index + 1) % this.sequence.length;
      const fStart = first;
      first = 0;
      const duration = step.duration * (1 - fStart) * this.timeScale;
      this._current = { step, fStart, tStart: t, duration };
      if (!this.muted) this._emit(this.loop.output(step.value));
      this.onStep(step);
      return duration;
    });
  }

  _stop() {
    this._clockLoop?.stop();
    this._clockLoop = null;
  }

  activate() {
    this.knob.color = this.color;
    this.knob.setRgbAnimation(ANIMATION.PULSE, PLAYING_PULSE);
    if (this.isEmpty) return;
    this._develop();
    this._start(this.index, 0);
  }

  deactivate() {
    this._stop();
    this.muted = false;
    this.knob.setRgbAnimation(ANIMATION.NONE);
  }
}
