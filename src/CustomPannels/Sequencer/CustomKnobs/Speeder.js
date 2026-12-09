/*----------------------------------------*\
  MFT - Speeder.js
  Réglage de vitesse : 0..127, 64 = vitesse normale.
\*----------------------------------------*/

import { constrain } from "../../../common/tools.js";

export const NORMAL_SPEED = 64;

export default class Speeder {
  constructor({ knob, out, onChange = () => {} }) {
    this.knob = knob;
    this.out = out;
    this.onChange = onChange;
    this.color = [255, 0, 255];
    this.value = NORMAL_SPEED;
    this._unbind = null;
  }

  reset() {
    this.value = NORMAL_SPEED;
    if (this._unbind) this.knob.value = this.value;
    this.onChange(this.value);
  }

  activate() {
    this.knob.color = this.color;
    this.knob.value = this.value;
    this._unbind = this.knob.bind({
      turn: (inc) => {
        this.value = constrain(0, 127, this.value + inc);
        this.knob.value = this.value;
        this.out(this.knob.id, this.value);
        this.onChange(this.value);
      },
    });
  }

  deactivate() {
    this._unbind?.();
    this._unbind = null;
  }
}
