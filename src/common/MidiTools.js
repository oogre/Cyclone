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

/** Index du port `name` vu par ce device (-1 si absent). */
const findPort = (device, name) => portNames(device).indexOf(name);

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

/**
 * Port de sortie. Si l'appareil est absent, un port virtuel du même nom est
 * créé. refresh() (appelé par le watchdog) bascule ensuite tout seul :
 *   - appareil branché après coup  -> du port virtuel vers l'appareil ;
 *   - appareil débranché           -> retour sur un port virtuel.
 * L'objet MidiOutput ne change pas : les panneaux ne voient rien. Après une
 * bascule, la dernière valeur de chaque CC est renvoyée, pour que l'appareil
 * se retrouve tout de suite dans l'état des encodeurs.
 */
export class MidiOutput {
  constructor(name) {
    this.name = name;
    this.device = null;
    this.virtual = true;
    this._last = new Map(); // "status:data1" -> [status, data1, data2] (CC uniquement)
    this._open(listPorts().outputs.includes(name));
    log.info(this.virtual ? `sortie "${name}" introuvable : port virtuel créé` : `sortie "${name}" ouverte`);
  }

  /** Ouvre l'appareil (real = true) ou un port virtuel, en remplaçant le port actuel. */
  _open(real) {
    const device = new (getBackend().Output)();
    const id = real ? findPort(device, this.name) : -1;
    if (id >= 0) device.openPort(id);
    else device.openVirtualPort(this.name);
    if (this.device) dispose(this.device);
    this.device = device;
    this.virtual = id < 0;
    return !this.virtual;
  }

  /**
   * Bascule entre l'appareil et le port virtuel si la situation a changé.
   * @param names noms des sorties actuellement présentes (listPorts().outputs)
   * @returns "device" | "virtual" | null (pas de changement)
   */
  refresh(names = listPorts().outputs) {
    if (!this.device) return null;
    const present = names.includes(this.name);
    if (this.virtual && present) {
      if (!this._open(true)) return null;
      log.info(`sortie "${this.name}" : appareil branché, bascule vers l'appareil`);
    } else if (!this.virtual && !present) {
      this._open(false);
      log.warn(`sortie "${this.name}" : appareil débranché, retour sur un port virtuel`);
    } else {
      return null;
    }
    this._replay();
    return this.virtual ? "virtual" : "device";
  }

  _replay() {
    for (const message of this._last.values()) this.device.sendMessage(message);
  }

  send(status, data1, data2) {
    if (!this.device) return;
    const message = [status & 0xff, toMidi(data1), toMidi(data2)];
    if ((status & 0xf0) === MIDI_MESSAGE.CONTROL_CHANGE) this._last.set(`${message[0]}:${message[1]}`, message);
    this.device.sendMessage(message);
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

/**
 * Vérifie toutes les sorties ouvertes et bascule celles dont l'appareil est
 * apparu ou a disparu. Renvoie la liste des changements [{ name, to }].
 */
export const refreshOutputs = () => {
  const names = listPorts().outputs;
  const changes = [];
  for (const output of outputs.values()) {
    const to = output.refresh(names);
    if (to) changes.push({ name: output.name, to });
  }
  return changes;
};

export const closeAll = () => {
  [...outputs.values(), ...inputs.values()].forEach((port) => port.close());
};
