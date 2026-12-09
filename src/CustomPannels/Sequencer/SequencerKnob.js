/*----------------------------------------*\
  MFT - SequencerKnob.js
  Encodeur séquenceur : enregistre un geste et le rejoue en boucle.

  À l'arrêt ou en pause :
    maintenir + tourner   enregistre une nouvelle boucle ; elle démarre au relâchement
    tourner               change la valeur à la main
  Pendant la lecture (overdub) :
    maintenir + tourner   punch-in : remplace les valeurs sur place, là où on
                          les entend, tant qu'on maintient (rouge)
    tourner               décale toute la boucle vers le haut / le bas, la forme
                          du mouvement est conservée (orange). Les crans reçus
                          dans les RELEASE_GUARD ms après un relâchement sont ignorés.
  Toujours :
    clic                  lecture <-> pause
    double-clic           arrête et efface la boucle, valeur à 0
    maintenir l'encodeur de contrôle + clic court sur le séquenceur
                          annule la dernière modification (overdub, décalage,
                          nouvel enregistrement) au relâchement du séquenceur.
                          Sans boucle, ne fait rien. Chaque clic suivant, contrôle toujours
                          maintenu, annule un niveau de plus.

  "maintenir + tourner" ne démarre qu'à partir de RECORD_THRESHOLD crans :
  en dessous, c'est un clic (les crans parasites de l'appui sont ignorés).

  Modes : stop -> recorder -> player <-> pause
  Événements :
    "stop"   quand on revient au mode stop
    "state"  (nom) à chaque changement : stop | record | play | pause | punch | offset
\*----------------------------------------*/

import { EventEmitter } from "node:events";
import Recorder from "./CustomKnobs/Recorder.js";
import Player, { PLAYING_PULSE } from "./CustomKnobs/Player.js";
import Pause from "./CustomKnobs/Pause.js";
import Stop from "./CustomKnobs/Stop.js";
import { ANIMATION } from "../../Bases/Pixel.js";
import { wrap } from "../../common/tools.js";

export const RECORD_THRESHOLD = 3; // crans de rotation pendant l'appui
export const OFFSET_IDLE = 600; // ms sans tourner : fin d'une passe de décalage
// Les crans reçus juste après un relâchement sont des crans parasites (l'encodeur
// bouge en le lâchant) : ignorés, sinon ils décalent la boucle et ajoutent un
// niveau d'annulation.
export const RELEASE_GUARD = 200; // ms
const PUNCH_COLOR = [255, 0, 0];
const OFFSET_COLOR = [255, 128, 0];
const FLASH_DURATION = 300;

