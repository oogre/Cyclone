import { test } from "node:test";
import assert from "node:assert/strict";
import Loop from "../src/CustomPannels/Sequencer/CustomKnobs/Loop.js";
import MidiFighterTwister from "../src/MidiFighterTwister.js";
import { normalize } from "../src/common/config.js";
import { createFakeClock, createFakeMidi, NULL_OSC } from "./helpers.js";

// ---------- Loop (données) ----------

const take = (pairs, endTime) => ({ events: pairs.map(([time, value]) => ({ time, value })), endTime });

test("Loop : enregistrement -> courbe échantillonnée -> paliers", () => {
  const loop = new Loop({ resolution: 2 });
  loop.load(take([[1000, 0], [1100, 10], [1200, 20]], 1400));
  assert.equal(loop.length, 200);
  assert.deepEqual(
    loop.steps.map((s) => [s.value, s.start, s.end, s.duration]),
    [[0, 0, 50, 100], [10, 50, 100, 100], [20, 100, 200, 200]]
  );
});

test("Loop : write (dans les deux sens), décalage modulo 128, annulation multi-niveaux", () => {
  const loop = new Loop({ resolution: 2 });
  loop.load(take([[0, 10]], 20)); // 10 échantillons à 10
  loop.checkpoint();
  loop.write(7, 3, 50);
  loop.rebuild();
  assert.deepEqual([...loop.grid], [10, 10, 10, 50, 50, 50, 50, 50, 10, 10]);
  loop.checkpoint();
  loop.setOffset(100);
  assert.equal(loop.output(50), 22, "modulo 128 : 50 + 100 = 150 -> 22");
  assert.equal(loop.toRaw(22), 50, "et dans l'autre sens");
  loop.setOffset(-1);
  assert.equal(loop.offset, 127);
  assert.equal(loop.output(0), 127);
  assert.equal(loop.output(10), 9);
  assert.equal(loop.undo(), true); // décalage annulé
  assert.equal(loop.offset, 0);
  assert.equal(loop.undo(), true); // écriture annulée
  assert.deepEqual([...loop.grid], new Array(10).fill(10));
  assert.equal(loop.undo(), false);
});

test("Loop : un nouvel enregistrement est annulable, l'effacement vide l'historique", () => {
  const loop = new Loop();
  loop.load(take([[0, 1]], 100));
  loop.load(take([[0, 2]], 50));
  loop.undo();
  assert.equal(loop.valueAt(0), 1);
  assert.equal(loop.length, 50);
  loop.load(take([[0, 3]], 50));
  loop.clear();
  assert.equal(loop.isEmpty, true);
  assert.equal(loop.canUndo, false);
});

// ---------- Overdub sur le séquenceur ----------

const TWISTER = "Midi Fighter Twister";

const setup = () => {
  const clock = createFakeClock();
  const midi = createFakeMidi();
  const conf = normalize({
    PANNELS: [{ type: "SequencerPannel", midiDeviceName: "seq", COLOR: [64, 0, 127] }],
  });
  const mft = new MidiFighterTwister(conf, { midi, clock, osc: NULL_OSC });
  const seq = mft.pannels[0].sequencers[0];
  const tw = {
    turn: (knob, inc) => midi.receive(TWISTER, 0, knob, 64 + inc),
    press: (knob) => midi.receive(TWISTER, 1, knob, 127),
    release: (knob) => midi.receive(TWISTER, 1, knob, 0),
  };
  const out = () => midi.sent.filter((m) => m.port === "seq" && m.number === 1).map((m) => m.value);
  // Boucle de 400 ms : 0 (0-100 ms), 10 (100-200 ms), 20 (200-400 ms), démarrée à t = 200
  const recordLoop = () => {
    tw.press(0);
    clock.advance(100);
    tw.turn(0, 10);
    clock.advance(100);
    tw.turn(0, 10);
    clock.advance(200);
    tw.release(0);
  };
  // Annuler : maintenir le contrôle (encodeur 1), clic court sur le séquenceur, relâcher.
  const undoGesture = (clicks = 1) => {
    tw.press(1);
    clock.advance(50);
    for (let i = 0; i < clicks; i++) {
      tw.press(0);
      clock.advance(40);
      tw.release(0);
      clock.advance(40);
    }
    tw.release(1);
    clock.advance(100);
  };
  return { clock, midi, seq, tw, out, recordLoop, undoGesture };
};

