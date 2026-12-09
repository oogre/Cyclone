/*----------------------------------------*\
  MFT - config.js
  Chargement et validation de la configuration.

  Dossier de configuration, par ordre de priorité :
    1. variable d'environnement MFT_CONFIG_DIR
    2. ~/Library/Application Support/MFT  (dossier personnel de l'utilisateur
       qui lance le processus, lu dans le système, indépendamment de $HOME)

  Pas ~/Documents : macOS protège ce dossier, et MFT lancé par launchd n'a
  pas le droit de le lire (erreur EPERM), contrairement au Terminal.

  La configuration de l'utilisateur est fusionnée avec les valeurs par
  défaut ci-dessous, puis vérifiée. En cas d'erreur, le message dit
  exactement quelle clé pose problème. L'objet renvoyé est gelé :
  personne ne peut le modifier en cours de route.
\*----------------------------------------*/

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULTS = Object.freeze({
  PROCESS_NAME: "MFT",
  MIDI_DEVICE_NAME: "Midi Fighter Twister",
  START_DELAY: 1000,
  WATCHDOG_INTERVAL: 1000,
  LOG_LEVEL: "info",
  KNOB_PER_BANK: 16,
  DISPLAY_INTERVAL: 10, // ms minimum entre deux valeurs d'anneau envoyées au Twister (0 = sans limite)
  OSC_ENABLED: true, // interrupteur général de l'OSC
  OSC_OUT_ENABLED: true, // envoi des valeurs du Twister
  OSC_OUT_HOST: "127.0.0.1", // adresse IP de la machine qui reçoit
  OSC_OUT_PORT: 3001,
  OSC_IN_ENABLED: true, // réception : pilotage des LED
  OSC_IN_HOST: "127.0.0.1", // "127.0.0.1" = depuis ce Mac seulement ; "0.0.0.0" = depuis le réseau
  OSC_IN_PORT: 3000,
  // Délais des boutons en millisecondes
  BUTTON: {
    DEBOUNCE: 15,
    DOUBLE_CLICK_DELAY: 250,
    LONG_PRESS_DELAY: 500,
  },
  // Boutons latéraux (canal 3) : numéro de CC -> action
  SIDE_BUTTONS: {
    9: "PREV_PANNEL",
    12: "NEXT_PANNEL",
    10: "RESET",
  },
  PANNELS: [],
});

export const SIDE_BUTTON_ACTIONS = Object.freeze(["PREV_PANNEL", "NEXT_PANNEL", "RESET"]);

