/*----------------------------------------*\
  MFT - Clock.js
  Ordonnanceur sans dérive et annulable.

  - after(delay, fn)  : appelle fn une fois après delay ms.
  - loop(step)        : appelle step(time) tout de suite, puis à nouveau
                        après le délai que step renvoie, etc.
                        step renvoie null/undefined pour arrêter.
                        Les échéances sont calculées sur une horloge
                        absolue : les petits retards de setTimeout ne
                        s'accumulent pas.

  Toutes les tâches renvoient un handle avec stop() qui annule
  immédiatement : plus de boucle "fantôme" qui termine son pas en cours.

  Une erreur dans une tâche est consignée (onError) au lieu de faire planter
  le programme : une boucle en erreur s'arrête, les autres continuent.

  L'horloge est injectable (now / setTimer / clearTimer) pour les tests.
\*----------------------------------------*/

import { now as defaultNow } from "./tools.js";
import { reportError } from "./guard.js";

// Si on prend plus de retard que ça (ordinateur en veille, processus gelé),
// on se recale sur l'heure actuelle au lieu de rattraper tous les pas d'un coup.
const MAX_LATENESS = 250;

export default class Clock {
  constructor({ now = defaultNow, setTimer = setTimeout, clearTimer = clearTimeout, onError = reportError } = {}) {
    this.now = now;
    this.onError = onError;
    this._setTimer = setTimer;
    this._clearTimer = clearTimer;
  }

  after(delay, fn) {
    let timer = this._setTimer(() => {
      timer = null;
      try {
        fn();
      } catch (error) {
        this.onError("minuterie", error);
      }
    }, Math.max(0, delay));
    return {
      stop: () => {
        if (timer !== null) this._clearTimer(timer);
        timer = null;
      },
      get running() {
        return timer !== null;
      },
    };
  }

  loop(step) {
    let running = true;
    let timer = null;
    let next = this.now();

    const arm = () => {
      if (timer !== null) this._clearTimer(timer);
      timer = this._setTimer(tick, Math.max(0, next - this.now()));
    };

    const tick = () => {
      timer = null;
      if (!running) return;
      let delay;
      try {
        delay = step(next);
      } catch (error) {
        // cette boucle s'arrête, le reste du programme continue
        running = false;
        this.onError("boucle", error);
        return;
      }
      if (!running) return; // step a pu appeler stop()
      if (delay === null || delay === undefined || !Number.isFinite(delay)) {
        running = false;
        return;
      }
      next += Math.max(0, delay);
      if (this.now() - next > MAX_LATENESS) next = this.now();
      arm();
    };

    const handle = {
      stop: () => {
        running = false;
        if (timer !== null) this._clearTimer(timer);
        timer = null;
      },
      /**
       * Multiplie le temps restant avant le prochain pas par ratio.
       * Sert à appliquer un changement de vitesse sans attendre la fin d'un pas long.
       */
      rescale: (ratio) => {
        if (!running || timer === null || !(ratio > 0)) return;
        const t = this.now();
        next = t + Math.max(0, next - t) * ratio;
        arm();
      },
      get running() {
        return running;
      },
    };

    tick();
    return handle;
  }
}

/** Horloge partagée par défaut. */
export const clock = new Clock();
