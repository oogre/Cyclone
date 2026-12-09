import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { guard, reportError, errorCount, resetErrors } from "../src/common/guard.js";
import { setLevel } from "../src/common/logger.js";
import MidiFighterTwister, { DeviceDisconnectedError } from "../src/MidiFighterTwister.js";
import { normalize } from "../src/common/config.js";
import { createFakeClock, createFakeMidi, NULL_OSC } from "./helpers.js";

setLevel("silent"); // les erreurs volontaires de ces tests ne polluent pas la sortie
beforeEach(() => resetErrors());

test("guard : l'erreur est consignée, la fonction renvoie undefined", () => {
  const safe = guard("test", (x) => {
    if (x < 0) throw new Error("négatif");
    return x * 2;
  });
  assert.equal(safe(2), 4);
  assert.equal(safe(-1), undefined);
  assert.equal(errorCount(), 1);
  reportError("test", new Error("négatif"));
  assert.equal(errorCount(), 2);
});

test("Clock : une boucle en erreur s'arrête seule, les autres continuent", () => {
  const clock = createFakeClock();
  let good = 0;
  let bad = 0;
  clock.loop(() => {
    good++;
    return 10;
  });
  const failing = clock.loop(() => {
    if (++bad === 3) throw new Error("boum");
    return 10;
  });
  clock.after(5, () => {
    throw new Error("minuterie cassée");
  });
  clock.advance(100);
  assert.equal(good, 11, "la bonne boucle a continué");
  assert.equal(bad, 3, "la boucle en erreur s'est arrêtée");
  assert.equal(failing.running, false);
  assert.equal(errorCount(), 2);
});

const setup = () => {
  const clock = createFakeClock();
  const midi = createFakeMidi();
  const conf = normalize({
    PANNELS: [{ type: "SequencerPannel", midiDeviceName: "seq", COLOR: [64, 0, 127] }],
  });
  const mft = new MidiFighterTwister(conf, { midi, clock, osc: NULL_OSC });
  const T = "Midi Fighter Twister";
  const tw = {
    turn: (knob, inc) => midi.receive(T, 0, knob, 64 + inc),
    press: (knob) => midi.receive(T, 1, knob, 127),
    release: (knob) => midi.receive(T, 1, knob, 0),
  };
  return { clock, midi, mft, tw };
};

test("Un message MIDI qui provoque une erreur n'arrête pas MFT", () => {
  const { mft, tw, midi } = setup();
  mft.pannels[0].knobs[1].on("turn", () => {
    throw new Error("bug dans un gestionnaire");
  });
  assert.doesNotThrow(() => tw.turn(1, 1));
  assert.equal(errorCount(), 1);
  midi.clear();
  tw.turn(2, 1); // les messages suivants sont toujours traités
  assert.ok(midi.sent.some((m) => m.port === "seq"));
});

test("Une boucle de séquenceur en erreur s'arrête, l'autre séquenceur continue de jouer", () => {
  const { mft, tw, clock, midi } = setup();
  const record = (knob) => {
    tw.press(knob);
    tw.turn(knob, 5);
    clock.advance(100);
    tw.turn(knob, 5);
    clock.advance(100);
    tw.release(knob);
  };
  record(0);
  record(3);
  const [seqA, seqB] = mft.pannels[0].sequencers;
  seqA.player.loop.output = () => {
    throw new Error("bug dans la lecture");
  };
  clock.advance(500);
  assert.ok(errorCount() >= 1);
  assert.equal(seqA.player.playing, false, "la boucle en erreur est arrêtée");
  assert.equal(seqB.player.playing, true, "l'autre continue");
  midi.clear();
  clock.advance(500);
  assert.ok(midi.sent.some((m) => m.port === "seq" && m.number === 4), "et sort toujours du MIDI");
});

test("Watchdog : une erreur passagère ne coupe pas la surveillance", async () => {
  const { mft, midi, clock } = setup();
  let calls = 0;
  midi.isConnected = () => {
    if (++calls === 2) throw new Error("liste des ports indisponible");
    return midi.connected;
  };
  const watching = mft.watchdog(1000);
  clock.advance(3000);
  assert.equal(errorCount(), 1);
  midi.connected = false;
  clock.advance(1000);
  await assert.rejects(watching, DeviceDisconnectedError);
  mft.dispose();
});
