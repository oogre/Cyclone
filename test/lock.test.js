import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { acquireLock, AlreadyRunningError, launcher, isMftRunning, LOCK_FILE } from "../src/common/lock.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "mft-lock-"));

test("Verrou : la seconde instance est refusée, avec un message qui dit comment arrêter la première", () => {
  const dir = tmp();
  const release = acquireLock(dir, { pid: 1001, launchedBy: "launchagent", isRunning: () => true });
  assert.throws(
    () => acquireLock(dir, { pid: 1002, launchedBy: "terminal", isRunning: () => true }),
    (error) => error instanceof AlreadyRunningError && /1001/.test(error.message) && /débranchez le Twister/.test(error.message)
  );
  release();
  assert.equal(fs.existsSync(path.join(dir, LOCK_FILE)), false, "verrou libéré à l'arrêt");
  const again = acquireLock(dir, { pid: 1002, isRunning: () => true });
  again();
});

test("Verrou : message adapté quand la première instance vient d'un Terminal", () => {
  const dir = tmp();
  acquireLock(dir, { pid: 2001, launchedBy: "terminal", isRunning: () => true });
  assert.throws(() => acquireLock(dir, { pid: 2002, isRunning: () => true }), /Ctrl\+C/);
});

test("Verrou : un fichier resté après un plantage est ignoré", () => {
  const dir = tmp();
  acquireLock(dir, { pid: 3001, isRunning: () => true }); // jamais libéré : « plantage »
  const release = acquireLock(dir, { pid: 3002, isRunning: () => false });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, LOCK_FILE), "utf8")).pid, 3002);
  release();
});

test("Verrou : un fichier illisible est remplacé", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, LOCK_FILE), "n'importe quoi");
  const release = acquireLock(dir, { pid: 4001, isRunning: () => true });
  release();
});

test("Verrou : libérer ne supprime pas le verrou d'une autre instance", () => {
  const dir = tmp();
  const releaseOld = acquireLock(dir, { pid: 5001, isRunning: () => true });
  fs.writeFileSync(path.join(dir, LOCK_FILE), JSON.stringify({ pid: 5002 }));
  releaseOld();
  assert.equal(fs.existsSync(path.join(dir, LOCK_FILE)), true);
});

test("Verrou : détection du lanceur et d'un processus disparu ou étranger", () => {
  assert.equal(launcher({ XPC_SERVICE_NAME: "com.MFT.program" }), "launchagent");
  assert.equal(launcher({}), "terminal");
  assert.equal(isMftRunning(2 ** 22 + 12345), false, "processus inexistant");
  assert.equal(isMftRunning(process.pid), false, "processus existant mais qui n'est pas MFT");
});
