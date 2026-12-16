import fs from 'node:fs'; import vm from 'node:vm';
const sr=48000, context={sampleRate:sr,currentFrame:0,Math,Float32Array,Float64Array,Number};let Processor;
context.globalThis=context;context.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){}}}};context.registerProcessor=(n,c)=>{if(n==='violin-string')Processor=c};vm.createContext(context);
for(const file of ['dsp-core.js','string-worklet.js','acoustics.js'])vm.runInContext(fs.readFileSync(`docs/${file}`,'utf8'),context);
export function measure(sel){
 const p=new Processor();p.port.onmessage({data:{type:'control',selected:sel,bow:.2,pressure:.5,beta:.12}});
 const x=new Float32Array(sr),buf=new Float32Array(128);for(let b=0;b<Math.ceil(sr/128);b++){context.currentFrame=b*128;p.process([],[[buf]]);x.set(buf.subarray(0,Math.min(128,sr-b*128)),b*128)}
 const ir=context.bodyImpulse(sr),room=[context.roomImpulse(sr,0),context.roomImpulse(sr,1)];
 const taps=Array.from(ir,(v,i)=>[i,v]).filter(([i,v])=>Math.abs(v)>1e-9),wet=room.map(a=>Array.from(a,(v,i)=>[i,v]).filter(([,v])=>v));
 const body=new Float32Array(sr);for(let k=0;k<sr;k++){let y=0;for(const [i,v] of taps){if(i>k)break;y+=x[k-i]*v}body[k]=y*1.5}
 let sum=0,peak=0,n=0;for(let k=sr*.8;k<sr;k++)for(let ch=0;ch<2;ch++){let y=body[k];for(const [i,v] of wet[ch])if(i<=k)y+=body[k-i]*v*.12;y=.75*Math.tanh(y/.75);peak=Math.max(peak,Math.abs(y));sum+=y*y;n++}return {db:20*Math.log10(Math.sqrt(sum/n)),peak};
}
if(process.argv[1]?.endsWith('chain_measure.mjs'))for(let i=0;i<4;i++)console.log(['G','D','A','E'][i],measure(i));
