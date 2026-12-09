import { test } from "node:test";
import assert from "node:assert/strict";
import MidiFighterTwister, { DeviceDisconnectedError } from "../src/MidiFighterTwister.js";
import { normalize } from "../src/common/config.js";
import { createFakeClock, createFakeMidi, NULL_OSC } from "./helpers.js";
import { STEP } from "../src/CustomPannels/Sequencer/CustomKnobs/Orderer.js";

const TWISTER = "Midi Fighter Twister";

const setup = () => {
  const clock = createFakeClock();
  const midi = createFakeMidi();
  const conf = normalize({
    PANNELS: [
      { type: "SequencerPannel", midiDeviceName: "seq", midiChannel: 0, COLOR: [64, 0, 127] },
      { type: "RegularPannel", midiDeviceName: "reg", midiChannel: 2, COLOR: [127, 127, 0] },
      { type: "SequencerPannel", midiDeviceName: "seq", midiChannel: 1, COLOR: [0, 127, 64] },
      { type: "Inexistant", midiDeviceName: "x" },
    ],
  });
  const mft = new MidiFighterTwister(conf, { midi, clock, osc: NULL_OSC });
  const twister = {
    turn: (knob, inc) => midi.receive(TWISTER, 0, knob, 64 + inc),
    press: (knob) => midi.receive(TWISTER, 1, knob, 127),
    release: (knob) => midi.receive(TWISTER, 1, knob, 0),
    side: (number) => {
      midi.receive(TWISTER, 3, number, 127);
      clock.advance(40);
      midi.receive(TWISTER, 3, number, 0);
      clock.advance(40);
    },
  };
  const outTo = (port, channel, cc) =>
    midi.sent.filter((m) => m.port === port && m.channel === channel && m.number === cc).map((m) => m.value);
  return { clock, midi, mft, twister, outTo };
};

test("MFT : type inconnu ignoré, ports de sortie partagés par nom", () => {
  const { mft, midi } = setup();
  assert.equal(mft.pannels.length, 3);
  assert.equal(mft.pannels[0].output, mft.pannels[2].output);
  assert.equal(mft.pannels[0].output, midi.openOutput("seq"));
});

test("MFT : boutons latéraux changent de panneau", () => {
  const { mft, twister } = setup();
  assert.equal(mft.currentPannelId, 0);
  twister.side(12);
  assert.equal(mft.currentPannelId, 1);
  twister.side(9);
  twister.side(9);
  assert.equal(mft.currentPannelId, 2);
});

test("RegularPannel : rotation et double-clic vers la sortie du panneau", () => {
  const { mft, twister, clock, outTo } = setup();
  twister.side(12); // panneau 1 (RegularPannel, canal 2)
  twister.turn(5, 1);
  twister.turn(5, 1);
  twister.press(5);
  clock.advance(30);
  twister.release(5);
  clock.advance(100);
  twister.press(5);
  clock.advance(30);
  twister.release(5);
  assert.deepEqual(outTo("reg", 2, 6), [1, 2, 0]);
  assert.equal(mft.currentPannel.knobs[5].value, 0);
});

test("Séquenceur : enregistre un geste et le rejoue en boucle avec ses durées", () => {
  const { twister, clock, outTo, midi } = setup();
  twister.press(0); // t=0, valeur 0
  clock.advance(100);
  twister.turn(0, 10); // t=100 -> 10
  clock.advance(100);
  twister.turn(0, 10); // t=200 -> 20
  clock.advance(200);
  twister.release(0); // t=400 : boucle de 400 ms (le temps après le dernier geste compte)
  midi.clear();
  clock.advance(1199); // 3 boucles moins 1 ms
  // pas : 0 (100ms), 10 (100ms), 20 (200ms)
  assert.deepEqual(outTo("seq", 0, 1), [10, 20, 0, 10, 20, 0, 10, 20]);
});

const recordLoop = (twister, clock) => {
  twister.press(0);
  clock.advance(100);
  twister.turn(0, 10);
  clock.advance(100);
  twister.release(0);
};

test("Séquenceur : clic = pause, puis reprise (après le délai de double-clic)", () => {
  const { twister, clock, outTo, midi, mft } = setup();
  const seq = mft.pannels[0].sequencers[0];
  recordLoop(twister, clock);
  clock.advance(1000);
  twister.press(0);
  clock.advance(30);
  twister.release(0);
  clock.advance(250);
  assert.equal(seq.current, seq.pause);
  midi.clear();
  clock.advance(2000);
  assert.deepEqual(outTo("seq", 0, 1), []);
  twister.press(0);
  clock.advance(30);
  twister.release(0);
  clock.advance(249);
  assert.deepEqual(outTo("seq", 0, 1), []);
  clock.advance(1);
  assert.equal(seq.current, seq.player);
  assert.ok(outTo("seq", 0, 1).length > 0);
});