const grid = (seq) => [...seq.loop.grid];

test("Décalage : tourner sans appuyer décale toute la boucle, la forme est conservée", () => {
  const { clock, midi, seq, tw, out, recordLoop } = setup();
  recordLoop();
  clock.advance(450); // dans le palier 0
  midi.clear();
  tw.turn(0, 5);
  tw.turn(0, 2);
  assert.deepEqual(out(), [5, 7], "le décalage s'entend tout de suite");
  assert.deepEqual(seq.knob.color, [255, 128, 0], "orange pendant le décalage");
  clock.advance(600);
  assert.deepEqual(seq.knob.color, [0, 255, 255], "retour à la couleur de lecture");
  midi.clear();
  clock.advance(800); // deux tours de boucle
  assert.deepEqual([...new Set(out())].sort((a, b) => a - b), [7, 17, 27]);
  assert.equal(seq.loop.steps.length, 3, "les données d'origine ne sont pas modifiées");
});

test("Punch-in : maintenir + tourner remplace sur place, là où on l'entend", () => {
  const { clock, midi, seq, tw, out, recordLoop } = setup();
  recordLoop(); // la lecture démarre à t=400 (relâchement)
  clock.advance(400 + 250); // position 250 ms dans la boucle (palier 20)
  tw.press(0);
  tw.turn(0, 1);
  tw.turn(0, 1);
  tw.turn(0, 1); // seuil atteint : punch-in à 23
  assert.equal(seq.player.muted, true);
  midi.clear();
  clock.advance(100); // la boucle avance sans rien sortir
  assert.deepEqual(out(), []);
  tw.release(0); // fin à 350 ms
  const g = grid(seq);
  // échantillons de 2 ms : 125 = 250 ms, 175 = 350 ms
  assert.ok(g.slice(125, 175).every((v) => v === 23), "portion remplacée");
  assert.ok(g.slice(100, 124).every((v) => v === 20), "avant : intact");
  assert.ok(g.slice(176).every((v) => v === 20), "après : intact");
  assert.ok(g.slice(0, 50).every((v) => v === 0) && g.slice(50, 100).every((v) => v === 10));
});

test("Punch-in : un tour complet en continu écrase toute la boucle", () => {
  const { clock, seq, tw, recordLoop } = setup();
  recordLoop();
  clock.advance(50);
  tw.press(0);
  tw.turn(0, 3);
  clock.advance(500); // plus d'un tour (400 ms)
  tw.release(0);
  assert.ok(grid(seq).every((v) => v === grid(seq)[0]));
  assert.equal(seq.loop.steps.length, 1);
});

test("Punch-in en ordre inversé : écrit à l'endroit entendu (temps de boucle à rebours)", () => {
  const { clock, seq, tw, recordLoop } = setup();
  recordLoop();
  // Contrôle (encodeur 1) : maintenir + tourner jusqu'à la zone REVERSE
  tw.press(1);
  for (let i = 0; i < 20; i++) tw.turn(1, 1);
  tw.release(1);
  assert.equal(seq.player._order.type, "REVERSE");
  clock.advance(1000);
  const start = seq.player.position().index;
  tw.press(0);
  tw.turn(0, -3);
  clock.advance(60);
  const end = seq.player.position().index;
  tw.release(0);
  assert.ok(end < start, `à l'envers, la position recule (${start} -> ${end})`);
  const g = grid(seq);
  const written = g[start];
  for (let i = end; i <= start; i++) assert.equal(g[i], written, `échantillon ${i}`);
  assert.equal(start - end, 30, "60 ms à vitesse normale = 30 échantillons");
});

