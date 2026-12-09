/*----------------------------------------*\
  Outils de test : horloge simulée et faux périphérique MIDI.
\*----------------------------------------*/

import { EventEmitter } from "node:events";
import Clock from "../src/common/Clock.js";

/** Horloge dont on avance le temps à la main : fake.advance(ms). */
export const createFakeClock = () => {
  let time = 0;
  let nextId = 1;
  const timers = new Map(); // id -> { at, fn }
  const clock = new Clock({
    now: () => time,
    setTimer: (fn, delay) => {
      const id = nextId++;
      timers.set(id, { at: time + delay, fn, id });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
  });
  clock.advance = (ms) => {
    const end = time + ms;
    for (;;) {
      const due = [...timers.values()].filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      timers.delete(due.id);
      time = Math.max(time, due.at);
      due.fn();
    }
    time = end;
  };
  clock.pending = () => timers.size;
  return clock;
};

/** Faux module MidiTools : enregistre tout ce qui est envoyé. */
export const createFakeMidi = ({ connected = true } = {}) => {
  const sent = []; // { port, channel, number, value }
  const inputs = new Map();
  const outputs = new Map();
  const midi = {
    connected,
    sent,
    openInput: (name) => {
      if (!inputs.has(name)) {
        const input = new EventEmitter();
        input.name = name;
        inputs.set(name, input);
      }
      return inputs.get(name);
    },
    openOutput: (name) => {
      if (!outputs.has(name))
        outputs.set(name, {
          name,
          sendCC: (channel, number, value) => sent.push({ port: name, channel, number, value }),
        });
      return outputs.get(name);
    },
    isConnected: () => midi.connected,
    refreshOutputs: () => [],
    closeAll: () => {},
    /** Simule un message du Twister. */
    receive: (name, channel, number, value) => inputs.get(name).emit("cc", channel, number, value),
    clear: () => (sent.length = 0),
  };
  return midi;
};

export const NULL_OSC = { on() {}, send() {}, close() {} };
