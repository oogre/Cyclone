/*----------------------------------------*\
  MFT - MidiFighterTwister.js
  Le contrôleur : reçoit le MIDI du Twister, gère les panneaux,
  les boutons latéraux, l'OSC et le watchdog.
\*----------------------------------------*/

import * as Midi from "./common/MidiTools.js";
import { clock as defaultClock } from "./common/Clock.js";
import { createLogger } from "./common/logger.js";
import { wrap } from "./common/tools.js";
import { guard, reportError } from "./common/guard.js";
import Button from "./Bases/Button.js";
import Display from "./Bases/Display.js";
import { KNOB_CHANNEL } from "./Bases/Knob.js";
import { createOsc, routePixelMessage } from "./Bases/OSCHelper.js";
import * as Pannels from "./CustomPannels/index.js";

const log = createLogger("MFT");

const SIDE_BUTTON_CHANNEL = 3;

export class DeviceDisconnectedError extends Error {
  constructor(name) {
    super(`le périphérique "${name}" a été débranché`);
    this.name = "DeviceDisconnectedError";
  }
}

export default class MidiFighterTwister {
  /**
   * @param conf   configuration normalisée (voir common/config.js)
   * @param deps   { midi, clock, osc } remplaçables pour les tests
   */
  constructor(conf, { midi = Midi, clock = defaultClock, osc = null } = {}) {
    this.conf = conf;
    this.midi = midi;
    this.clock = clock;
    this._pressedIn = new Map(); // encodeur -> panneau qui a reçu l'appui

    const name = conf.MIDI_DEVICE_NAME;
    this.input = midi.openInput(name);
    this.display = new Display(midi.openOutput(name), { clock, ringInterval: conf.DISPLAY_INTERVAL });

    const button = {
      debounce: conf.BUTTON.DEBOUNCE,
      doubleClickDelay: conf.BUTTON.DOUBLE_CLICK_DELAY,
      longPressDelay: conf.BUTTON.LONG_PRESS_DELAY,
    };

    this.osc =
      osc ??
      createOsc({
        enabled: conf.OSC_ENABLED,
        input: { enabled: conf.OSC_IN_ENABLED, host: conf.OSC_IN_HOST, port: conf.OSC_IN_PORT },
        output: { enabled: conf.OSC_OUT_ENABLED, host: conf.OSC_OUT_HOST, port: conf.OSC_OUT_PORT },
      });
    const notify = guard("envoi OSC", (address, ...values) => this.osc.send(address, ...values));

    this.pannels = conf.PANNELS.filter(({ type }) => {
      if (Pannels[type]) return true;
      log.warn(`type de panneau "${type}" inconnu : ignoré (disponibles : ${Object.keys(Pannels).join(", ")})`);
      return false;
    }).map(
      (pannelConf, id) =>
        new Pannels[pannelConf.type]({
          id,
          conf: pannelConf,
          display: this.display,
          output: midi.openOutput(pannelConf.midiDeviceName),
          clock,
          knobCount: conf.KNOB_PER_BANK,
          button,
          notify,
        })
    );
    if (this.pannels.length === 0) throw new Error("aucun panneau valide dans la configuration");

    const actions = {
      PREV_PANNEL: () => this.prevPannel(),
      NEXT_PANNEL: () => this.nextPannel(),
      RESET: () => this.pannels.forEach((pannel) => pannel.reset()),
    };
    this.sideButtons = new Map(
      Object.entries(conf.SIDE_BUTTONS).map(([number, action]) => {
        const btn = new Button({ clock, ...button });
        btn.on("press", actions[action]);
        return [Number(number), btn];
      })
    );

    // Une erreur dans le traitement d'un message ne fait échouer que ce message.
    this.input.on(
      "cc",
      guard("message MIDI", (channel, number, value) => this.handleCC(channel, number, value))
    );

    this.osc.on(
      "message",
      guard("message OSC", (message) =>
        routePixelMessage(message, (id) => (id === "current" ? this.currentPannel : this.pannels[id]))
      )
    );

    this.currentPannelId = 0;
  }

  handleCC(channel, number, value) {
    if (channel === SIDE_BUTTON_CHANNEL) {
      this.sideButtons.get(number)?.update(value);
      return;
    }
    let target = this.currentPannel;
    if (channel === KNOB_CHANNEL.BUTTON) {
      // Le relâchement va au panneau qui a reçu l'appui, même si on a
      // changé de panneau entre-temps : aucun bouton ne reste "enfoncé".
      if (value > 0) this._pressedIn.set(number, target);
      else {
        target = this._pressedIn.get(number) ?? target;
        this._pressedIn.delete(number);
      }
    }
    target.handleMidi(channel, number, value);
  }

  get currentPannel() {
    return this.pannels[this._currentPannelId];
  }

  get currentPannelId() {
    return this._currentPannelId;
  }

  set currentPannelId(id) {
    const next = wrap(id, this.pannels.length);
    if (next === this._currentPannelId) return;
    if (this.currentPannel) this.currentPannel.enable = false;
    this._currentPannelId = next;
    this.currentPannel.enable = true;
    this.osc.send("/pannel/current", next, this.currentPannel.constructor.name);
    log.info(`panneau ${next} (${this.currentPannel.constructor.name})`);
  }

  nextPannel() {
    this.currentPannelId = this._currentPannelId + 1;
  }

  prevPannel() {
    this.currentPannelId = this._currentPannelId - 1;
  }

  /**
   * Vérifie toutes les `interval` ms que le Twister est branché (la promesse
   * est rejetée quand il est débranché), et fait basculer les sorties des
   * panneaux entre appareil et port virtuel quand un appareil apparaît ou
   * disparaît.
   */
  watchdog(interval) {
    return new Promise((resolve, reject) => {
      this._watchdog = this.clock.loop(() => {
        let connected;
        try {
          connected = this.midi.isConnected(this.conf.MIDI_DEVICE_NAME);
        } catch (error) {
          // erreur passagère de la liste des ports : on réessaie au prochain tour
          reportError("watchdog", error);
          return interval;
        }
        if (connected) {
          // sorties des panneaux : bascule si un appareil est apparu / a disparu
          try {
            this.midi.refreshOutputs?.();
          } catch (error) {
            reportError("sorties MIDI", error);
          }
          return interval;
        }
        reject(new DeviceDisconnectedError(this.conf.MIDI_DEVICE_NAME));
        return null;
      });
      this._stopWatchdog = resolve;
    });
  }

  dispose() {
    this._watchdog?.stop();
    this._stopWatchdog?.();
    this.pannels.forEach((pannel) => pannel.dispose());
    this.display.dispose();
    this.osc.close();
    this.midi.closeAll();
  }
}
