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
  @Last Modified time: 2024-09-05 19:57:06
\*----------------------------------------*/

class Speeder {
  constructor(knob, midiOut) {
    this.reset();
    this.knob = knob;
    this.color = [255, 0, 255];
    this.name = "speeder";
    this.onTurn = inc => {
      this.value = (0, _tools.constrain)(0, 128, this.value + inc);
      this.knob.value = this.value;
      midiOut(this.knob.id, this.knob.value);
      this.changeHandler(this.knob.value);
      console.log(this.value);
    };
    this.changeHandler = () => {};
  }
  reset() {
    this.value = 64;
    this.changeHandler && this.changeHandler(this.value);
  }
  disactive() {}
  async active() {
    this.knob.value = this.value;
    this.knob.color = this.color;
    this.knob.onTurn(this.onTurn);
    return this;
  }
  onChange(handler) {
    this.changeHandler = handler;
    return this;
  }
}
exports.default = Speeder;