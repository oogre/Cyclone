/*----------------------------------------*\
  MFT - Loop.js
  Les données d'une boucle, sans aucune notion de temps réel.

  La boucle est une courbe échantillonnée : une valeur brute (0..127)
  toutes les RESOLUTION ms. Ce format rend l'overdub simple :
    - punch-in : write(de, à, valeur) remplace une portion sur place ;
    - offset   : décalage global ajouté à la sortie, modulo 128 (127 + 1 = 0) :
                 la forme est conservée, rien n'est écrasé contre 0 ou 127 ;
    - historique : chaque modification peut être annulée (undo), sur
      plusieurs niveaux. L'effacement vide aussi l'historique.

  steps : la courbe découpée en paliers de valeur constante
          [{ value, start, end, duration }]  (start/end en échantillons,
          end exclu, duration en ms), c'est ce que joue le Player.
\*----------------------------------------*/

import { constrain, wrap } from "../../../common/tools.js";

export const RESOLUTION = 2; // ms par échantillon
export const MAX_HISTORY = 32;

export default class Loop {
  constructor({ resolution = RESOLUTION, maxHistory = MAX_HISTORY } = {}) {
    this.resolution = resolution;
    this.maxHistory = maxHistory;
    this.grid = new Uint8Array(0);
    this.offset = 0;
    this.history = [];
    this._steps = [];
  }

  get isEmpty() {
    return this.grid.length === 0;
  }

  get length() {
    return this.grid.length;
  }

  get duration() {
    return this.grid.length * this.resolution;
  }

  get steps() {
    return this._steps;
  }

  get canUndo() {
    return this.history.length > 0;
  }

  /** Valeur jouée pour une valeur brute : décalage appliqué modulo 128. */
  output(raw) {
    return wrap(raw + this.offset, 128);
  }

  /** Valeur brute qui donnera `value` en sortie (pour écrire ce qu'on entend). */
  toRaw(value) {
    return wrap(Math.round(value - this.offset), 128);
  }

  /** Mémorise l'état actuel pour pouvoir y revenir (undo). */
  checkpoint() {
    this.history.push({ grid: this.grid.slice(), offset: this.offset });
    if (this.history.length > this.maxHistory) this.history.shift();
  }

  /** Oublie le dernier point mémorisé (modification finalement sans effet). */
  discardCheckpoint() {
    this.history.pop();
  }

  undo() {
    const previous = this.history.pop();
    if (!previous) return false;
    this.grid = previous.grid;
    this.offset = previous.offset;
    this._rebuild();
    return true;
  }

  /** Charge un enregistrement { events: [{ time, value }], endTime }. Annulable. */
  load({ events, endTime }) {
    if (!this.isEmpty) this.checkpoint();
    const start = events[0].time;
    const length = Math.max(1, Math.round((endTime - start) / this.resolution));
    const grid = new Uint8Array(length);
    events.forEach((event, i) => {
      const from = Math.round((event.time - start) / this.resolution);
      const to = i + 1 < events.length ? Math.round((events[i + 1].time - start) / this.resolution) : length;
      grid.fill(constrain(0, 127, event.value), constrain(0, length, from), constrain(0, length, to));
    });
    this.grid = grid;
    this.offset = 0;
    this._rebuild();
  }

  /** Efface la boucle et son historique : sans boucle, il n'y a rien à annuler. */
  clear() {
    this.history = [];
    this.grid = new Uint8Array(0);
    this.offset = 0;
    this._rebuild();
  }

  /**
   * Écrit `raw` sur les échantillons de `from` à `to` inclus (dans un sens ou
   * dans l'autre). N'appelle pas checkpoint : c'est à l'appelant de le faire
   * une fois au début d'une passe d'overdub. Appeler rebuild() à la fin.
   */
  write(from, to, raw) {
    if (this.isEmpty) return;
    const last = this.grid.length - 1;
    const a = constrain(0, last, Math.round(Math.min(from, to)));
    const b = constrain(0, last, Math.round(Math.max(from, to)));
    this.grid.fill(constrain(0, 127, raw), a, b + 1);
  }

  setOffset(offset) {
    this.offset = wrap(Math.round(offset), 128);
  }

  valueAt(index) {
    return this.grid[constrain(0, this.grid.length - 1, Math.floor(index))];
  }

  rebuild() {
    this._rebuild();
  }

  _rebuild() {
    const steps = [];
    const { grid, resolution } = this;
    let start = 0;
    for (let i = 1; i <= grid.length; i++) {
      if (i === grid.length || grid[i] !== grid[start]) {
        steps.push({ value: grid[start], start, end: i, duration: (i - start) * resolution });
        start = i;
      }
    }
    this._steps = steps;
  }
}
