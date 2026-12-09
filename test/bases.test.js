import { test } from "node:test";
import assert from "node:assert/strict";
import Button from "../src/Bases/Button.js";
import Display, { RING_ANIMATION_NONE } from "../src/Bases/Display.js";
import Pixel, { ANIMATION } from "../src/Bases/Pixel.js";
import Knob from "../src/Bases/Knob.js";
import { routePixelMessage } from "../src/Bases/OSCHelper.js";
import { createFakeClock } from "./helpers.js";

const recordEvents = (emitter, names) => {
  const events = [];
  names.forEach((name) => emitter.on(name, () => events.push(name)));
  return events;
};
const BUTTON_EVENTS = ["press", "release", "click", "doubleClick", "longPress"];

const setup = () => {
  const clock = createFakeClock();
  const button = new Button({ clock });
  const events = recordEvents(button, BUTTON_EVENTS);
  const tap = (holdMs = 50) => {
    button.update(127);
    clock.advance(holdMs);
    button.update(0);
  };
  return { clock, button, events, tap };
};

test("Button : clic simple confirmé après le délai de double-clic", () => {
  const { clock, events, tap } = setup();
  tap();
  assert.deepEqual(events, ["press", "release"]);
  clock.advance(249);
  assert.deepEqual(events, ["press", "release"]);
  clock.advance(1);
  assert.deepEqual(events, ["press", "release", "click"]);
});

test("Button : double-clic exclusif (pas de click)", () => {
  const { clock, events, tap } = setup();
  tap();
  clock.advance(100);
  tap();
  clock.advance(1000);
  assert.deepEqual(events, ["press", "release", "press", "release", "doubleClick"]);
});

test("Button : appui long pendant l'appui, jamais compté comme clic", () => {
  const { clock, button, events } = setup();
  button.update(127);
  clock.advance(500);
  assert.deepEqual(events, ["press", "longPress"]);
  button.update(0);
  clock.advance(1000);
  assert.deepEqual(events, ["press", "longPress", "release"]);
});

test("Button : doublons ignorés, rebond ignoré, jamais bloqué enfoncé", () => {
  const { clock, button, events } = setup();
  button.update(127);
  button.update(127); // doublon
  clock.advance(5); // clic très court : avant, ce relâchement pouvait être perdu
  button.update(0);
  assert.equal(button.pressed, false);
  clock.advance(3);
  button.update(127); // rebond (3 ms après le relâchement)
  button.update(0);
  assert.equal(button.pressed, false);
  clock.advance(1000);
  assert.deepEqual(events, ["press", "release", "click"]);
});

const createDisplay = () => {
  const sent = [];
  return {
    sent,
    display: new Display((channel, number, value) => sent.push([channel, number, value]), { ringInterval: 0 }),
  };
};

test("Pixel : n'écrit que s'il est actif, restaure tout à l'activation", () => {
  const { sent, display } = createDisplay();
  const pixel = new Pixel({ id: 3, display });
  pixel.value = 100;
  pixel.color = [255, 0, 0];
  pixel.setRgbAnimation(ANIMATION.PULSE, 3 / 7);
  assert.equal(sent.length, 0);
  pixel.enable = true;
  // couleur, animation RGB, (anneau non animé : rien), valeur
  assert.deepEqual(sent, [
    [1, 3, pixel.colorIndex],
    [2, 3, 12],
    [0, 3, 100],
  ]);
});

test("Pixel : valeurs MIDI entières et bornées", () => {
  const { sent, display } = createDisplay();
  const pixel = new Pixel({ id: 0, display });
  pixel.enable = true;
  sent.length = 0;
  pixel.value = 300;
  pixel.hue = 0.5;
  pixel.setRingAnimation(ANIMATION.BRIGHTNESS, 0.5);
  pixel.color = [127, 127, 127]; // gris : plus de NaN
  for (const [, , value] of sent) assert.ok(Number.isInteger(value) && value >= 0 && value <= 127, `${value}`);
  assert.equal(pixel.value, 127);
  assert.deepEqual(pixel.color, [127, 127, 127]);
});

