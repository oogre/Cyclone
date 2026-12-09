import { test } from "node:test";
import assert from "node:assert/strict";
import { RGB2HUE, toMidi, wrap, constrain, lerp } from "../src/common/tools.js";
import { normalize, ConfigError } from "../src/common/config.js";
import { createFakeClock } from "./helpers.js";

test("RGB2HUE : couleurs primaires et gris sans NaN", () => {
  assert.equal(RGB2HUE(255, 0, 0), 0);
  assert.equal(RGB2HUE(0, 255, 0), 120);
  assert.equal(RGB2HUE(0, 0, 255), 240);
  assert.equal(RGB2HUE(127, 127, 127), 0);
  assert.equal(RGB2HUE(0, 0, 0), 0);
});

test("toMidi : entier borné 0..127", () => {
  assert.equal(toMidi(12.5), 13);
  assert.equal(toMidi(-4), 0);
  assert.equal(toMidi(300), 127);
  assert.equal(toMidi(NaN), 0);
  assert.equal(toMidi(undefined), 0);
});

test("wrap / constrain / lerp", () => {
  assert.equal(wrap(-1, 128), 127);
  assert.equal(wrap(128, 128), 0);
  assert.equal(constrain(10, 0, 20), 10);
  assert.equal(lerp(0, 10, 2), 10);
});

const validConf = {
  PANNELS: [{ type: "RegularPannel", midiDeviceName: "out", COLOR: [1, 2, 3] }],
};

test("config : valeurs par défaut fusionnées, objet gelé", () => {
  const conf = normalize(validConf);
  assert.equal(conf.MIDI_DEVICE_NAME, "Midi Fighter Twister");
  assert.equal(conf.PANNELS[0].midiChannel, 0);
  assert.equal(conf.BUTTON.DOUBLE_CLICK_DELAY, 250);
  assert.equal(conf.SIDE_BUTTONS[12], "NEXT_PANNEL");
  assert.ok(Object.isFrozen(conf) && Object.isFrozen(conf.PANNELS[0]));
});

test("config : l'ancien conf.json (clés obsolètes) reste accepté", () => {
  const conf = normalize({
    ...validConf,
    UI: { STROB_DELAY: 100 },
    HOLD_TO_RECORD: false,
    SIDE_BTN_DICT: [8, 10, 9, 12, 13, 11],
    VIRTUAL_MIDI_DEVICE_NAME: "V-4EX",
  });
  assert.equal(conf.PANNELS.length, 1);
});

test("config : erreurs explicites", () => {
  assert.throws(
    () => normalize({ PANNELS: [{ type: "X", midiDeviceName: "", midiChannel: 22, COLOR: [1, 2] }] }),
    (error) =>
      error instanceof ConfigError &&
      /midiDeviceName/.test(error.message) &&
      /midiChannel/.test(error.message) &&
      /COLOR/.test(error.message)
  );
  assert.throws(() => normalize({ ...validConf, SIDE_BUTTONS: { 9: "FLY" } }), /FLY/);
  assert.throws(() => normalize({ PANNELS: [] }), /PANNELS/);
});

test("Clock.loop : échéances absolues, sans dérive", () => {
  const clock = createFakeClock();
  const times = [];
  clock.loop((t) => {
    times.push(t);
    return 100;
  });
  clock.advance(1000);
  assert.deepEqual(times, [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
});

test("Clock.loop : stop() est immédiat", () => {
  const clock = createFakeClock();
  let count = 0;
  const handle = clock.loop(() => {
    count++;
    return 1000;
  });
  clock.advance(10);
  handle.stop();
  clock.advance(5000);
  assert.equal(count, 1);
  assert.equal(clock.pending(), 0);
  assert.equal(handle.running, false);
});

test("Clock.loop : rescale() modifie le pas en cours", () => {
  const clock = createFakeClock();
  const times = [];
  const handle = clock.loop((t) => {
    times.push(clock.now());
    return 1000;
  });
  clock.advance(500); // 500 ms restantes
  handle.rescale(0.5); // -> 250 ms restantes
  clock.advance(300);
  assert.deepEqual(times, [0, 750]);
});

test("Clock.loop : s'arrête quand step renvoie null", () => {
  const clock = createFakeClock();
  let n = 0;
  const handle = clock.loop(() => (++n < 3 ? 10 : null));
  clock.advance(100);
  assert.equal(n, 3);
  assert.equal(handle.running, false);
});