test("Séquenceur : un clic avec des crans parasites ne réenregistre pas", () => {
  const { twister, clock, mft } = setup();
  const seq = mft.pannels[0].sequencers[0];
  recordLoop(twister, clock);
  const loop = seq.player.steps;
  clock.advance(1000);
  // appui avec 2 crans involontaires
  twister.press(0);
  assert.equal(seq.current, seq.player, "l'appui seul n'interrompt pas la lecture");
  twister.turn(0, 1);
  clock.advance(20);
  twister.turn(0, 1);
  clock.advance(30);
  twister.release(0);
  clock.advance(300);
  assert.equal(seq.player.steps, loop, "la boucle n'a pas été remplacée");
  assert.equal(seq.current, seq.pause, "c'était un clic : pause");
});

test("Séquenceur : l'enregistrement démarre à l'appui, crans d'amorce compris", () => {
  const { twister, clock, mft } = setup();
  const seq = mft.pannels[0].sequencers[0];
  twister.press(0); // t=0
  clock.advance(100);
  twister.turn(0, 1); // t=100 -> 1
  clock.advance(100);
  twister.turn(0, 1); // t=200 -> 2
  assert.equal(seq.current, seq.stop, "pas encore d'enregistrement");
  clock.advance(100);
  twister.turn(0, 1); // t=300 -> 3 : seuil atteint
  assert.equal(seq.current, seq.recorder);
  clock.advance(100);
  twister.release(0); // t=400
  assert.equal(seq.current, seq.player);
  assert.deepEqual(
    seq.player.steps.map((s) => [s.value, s.duration]),
    [[0, 100], [1, 100], [2, 100], [3, 100]]
  );
});

test("Séquenceur : un enregistrement court suivi d'un clic rapide n'efface pas la boucle", () => {
  const { twister, clock, mft } = setup();
  const seq = mft.pannels[0].sequencers[0];
  twister.press(0);
  twister.turn(0, 5);
  clock.advance(100);
  twister.release(0); // enregistrement court (< appui long)
  clock.advance(100);
  twister.press(0); // second appui rapide : le bouton y voit un double-clic
  clock.advance(30);
  twister.release(0);
  clock.advance(300);
  assert.equal(seq.player.isEmpty, false);
});

test("Séquenceur : double-clic arrête net et efface", () => {
  const { mft, twister, clock, outTo, midi } = setup();
  const seq = mft.pannels[0].sequencers[0];
  twister.press(0);
  twister.turn(0, 5);
  clock.advance(100);
  twister.turn(0, 5);
  clock.advance(100);
  twister.release(0);
  clock.advance(500);
  midi.clear();
  for (let i = 0; i < 2; i++) {
    twister.press(0);
    clock.advance(30);
    twister.release(0);
    clock.advance(100);
  }
  clock.advance(20000);
  assert.deepEqual(outTo("seq", 0, 1).slice(-1), [0]); // remise à 0, puis plus rien
  assert.equal(seq.player.playing, false);
  assert.equal(seq.player.isEmpty, true);
  assert.equal(seq.current, seq.stop);
});

test("Séquenceur : pause / lecture / pause pendant un pas long, sans boucle fantôme", () => {
  const { mft, twister, clock, outTo, midi } = setup();
  const seq = mft.pannels[0].sequencers[0];
  const click = () => {
    twister.press(0);
    clock.advance(30);
    twister.release(0);
  };
  twister.press(0);
  twister.turn(0, 5);
  clock.advance(5000); // pas de 5 s
  twister.turn(0, 5);
  clock.advance(10);
  twister.release(0);
  clock.advance(100);
  click(); // pause
  clock.advance(300);
  click(); // reprise
  clock.advance(300);
  click(); // pause, alors que le pas de 5 s n'est pas terminé
  clock.advance(300);
  midi.clear();
  clock.advance(30000);
  assert.deepEqual(outTo("seq", 0, 1), []);
  assert.equal(seq.current, seq.pause);
  assert.equal(seq.player.playing, false);
});

test("Séquenceur : la vitesse s'applique aussi au pas en cours", () => {
  const { mft, twister, clock, outTo, midi } = setup();
  twister.press(0);
  clock.advance(1000);
  twister.turn(0, 10);
  clock.advance(1000);
  twister.release(0); // pas de 1000 ms
  midi.clear();
  clock.advance(100);
  // contrôle (encodeur 1) à fond : jusqu'à 8x plus rapide
  for (let i = 0; i < 63; i++) twister.turn(1, 1);
  const before = outTo("seq", 0, 1).length;
  clock.advance(200);
  assert.ok(outTo("seq", 0, 1).length > before, "le pas en cours a été raccourci");
  assert.equal(mft.pannels[0].controlers[0].speed, 127);
});

