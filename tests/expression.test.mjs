import {test} from 'node:test';import assert from 'node:assert/strict';
import {render,finalOutput,stats,centroid,roomImpulse,convolve,sr} from './chain_measure.mjs';
test('FFT畳み込みは直接計算と一致',()=>{const x=[1,2,-3],h=[.2,-.4,.1],y=convolve(x,h);for(let k=0;k<y.length;k++){const expected=x.reduce((s,v,i)=>s+v*(h[k-i]||0),0);assert.ok(Math.abs(y[k]-expected)<1e-12)}});
test('室内音は決定的・左右独立・密な減衰残響',()=>{const a=roomImpulse(),b=roomImpulse(1);assert.deepEqual(a,roomImpulse());assert.notDeepEqual(a,b);assert.equal(a.length,sr*1.4);assert.ok(a.slice(sr*.1,sr*.5).every(v=>v!==0));const power=(lo,hi)=>a.slice(sr*lo,sr*hi).reduce((s,v)=>s+v*v,0);assert.ok(power(.8,1)<power(.1,.3)*.01)});
test('最終出力の松脂成分は弦音から−30〜−40dB',()=>{
 for(let string=0;string<4;string++){const {x,noise}=render(string);const full=finalOutput(x),clean=finalOutput(Float64Array.from(x,(v,i)=>v-noise[i]));const difference=full.map((a,ch)=>Float64Array.from(a,(v,i)=>v-clean[ch][i]));const sound=stats(clean),texture=stats(difference),relative=texture.db-sound.db;
 console.log('ROSIN',JSON.stringify({string,sound:sound.db,texture:texture.db,relative}));assert.ok(relative>=-40&&relative<=-30);
 }
});
test('β .06/.2・圧 .3/.8の物理的な明るさとRMSを記録（増加は捏造しない）',()=>{
 const results=[];for(const beta of [.06,.2])for(const pressure of [.3,.8]){const out=finalOutput(render(2,{beta,pressure}).x);const measurement={beta,pressure,centroid:centroid(out[0]),...stats(out,1,1.8)};results.push(measurement);assert.ok(Number.isFinite(measurement.centroid)&&measurement.centroid>0);assert.ok(measurement.peak<=.75)}console.log('BRIGHTNESS',JSON.stringify(results));assert.ok(results[0].centroid>results[2].centroid);assert.ok(results[1].centroid>results[3].centroid);assert.ok(results[1].db>results[0].db);assert.ok(results[3].db>results[2].db);
});
test('弓返し・離弦の最大標本差は通常の波形差以内',()=>{
 const out=finalOutput(render(2,{seconds:3,events:[{at:1,bow:-.2},{at:2,bow:0}]}).x);
 const difference=(a,lo,hi)=>{let max=0;for(let i=Math.floor(lo*sr);i<hi*sr;i++)max=Math.max(max,Math.abs(a[i]-a[i-1]));return max};
 for(let ch=0;ch<2;ch++){const baseline=difference(out[ch],.7,1),reverse=difference(out[ch],1,1.15),release=difference(out[ch],2,2.15);console.log('TRANSIENT',JSON.stringify({ch,baseline,reverse,release}));assert.ok(reverse<=baseline*1.2);assert.ok(release<=baseline*1.2);assert.ok(out[ch].every(v=>Number.isFinite(v)&&Math.abs(v)<=.75))}
});
