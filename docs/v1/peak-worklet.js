/* Last signal-changing stage: sample peaks remain within +/-0.75, including
   convolution tails and compressor attack transients. No downstream gain. */
class PeakProcessor extends AudioWorkletProcessor {
  process(inputs, outputs) {
    for (let ch=0; ch<outputs[0].length; ch++) {
      const out=outputs[0][ch], input=inputs[0]?.[ch] || inputs[0]?.[0];
      for(let i=0;i<out.length;i++) {
        const v=input?.[i] || 0;
        out[i]=Number.isFinite(v) ? .75*Math.tanh(v/.75) : 0;
      }
    }
    return true;
  }
}
registerProcessor('violin-peak',PeakProcessor);