export default class SequencerKnob extends EventEmitter {
  /**
   * @param isModifierHeld () => boolean : l'encodeur de contrôle associé est-il
   *        maintenu ? (geste d'annulation)
   */
  constructor({ knob, out, clock, color, isModifierHeld = () => false }) {
    super();
    this.knob = knob;
    this.isModifierHeld = isModifierHeld;
    this.out = out;
    this.clock = clock;
    this.recorder = new Recorder({ knob, clock });
    this.player = new Player({ knob, out, clock, onStep: () => this._punch && this._punchFill() });
    this.pause = new Pause({ knob });
    this.stop = new Stop({ knob, color, onEnter: () => this.emit("stop") });
    this._current = null;
    this._hold = null; // appui en cours : { time, value, ticks, travel, recording }
    this._punch = null; // punch-in en cours : { value, step, index }
    this._offsetTimer = null; // passe de décalage en cours
    this._offsetAtStart = 0;
    this._releasedAt = -Infinity;
    this._flashTimer = null;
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

  get loop() {
    return this.player.loop;
  }

  // ---------- gestes ----------

  _onPress() {
    this._endOffsetPass();
    const modifier = this.isModifierHeld();
    // Pendant le geste d'annulation, les clics ne font ni pause ni effacement.
    if (modifier) this.knob.button.swallowClick();
    this._hold = { time: this.clock.now(), value: this.knob.value, ticks: [], travel: 0, recording: false, modifier };
  }

  _onTurn(inc) {
    const hold = this._hold;
    if (hold && !hold.recording) {
      // Appui en cours : on attend d'avoir assez tourné pour démarrer.
      hold.ticks.push({ time: this.clock.now(), inc });
      hold.travel += Math.abs(inc);
      if (hold.travel >= RECORD_THRESHOLD) {
        if (this.current === this.player) this._startPunch();
        else this._startRecording();
      }
      return;
    }
    if (this._punch) {
      this._punchFill(); // l'ancienne valeur couvre le temps écoulé
      this._punch.value = wrap(this._punch.value + inc, 128);
      this._emit(this._punch.value);
      return;
    }
    if (this.current === this.recorder) {
      this.recorder.record(this._apply(inc));
      return;
    }
    if (this.clock.now() - this._releasedAt < RELEASE_GUARD) return; // cran parasite
    if (this.current === this.player) {
      this._offsetTurn(inc);
      return;
    }
    this._apply(inc); // arrêt / pause : valeur à la main
  }

  _onRelease({ long } = {}) {
    const hold = this._hold;
    this._hold = null;
    this._releasedAt = this.clock.now();
    // Un enregistrement court est suivi d'un "click" du bouton : il ne doit pas compter
    // (sauf si le clic a déjà été neutralisé par le geste d'annulation).
    const clickWillFollow = !long && !hold?.modifier;
    if (this._punch) {
      this._endPunch();
      this._ignoreNextClick = clickWillFollow;
      return;
    }
    if (hold?.recording) {
      this.recorder.finish();
      this._ignoreNextClick = clickWillFollow;
      if (this.recorder.isValid()) {
        this.player.load(this.recorder.take);
        this.current = this.player;
      } else {
        this.current = this.player.isEmpty ? this.stop : this.pause;
      }
      return;
    }
    // clic court pendant que le contrôle est maintenu : annulation immédiate
    if (hold?.modifier) this.undo();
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

  _apply(inc) {
    const value = wrap(this.knob.value + inc, 128);
    this._emit(value);
    return value;
  }

  _emit(value) {
    this.knob.value = value;
    this.out(this.knob.id, value);
  }

  // ---------- nouvel enregistrement ----------

  _startRecording() {
    const hold = this._hold;
    hold.recording = true;
    this.current = this.recorder;
    this.knob.value = hold.value;
    this.recorder.begin(hold.time, hold.value);
    for (const { time, inc } of hold.ticks) this.recorder.record(this._apply(inc), time);
  }

  // ---------- overdub : punch-in ----------

  _startPunch() {
    const hold = this._hold;
    hold.recording = true;
    const net = hold.ticks.reduce((sum, { inc }) => sum + inc, 0);
    this.loop.checkpoint();
    this.player.muted = true;
    const position = this.player.position();
    this._punch = {
      value: wrap(this.player.outputValue + net, 128),
      step: position?.step ?? null,
      index: position?.index ?? 0,
    };
    this.knob.color = PUNCH_COLOR;
    this._emit(this._punch.value);
    this._emitState();
  }

  /** Écrit la valeur du punch-in sur la portion de boucle parcourue depuis le dernier appel. */
  _punchFill() {
    const punch = this._punch;
    const position = this.player.position();
    if (!position) return;
    const raw = this.loop.toRaw(punch.value);
    if (punch.step && position.step !== punch.step) {
      // on a changé de pas : finir l'ancien, puis commencer le nouveau
      const edge = punch.step.reverse ? punch.step.start : punch.step.end - 1;
      this.loop.write(punch.index, edge, raw);
      const begin = position.step.reverse ? position.step.end - 1 : position.step.start;
      this.loop.write(begin, position.index, raw);
    } else {
      this.loop.write(punch.index, position.index, raw);
    }
    punch.step = position.step;
    punch.index = position.index;
  }

  _endPunch() {
    if (!this._punch) return;
    this._punchFill();
    this._punch = null;
    this.player.muted = false;
    this.loop.rebuild();
    this.player.refresh();
    this.knob.color = this.player.color;
    this._emitState();
  }

  // ---------- overdub : décalage ----------

  _offsetTurn(inc) {
    const starting = !this._offsetTimer;
    if (starting) {
      this.loop.checkpoint();
      this._offsetAtStart = this.loop.offset;
      this.knob.color = OFFSET_COLOR;
    }
    this._offsetTimer?.stop();
    this._offsetTimer = this.clock.after(OFFSET_IDLE, () => this._endOffsetPass());
    if (starting) this._emitState();
    this.loop.setOffset(this.loop.offset + inc);
    this.player.refreshOutput();
  }

  _endOffsetPass() {
    if (!this._offsetTimer) return;
    this._offsetTimer.stop();
    this._offsetTimer = null;
    // revenu au point de départ : pas de niveau d'annulation pour rien
    if (this.loop.offset === this._offsetAtStart) this.loop.discardCheckpoint();
    this.knob.color = this.current.color;
    this._emitState();
  }

  // ---------- annulation ----------

  undo() {
    this._endOffsetPass();
    // Sans boucle, l'annulation ne fait rien du tout.
    if (this.player.isEmpty || !this.loop.canUndo) return false;
    this.loop.undo();
    if (this.player.isEmpty) {
      this.current = this.stop;
    } else {
      if (this.current === this.stop) this.current = this.pause;
      this.player.refresh();
    }
    this._flash();
    return true;
  }

  _flash() {
    this._flashTimer?.stop();
    this.knob.setRgbAnimation(ANIMATION.STROBE, 1);
    this._flashTimer = this.clock.after(FLASH_DURATION, () => {
      this._flashTimer = null;
      this._restoreAnimation();
    });
  }

  _restoreAnimation() {
    if (this.current === this.player) this.knob.setRgbAnimation(ANIMATION.PULSE, PLAYING_PULSE);
    else this.knob.setRgbAnimation(ANIMATION.NONE);
  }

  // ---------- commandes ----------

  /** Arrête et efface la boucle et son historique d'annulation. */
  clear() {
    this.current = this.stop;
    this.player.clear();
    this._emit(0);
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

  /** Nom de l'état en cours : stop | record | play | pause | punch | offset */
  get state() {
    if (this._punch) return "punch";
    if (this._offsetTimer) return "offset";
    if (this._current === this.recorder) return "record";
    if (this._current === this.player) return "play";
    if (this._current === this.pause) return "pause";
    return "stop";
  }

  _emitState() {
    const state = this.state;
    if (state === this._lastState) return;
    this._lastState = state;
    this.emit("state", state);
  }

  set current(mode) {
    if (this._current === mode) return;
    if (this._current === this.player) {
      this._endPunch();
      this._endOffsetPass();
    }
    this._current?.deactivate();
    this._current = mode;
    mode.activate();
    this._emitState();
  }

  dispose() {
    this._offsetTimer?.stop();
    this._flashTimer?.stop();
    this._current?.deactivate();
    this._unbind();
  }
}
