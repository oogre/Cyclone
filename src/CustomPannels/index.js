/*----------------------------------------*\
  MFT - CustomPannels/index.js
  Types de panneaux utilisables dans conf.json ("type").
  Pour ajouter un panneau : créer la classe (hérite de Bases/Pannel.js)
  et l'exporter ici.
\*----------------------------------------*/

export { default as RegularPannel } from "./RegularPannel.js";
export { default as SequencerPannel } from "./Sequencer/index.js";
