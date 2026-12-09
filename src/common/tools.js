/*----------------------------------------*\
  MFT - tools.js
  Fonctions utilitaires pures (sans effet de bord).
\*----------------------------------------*/

export const isNumber = (n) => typeof n === "number" && Number.isFinite(n);

/** Borne value entre min et max (l'ordre de min/max n'a pas d'importance). */
export const constrain = (min, max, value) =>
  Math.min(Math.max(min, max), Math.max(Math.min(min, max), value));

/** Interpolation linéaire, amount est borné entre 0 et 1. */
export const lerp = (a, b, amount) => a + (b - a) * constrain(0, 1, amount);

/** Modulo toujours positif : wrap(-1, 128) === 127. */
export const wrap = (value, modulo) => ((value % modulo) + modulo) % modulo;

/** Valeur MIDI 7 bits valide (entier 0..127). NaN donne 0. */
export const toMidi = (value) => (isNumber(value) ? Math.round(constrain(0, 127, value)) : 0);

export const wait = (time) => new Promise((resolve) => setTimeout(resolve, isNumber(time) ? time : 0));

export const capitalize = ([first = "", ...rest]) => first.toUpperCase() + rest.join("");

/** Temps monotone en millisecondes (ne saute pas si l'heure système change). */
export const now = () => performance.now();

/** Entrée [-6, 6] -> sortie ]0, 1[ */
export const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/**
 * Teinte (0..360) d'une couleur RGB (0..255).
 * Les gris (r = g = b) n'ont pas de teinte : on renvoie 0 au lieu de NaN.
 */
export const RGB2HUE = (r, g, b) => {
  const [red, green, blue] = [r, g, b].map((v) => constrain(0, 255, isNumber(v) ? v : 0) / 255);
  const vMax = Math.max(red, green, blue);
  const vMin = Math.min(red, green, blue);
  const delta = vMax - vMin;
  if (delta === 0) return 0;
  let hue;
  if (vMax === red) hue = (green - blue) / delta;
  else if (vMax === green) hue = 2 + (blue - red) / delta;
  else hue = 4 + (red - green) / delta;
  return Math.round((hue * 60 + 360) % 360);
};
