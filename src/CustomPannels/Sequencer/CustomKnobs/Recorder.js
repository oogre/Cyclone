/*----------------------------------------*\
  MFT - Recorder.js
  Enregistre les valeurs d'un encodeur avec leur instant.
  La boucle dure de l'appui au relâchement (le temps après le dernier
  mouvement est conservé).
\*----------------------------------------*/

// En dessous, la "boucle" n'est pas un enregistrement mais un clic.
const MIN_LOOP_DURATION = 20;

export default class Recorder {
  constructor({ knob, clock }) {
    this.knob = knob;
    this.clock = clock;
    this.color = [255, 0, 0];
    this.events = [];
    this.endTime = null;
  }

  activate() {
    this.knob.color = this.color;
  }

  /** Démarre un enregistrement à l'instant `time` (par défaut maintenant). */
  begin(time = this.clock.now(), value = this.knob.value) {
    this.events = [{ time, value }];
    this.endTime = null;
  }

  deactivate() {
    this.finish();
  }

  record(value, time = this.clock.now()) {
    if (this.endTime === null) this.events.push({ time, value });
  }

  finish() {
    if (this.endTime === null) this.endTime = this.clock.now();
  }

  isValid() {
    return (
      this.events.length > 1 &&
      this.endTime !== null &&
      this.endTime - this.events[0].time >= MIN_LOOP_DURATION
    );
  }

  /** L'enregistrement : { events: [{ time, value }], endTime } */
  get take() {
    return { events: [...this.events], endTime: this.endTime };
  }
}
