"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
var _tools = require("../../../common/tools.js");
/*----------------------------------------*\
  MFT - Speeder.js
  @author Evrard Vincent (vincent@ogre.be)
  @Date:   2024-03-25 19:46:30
  @Last Modified time: 2024-09-05 19:41:05
\*----------------------------------------*/

class Stop {
  constructor(knob, midiOut) {
    this.knob = knob;
    this._color = [0, 0, 255];
    this.changeHandler = () => {};
    this.name = "stop";
  }
  disactive() {}
  set color(value) {
    this._color = value;
    this.knob.color = this._color;
  }
  async active() {
    this.knob.color = this._color;
    this.changeHandler();
    return this;
  }
  onChange(handler) {
    this.changeHandler = handler;
    return this;
  }
}
exports.default = Stop;