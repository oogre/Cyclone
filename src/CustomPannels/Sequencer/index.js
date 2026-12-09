/*----------------------------------------*\
  MFT - SequencerPannel
  Chaque rangée de 4 encodeurs : [Séquenceur, Contrôle, Contrôle, Séquenceur].
  Le contrôle de gauche pilote le séquenceur de gauche, celui de droite
  le séquenceur de droite.
  Annuler : maintenir le contrôle et cliquer sur son séquenceur (un niveau par clic).
\*----------------------------------------*/

import Pannel from "../../Bases/Pannel.js";
import ControlerKnob from "./ControlerKnob.js";
import SequencerKnob from "./SequencerKnob.js";

export default class SequencerPannel extends Pannel {
  constructor(options) {
    super(options);
    const out = (id, value) => this.out(id, value);

    this.controlers = this.knobs
      .filter((_, id) => id % 4 === 1 || id % 4 === 2)
      .map((knob) => new ControlerKnob({ knob, out, clock: this.clock }));

    this.sequencers = this.knobs
      .filter((_, id) => id % 4 === 0 || id % 4 === 3)
      .map(
        (knob, i) =>
          new SequencerKnob({
            knob,
            out,
            clock: this.clock,
            color: this.conf.COLOR,
            isModifierHeld: () => this.controlers[i].knob.pressed,
          })
      );

    this.sequencers.forEach((sequencer, i) => {
      const controler = this.controlers[i];
      const id = sequencer.knob.id;
      controler.on("speed", (value) => {
        sequencer.speed = value;
        this.notifyKnob(id, "speed", value);
      });
      controler.on("order", (order) => {
        sequencer.order = order;
        this.notifyKnob(id, "order", order.type);
      });
      sequencer.on("state", (state) => this.notifyKnob(id, "state", state));
      sequencer.on("stop", () => controler.reset());
      sequencer.order = controler.order;
      sequencer.speed = controler.speed;
    });
  }

  reset() {
    this.sequencers.forEach((sequencer) => sequencer.reset());
  }

  dispose() {
    this.sequencers.forEach((sequencer) => sequencer.dispose());
    this.controlers.forEach((controler) => controler.dispose());
    super.dispose();
  }
}