test("Annuler (contrôle maintenu + clic) : plusieurs niveaux", () => {
  const { clock, seq, tw, recordLoop, undoGesture } = setup();
  recordLoop();
  const original = grid(seq);
  clock.advance(250);
  // punch-in
  tw.press(0);
  tw.turn(0, 3);
  clock.advance(50);
  tw.release(0);
  const punched = grid(seq);
  assert.notDeepEqual(punched, original);
  // décalage
  clock.advance(300);
  tw.turn(0, 4);
  clock.advance(700);
  assert.equal(seq.loop.offset, 4);
  undoGesture(); // annule le décalage
  assert.equal(seq.loop.offset, 0);
  assert.deepEqual(grid(seq), punched);
  undoGesture(); // annule le punch-in
  assert.deepEqual(grid(seq), original);
  assert.equal(seq.current, seq.player, "la lecture continue");
  assert.equal(seq.undo(), false, "plus rien à annuler");
});

test("Sans séquence, l'annulation ne fait rien (au départ et après un double-clic)", () => {
  const { clock, seq, tw, recordLoop, undoGesture } = setup();
  undoGesture();
  assert.equal(seq.current, seq.stop);
  assert.equal(seq.player.isEmpty, true);
  recordLoop();
  clock.advance(300);
  tw.press(0);
  tw.turn(0, 3);
  clock.advance(50);
  tw.release(0); // un punch-in : il y a de l'historique
  clock.advance(500);
  tw.press(0);
  clock.advance(30);
  tw.release(0);
  clock.advance(100);
  tw.press(0);
  clock.advance(30);
  tw.release(0); // double-clic : effacé
  assert.equal(seq.player.isEmpty, true);
  clock.advance(500);
  undoGesture();
  undoGesture();
  assert.equal(seq.player.isEmpty, true);
  assert.equal(seq.current, seq.stop);
  assert.equal(seq.knob.pixel.state.rgbAnimation, 0, "pas de clignotement ni de pulsation");
});

test("En pause, maintenir + tourner enregistre une nouvelle boucle (annulable)", () => {
  const { clock, seq, tw, recordLoop, undoGesture } = setup();
  recordLoop();
  const original = grid(seq);
  clock.advance(300); // au-delà du délai de double-clic qui suit l'enregistrement
  tw.press(0);
  clock.advance(30);
  tw.release(0);
  clock.advance(300);
  assert.equal(seq.current, seq.pause);
  tw.press(0);
  tw.turn(0, 5);
  clock.advance(100);
  tw.release(0);
  assert.equal(seq.current, seq.player);
  assert.notDeepEqual(grid(seq), original);
  clock.advance(300);
  undoGesture();
  assert.deepEqual(grid(seq), original);
});

test("Changer l'ordre pendant la lecture reprend au même endroit de la boucle", () => {
  const { clock, seq, tw, recordLoop } = setup();
  recordLoop();
  clock.advance(250);
  const before = seq.player.position().index;
  seq.order = { type: "REVERSE", develop: (steps) => [...steps].reverse().map((s) => ({ ...s, reverse: true })) };
  const after = seq.player.position().index;
  assert.ok(Math.abs(after - before) <= 1, `${before} -> ${after}`);
  void clock;
  void tw;
});

test("Geste d'annulation : part au relâchement du séquenceur, chaque clic enchaîne", () => {
  const { clock, seq, tw } = setup();
  // trois enregistrements successifs : A, B, C
  const values = [];
  for (const inc of [5, 10, 20]) {
    if (seq.current === seq.player) {
      tw.press(0);
      clock.advance(30);
      tw.release(0);
      clock.advance(300); // pause
    }
    tw.press(0);
    tw.turn(0, inc);
    clock.advance(100);
    tw.release(0);
    clock.advance(600);
    values.push(seq.loop.valueAt(seq.loop.length - 1));
  }
  tw.press(1); // contrôle maintenu pendant toute la suite
  clock.advance(50);
  tw.press(0);
  clock.advance(40);
  assert.equal(seq.loop.valueAt(seq.loop.length - 1), values[2], "rien à l'appui");
  tw.release(0);
  assert.equal(seq.loop.valueAt(seq.loop.length - 1), values[1], "annulé au relâchement du séquenceur");
  clock.advance(100);
  tw.press(0);
  clock.advance(40);
  tw.release(0);
  assert.equal(seq.loop.valueAt(seq.loop.length - 1), values[0], "deuxième clic : un niveau de plus");
  clock.advance(100);
  tw.release(1);
  assert.equal(seq.loop.valueAt(seq.loop.length - 1), values[0], "relâcher le contrôle ne fait rien");
});

