'use strict';
// Direct sound plus lightly damped body resonances. No implicit convolver normalization.
function bodyImpulse(sr){
  const a=new Float32Array(Math.floor(sr*.4));a[0]=1;
  const modes=[280,470,550,950,1450,2050,2350,2700,3100,3550,4100,4700,5300,6100,7100,8200];
  for(let i=1;i<a.length;i++){const t=i/sr;let v=0;for(let j=0;j<modes.length;j++){const f=modes[j],amp=j<3?1:(j>=5&&j<=8?.8:.35);v+=amp*Math.sin(2*Math.PI*f*t)*Math.exp(-t*(45+f/100));}a[i]=v*.00012*48000/sr}
  return a;
}
function roomImpulse(sr,ch){
  const a=new Float32Array(Math.floor(sr*1.4));
  let seed=0x1234abcd+ch*9731,low=0;
  // RT60 1.3 s in the low band, .65 s in the high band. Seeded diffuse tail.
  for(let i=Math.floor(sr*.012);i<a.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const white=seed/2147483648-1;
    low+=(1-Math.exp(-2*Math.PI*1800/sr))*(white-low);
    const t=i/sr,fade=Math.min(1,(t-.012)/.018);
    a[i]=.035*Math.sqrt(48000/sr)*fade*(low*Math.exp(-6.908*t/1.3)+(white-low)*Math.exp(-6.908*t/.65));
  }
  for(const [t,v] of [[.019,.16],[.031,-.11],[.047,.08]])a[Math.floor((t+ch*.0023)*sr)]+=v;
  return a;
}
