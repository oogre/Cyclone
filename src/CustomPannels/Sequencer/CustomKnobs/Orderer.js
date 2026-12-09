/*----------------------------------------*\
  MFT - Orderer.js
  Choix de l'ordre de lecture (4 zones sur la course de l'encodeur) :
    0-31 NORMAL, 32-63 REVERSE, 64-95 PING_PONG, 96-127 RANDOM

  À chaque appui, la position est recentrée au milieu de la zone de l'ordre
  en cours. L'ordre change quand on s'écarte de STEP crans de ce milieu
  (avec STEP = 16, pile au bord de la zone visible sur l'anneau), et la
  valeur saute alors au milieu du mode atteint. Chaque changement, dans un
  sens comme dans l'autre, demande donc STEP crans : pas d'aller-retour
  à la frontière, et un cran de trop ne change jamais l'ordre.
  Après NORMAL vient REVERSE, PING_PONG, RANDOM, puis NORMAL (en boucle).

  Quand on change d'ordre, l'anneau joue une petite animation qui
  l'illustre. Une nouvelle animation annule la précédente.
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

// develop(steps) renvoie la suite de pas à jouer. Chaque pas est une copie,
// marquée reverse: true quand il est parcouru à l'envers dans le temps de la
// boucle (sert à savoir où l'on est pendant un overdub).
const forward = (steps) => steps.map((step) => ({ ...step, reverse: false }));
const backward = (steps) => [...steps].reverse().map((step) => ({ ...step, reverse: true }));

export const ORDERS = Object.freeze([
  { type: "NORMAL", limits: [0, 32], frames: up, develop: forward },
  { type: "REVERSE", limits: [32, 64], frames: down, develop: backward },
  {
    type: "PING_PONG",
    limits: [64, 96],
    frames: () => [...up(), ...down()],
    develop: (steps) => [...forward(steps), ...backward(steps)],
  },
  { type: "RANDOM", limits: [96, 128], frames: () => shuffle(up()), develop: (steps) => shuffle(forward(steps)) },
]);

export const orderFor = (value) =>
  ORDERS.find(({ limits: [min, max] }) => value >= min && value < max) ?? ORDERS[0];

export const STEP = 16; // écart (en crans) depuis le milieu de la zone pour changer d'ordre
const centerOf = (order) => (order.limits[0] + order.limits[1]) / 2;
// écart signé le plus court entre deux positions sur une course qui boucle (-64..63)
const circularDelta = (from, to) => wrap(to - from + 64, 128) - 64;

export default class Orderer {
  constructor({ knob, out, clock, onChange = () => {} }) {
    this.knob = knob;
    this.out = out;
    this.clock = clock;
    this.onChange = onChange;
    this.color = [0, 255, 0];
    this.current = ORDERS[0];
    this.value = centerOf(this.current);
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
    this.current = ORDERS[0];
    this.value = centerOf(this.current);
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
    this.value = centerOf(this.current); // recentré à chaque appui
    this._playAnim();
    this._unbind = this.knob.bind({
      turn: (inc) => {
        this.value = wrap(this.value + inc, 128);
        const delta = circularDelta(centerOf(this.current), this.value);
        if (Math.abs(delta) >= STEP) {
          const i = ORDERS.indexOf(this.current);
          this.current = ORDERS[wrap(i + Math.sign(delta), ORDERS.length)];
          this.value = centerOf(this.current); // saute au milieu du mode atteint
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