export class ConfigError extends Error {
  constructor(file, problems) {
    super(`Configuration invalide (${file}) :\n  - ${problems.join("\n  - ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

export const defaultConfigDir = () => {
  if (process.env.MFT_CONFIG_DIR) return process.env.MFT_CONFIG_DIR;
  let home;
  try {
    home = os.userInfo().homedir; // ne dépend pas de $HOME (sudo, launchd)
  } catch {
    home = os.homedir();
  }
  return path.join(home, "Library", "Application Support", "MFT");
};

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

const deepFreeze = (obj) => {
  Object.values(obj).forEach((v) => v && typeof v === "object" && deepFreeze(v));
  return Object.freeze(obj);
};

/** Fusionne la config utilisateur avec les défauts et vérifie le tout. */
export const normalize = (raw, file = "conf.json") => {
  if (!isPlainObject(raw)) throw new ConfigError(file, ["le fichier doit contenir un objet JSON"]);

  const conf = {
    ...structuredClone(DEFAULTS),
    ...structuredClone(raw),
    BUTTON: { ...DEFAULTS.BUTTON, ...(raw.BUTTON ?? {}) },
    SIDE_BUTTONS: { ...(raw.SIDE_BUTTONS ?? DEFAULTS.SIDE_BUTTONS) },
  };
  const problems = [];

  if (typeof conf.MIDI_DEVICE_NAME !== "string" || !conf.MIDI_DEVICE_NAME)
    problems.push("MIDI_DEVICE_NAME doit être un nom de périphérique (texte)");
  for (const key of ["START_DELAY", "WATCHDOG_INTERVAL"])
    if (!isInt(conf[key], 0, 60000)) problems.push(`${key} doit être un entier entre 0 et 60000 (ms)`);
  if (!isInt(conf.KNOB_PER_BANK, 1, 16)) problems.push("KNOB_PER_BANK doit être un entier entre 1 et 16");
  if (!isInt(conf.DISPLAY_INTERVAL, 0, 1000)) problems.push("DISPLAY_INTERVAL doit être un entier entre 0 et 1000 (ms)");
  for (const key of ["OSC_ENABLED", "OSC_OUT_ENABLED", "OSC_IN_ENABLED"])
    if (typeof conf[key] !== "boolean") problems.push(`${key} doit être true ou false`);
  for (const key of ["OSC_OUT_HOST", "OSC_IN_HOST"])
    if (typeof conf[key] !== "string" || !conf[key]) problems.push(`${key} doit être une adresse IP (texte)`);
  for (const key of ["OSC_IN_PORT", "OSC_OUT_PORT"])
    if (!isInt(conf[key], 1, 65535)) problems.push(`${key} doit être un numéro de port (1..65535)`);
  for (const key of Object.keys(DEFAULTS.BUTTON))
    if (!isInt(conf.BUTTON[key], 0, 5000)) problems.push(`BUTTON.${key} doit être un entier entre 0 et 5000 (ms)`);

  for (const [number, action] of Object.entries(conf.SIDE_BUTTONS)) {
    if (!isInt(Number(number), 0, 127)) problems.push(`SIDE_BUTTONS : "${number}" n'est pas un numéro de CC valide`);
    if (!SIDE_BUTTON_ACTIONS.includes(action))
      problems.push(`SIDE_BUTTONS.${number} : action "${action}" inconnue (${SIDE_BUTTON_ACTIONS.join(", ")})`);
  }

  if (!Array.isArray(conf.PANNELS) || conf.PANNELS.length === 0) {
    problems.push("PANNELS doit être une liste d'au moins un panneau");
  } else {
    conf.PANNELS = conf.PANNELS.map((pannel, i) => {
      const where = `PANNELS[${i}]`;
      if (!isPlainObject(pannel)) {
        problems.push(`${where} doit être un objet`);
        return pannel;
      }
      const p = { midiChannel: 0, COLOR: [127, 127, 127], ...pannel };
      if (typeof p.type !== "string") problems.push(`${where}.type manquant`);
      if (typeof p.midiDeviceName !== "string" || !p.midiDeviceName)
        problems.push(`${where}.midiDeviceName doit être un nom de port MIDI`);
      if (!isInt(p.midiChannel, 0, 15)) problems.push(`${where}.midiChannel doit être entre 0 et 15`);
      if (!Array.isArray(p.COLOR) || p.COLOR.length !== 3 || !p.COLOR.every((c) => isInt(c, 0, 255)))
        problems.push(`${where}.COLOR doit être [rouge, vert, bleu] avec des valeurs 0..255`);
      return p;
    });
  }

  if (problems.length) throw new ConfigError(file, problems);
  return deepFreeze(conf);
};

export const loadConfig = (directory = defaultConfigDir()) => {
  const file = path.join(directory, "conf.json");
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    const hint =
      error.code === "EPERM"
        ? " : dossier protégé par macOS (Documents, Bureau, Téléchargements...), placez la config ailleurs"
        : error.code === "ENOENT"
          ? " : lancez npm run setup"
          : "";
    throw new ConfigError(file, [`impossible de lire le fichier (${error.code ?? error.message})${hint}`]);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(file, [`JSON invalide : ${error.message}`]);
  }
  return Object.freeze({ ...normalize(raw, file), directory });
};