test("Contrôle : maintenir + tourner choisit l'ordre, appliqué au relâchement", () => {
  const { mft, twister, clock } = setup();
  const seq = mft.pannels[0].sequencers[0];
  twister.press(1);
  for (let i = 0; i < 20; i++) twister.turn(1, 1); // -> REVERSE
  clock.advance(1000);
  twister.release(1);
  assert.equal(seq.player._order.type, "REVERSE");
  clock.advance(600);
  assert.equal(mft.pannels[0].controlers[0].current, mft.pannels[0].controlers[0].speeder);
});

test("Changement de panneau pendant un appui : le relâchement revient au bon panneau", () => {
  const { mft, twister, clock } = setup();
  const seq = mft.pannels[0].sequencers[0];
  twister.press(0);
  twister.turn(0, 3);
  clock.advance(100);
  twister.side(12); // on change de panneau en maintenant l'encodeur
  twister.release(0);
  assert.equal(seq.current, seq.player);
  assert.equal(mft.pannels[1].knobs[0].pressed, false);
});

test("Les LED du panneau inactif n'écrivent pas sur le Twister", () => {
  const { twister, clock, midi } = setup();
  twister.press(0);
  twister.turn(0, 3);
  clock.advance(100);
  twister.release(0);
  twister.side(12); // le séquenceur continue en arrière-plan
  midi.clear();
  clock.advance(1000);
  assert.ok(midi.sent.some((m) => m.port === "seq"), "la sortie MIDI continue");
  assert.ok(!midi.sent.some((m) => m.port === TWISTER), "mais pas l'affichage");
});

test("Watchdog : rejette quand le Twister est débranché", async () => {
  const { mft, midi, clock } = setup();
  const watching = mft.watchdog(1000);
  clock.advance(3000);
  midi.connected = false;
  clock.advance(1000);
  await assert.rejects(watching, DeviceDisconnectedError);
  mft.dispose();
});

test("Contrôle : recentré à chaque appui, il faut STEP crans pour changer d'ordre", () => {
  const { mft, twister, clock } = setup();
  const controler = mft.pannels[0].controlers[0];
  const turns = (n) => {
    for (let i = 0; i < Math.abs(n); i++) twister.turn(1, Math.sign(n));
  };
  twister.press(1);
  turns(STEP - 1);
  assert.equal(controler.order.type, "NORMAL", "STEP - 1 crans : pas encore");
  turns(1);
  assert.equal(controler.order.type, "REVERSE", "STEP crans : ordre suivant");
  assert.equal(controler.orderer.value, 48, "la valeur saute au milieu de REVERSE (32..63)");
  turns(-(STEP - 1));
  assert.equal(controler.order.type, "REVERSE", "pas d'aller-retour à la frontière");
  turns(STEP - 1);
  turns(STEP);
  assert.equal(controler.order.type, "PING_PONG", "chaque changement : STEP crans");
  turns(-STEP);
  assert.equal(controler.order.type, "REVERSE");
  clock.advance(1000);
  twister.release(1);
  clock.advance(1000);
  twister.press(1); // l'appui suivant recentre au milieu de REVERSE
  turns(-(STEP - 1));
  assert.equal(controler.order.type, "REVERSE", "recentré : STEP - 1 crans ne suffisent pas");
  turns(-1);
  assert.equal(controler.order.type, "NORMAL", "dans l'autre sens : ordre précédent");
  turns(-128);
  assert.equal(controler.order.type, "NORMAL", "un tour complet de course ramène au même ordre");
  twister.release(1);
});

test("Séquenceur rapide à vitesse max : la sortie MIDI garde tout, l'anneau du Twister est limité", () => {
  const { mft, twister, clock, midi } = setup();
  twister.press(0);
  for (let i = 0; i < 100; i++) {
    twister.turn(0, 1); // geste rapide : un cran par milliseconde
    clock.advance(1);
  }
  twister.release(0);
  for (let i = 0; i < 63; i++) twister.turn(1, 1); // vitesse max (x8)
  midi.clear();
  clock.advance(1000);
  const toInstrument = midi.sent.filter((m) => m.port === "seq" && m.number === 1).length;
  const toRing = midi.sent.filter((m) => m.port === TWISTER && m.channel === 0 && m.number === 0).length;
  assert.ok(toInstrument > 500, `sortie MIDI complète (${toInstrument} messages)`);
  assert.ok(toRing <= 101, `anneau limité à ~1 message / 10 ms (${toRing} messages)`);
  assert.equal(mft.pannels[0].knobs[0].value >= 0, true);
});

test("Watchdog : vérifie aussi les sorties des panneaux à chaque tour", async () => {
  const { mft, midi, clock } = setup();
  let refreshes = 0;
  midi.refreshOutputs = () => {
    refreshes++;
    return [];
  };
  const watching = mft.watchdog(1000);
  clock.advance(3000);
  assert.equal(refreshes, 4);
  midi.connected = false;
  clock.advance(1000);
  await assert.rejects(watching);
  mft.dispose();
});
