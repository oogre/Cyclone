/*----------------------------------------*\
  MFT - lock.js
  Une seule instance de MFT à la fois.

  Au démarrage, MFT écrit dans MFT.pid (dossier de config) son numéro de
  processus et qui l'a lancé (le LaunchAgent ou un Terminal). Si une autre
  instance tourne déjà, acquireLock lève AlreadyRunningError avec un message
  qui dit comment l'arrêter. Un fichier resté après un plantage est ignoré :
  on vérifie que le processus existe encore et que c'est bien MFT (un numéro
  de processus peut avoir été réutilisé par un autre programme).
\*----------------------------------------*/

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const LOCK_FILE = "MFT.pid";

export class AlreadyRunningError extends Error {
  constructor(info) {
    const how =
      info.launchedBy === "launchagent"
        ? "lancée par le LaunchAgent au branchement du Twister : débranchez le Twister pour l'arrêter"
        : "lancée depuis un Terminal : arrêtez-la avec Ctrl+C dans ce Terminal";
    super(`MFT tourne déjà (processus ${info.pid}, ${how})`);
    this.name = "AlreadyRunningError";
    this.info = info;
  }
}

/** Qui a lancé ce processus : launchd renseigne XPC_SERVICE_NAME pour ses jobs. */
export const launcher = (env = process.env) =>
  env.XPC_SERVICE_NAME === "com.MFT.program" ? "launchagent" : "terminal";

/** Le processus `pid` existe-t-il, et est-ce bien MFT ? */
export const isMftRunning = (pid) => {
  try {
    process.kill(pid, 0); // n'envoie rien : teste seulement l'existence
  } catch (error) {
    if (error.code === "ESRCH") return false; // n'existe plus
  }
  try {
    const command = execFileSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
    return /\bMFT\b|index\.js/.test(command);
  } catch {
    return false;
  }
};

const readLock = (file) => {
  try {
    const info = JSON.parse(fs.readFileSync(file, "utf8"));
    return Number.isInteger(info.pid) ? info : null;
  } catch {
    return null; // absent ou illisible : considéré comme libre
  }
};

/**
 * Prend le verrou dans `directory`. Renvoie une fonction qui le libère.
 * @param options { pid, launchedBy, isRunning } remplaçables pour les tests
 */
export const acquireLock = (
  directory,
  { pid = process.pid, launchedBy = launcher(), isRunning = isMftRunning } = {}
) => {
  const file = path.join(directory, LOCK_FILE);
  const info = { pid, launchedBy, startedAt: new Date().toISOString() };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(file, JSON.stringify(info), { flag: "wx" }); // échoue si le fichier existe
      return () => {
        // on ne supprime que notre propre verrou
        if (readLock(file)?.pid === pid) fs.rmSync(file, { force: true });
      };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const other = readLock(file);
    if (other && other.pid !== pid && isRunning(other.pid)) throw new AlreadyRunningError(other);
    fs.rmSync(file, { force: true }); // verrou périmé (plantage) : on le remplace
  }
  throw new Error(`impossible de prendre le verrou ${file}`);
};
