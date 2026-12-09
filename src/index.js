#!/usr/local/bin/node
/*----------------------------------------*\
  MFT - index.js
  Point d'entrée. Lancé par le LaunchAgent (scripts/com.MFT.agent.plist)
  au branchement du Twister ; se termine quand le Twister est débranché.
\*----------------------------------------*/

import { loadConfig } from "./common/config.js";
import { setLevel, createLogger } from "./common/logger.js";
import { wait } from "./common/tools.js";
import { reportError } from "./common/guard.js";
import { acquireLock, AlreadyRunningError } from "./common/lock.js";
import MidiFighterTwister, { DeviceDisconnectedError } from "./MidiFighterTwister.js";

const log = createLogger("main");
let mft = null;
let releaseLock = () => {};

const shutdown = (code) => {
  try {
    mft?.dispose();
  } catch (error) {
    log.error("arrêt :", error);
  }
  try {
    releaseLock();
  } catch (error) {
    log.error("verrou :", error);
  }
  process.exit(code);
};

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

// Dernier filet : une erreur qui aurait échappé aux protections locales est
// consignée, et MFT continue plutôt que de perdre toutes les boucles.
// (Un plantage natif de la librairie MIDI, lui, ne peut pas être rattrapé.)
process.on("uncaughtException", (error) => reportError("erreur non rattrapée", error));
process.on("unhandledRejection", (error) => reportError("promesse rejetée", error));

try {
  const conf = loadConfig();
  process.title = conf.PROCESS_NAME;
  if (!process.env.MFT_LOG_LEVEL) setLevel(conf.LOG_LEVEL);
  log.info(`configuration : ${conf.directory}`);
  releaseLock = acquireLock(conf.directory); // une seule instance à la fois

  await wait(conf.START_DELAY);
  mft = new MidiFighterTwister(conf);
  await mft.watchdog(conf.WATCHDOG_INTERVAL);
  shutdown(0);
} catch (error) {
  // Débranchement du Twister : fin normale, launchd relancera au prochain branchement.
  if (error instanceof DeviceDisconnectedError) {
    log.info(error.message);
    shutdown(0);
  }
  if (error instanceof AlreadyRunningError) {
    log.warn(error.message); // pas une panne : l'autre instance continue
    process.exit(0);
  }
  log.error(error.message);
  if (error.name !== "ConfigError") log.error(error.stack);
  shutdown(1);
}
