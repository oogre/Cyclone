#!/usr/bin/env node
/*----------------------------------------*\
  MFT - midi-monitor.js
  Affiche les ports MIDI, puis les messages reçus d'un port.
  Usage : npm run monitor -- "Midi Fighter Twister"
  (remplace l'ancien test/index.js)
\*----------------------------------------*/

import { listPorts, openInput, closeAll } from "../src/common/MidiTools.js";
import { setLevel } from "../src/common/logger.js";

setLevel("warn");
const name = process.argv[2] ?? "Midi Fighter Twister";
const { inputs, outputs } = listPorts();
console.log("Entrées :", inputs.length ? inputs.join(", ") : "aucune");
console.log("Sorties :", outputs.length ? outputs.join(", ") : "aucune");

if (!inputs.includes(name)) {
  console.log(`"${name}" n'est pas branché.`);
  process.exit(1);
}
console.log(`\nÉcoute de "${name}" (Ctrl+C pour quitter)\n`);
const input = openInput(name);
input.on("message", ([status, data1, data2]) => {
  const type = (status & 0xf0).toString(16);
  console.log(`type:${type} canal:${status & 0x0f} numéro:${data1} valeur:${data2}`);
});
process.on("SIGINT", () => {
  closeAll();
  process.exit(0);
});
