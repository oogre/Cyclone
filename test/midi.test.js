import { test } from "node:test";
import assert from "node:assert/strict";
import { setMidiBackend, listPorts, isConnected, openInput, openOutput, closeAll } from "../src/common/MidiTools.js";
import { setLevel } from "../src/common/logger.js";

setLevel("silent");

// Fausse librairie MIDI qui compte les clients vivants, comme CoreMIDI.
const createFakeBackend = (ports = ["Midi Fighter Twister"]) => {
  const stats = { alive: 0, destroyedWhileLast: 0, created: 0 };
  class Device {
    constructor() {
      stats.alive++;
      stats.created++;
      this.alive = true;
    }
    getPortCount() { return ports.length; }
    getPortName(i) { return ports[i]; }
    openPort() {}
    openVirtualPort() {}
    closePort() {}
    on() {}
    removeAllListeners() {}
    sendMessage() {}
    destroy() {
      if (!this.alive) return;
      if (stats.alive === 1) stats.destroyedWhileLast++;
      this.alive = false;
      stats.alive--;
    }
  }
  return { stats, backend: { Input: class extends Device {}, Output: class extends Device {} } };
};

test("MidiTools : le dernier client MIDI n'est jamais libéré (erreur CoreMIDI -10833)", () => {
  const { stats, backend } = createFakeBackend();
  setMidiBackend(backend);
  for (let i = 0; i < 10; i++) listPorts(); // comme le watchdog
  assert.equal(isConnected("Midi Fighter Twister"), true);
  assert.equal(stats.destroyedWhileLast, 0);
  assert.ok(stats.alive >= 1, "au moins un client reste vivant");
  openInput("Midi Fighter Twister");
  openOutput("Midi Fighter Twister");
  closeAll();
  assert.equal(stats.destroyedWhileLast, 0, "même à la fermeture des ports");
  assert.ok(stats.alive >= 1);
});

test("MidiTools : un seul port par nom", () => {
  const { backend } = createFakeBackend(["a"]);
  setMidiBackend(backend);
  assert.equal(openOutput("a"), openOutput("a"));
  assert.equal(openOutput("virtuel"), openOutput("virtuel"));
  assert.equal(openOutput("virtuel").virtual, true);
  closeAll();
});
