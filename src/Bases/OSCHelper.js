/*----------------------------------------*\
  MFT - OSCHelper.js
  Serveur / client OSC optionnel, et routeur des messages vers les LED.

  Adresses reçues (k = encodeur 0..15) :
    /pannel/<p>/knob/<k>/value       v         anneau 0..127
    /pannel/<p>/knob/<k>/color       r g b     couleur 0..255
    /pannel/<p>/knob/<k>/hue         h         teinte 0..1
    /pannel/<p>/knob/<k>/off                   couleur inactive
    /pannel/<p>/knob/<k>/rgb/<anim>  [amount]  none|strobe|pulse|brightness|rainbow
    /pannel/<p>/knob/<k>/ring/<anim> [amount]  none|strobe|pulse|brightness
  <p> est un numéro de panneau, ou "current" pour le panneau affiché.

  Si OSC_ENABLED est false, createOsc renvoie un objet inerte.
\*----------------------------------------*/

import { Server, Client } from "node-osc";
import { createLogger } from "../common/logger.js";

const log = createLogger("osc");

const NULL_OSC = Object.freeze({
  enabled: false,
  send() {},
  on() {},
  close() {},
});

export const createOsc = ({ enabled = true, inPort, outPort, outHost = "127.0.0.1" } = {}) => {
  if (!enabled) return NULL_OSC;
  const server = new Server(inPort, "0.0.0.0", () => log.info(`écoute sur le port ${inPort}`));
  // Sans ce gestionnaire, un port déjà occupé ferait planter tout le programme.
  server._sock?.on("error", (error) => log.error(`port ${inPort} : ${error.message} (OSC désactivé)`));
  server.on("error", (error) => log.warn(error.message));
  const client = new Client(outHost, outPort);
  return {
    enabled: true,
    send: (address, ...values) => client.send(address, ...values, () => {}),
    on: (event, handler) => server.on(event, handler),
    close: () => {
      try { server.close(); } catch {}
      try { client.close(); } catch {}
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
