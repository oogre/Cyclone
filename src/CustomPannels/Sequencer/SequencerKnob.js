/*----------------------------------------*\
  MFT - SequencerKnob.js
  Encodeur séquenceur : enregistre un geste et le rejoue en boucle.

    maintenir + tourner  enregistre ; au relâchement, la boucle démarre
    clic                 lecture <-> pause
    double-clic          arrête et efface la boucle, valeur à 0

  L'appui seul ne déclenche pas l'enregistrement : il l'arme. Il ne
  démarre que si l'encodeur tourne d'au moins RECORD_THRESHOLD crans
  pendant l'appui. En dessous, c'est un clic : les petits crans parasites
  qu'on fait en appuyant sont ignorés et la boucle continue de tourner.
  L'enregistrement commence alors à l'instant de l'appui, crans compris.

  Modes : stop -> recorder -> player <-> pause
  Événement : "stop" quand on revient au mode stop.
\*----------------------------------------*/

import { EventEmitter } from "node:events";
import Recorder from "./CustomKnobs/Recorder.js";
import Player from "./CustomKnobs/Player.js";
import Pause from "./CustomKnobs/Pause.js";
import Stop from "./CustomKnobs/Stop.js";
import { wrap } from "../../common/tools.js";

export const RECORD_THRESHOLD = 3; // crans de rotation pendant l'appui

export default class SequencerKnob extends EventEmitter {
  constructor({ knob, out, clock, color }) {
    super();
    this.knob = knob;
    this.out = out;
    this.clock = clock;
    this.recorder = new Recorder({ knob, clock });
    this.player = new Player({ knob, out, clock });
    this.pause = new Pause({ knob });
    this.stop = new Stop({ knob, color, onEnter: () => this.emit("stop") });
    this._current = null;
    this._hold = null; // appui en cours : { time, value, ticks, recording }
    this._ignoreNextClick = false;
    this.current = this.stop;

    this._unbind = knob.bind({
      press: () => this._onPress(),
      release: (info) => this._onRelease(info),
      click: () => this._onClick(),
      doubleClick: () => this._onDoubleClick(),
      turn: (inc) => this._onTurn(inc),
    });
  }

  _onPress() {
    this._hold = { time: this.clock.now(), value: this.knob.value, ticks: [], travel: 0, recording: false };
  }

  _onTurn(inc) {
    const hold = this._hold;
    if (hold && !hold.recording) {
      // Appui en cours, enregistrement armé : on attend d'avoir assez tourné.
      hold.ticks.push({ time: this.clock.now(), inc });
      hold.travel += Math.abs(inc);
      if (hold.travel >= RECORD_THRESHOLD) this._startRecording();
      return;
    }
    const value = this._apply(inc);
    if (this.current === this.recorder) this.recorder.record(value);
  }

  _apply(inc) {
    const value = wrap(this.knob.value + inc, 128);
    this.knob.value = value;
    this.out(this.knob.id, value);
    return value;
  }

  _startRecording() {
    const hold = this._hold;
    hold.recording = true;
    this.current = this.recorder;
    this.knob.value = hold.value;
    this.recorder.begin(hold.time, hold.value);
    for (const { time, inc } of hold.ticks) this.recorder.record(this._apply(inc), time);
  }

  _onRelease({ long } = {}) {
    const hold = this._hold;
    this._hold = null;
    if (!hold?.recording) return; // simple clic : géré par "click" / "doubleClick"
    this.recorder.finish();
    // Un enregistrement court est suivi d'un "click" du bouton : il ne doit pas compter.
    this._ignoreNextClick = !long;
    if (this.recorder.isValid()) {
      this.player.load(this.recorder.take);
      this.current = this.player;
    } else {
      this.current = this.player.isEmpty ? this.stop : this.pause;
    }
  }

  _onClick() {
    if (this._consumeIgnore()) return;
    if (this.current === this.player) this.current = this.pause;
    else if (!this.player.isEmpty) this.current = this.player; // depuis pause, ou stop après RESET
  }

  _onDoubleClick() {
    if (this._consumeIgnore()) return;
    this.clear();
  }

  _consumeIgnore() {
    const ignore = this._ignoreNextClick;
    this._ignoreNextClick = false;
    return ignore;
  }

  /** Arrête et efface la boucle. */
  clear() {
    this.player.clear();
    this.knob.value = 0;
    this.out(this.knob.id, 0);
    this.current = this.stop;
  }

  /** Bouton latéral RESET : arrêt (la boucle reste en mémoire, un clic la relance). */
  reset() {
    this.current = this.stop;
  }

  set order(order) {
    this.player.order = order;
  }

  set speed(value) {
    this.player.speed = value;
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

  dispose() {
    this._current?.deactivate();
    this._unbind();
  }
}
