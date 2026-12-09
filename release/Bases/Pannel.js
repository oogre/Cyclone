"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = void 0;
var _Knob = _interopRequireDefault(require("./Knob.js"));
var _OscHelper = _interopRequireDefault(require("./OscHelper.js"));
var _config = _interopRequireDefault(require("../common/config.js"));
var _Button = _interopRequireDefault(require("./Button.js"));
function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { default: obj }; }
/*----------------------------------------*\
  cyclone - Pannel.js
  @author Evrard Vincent (vincent@ogre.be)
  @Date:   2024-03-22 10:11:07
  @Last Modified time: 2024-09-03 16:59:26
\*----------------------------------------*/

const {
  KNOB_PER_BANK: knobPerPannel
} = _config.default;
class Pannel {
  constructor(id, ...params) {
    this._id = id;
    this._active = false;
    this.knobs = new Array(knobPerPannel).fill(0).map((_, id) => {
      return new _Knob.default(id, ...params).onTurn(inc => console.log("Turn")).onPressed(() => console.log("Pressed")).onReleased(releasedType => {
        if (releasedType == _Button.default.RELEASED_TYPE.NORMAL) {
          console.log("normalReleased");
        } else if (releasedType == _Button.default.RELEASED_TYPE.DOUBLE) {
          console.log("doubleClick");
        } else if (releasedType == _Button.default.RELEASED_TYPE.LONG) {
          console.log("longClick");
        }
      });
    });
  }
  reset() {
    // console.log(`${this._id} RESET`);
  }
  onCC(channel, number, value, deltaTime) {
    const knob = this.knobs[number];
    if (!knob) return;
    const action = knob.getAction(channel);
    if (!action) return;
    action(value, deltaTime);
  }
  set enable(value) {
    this._active = !!value;
    this.knobs.map(k => k.enable = this._active);
  }
  get enable() {
    return this._active;
  }
}
exports.default = Pannel;