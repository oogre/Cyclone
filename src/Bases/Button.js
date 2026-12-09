/*----------------------------------------*\
  MFT - Button.js
  Bouton poussoir (clic des encodeurs, boutons latéraux).

  Événements (EventEmitter, plusieurs écouteurs possibles) :
    "press"        appui physique, immédiat
    "release"      relâchement physique, immédiat   -> ({ duration, long })
    "longPress"    le bouton est tenu depuis LONG_PRESS_DELAY (pendant l'appui)
    "click"        clic simple confirmé : aucun second appui pendant
                   DOUBLE_CLICK_DELAY après le relâchement
    "doubleClick"  second clic court dans la fenêtre, émis au relâchement

  Clic et double-clic sont exclusifs : un double-clic n'émet jamais "click".
  Le prix à payer est la latence du clic simple (DOUBLE_CLICK_DELAY).
  Un appui long n'est jamais compté comme un clic.

  swallowClick() : appelé pendant un appui, cet appui ne produira ni
  "click" ni "doubleClick" (utile quand il sert à autre chose, par exemple
  un geste combiné avec un autre encodeur).

  Anti-rebond : un appui qui arrive moins de DEBOUNCE ms après un
  relâchement est ignoré (ainsi que le relâchement qui suit). Les
  relâchements ne sont jamais ignorés : le bouton ne peut pas rester
  bloqué "enfoncé". Les messages en double (deux 127 de suite) sont ignorés.
\*----------------------------------------*/

import { EventEmitter } from "node:events";
import { clock as defaultClock } from "../common/Clock.js";

export const BUTTON_DEFAULTS = Object.freeze({
  debounce: 15,
  doubleClickDelay: 250,
  longPressDelay: 500,
});

export default class Button extends EventEmitter {
  constructor({ clock = defaultClock, ...options } = {}) {
    super();
    this.clock = clock;
    this.options = { ...BUTTON_DEFAULTS, ...options };
    this._pressed = false;
    this._ignored = false; // appui ignoré par l'anti-rebond
    this._pressedAt = 0;
    this._releasedAt = -Infinity;
    this._long = false;
    this._longTimer = null;
    this._clickTimer = null; // attente d'un éventuel second clic
    this._secondPress = false;
    this._swallow = false;
  }

  get pressed() {
    return this._pressed;
  }

  /** L'appui en cours ne donnera ni "click" ni "doubleClick". */
  swallowClick() {
    if (this._pressed) this._swallow = true;
  }

  /** Valeur MIDI reçue : > 0 = appuyé, 0 = relâché. */
  update(value) {
    if (value > 0) this._press();
    else this._release();
  }

  _press() {
    if (this._pressed || this._ignored) return; // doublon
    const t = this.clock.now();
    if (t - this._releasedAt < this.options.debounce) {
      this._ignored = true;
      return;
    }
    this._pressed = true;
    this._pressedAt = t;
    this._long = false;
    this._secondPress = this._clickTimer !== null;
    this._clickTimer?.stop();
    this._clickTimer = null;
    this._longTimer = this.clock.after(this.options.longPressDelay, () => {
      this._longTimer = null;
      this._long = true;
      this.emit("longPress");
    });
    this.emit("press");
  }

  _release() {
    if (this._ignored) {
      this._ignored = false;
      return;
    }
    if (!this._pressed) return; // doublon
    const t = this.clock.now();
    this._pressed = false;
    this._releasedAt = t;
    this._longTimer?.stop();
    this._longTimer = null;
    const long = this._long;
    this.emit("release", { duration: t - this._pressedAt, long });

    if (this._swallow) {
      this._swallow = false;
      this._secondPress = false;
      return;
    }
    if (long) {
      this._secondPress = false;
      return;
    }
    if (this._secondPress) {
      this._secondPress = false;
      this.emit("doubleClick");
      return;
    }
    this._clickTimer = this.clock.after(this.options.doubleClickDelay, () => {
      this._clickTimer = null;
      this.emit("click");
    });
  }

  /** Annule les minuteries en cours et revient à l'état relâché, sans émettre. */
  reset() {
    this._longTimer?.stop();
    this._clickTimer?.stop();
    this._longTimer = this._clickTimer = null;
    this._pressed = this._ignored = this._long = this._secondPress = this._swallow = false;
  }
}
