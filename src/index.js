#!/usr/local/bin/node
/*----------------------------------------*\
  MFT - index.js
  Point d'entrée. Lancé par le LaunchAgent (scripts/com.MFT.agent.plist)
  au branchement du Twister ; se termine quand le Twister est débranché.
\*----------------------------------------*/

import { loadConfig } from "./common/config.js";
import { setLevel, createLogger } from "./common/logger.js";
import { wait } from "./common/tools.js";
import MidiFighterTwister, { DeviceDisconnectedError } from "./MidiFighterTwister.js";

const log = createLogger("main");
let mft = null;

const shutdown = (code) => {
  try {
    mft?.dispose();
  } catch (error) {
    log.error("arrêt :", error);
  }
  process.exit(code);
};

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

try {
  const conf = loadConfig();
  process.title = conf.PROCESS_NAME;
  if (!process.env.MFT_LOG_LEVEL) setLevel(conf.LOG_LEVEL);
  log.info(`configuration : ${conf.directory}`);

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
  log.error(error.message);
  if (error.name !== "ConfigError") log.error(error.stack);
  shutdown(1);
}
