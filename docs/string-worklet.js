class ViolinProcessor extends AudioWorkletProcessor {
  constructor() {
    super(); this.strings = [196,293.66,440,659.26].map((f,i)=>new BowedString(sampleRate,f,.55+i*.075));
    this.selected=2; this.smoothBow=0;this.smoothPressure=.5;this.smoothBeta=.12; this.bow=0; this.pressure=.5; this.beta=.12; this.auto=false; this.pizz=false; this.frame=0; this.phase=0; this.snapshot=null; this.slow=true;this.rosin=1;
    this.port.onmessage=e=>{const m=e.data;
      if(m.type==='control') { if(m.rosin!==undefined)this.rosin=m.rosin; if(m.selected!==undefined)this.selected=m.selected; if(m.bow!==undefined)this.bow=m.bow; if(m.pressure!==undefined)this.pressure=m.pressure; if(m.beta!==undefined)this.beta=m.beta; if(m.auto!==undefined)this.auto=m.auto; if(m.pizz!==undefined)this.pizz=m.pizz; if(m.slow!==undefined)this.slow=m.slow; if(m.position!==undefined)this.strings[this.selected].setPosition(m.position); }
      if(m.type==='pluck')this.strings[this.selected].pluck(m.position);
    };
  }
  process(inputs,outputs) {
    const out=outputs[0][0]; let sum=0;
    for(let i=0;i<out.length;i++) {
      let v=0; const targetBow=this.pizz?0:(this.auto?.2:this.bow), a=1-Math.exp(-1/(sampleRate*.007));
      this.smoothBow+=(targetBow-this.smoothBow)*a;this.smoothPressure+=(this.pressure-this.smoothPressure)*a;this.smoothBeta+=(this.beta-this.smoothBeta)*a;const bow=this.smoothBow;
      for(let j=0;j<4;j++)v+=this.strings[j].tick(j===this.selected?bow:0,j===this.selected?this.smoothPressure:0,this.smoothBeta,j===this.selected?Math.abs(bow)*this.smoothPressure*this.rosin:0)*[1.15,1.6,1,1][j]+(this.strings[j].rosinOutput||0)*[1.15,1.6,1,1][j];
      out[i]=v*.18; sum+=out[i]*out[i]; this.frame++;
      const s=this.strings[this.selected], phase=(currentFrame+i)*s.frequency/sampleRate % 1, target=(currentFrame+i)/sampleRate*.5 % 1;
      const relative=(phase-target+1)%1;
      if(this.slow && this.phase > .9 && relative < .1 && this.frame >= sampleRate/30 && !this.snapshot) this.snapshot=s.shape(160);
      this.phase=relative;
    }
    if(this.frame>=sampleRate/30 && (!this.slow || this.snapshot)){this.frame=0;const s=this.strings[this.selected];this.port.postMessage({level:Math.sqrt(sum/out.length),shape:this.slow?(this.snapshot||s.shape(160)):s.shape(160),frequency:s.frequency,beta:s.beta,velocity:this.bow,pressure:this.pressure,status:s.status});this.snapshot=null;}
    return true;
  }
}
registerProcessor('violin-string',ViolinProcessor);
