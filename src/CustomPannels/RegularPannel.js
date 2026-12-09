/*----------------------------------------*\
  MFT - RegularPannel.js
  16 encodeurs simples. Rotation : valeur 0..127 (passe de 127 à 0
  et inversement, comme avant). Double-clic : remise à 0.
\*----------------------------------------*/

import Pannel from "../Bases/Pannel.js";
import { wrap } from "../common/tools.js";

export default class RegularPannel extends Pannel {
  constructor(options) {
    super(options);
    for (const knob of this.knobs) {
      knob.color = this.conf.COLOR;
      knob.bind({
        turn: (inc) => {
          knob.value = wrap(knob.value + inc, 128);
          this.out(knob.id, knob.value);
        },
        doubleClick: () => {
          knob.value = 0;
          this.out(knob.id, knob.value);
        },
      });
    }
  }
}
