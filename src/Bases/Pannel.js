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

    notify   (address, ...values) => void : envoi OSC

  this.out(knobId, value) envoie le CC (knobId + 1) sur le canal du panneau,
  et la même valeur en OSC (/pannel/<id>/knob/<knobId>/value).
  this.notifyKnob(knobId, "nom", ...valeurs) envoie /pannel/<id>/knob/<knobId>/nom.
  Les gestes de chaque encodeur sont envoyés en OSC automatiquement.
\*----------------------------------------*/

import Knob from "./Knob.js";
import { clock as defaultClock } from "../common/Clock.js";
import { createLogger } from "../common/logger.js";
import { toMidi } from "../common/tools.js";

// gestes envoyés en OSC : événement de l'encodeur -> nom dans l'adresse
const GESTURES = { press: "press", release: "release", click: "click", doubleClick: "doubleclick", longPress: "longpress" };

export default class Pannel {
  constructor({
    id,
    conf = {},
    display,
    output = null,
    clock = defaultClock,
    knobCount = 16,
    button = {},
    notify = () => {},
  }) {
    this.notify = notify;
    this._id = id;
    this.conf = conf;
    this.clock = clock;
    this.output = output;
    this.channel = conf.midiChannel ?? 0;
    this.log = createLogger(`${this.constructor.name}#${id}`);
    this._active = false;
    this.knobs = Array.from({ length: knobCount }, (_, i) => new Knob({ id: i, display, clock, button }));
    for (const knob of this.knobs) {
      knob.on("turn", (inc) => this.notifyKnob(knob.id, "turn", inc));
      for (const [event, name] of Object.entries(GESTURES)) knob.on(event, () => this.notifyKnob(knob.id, name));
    }
  }

  /** Envoie /pannel/<id>/knob/<knobId>/<name> en OSC. */
  notifyKnob(knobId, name, ...values) {
    this.notify(`/pannel/${this._id}/knob/${knobId}/${name}`, ...values);
  }

  get id() {
    return this._id;
  }

  /** Envoie la valeur d'un encodeur vers la sortie MIDI du panneau (CC = id + 1) et en OSC. */
  out(knobId, value) {
    this.output?.sendCC(this.channel, knobId + 1, value);
    this.notifyKnob(knobId, "value", toMidi(value));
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
