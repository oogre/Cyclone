/*----------------------------------------*\
  MFT - MidiTools.js
  Accès aux ports MIDI.

  - Un seul port par nom et par sens, partagé : deux panneaux qui sortent
    vers "V-4EX" utilisent le même port (avant : deux ports, dont deux
    ports virtuels du même nom si l'appareil était absent).
  - Si le port n'existe pas, un port virtuel du même nom est créé.
  - Toutes les valeurs envoyées sont validées (entiers 0..127, canal 0..15).
  - La liste des ports est interrogée avec des objets temporaires,
    libérés aussitôt avec destroy().
  - Un client MIDI permanent (keeper) est créé au premier accès et n'est
    jamais libéré. Sur macOS, libérer le DERNIER client d'un processus peut
    arrêter la connexion au serveur MIDI : toute création de client échoue
    ensuite (erreur CoreMIDI -10833) et le programme plante. Ça arrivait au
    démarrage via launchd, quand les objets temporaires étaient les seuls
    clients du processus.
  - La librairie native est chargée à la demande et peut être remplacée
    par un faux périphérique (setMidiBackend) pour les tests.
\*----------------------------------------*/

import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { toMidi } from "./tools.js";
import { createLogger } from "./logger.js";

const log = createLogger("midi");
const require = createRequire(import.meta.url);

export const MIDI_MESSAGE = Object.freeze({
  NOTE_OFF: 0x80,
  NOTE_ON: 0x90,
  KEY_PRESSURE: 0xa0,
  CONTROL_CHANGE: 0xb0,
  PROGRAM_CHANGE: 0xc0,
  CHANNEL_PRESSURE: 0xd0,
  PITCH_BEND: 0xe0,
});

let backend = null;
let keeper = null; // client MIDI permanent, jamais libéré (voir l'en-tête)
const outputs = new Map();
const inputs = new Map();

const getBackend = () => {
  backend ??= require("@julusian/midi");
  keeper ??= new backend.Input();
  return backend;
};

/** Remplace la librairie MIDI (tests). Ferme les ports déjà ouverts. */
export const setMidiBackend = (fake) => {
  closeAll();
  backend = fake;
  keeper = null;
};

const dispose = (device) => {
  try {
    (device.destroy ?? device.closePort)?.call(device);
  } catch (error) {
    log.debug("libération d'un port", error);
  }
};

const portNames = (device) =>
  Array.from({ length: device.getPortCount() }, (_, id) => device.getPortName(id));

// De nouveaux objets à chaque appel : sur macOS, c'est ce qui garantit
// une liste à jour après un branchement / débranchement.
export const listPorts = () => {
  const midi = getBackend();
  const input = new midi.Input();
  const output = new midi.Output();
  try {
    return { inputs: portNames(input), outputs: portNames(output) };
  } finally {
    dispose(input);
    dispose(output);
  }
};

/** [index entrée, index sortie], -1 si absent. */
export const getID = (name) => {
  const { inputs: ins, outputs: outs } = listPorts();
  return [ins.indexOf(name), outs.indexOf(name)];
};

/** Vrai si l'appareil physique est présent en entrée ET en sortie. */
export const isConnected = (name) => getID(name).every((id) => id >= 0);

const isChannel = (channel) => Number.isInteger(channel) && channel >= 0 && channel <= 15;

export class MidiOutput {
  constructor(name) {
    this.name = name;
    this.device = new (getBackend().Output)();
    const id = listPorts().outputs.indexOf(name);
    this.virtual = id < 0;
    if (this.virtual) {
      this.device.openVirtualPort(name);
      log.info(`sortie "${name}" introuvable : port virtuel créé`);
    } else {
      this.device.openPort(id);
      log.info(`sortie "${name}" ouverte`);
    }
  }

  send(status, data1, data2) {
    if (!this.device) return;
    this.device.sendMessage([status & 0xff, toMidi(data1), toMidi(data2)]);
  }

  sendCC(channel, number, value) {
    if (!isChannel(channel)) {
      log.warn(`canal MIDI invalide (${channel}) vers "${this.name}"`);
      return;
    }
    this.send(MIDI_MESSAGE.CONTROL_CHANGE | channel, number, value);
  }

  close() {
    if (!this.device) return;
    dispose(this.device);
    this.device = null;
    outputs.delete(this.name);
  }
}

/**
 * Entrée MIDI. Événements :
 *  - "cc"      (channel, number, value, deltaTime)
 *  - "noteon"  (channel, note, velocity, deltaTime)
 *  - "noteoff" (channel, note, velocity, deltaTime)
 *  - "message" (bytes, deltaTime) pour tout message
 */
export class MidiInput extends EventEmitter {
  constructor(name) {
    super();
    this.name = name;
    this.device = new (getBackend().Input)();
    const id = listPorts().inputs.indexOf(name);
    this.virtual = id < 0;
    this.device.on("message", (deltaTime, message) => this._onMessage(deltaTime, message));
    if (this.virtual) {
      this.device.openVirtualPort(name);
      log.info(`entrée "${name}" introuvable : port virtuel créé`);
    } else {
      this.device.openPort(id);
      log.info(`entrée "${name}" ouverte`);
    }
  }

  _onMessage(deltaTime, message) {
    const [status, data1, data2] = message;
    const type = status & 0xf0;
    const channel = status & 0x0f;
    log.debug(`${this.name} <- type:${type.toString(16)} ch:${channel} ${data1} ${data2}`);
    this.emit("message", message, deltaTime);
    switch (type) {
      case MIDI_MESSAGE.CONTROL_CHANGE:
        this.emit("cc", channel, data1, data2, deltaTime);
        break;
      case MIDI_MESSAGE.NOTE_ON:
        // Note On de vélocité 0 = Note Off (convention MIDI)
        this.emit(data2 === 0 ? "noteoff" : "noteon", channel, data1, data2, deltaTime);
        break;
      case MIDI_MESSAGE.NOTE_OFF:
        this.emit("noteoff", channel, data1, data2, deltaTime);
        break;
    }
  }

  close() {
    if (!this.device) return;
    this.device.removeAllListeners?.("message");
    dispose(this.device);
    this.device = null;
    this.removeAllListeners();
    inputs.delete(this.name);
  }
}

export const openOutput = (name) => {
  if (!outputs.has(name)) outputs.set(name, new MidiOutput(name));
  return outputs.get(name);
};

export const openInput = (name) => {
  if (!inputs.has(name)) inputs.set(name, new MidiInput(name));
  return inputs.get(name);
};

export const closeAll = () => {
  [...outputs.values(), ...inputs.values()].forEach((port) => port.close());
};
