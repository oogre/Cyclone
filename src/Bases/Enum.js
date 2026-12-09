/*----------------------------------------*\
  MFT - Enum.js
  Énumération figée : Enum.NOM -> valeur, isNOM(v), keyOf(v), includes(v).
\*----------------------------------------*/

export default class Enum {
  constructor(desc) {
    this.desc = Object.freeze({ ...desc });
    for (const [key, value] of Object.entries(this.desc)) {
      this[key] = value;
      this[`is${key}`] = (v) => v === value;
    }
    Object.freeze(this);
  }

  includes(value) {
    return Object.values(this.desc).includes(value);
  }

  keyOf(value) {
    return Object.keys(this.desc).find((key) => this.desc[key] === value);
  }

  get keys() {
    return Object.keys(this.desc);
  }

  toString() {
    return `{${Object.entries(this.desc)
      .map(([key, value]) => `${key} : ${value}`)
      .join(", ")}}`;
  }
}
