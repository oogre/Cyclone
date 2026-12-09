/*----------------------------------------*\
  MFT - Pannel.js
  Classe de base des panneaux : 16 encodeurs virtuels.

  Un CustomPannel hérite de Pannel et branche ses comportements sur
  this.knobs. Il reçoit dans le constructeur un objet d'options :

    id       numéro du panneau
    conf     sa section de configuration (COLOR, midiChannel, ...)
    display  les LED physiques (partagées)
    output   le port MIDI de sortie du panneau
    clock    l'horloge (injectable pour les tests)
    knobCount, button : nombre d'encodeurs, délais des boutons

  this.out(knobId, value) envoie le CC (knobId + 1) sur le canal du panneau.
\*----------------------------------------*/

import Knob from "./Knob.js";
import { clock as defaultClock } from "../common/Clock.js";
import { createLogger } from "../common/logger.js";

export default class Pannel {
  constructor({ id, conf = {}, display, output = null, clock = defaultClock, knobCount = 16, button = {} }) {
    this._id = id;
    this.conf = conf;
    this.clock = clock;
    this.output = output;
    this.channel = conf.midiChannel ?? 0;
    this.log = createLogger(`${this.constructor.name}#${id}`);
    this._active = false;
    this.knobs = Array.from({ length: knobCount }, (_, i) => new Knob({ id: i, display, clock, button }));
  }

  get id() {
    return this._id;
  }

  /** Envoie la valeur d'un encodeur vers la sortie MIDI du panneau (CC = id + 1). */
  out(knobId, value) {
    this.output?.sendCC(this.channel, knobId + 1, value);
  }

  /** Message du Twister destiné à l'encodeur `number`. */
  handleMidi(channel, number, value) {
    this.knobs[number]?.handleMidi(channel, value);
  }

  set enable(value) {
    this._active = !!value;
    this.knobs.forEach((knob) => (knob.enable = this._active));
  }

  get enable() {
    return this._active;
  }

  /** Bouton latéral "RESET" : à surcharger. */
  reset() {}

  /** Arrêt du programme : à surcharger pour arrêter boucles et minuteries. */
  dispose() {
    this.knobs.forEach((knob) => knob.reset());
  }
}
