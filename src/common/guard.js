/*----------------------------------------*\
  MFT - guard.js
  Isolation des erreurs : une erreur dans le traitement d'un message ou
  d'une minuterie est consignée dans les logs, et le programme continue.
  Sans ça, une seule exception imprévue arrêtait MFT et faisait perdre
  toutes les boucles en cours.

  - reportError(label, error) : consigne l'erreur. La pile d'appels complète
    n'est écrite qu'à la première occurrence de chaque message ; les
    répétitions sont résumées pour ne pas noyer les logs.
  - guard(label, fn) : renvoie fn protégée (même arguments, même retour,
    undefined en cas d'erreur).
\*----------------------------------------*/

import { createLogger } from "./logger.js";

const log = createLogger("erreur");
const seen = new Map(); // "label: message" -> nombre d'occurrences

export const reportError = (label, error) => {
  const message = error?.message ?? String(error);
  const key = `${label}: ${message}`;
  const count = (seen.get(key) ?? 0) + 1;
  seen.set(key, count);
  if (count === 1) {
    log.error(`${key} (MFT continue)`);
    if (error?.stack) log.error(error.stack);
  } else if (count <= 3 || count % 100 === 0) {
    log.error(`${key} (${count}e occurrence)`);
  }
};

/** Nombre d'erreurs consignées (tests, diagnostic). */
export const errorCount = () => [...seen.values()].reduce((a, b) => a + b, 0);

export const resetErrors = () => seen.clear();

export const guard =
  (label, fn) =>
  (...args) => {
    try {
      return fn(...args);
    } catch (error) {
      reportError(label, error);
      return undefined;
    }
  };
