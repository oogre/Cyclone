import { test } from "node:test";
import assert from "node:assert/strict";
import MidiFighterTwister from "../src/MidiFighterTwister.js";
import { normalize } from "../src/common/config.js";
import { createOsc } from "../src/Bases/OSCHelper.js";
import { setLevel } from "../src/common/logger.js";
import { createFakeClock, createFakeMidi } from "./helpers.js";

setLevel("silent");
const T = "Midi Fighter Twister";

const setup = () => {
  const clock = createFakeClock();
  const midi = createFakeMidi();
  const sent = [];
  const osc = { on() {}, send: (address, ...values) => sent.push([address, ...values]), close() {} };
  const conf = normalize({
    PANNELS: [
      { type: "SequencerPannel", midiDeviceName: "seq", COLOR: [64, 0, 127] },
      { type: "RegularPannel", midiDeviceName: "reg", COLOR: [127, 127, 0] },
    ],
  });
  const mft = new MidiFighterTwister(conf, { midi, clock, osc });
  const tw = {
    turn: (knob, inc) => midi.receive(T, 0, knob, 64 + inc),
    press: (knob) => midi.receive(T, 1, knob, 127),
    release: (knob) => midi.receive(T, 1, knob, 0),
    side: (n) => {
      midi.receive(T, 3, n, 127);
      clock.advance(40);
      midi.receive(T, 3, n, 0);
      clock.advance(40);
    },
  };
  const at = (prefix) => sent.filter(([a]) => a.startsWith(prefix));
  return { clock, midi, mft, tw, sent, at };
};

test("OSC : chaque valeur envoyée en MIDI part aussi en OSC (entier 0..127)", () => {
  const { tw, sent, at } = setup();
  tw.side(12); // RegularPannel (panneau 1)
  sent.length = 0;
  tw.turn(5, 1);
  tw.turn(5, 1);
  assert.deepEqual(at("/pannel/1/knob/5/value"), [
    ["/pannel/1/knob/5/value", 1],
    ["/pannel/1/knob/5/value", 2],
  ]);
});

test("OSC : les gestes bruts de chaque encodeur", () => {
  const { tw, clock, sent } = setup();
  tw.side(12);
  sent.length = 0;
  tw.turn(3, -1);
  tw.press(3);
  clock.advance(30);
  tw.release(3);
  clock.advance(100);
  tw.press(3);
  clock.advance(30);
  tw.release(3); // double-clic
  clock.advance(100);
  tw.press(3);
  clock.advance(600); // appui long
  tw.release(3);
  clock.advance(300);
  const gestures = sent.map(([a, ...v]) => [a.replace("/pannel/1/knob/3/", ""), ...v]).filter(([a]) => a !== "value");
  assert.deepEqual(gestures, [
    ["turn", -1],
    ["press"],
    ["release"],
    ["press"],
    ["release"],
    ["doubleclick"],
    ["press"],
    ["longpress"],
    ["release"],
  ]);
});

test("OSC : état du séquenceur, ordre et vitesse", () => {
  const { tw, clock, at } = setup();
  tw.press(0);
  tw.turn(0, 5); // enregistrement
  clock.advance(100);
  tw.release(0); // lecture
  clock.advance(300);
  tw.press(0);
  tw.turn(0, 3); // punch-in
  clock.advance(50);
  tw.release(0);
  clock.advance(300);
  tw.turn(0, 2); // décalage
  clock.advance(700);
  tw.press(0);
  clock.advance(30);
  tw.release(0); // clic : pause
  clock.advance(300);
  assert.deepEqual(
    at("/pannel/0/knob/0/state").map(([, s]) => s),
    ["record", "play", "punch", "play", "offset", "play", "pause"]
  );
  // contrôle (encodeur 1) : vitesse et ordre, envoyés sur l'adresse du séquenceur
  for (let i = 0; i < 3; i++) tw.turn(1, 1);
  tw.press(1);
  for (let i = 0; i < 16; i++) tw.turn(1, 1);
  tw.release(1);
  assert.deepEqual(at("/pannel/0/knob/0/speed").map(([, v]) => v), [65, 66, 67]);
  assert.deepEqual(at("/pannel/0/knob/0/order"), [["/pannel/0/knob/0/order", "REVERSE"]]);
});

test("OSC : les boucles jouées sont envoyées, y compris quand le panneau n'est pas affiché", () => {
  const { tw, clock, sent, at } = setup();
  tw.press(0);
  tw.turn(0, 5);
  clock.advance(100);
  tw.turn(0, 5);
  clock.advance(100);
  tw.release(0);
  tw.side(12); // on affiche l'autre panneau
  sent.length = 0;
  clock.advance(1000);
  assert.ok(at("/pannel/0/knob/0/value").length >= 9);
});

test("OSC : panneau affiché, au démarrage puis à chaque changement", () => {
  const { tw, at } = setup();
  tw.side(12);
  tw.side(9);
  assert.deepEqual(at("/pannel/current"), [
    ["/pannel/current", 0, "SequencerPannel"],
    ["/pannel/current", 1, "RegularPannel"],
    ["/pannel/current", 0, "SequencerPannel"],
  ]);
});

test("OSC réel : envoi et réception UDP sur ce Mac", async () => {
  const port = 39000 + Math.floor(Math.random() * 1000);
  const osc = createOsc({ input: { port, host: "127.0.0.1" }, output: { port, host: "127.0.0.1" } });
  const received = new Promise((resolve) => osc.on("message", resolve));
  await new Promise((r) => setTimeout(r, 100)); // le temps d'ouvrir le port
  osc.send("/pannel/0/knob/3/value", 42);
  const message = await received;
  assert.deepEqual(message, ["/pannel/0/knob/3/value", 42]);
  osc.close();
});

test("OSC désactivé : rien n'est ouvert", () => {
  const osc = createOsc({ enabled: false });
  assert.equal(osc.enabled, false);
  osc.send("/x", 1);
  osc.close();
});
