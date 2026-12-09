"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
var _tools = require("../../../common/tools.js");
/*----------------------------------------*\
  MFT - Player.js
  @author Evrard Vincent (vincent@ogre.be)
  @Date:   2024-03-25 20:02:30
  @Last Modified time: 2024-09-05 20:30:19
\*----------------------------------------*/

class Player {
  constructor(knob, midiOut) {
    this.name = "player";
    this.knob = knob;
    this.midiOut = midiOut;
    this.color = [0, 255, 255];
    this._masterBand = [];
    this._band = [];
    this._timeScale = 1;
    this._oldTimeScale = 1;
    this._hasToStop == null;
    this._order;
    this._resetWait = new Promise(resolve => this._goNext = resolve);
  }
  async disactive() {
    this.knob.strobTag = 0.0;
    this.askToStop();
  }
  async active() {
    this.knob.strobTag = 0.5;
    this.knob.color = this.color;
    this.play();
    return this;
  }
  async play() {
    if (this._band.length < 1) return;
    const current = this._band[0];
    const next = this._band[1 % this._band.length];
    if (current && next) {
      this.knob.value = current.value;
      this.midiOut(this.knob.id, this.knob.value);
      this._band.push(this._band.shift());
      await Promise.any([this._resetWait, (0, _tools.wait)(current.duration * this._timeScale)]);
    }
    if (this._hasToStop != null) {
      this._hasToStop();
      this._hasToStop = null;
    } else {
      this.play();
    }
  }
  async askToStop() {
    await new Promise((resolve, reject) => {
      this._hasToStop = resolve;
    });
  }
  set order(value) {
    this._order = value;
    this.band = this._masterBand;
  }
  set speed(value) {
    const cursor = (0, _tools.sigmoid)(value / 127 * 12 - 6) * 2 - 1;
    if (cursor > 0) {
      this._timeScale = (0, _tools.lerp)(1, 0.125, cursor * cursor * cursor);
    } else {
      this._timeScale = (0, _tools.lerp)(1, 8, Math.abs(cursor * cursor * cursor));
    }

    // if(this._oldTimeScale > this._timeScale){
    // 	this._goNext();
    // 	this._resetWait = new Promise( resolve => this._goNext = resolve);	
    // }
    // this._oldTimeScale = this._timeScale;
  }

  durationExtractor(value) {
    return value.map((current, id) => {
      if (id + 1 == value.length) return {
        ...current,
        duration: 0
      };else return {
        ...current,
        duration: Math.abs(value[id + 1].time - current.time)
      };
    });
  }
  set band(value) {
    this._masterBand = this.durationExtractor(value);
    this._band = this._order.develop(this._masterBand);
  }
}
exports.default = Player;