/*----------------------------------------*\
  MFT - Pause.js
  Boucle en pause : même couleur que la lecture, sans pulsation.
\*----------------------------------------*/

export default class Pause {
  constructor({ knob }) {
    this.knob = knob;
    this.color = [0, 255, 255];
  }

  activate() {
    this.knob.color = this.color;
  }

  deactivate() {}
}
