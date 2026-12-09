/*----------------------------------------*\
  MFT - ControlerKnob.js
  Encodeur de contrôle d'un séquenceur.
    tourner               vitesse (Speeder)
    maintenir + tourner   ordre de lecture (Orderer)
  Au relâchement, l'ordre choisi est appliqué tout de suite, et
  l'affichage revient à la vitesse après SPEEDER_RETURN_DELAY.

  Événements : "speed" (0..127), "order" (objet ordre, voir Orderer)
\*----------------------------------------*/

import { EventEmitter } from "node:events";
import Speeder from "./CustomKnobs/Speeder.js";
import Orderer from "./CustomKnobs/Orderer.js";

const SPEEDER_RETURN_DELAY = 500;

export default class ControlerKnob extends EventEmitter {
  constructor({ knob, out, clock }) {
    super();
    this.knob = knob;
    this.clock = clock;
    this.speeder = new Speeder({ knob, out, onChange: (v) => this.emit("speed", v) });
    this.orderer = new Orderer({ knob, out, clock, onChange: (o) => this.emit("order", o) });
    this._current = null;
    this._returnTimer = null;
    this.current = this.speeder;

    this._unbind = knob.bind({
      press: () => {
        this._returnTimer?.stop();
        this.current = this.orderer;
      },
      release: () => {
        this.orderer.commit();
        this._returnTimer?.stop();
        this._returnTimer = clock.after(SPEEDER_RETURN_DELAY, () => (this.current = this.speeder));
      },
    });
  }

  get speed() {
    return this.speeder.value;
  }

  get order() {
    return this.orderer.current;
  }

  get current() {
    return this._current;
  }

  set current(mode) {
    if (this._current === mode) return;
    this._current?.deactivate();
    this._current = mode;
    mode.activate();
  }

  /** Vitesse normale, ordre normal, affichage de la vitesse. */
  reset() {
    this._returnTimer?.stop();
    this.speeder.reset();
    this.orderer.reset();
    this.current = this.speeder;
  }

  dispose() {
    this._returnTimer?.stop();
    this._current?.deactivate();
    this._unbind();
  }
}
