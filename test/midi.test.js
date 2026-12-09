import { test } from "node:test";
import assert from "node:assert/strict";
import { setMidiBackend, listPorts, isConnected, openInput, openOutput, closeAll, refreshOutputs } from "../src/common/MidiTools.js";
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

// Faux CoreMIDI dont la liste de sorties change en cours de route.
const createHotplugBackend = (outputs) => {
  const devices = [];
  class Device {
    constructor() {
      this.opened = null;
      this.sent = [];
      this.alive = true;
      devices.push(this);
    }
    getPortCount() { return outputs.length; }
    getPortName(i) { return outputs[i]; }
    openPort(i) { this.opened = { real: outputs[i] }; }
    openVirtualPort(name) { this.opened = { virtual: name }; }
    sendMessage(message) { this.sent.push(message); }
    on() {}
    removeAllListeners() {}
    closePort() {}
    destroy() { this.alive = false; }
  }
  return { devices, backend: { Input: class extends Device {}, Output: class extends Device {} } };
};

test("Sortie branchée après le démarrage : bascule du port virtuel vers l'appareil, et retour", () => {
  const outputs = ["Midi Fighter Twister"];
  const { backend } = createHotplugBackend(outputs);
  setMidiBackend(backend);
  const out = openOutput("V-4EX");
  assert.equal(out.virtual, true, "absent au démarrage : port virtuel");
  out.sendCC(0, 1, 42);
  out.sendCC(0, 2, 7);
  out.sendCC(0, 1, 43); // seule la dernière valeur de chaque CC compte
  assert.deepEqual(refreshOutputs(), [], "rien n'a changé");

  outputs.push("V-4EX"); // on branche le V-4EX
  assert.deepEqual(refreshOutputs(), [{ name: "V-4EX", to: "device" }]);
  assert.equal(out.virtual, false);
  assert.deepEqual(out.device.opened, { real: "V-4EX" });
  assert.deepEqual(out.device.sent, [[0xb0, 1, 43], [0xb0, 2, 7]], "état renvoyé à l'appareil");
  assert.equal(openOutput("V-4EX"), out, "les panneaux gardent le même objet");

  outputs.pop(); // on le débranche
  assert.deepEqual(refreshOutputs(), [{ name: "V-4EX", to: "virtual" }]);
  assert.equal(out.virtual, true);
  assert.deepEqual(out.device.opened, { virtual: "V-4EX" });
  closeAll();
});

test("Bascule : l'ancien port est bien libéré", () => {
  const outputs = [];
  const { backend, devices } = createHotplugBackend(outputs);
  setMidiBackend(backend);
  const out = openOutput("synth");
  const first = out.device;
  outputs.push("synth");
  refreshOutputs();
  assert.equal(first.alive, false);
  assert.equal(out.device.alive, true);
  assert.ok(devices.some((d) => d.alive && d !== out.device), "le client permanent reste vivant");
  closeAll();
});
