import fs from 'node:fs';import vm from 'node:vm';
export const sr=48000;
const context={sampleRate:sr,currentFrame:0,Math,Float32Array,Float64Array,Number};let Processor;
context.globalThis=context;context.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){}}}};context.registerProcessor=(n,c)=>{if(n==='violin-string')Processor=c};vm.createContext(context);
for(const file of ['dsp-core.js','string-worklet.js','acoustics.js'])vm.runInContext(fs.readFileSync(`docs/${file}`,'utf8'),context);
export function fft(re,im,inverse=false){
 const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]]}}
 for(let len=2;len<=n;len*=2){const angle=(inverse?2:-2)*Math.PI/len,wr=Math.cos(angle),wi=Math.sin(angle);for(let i=0;i<n;i+=len){let r=1,m=0;for(let j=0;j<len/2;j++){const a=i+j,b=a+len/2,tr=re[b]*r-im[b]*m,ti=re[b]*m+im[b]*r;re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;const next=r*wr-m*wi;m=r*wi+m*wr;r=next}}}
 if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n}
}
export function convolve(x,h){let n=1;while(n<x.length+h.length-1)n*=2;const r=new Float64Array(n),i=new Float64Array(n),a=new Float64Array(n),b=new Float64Array(n);r.set(x);a.set(h);fft(r,i);fft(a,b);for(let k=0;k<n;k++){const v=r[k]*a[k]-i[k]*b[k];i[k]=r[k]*b[k]+i[k]*a[k];r[k]=v}fft(r,i,true);return r.slice(0,x.length+h.length-1)}
export function render(sel=2,{bow=.2,pressure=.5,beta=.12,seconds=2,events=[],rosin=1}={}){
 const p=new Processor();p.port.onmessage({data:{type:'control',selected:sel,bow,pressure,beta,rosin}});
 const x=new Float64Array(sr*seconds),noise=new Float64Array(x.length),buf=new Float32Array(1);let event=0;
 for(let k=0;k<x.length;k++){while(event<events.length&&k>=events[event].at*sr){p.port.onmessage({data:{type:'control',...events[event++]}})}context.currentFrame=k;p.process([],[[buf]]);x[k]=buf[0];noise[k]=p.strings.reduce((v,s,j)=>v+(s.rosinOutput||0)*[1.15,1.6,1,1][j]*.18,0)}return {x,noise};
}
export function finalOutput(x){const body=convolve(x,context.bodyImpulse(sr));for(let i=0;i<body.length;i++)body[i]*=1.5;return [0,1].map(ch=>{const wet=convolve(body,context.roomImpulse(sr,ch));return Float64Array.from(wet,(v,i)=>.75*Math.tanh(((body[i]||0)+v*.12)/.75))})}
export function rms(a){return Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length)}
export function stats(channels,start=.8,end=1){let power=0,n=0,peak=0;for(const a of channels){for(const v of a)peak=Math.max(peak,Math.abs(v));for(let i=start*sr;i<end*sr;i++){power+=a[i]**2;n++}}return {db:20*Math.log10(Math.sqrt(power/n)),peak}}
export function centroid(a){const n=32768,re=new Float64Array(n),im=new Float64Array(n);for(let i=0;i<n;i++)re[i]=a[sr+i]*(.5-.5*Math.cos(2*Math.PI*i/(n-1)));fft(re,im);let power=0,weighted=0;for(let k=1;k<n/2;k++){const p=re[k]**2+im[k]**2;power+=p;weighted+=p*k*sr/n}return weighted/power}
export function measure(sel,options){return stats(finalOutput(render(sel,options).x))}
export const roomImpulse=(ch=0)=>context.roomImpulse(sr,ch);
if(process.argv[1]?.endsWith('chain_measure.mjs'))for(let i=0;i<4;i++)console.log(['G','D','A','E'][i],measure(i));