test("Geste d'annulation : le clic ne met pas en pause, deux clics = deux niveaux", () => {
  const { clock, seq, tw, recordLoop, undoGesture } = setup();
  recordLoop();
  const original = grid(seq);
  clock.advance(300);
  // deux punch-in
  for (let k = 0; k < 2; k++) {
    tw.press(0);
    tw.turn(0, 3 + k);
    clock.advance(50);
    tw.release(0);
    clock.advance(600);
  }
  assert.notDeepEqual(grid(seq), original);
  undoGesture(2);
  clock.advance(1000);
  assert.deepEqual(grid(seq), original);
  assert.equal(seq.current, seq.player, "toujours en lecture : les clics n'ont pas mis en pause");
});

test("Un appui long seul n'annule plus rien", () => {
  const { clock, seq, tw, recordLoop } = setup();
  recordLoop();
  clock.advance(300);
  tw.press(0);
  tw.turn(0, 3);
  clock.advance(50);
  tw.release(0);
  const punched = grid(seq);
  clock.advance(300);
  tw.press(0);
  clock.advance(800);
  tw.release(0);
  clock.advance(300);
  assert.deepEqual(grid(seq), punched);
});

test("Rec puis punch-in : un seul undo revient au premier enregistrement, malgré un cran parasite au relâchement", () => {
  const { clock, seq, tw, recordLoop, undoGesture } = setup();
  recordLoop();
  const original = grid(seq);
  clock.advance(300);
  tw.press(0);
  tw.turn(0, 3);
  clock.advance(80);
  tw.release(0);
  clock.advance(10);
  tw.turn(0, 1); // l'encodeur bouge en le lâchant
  assert.equal(seq.loop.offset, 0, "cran parasite ignoré");
  assert.equal(seq.loop.history.length, 1);
  clock.advance(500);
  undoGesture();
  assert.deepEqual(grid(seq), original);
  assert.equal(seq.loop.offset, 0);
});

test("Décalage : une passe qui revient à son point de départ ne crée pas de niveau d'annulation", () => {
  const { clock, seq, tw, recordLoop } = setup();
  recordLoop();
  clock.advance(500);
  tw.turn(0, 1);
  tw.turn(0, -1);
  clock.advance(700);
  assert.equal(seq.loop.history.length, 0);
  tw.turn(0, 2);
  clock.advance(700);
  assert.equal(seq.loop.history.length, 1);
});

test("Décalage modulo : une séquence qui passe de 127 à 0 garde sa forme, rien n'est écrasé", () => {
  const { clock, midi, seq, tw, out } = setup();
  // boucle 120 -> 127 -> 0 -> 5 (passe elle-même par le bouclage de la valeur)
  tw.turn(0, 120);
  clock.advance(300);
  tw.press(0);
  clock.advance(100);
  tw.turn(0, 7); // 127
  clock.advance(100);
  tw.turn(0, 1); // 0
  clock.advance(100);
  tw.turn(0, 5); // 5
  clock.advance(100);
  tw.release(0);
  clock.advance(1000);
  tw.turn(0, 10); // décalage +10
  midi.clear();
  clock.advance(800);
  // 120, 127, 0, 5 décalés de +10 modulo 128 -> 2, 9, 10, 15 (et non 127, 127, 10, 15)
  assert.deepEqual([...new Set(out())].sort((a, b) => a - b), [2, 9, 10, 15]);
});
