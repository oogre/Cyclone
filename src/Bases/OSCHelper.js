/*----------------------------------------*\
  MFT - OSCHelper.js
  OSC : envoi des valeurs du Twister, et réception (pilotage des LED).

  ENVOI (vers OSC_OUT_HOST:OSC_OUT_PORT) - p = panneau, k = encodeur 0..15
    /pannel/<p>/knob/<k>/value      v        chaque valeur envoyée en MIDI (0..127)
    /pannel/<p>/knob/<k>/turn       inc      cran de rotation (+1 / -1)
    /pannel/<p>/knob/<k>/press | release | click | doubleclick | longpress
    /pannel/<p>/knob/<k>/state      s        séquenceur : stop | record | play | pause | punch | offset
    /pannel/<p>/knob/<k>/order      o        séquenceur : NORMAL | REVERSE | PING_PONG | RANDOM
    /pannel/<p>/knob/<k>/speed      v        séquenceur : vitesse 0..127 (64 = normale)
    /pannel/current                 p type   panneau affiché

  RÉCEPTION (port OSC_IN_PORT, depuis OSC_IN_HOST : ce Mac par défaut)
    /pannel/<p>/knob/<k>/value       v         anneau 0..127
    /pannel/<p>/knob/<k>/color       r g b     couleur 0..255
    /pannel/<p>/knob/<k>/hue         h         teinte 0..1
    /pannel/<p>/knob/<k>/off                   couleur inactive
    /pannel/<p>/knob/<k>/rgb/<anim>  [amount]  none|strobe|pulse|brightness|rainbow
    /pannel/<p>/knob/<k>/ring/<anim> [amount]  none|strobe|pulse|brightness
  <p> est un numéro de panneau, ou "current" pour le panneau affiché.
  Ne pilote que l'affichage, jamais le MIDI.
\*----------------------------------------*/

import { Server, Client } from "node-osc";
import { createLogger } from "../common/logger.js";
import { reportError } from "../common/guard.js";

const log = createLogger("osc");

const NULL_OSC = Object.freeze({
  enabled: false,
  send() {},
  on() {},
  close() {},
});

/**
 * @param enabled   interrupteur général (OSC_ENABLED)
 * @param input     { enabled, host, port } : réception (pilotage des LED)
 * @param output    { enabled, host, port } : envoi des valeurs
 */
export const createOsc = ({ enabled = true, input = {}, output = {} } = {}) => {
  if (!enabled) return NULL_OSC;
  let server = null;
  let client = null;

  if (input.enabled !== false) {
    const host = input.host ?? "127.0.0.1";
    server = new Server(input.port, host, () => log.info(`réception sur ${host}:${input.port}`));
    // Sans ce gestionnaire, un port déjà occupé ferait planter tout le programme.
    server._sock?.on("error", (error) => log.error(`réception ${host}:${input.port} : ${error.message} (désactivée)`));
    server.on("error", (error) => log.warn(error.message));
  }
  if (output.enabled !== false) {
    client = new Client(output.host ?? "127.0.0.1", output.port);
    client._sock?.on?.("error", (error) => reportError("envoi OSC", error));
    log.info(`envoi vers ${output.host ?? "127.0.0.1"}:${output.port}`);
  }

  return {
    enabled: true,
    send: (address, ...values) => {
      if (!client) return;
      client.send(address, ...values, (error) => error && reportError("envoi OSC", error));
    },
    on: (event, handler) => server?.on(event, handler),
    close: () => {
      try { server?.close(); } catch {}
      try { client?.close(); } catch {}
    },
  };
};

const ADDRESS = /^\/pannel\/(current|\d+)\/knob\/(\d+)\/(.+)$/;

/**
 * Applique un message OSC [address, ...args] aux pixels.
 * getPannel(id | "current") renvoie le panneau visé.
 * Renvoie true si le message a été compris.
 */
export const routePixelMessage = ([address, ...args], getPannel) => {
  const match = ADDRESS.exec(address ?? "");
  if (!match) return false;
  const [, pannelId, knobId, command] = match;
  const pannel = getPannel(pannelId === "current" ? "current" : Number(pannelId));
  const knob = pannel?.knobs[Number(knobId)];
  if (!knob) {
    log.warn(`${address} : panneau ou encodeur inexistant`);
    return false;
  }
  const [kind, animation] = command.split("/");
  try {
    switch (kind) {
      case "value": knob.value = args[0]; break;
      case "color": knob.color = args.slice(0, 3); break;
      case "hue": knob.hue = args[0]; break;
      case "off": knob.lightOff(); break;
      case "rgb": knob.setRgbAnimation(animation, args[0]); break;
      case "ring": knob.setRingAnimation(animation, args[0]); break;
      default:
        log.warn(`${address} : commande inconnue`);
        return false;
    }
  } catch (error) {
    log.warn(`${address} : ${error.message}`);
    return false;
  }
  return true;
};
