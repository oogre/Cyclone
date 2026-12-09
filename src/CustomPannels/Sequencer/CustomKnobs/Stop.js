/*----------------------------------------*\
  MFT - Stop.js
  Séquenceur à l'arrêt : couleur du panneau.
\*----------------------------------------*/

export default class Stop {
  constructor({ knob, color = [0, 0, 255], onEnter = () => {} }) {
    this.knob = knob;
    this.color = color;
    this.onEnter = onEnter;
  }

  activate() {
    this.knob.color = this.color;
    this.onEnter();
  }

  deactivate() {}
}
