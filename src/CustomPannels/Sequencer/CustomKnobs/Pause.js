/*----------------------------------------*\
  MFT - Speeder.js
  @author Evrard Vincent (vincent@ogre.be)
  @Date:   2024-03-25 19:46:30
  @Last Modified time: 2024-09-05 19:43:06
\*----------------------------------------*/

import {constrain} from "../../../common/tools.js";

export default class Pause{
	constructor(knob, midiOut){
		this.knob = knob;
		this.color = [0, 255, 255];
		this.name = "pause";
	}

	disactive(){
		
	}
	async active(){
		this.knob.color = this.color;
		
		return this;
	}
}