test("Pixel : animation inconnue -> erreur claire", () => {
  const { display } = createDisplay();
  const pixel = new Pixel({ id: 0, display });
  assert.throws(() => pixel.setRingAnimation(ANIMATION.RAINBOW), /anneau/);
});

test("Display : « aucune animation d'anneau » envoyé seulement si besoin", () => {
  const { sent, display } = createDisplay();
  display.write(0, "ringAnimation", RING_ANIMATION_NONE);
  assert.equal(sent.length, 0);
  display.write(0, "ringAnimation", 50);
  display.write(0, "ringAnimation", RING_ANIMATION_NONE);
  assert.deepEqual(sent, [
    [2, 0, 50],
    [2, 0, RING_ANIMATION_NONE],
  ]);
});

test("Knob : rotation relative, bouton, bind/unbind", () => {
  const clock = createFakeClock();
  const { display } = createDisplay();
  const knob = new Knob({ id: 0, display, clock });
  const turns = [];
  const unbind = knob.bind({ turn: (inc) => turns.push(inc) });
  knob.handleMidi(0, 65);
  knob.handleMidi(0, 63);
  unbind();
  knob.handleMidi(0, 65);
  assert.deepEqual(turns, [1, -1]);
  let pressed = 0;
  knob.on("press", () => pressed++);
  knob.handleMidi(1, 127);
  assert.equal(pressed, 1);
  assert.equal(knob.pressed, true);
});

test("OSC : les messages modifient vraiment le knob affiché (bug corrigé)", () => {
  const clock = createFakeClock();
  const { sent, display } = createDisplay();
  const knobs = [0, 1].map((id) => new Knob({ id, display, clock }));
  const pannel = { knobs };
  knobs.forEach((k) => (k.enable = true));
  sent.length = 0;
  assert.equal(routePixelMessage(["/pannel/current/knob/1/value", 42], () => pannel), true);
  assert.equal(routePixelMessage(["/pannel/0/knob/0/rgb/strobe", 1], (id) => (id === 0 ? pannel : null)), true);
  assert.equal(routePixelMessage(["/pannel/0/knob/9/value", 1], () => pannel), false);
  assert.equal(routePixelMessage(["/autre/chose"], () => pannel), false);
  assert.deepEqual(sent, [
    [0, 1, 42],
    [2, 0, 8],
  ]);
  assert.equal(knobs[1].value, 42);
});

test("Button : swallowClick neutralise le clic et le double-clic de cet appui", () => {
  const { clock, button, events, tap } = setup();
  button.on("press", () => button.swallowClick());
  tap();
  clock.advance(100);
  tap();
  clock.advance(1000);
  assert.deepEqual(events, ["press", "release", "press", "release"]);
});

test("Display : valeur d'anneau limitée à une toutes les 10 ms, la dernière part toujours", () => {
  const clock = createFakeClock();
  const sent = [];
  const display = new Display((c, n, v) => sent.push([c, n, v]), { clock, ringInterval: 10 });
  for (let v = 0; v < 100; v++) {
    display.write(4, "ring", v); // 100 valeurs en 1 ms
    if (v % 10 === 9) clock.advance(0.1);
  }
  display.write(5, "ring", 1); // un autre encodeur n'est pas retardé
  display.write(4, "color", 30); // la couleur n'est pas retardée
  assert.deepEqual(sent, [[0, 4, 0], [0, 5, 1], [1, 4, 30]]);
  clock.advance(10);
  assert.deepEqual(sent.at(-1), [0, 4, 99], "la dernière valeur est envoyée");
  assert.equal(sent.filter(([c, n]) => c === 0 && n === 4).length, 2);
  clock.advance(100);
  assert.equal(sent.filter(([c, n]) => c === 0 && n === 4).length, 2, "rien de plus ensuite");
  display.write(4, "ring", 7); // intervalle écoulé : envoi immédiat
  assert.deepEqual(sent.at(-1), [0, 4, 7]);
});
