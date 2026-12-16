import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
vm.runInThisContext(fs.readFileSync(new URL('../docs/dsp-core.js',import.meta.url),'utf8'));
const sr=48000;
function render(f=440,x=0,pressure=.5,seconds=2){const s=new BowedString(sr,f);s.setPosition(x);const a=new Float64Array(sr*seconds);for(let i=0;i<a.length;i++)a[i]=s.tick(.2,pressure,.12);return {s,a}}
function pitch(a,expected){const start=a.length-sr,guess=sr/expected,low=Math.floor(guess*.94),high=Math.ceil(guess*1.06),err=[];for(let k=low;k<=high;k++){let e=0;for(let i=start;i<a.length-high;i++)e+=(a[i]-a[i+k])**2;err[k]=e}let k=low;for(let j=low+1;j<high;j++)if(err[j]<err[k])k=j;const frac=(err[k-1]-err[k+1])/(2*(err[k-1]-2*err[k]+err[k+1]));return sr/(k+(Number.isFinite(frac)?frac:0))}
function cents(actual,expected){return 1200*Math.log2(actual/expected)}
test('開放弦の音程と有限値',()=>{for(const f of [196,440,659.26]){const {a}=render(f);assert.ok(a.every(Number.isFinite));const rms=Math.sqrt(a.slice(sr).reduce((s,x)=>s+x*x,0)/sr);assert.ok(rms>.001);assert.ok(Math.abs(cents(pitch(a,f),f))<5,`${f}: ${pitch(a,f)}`)}});
test('A線の半音ごとの音程',()=>{for(let k=1;k<=12;k++){let f=440*2**(k/12),{a}=render(440,1-2**(-k/12));assert.ok(Math.abs(cents(pitch(a,f),f))<10,`${k}: ${pitch(a,f)} expected ${f}`)}});
test('弦の状態を波形から判定',()=>{const normal=render(),weak=render(440,0,.001);assert.equal(normal.s.status,'よく鳴っている');assert.notEqual(weak.s.status,'よく鳴っている')});
test('ピチカートが減衰',()=>{let s=new BowedString(sr,440);s.pluck();let a=Array.from({length:sr*2},()=>s.tick());const rms=(x)=>Math.sqrt(x.reduce((v,y)=>v+y*y,0)/x.length);assert.ok(rms(a.slice(sr,sr+4800))<rms(a.slice(0,4800))/4)});
test('連続した指の移動で不連続な跳びがない',()=>{let s=new BowedString(sr,440),last=0,max=0;for(let i=0;i<sr;i++){s.setPosition(.4*i/sr);let v=s.tick(.2,.5,.12);max=Math.max(max,Math.abs(v-last));last=v}assert.ok(max<2,`最大差 ${max}`)});
