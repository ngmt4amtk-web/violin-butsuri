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
  for(let n=1;n<=48;n++){const t=.017+n*.027+(ch?.007:0);if(t>=1.4)break;a[Math.floor(t*sr)]=(n%2?-1:1)*.18*Math.exp(-t*5);}
  return a;
}
