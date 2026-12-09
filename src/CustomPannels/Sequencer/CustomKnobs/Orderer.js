/*----------------------------------------*\
  MFT - Orderer.js
  Choix de l'ordre de lecture (4 zones sur la course de l'encodeur) :
    0-31 NORMAL, 32-63 REVERSE, 64-95 PING_PONG, 96-127 RANDOM
  Quand on change de zone, l'anneau joue une petite animation qui
  illustre l'ordre. Une nouvelle animation annule la précédente.
\*----------------------------------------*/

import { wrap } from "../../../common/tools.js";

const FRAME = 2; // ms entre deux images d'animation

const up = () => Array.from({ length: 128 }, (_, i) => i);
const down = () => up().reverse();
const shuffle = (values) => {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

export const ORDERS = Object.freeze([
  { type: "NORMAL", limits: [0, 32], frames: up, develop: (steps) => [...steps] },
  { type: "REVERSE", limits: [32, 64], frames: down, develop: (steps) => [...steps].reverse() },
  {
    type: "PING_PONG",
    limits: [64, 96],
    frames: () => [...up(), ...down()],
    develop: (steps) => [...steps, ...[...steps].reverse()],
  },
  { type: "RANDOM", limits: [96, 128], frames: () => shuffle(up()), develop: shuffle },
]);

export const orderFor = (value) =>
  ORDERS.find(({ limits: [min, max] }) => value >= min && value < max) ?? ORDERS[0];

export default class Orderer {
  constructor({ knob, out, clock, onChange = () => {} }) {
    this.knob = knob;
    this.out = out;
    this.clock = clock;
    this.onChange = onChange;
    this.color = [0, 255, 0];
    this.value = 0;
    this.current = orderFor(0);
    this._committed = this.current;
    this._anim = null;
    this._unbind = null;
  }

  /** Transmet l'ordre choisi s'il a changé depuis la dernière fois. */
  commit() {
    if (this._committed === this.current) return;
    this._committed = this.current;
    this.onChange(this.current);
  }

  reset() {
    this._stopAnim();
    this.value = 0;
    this.current = orderFor(0);
    this._committed = this.current;
    this.onChange(this.current);
  }

  _stopAnim() {
    this._anim?.stop();
    this._anim = null;
  }

  _playAnim() {
    this._stopAnim();
    const frames = this.current.frames();
    let i = 0;
    this._anim = this.clock.loop(() => {
      if (i < frames.length) {
        this.knob.value = frames[i++];
        return FRAME;
      }
      this.knob.value = this.value; // l'animation se termine sur la position réelle
      this._anim = null;
      return null;
    });
  }

  activate() {
    this.knob.color = this.color;
    this._playAnim();
    this._unbind = this.knob.bind({
      turn: (inc) => {
        this.value = wrap(this.value + inc, 128);
        const order = orderFor(this.value);
        if (order !== this.current) {
          this.current = order;
          this._playAnim();
        } else if (!this._anim) {
          this.knob.value = this.value;
        }
        this.out(this.knob.id, this.value);
      },
    });
  }

  deactivate() {
    this._stopAnim();
    this._unbind?.();
    this._unbind = null;
    this.commit();
  }
}
