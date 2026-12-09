import { EngineDSP } from './engine-dsp.js';

class VehicleEngineProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = new EngineDSP(sampleRate);
    this.port.onmessage = ({ data }) => {
      if (data.profile) this.engine.profile(data.profile);
      if ('samples' in data) this.engine.recording(data.samples, data.rate);
      if (data.controls) Object.assign(this.engine.target, data.controls);
    };
  }
  process(_inputs, outputs) {
    if (outputs[0]?.[0]) this.engine.render(outputs[0][0]);
    return true;
  }
}
registerProcessor('ganga-vehicle-engine', VehicleEngineProcessor);
