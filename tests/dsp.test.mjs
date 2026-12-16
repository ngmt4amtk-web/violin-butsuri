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

function triangleError(a){
  let best=Infinity;const peak=Math.max(...Array.from(a,Math.abs));
  for(let p=1;p<a.length-1;p++){
    const triangle=Array.from(a,(_,i)=>i<=p?i/p:(a.length-1-i)/(a.length-1-p));
    const scale=a.reduce((sum,v,i)=>sum+v*triangle[i],0)/triangle.reduce((sum,v)=>sum+v*v,0);
    best=Math.min(best,a.reduce((sum,v,i)=>sum+Math.abs(v-scale*triangle[i]),0)/a.length/peak);
  }
  return best;
}
test('A線のshapeは各位相で1折れ目の三角形（平均誤差10%未満）',()=>{
  const s=new BowedString(sr,440,.7);for(let i=0;i<sr;i++)s.tick(.2,.5,.12);
  let error=0;for(let i=0;i<32;i++){for(let j=0;j<7;j++)s.tick(.2,.5,.12);error+=triangleError(s.shape(160))}
  assert.ok(error/32<.1,`平均誤差 ${error/32}`);
});
test('ピチカートの初期変位は三角形、初速は離散化誤差内でゼロ',()=>{
  for(const point of [.2,.5,.8]){
    const s=new BowedString(sr);s.pluck(point);let velocity=0,power=0;
    for(let i=1;i<159;i++){const [a,b]=s.wavesAt(i/159);velocity+=(a+b)**2;power+=a*a+b*b}
    assert.ok(Math.sqrt(velocity/power)<.02,`相対速度RMS ${Math.sqrt(velocity/power)}`);
    assert.ok(triangleError(s.shape(160))<.05);
    const a=s.shape(160),peak=Array.from(a,Math.abs).indexOf(Math.max(...Array.from(a,Math.abs)))/159;
    assert.ok(Math.abs(peak-point)<.03,`頂点 ${peak}, 指定 ${point}`);
  }
});
test('弓の正負で47回すべての状態判定が一致',()=>{
  for(const pressure of [.001,.3,.5]){
    const a=new BowedString(sr,440,.7),b=new BowedString(sr,440,.7);let count=0;
    for(let i=0;i<sr*2;i++){a.tick(.2,pressure);b.tick(-.2,pressure);if(i>=sr&&a.count%1024===0){assert.equal(a.status,b.status);count++}}
    assert.equal(count,47);
  }
});
test('E線1オクターブ上・最小βでも音程±10セント',()=>{
  for(const rate of [44100,48000]){
    const s=new BowedString(rate,659.26,.775);s.setPosition(.5);
    const a=Float64Array.from({length:rate*2},()=>s.tick(.2,.5,.045));
    // pitch() uses a 48000-sample measurement window; both buffers are longer.
    assert.ok(Math.sqrt(a.slice(rate).reduce((sum,v)=>sum+v*v,0)/rate)>.001,'音程測定に十分な音量');
    const measured=pitch(a,1318.52*sr/rate)*rate/sr;
    assert.ok(Math.abs(cents(measured,1318.52))<10,`${rate}: ${cents(measured,1318.52)} cents`);
  }
});
test('無音近傍のshapeは直線へ減衰',()=>{
  const s=render().s,full=Math.max(...Array.from(s.shape(160),Math.abs));
  for(const d of [s.bn,s.nb,s.bb,s.rb])for(let i=0;i<d.data.length;i++)d.data[i]*=1e-7;
  assert.ok(Math.max(...Array.from(s.shape(160),Math.abs))<full*1e-4);
});

// Minimal DOM/audio graph harness: no browser, playback or network.
function appHarness(source=fs.readFileSync(new URL('../docs/app.js',import.meta.url),'utf8')){
  const elements=new Map(),listeners={},connections=[],audioNodes=[],messages=[],clock={now:0};
  const html=fs.readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
  const tags=new Map([...html.matchAll(/<([a-z]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)].map(m=>['#'+m[2],m[1].toUpperCase()]));
  const element=id=>{
    if(!elements.has(id))elements.set(id,{tagName:tags.get(id)||'DIV',value:0,dataset:{},style:{setProperty(k,v){this[k]=v}},classList:{add(){},toggle(){}},setAttribute(k,v){this[k]=String(v)},getAttribute(k){return this[k]??null},append(){},setPointerCapture(){},focus(){},addEventListener(k,f){(this.events[k]??=[]).push(f)},events:{},getBoundingClientRect(){return {left:0,top:0,width:1000,height:300}}});
    return elements.get(id);
  };
  function audio(name){const n={name,connect(next){connections.push([name,next.name]);return next},port:{postMessage(data){messages.push(data)}},gain:{},threshold:{},ratio:{},getFloatTimeDomainData(a){a.fill(.1)}};audioNodes.push(n);return n}
  class Context{
    constructor(){this.sampleRate=48000;this.destination=audio('destination');this.audioWorklet={addModule:async()=>{}}}
    async resume(){} async close(){}
    createConvolver(){return audio('convolver')}createDynamicsCompressor(){return audio('compressor')}createGain(){return audio('gain')}createAnalyser(){return audio('analyser')}
    createBuffer(ch,n){const data=Array.from({length:ch},()=>new Float32Array(n));return {getChannelData:i=>data[i]}}
  }
  const navigator={};Object.defineProperty(navigator,'audioSession',{get(){return {set type(v){throw Error('optional hint rejected')}}}});
  const document={querySelector:element,querySelectorAll:selector=>selector==='[data-string]'?Array.from({length:4},(_,i)=>{const b=element('string:'+i);b.tagName='BUTTON';b.dataset.string=String(i);return b}):[],createElement:tag=>{const el=element(Symbol());el.tagName=tag.toUpperCase();return el},addEventListener(k,f){(listeners[k]??=[]).push(f)}};
  const window={AudioContext:Context,AudioWorkletNode:true,isSecureContext:true,addEventListener(k,f){(listeners['window:'+k]??=[]).push(f)}};
  const context=vm.createContext({document,window,navigator,AudioContext:Context,AudioWorkletNode:class{constructor(ctx,name){return audio(name)}},Float32Array,performance:{now:()=>clock.now},requestAnimationFrame(){},matchMedia:()=>({matches:false})});
  vm.runInContext(fs.readFileSync(new URL('../docs/acoustics.js',import.meta.url),'utf8'),context);
  vm.runInContext(source,context);
  const event=(code,tagName='DIV',pointerId=1)=>({code,key:code,repeat:false,target:{tagName},pointerId,clientX:500,clientY:164,preventDefault(){}});
  return {context,element,listeners,connections,audioNodes,messages,clock,event,read:code=>vm.runInContext(code,context)};
}
test('音声開始は任意audioSessionの例外を越え、最終段経由で接続',async()=>{
  const h=appHarness();await h.read('start()');assert.equal(h.read('started'),true);
  assert.deepEqual(h.connections,[['violin-string','convolver'],['convolver','gain'],['gain','violin-peak'],['gain','convolver'],['convolver','gain'],['gain','violin-peak'],['violin-peak','analyser'],['analyser','destination']]);
  assert.equal(h.audioNodes.find(n=>n.name==='gain').gain.value,1.5);
});
test('同じ領域の2本目を無視し、解除もポインターID照合',()=>{
  for(const [id,variable] of [['#fingerboard','fingerPointer'],['#bowarea','bowPointer'],['#pressure-fader','pressurePointer']]){
    const h=appHarness();const fire=(type,pointerId)=>h.element(id).events[type].forEach(f=>f(h.event('', 'DIV',pointerId)));
    fire('pointerdown',1);fire('pointerdown',2);assert.equal(h.read(variable),1);
    for(const type of ['pointerup','pointercancel','lostpointercapture']){fire(type,2);assert.equal(h.read(variable),1)}
    fire('pointerup',1);assert.equal(h.read(variable),null);
  }
});
test('弓ボタン、速さ、端とキーボードが独立して動く',async()=>{
  const h=appHarness();await h.read('start()');h.read('drawInstrument=()=>{};drawDiagram=()=>{}');
  const fire=(id,type,pointerId,x=500)=>h.element(id).events[type].forEach(f=>f({...h.event('', 'DIV',pointerId),clientX:x}));
  const frame=ms=>{h.clock.now+=ms;h.read(`draw(${h.clock.now})`)};
  fire('#down','pointerdown',1);frame(40);assert.ok(h.read('bow')>0);
  fire('#speed-fader','pointerdown',2,100);frame(40);const slow=h.read('bow');fire('#speed-fader','pointermove',2,900);frame(40);assert.ok(h.read('bow')>slow);
  fire('#down','pointerup',9);assert.equal(h.read('held.length'),1);fire('#down','pointerup',1);frame(16);assert.equal(h.read('bow'),0);
  fire('#up','pointerdown',3);frame(40);assert.ok(h.read('bow')<0);fire('#up','pointercancel',3);frame(16);assert.equal(h.read('bow'),0);
  h.read('bowPosition=64.99');fire('#down','pointerdown',4);frame(40);frame(60);frame(60);assert.equal(h.read('bowPosition'),65);assert.equal(h.read('bow'),0);frame(60);assert.match(h.element('#status').textContent,/弓が足りない/);
  fire('#up','pointerdown',5);frame(40);assert.ok(h.read('bow')<0);assert.ok(h.read('bowPosition')<65);fire('#up','pointerup',5);fire('#down','pointerup',4);frame(16);
  h.read('bowPosition=32');for(const [key,sign] of [['Space',1],['ArrowRight',1],['ArrowLeft',-1]]){h.listeners.keydown.forEach(f=>f(h.event(key)));frame(40);assert.equal(Math.sign(h.read('bow')),sign);h.listeners.keyup.forEach(f=>f(h.event(key,'INPUT')));frame(16);assert.equal(h.read('bow'),0)}
  assert.ok(h.messages.some(m=>m.bow>0));assert.ok(h.messages.some(m=>m.bow<0));assert.ok(h.messages.some(m=>m.bow===0));
});
test('畳み込み・圧縮後の過大ピークも最終workletで±0.75以内',async()=>{
  let Processor;const context=vm.createContext({AudioWorkletProcessor:class{},registerProcessor(name,p){Processor=p}});
  vm.runInContext(fs.readFileSync(new URL('../docs/peak-worklet.js',import.meta.url),'utf8'),context);
  const processor=new Processor(),input=new Float32Array(128),output=new Float32Array(128);
  // A convolution sum can exceed the original string peak; compressor attack
  // can pass it unchanged. Inject those worst-case post-compressor samples.
  input.set([0,.1,-.1,5,-5,10000,-10000,Infinity,-Infinity,NaN]);
  processor.process([[input]],[[output]]);
  assert.ok(output.every(v=>Number.isFinite(v)&&Math.abs(v)<=.75));
  assert.ok(output[1]>0&&output[2]<0);assert.ok(Math.abs(output[1]-.1)<.001);
  processor.process([],[[output]]);assert.ok(output.every(v=>v===0));
  const h=appHarness();await h.read('start()');
  const ir=h.audioNodes.find(n=>n.name==='convolver').buffer.getChannelData(0);
  assert.equal(ir.length,19200);assert.ok(ir.some(v=>v!==0));
  // Use the actual generated body IR, including its full tail. Normalized
  // convolution is a scalar change; excessive excitation covers either gain.
  // The compressor passes these attack peaks at unity (conservative case).
  const excitation=[1000,-700,500];let beforePeak=0,afterPeak=0;
  for(let offset=0;offset<ir.length+excitation.length;offset+=128){
    input.fill(0);
    for(let i=0;i<128;i++)for(let j=0;j<excitation.length;j++)input[i]+=(ir[offset+i-j]||0)*excitation[j];
    for(const v of input)beforePeak=Math.max(beforePeak,Math.abs(v*1.5));
    for(let i=0;i<128;i++)input[i]*=1.5;
    processor.process([[input]],[[output]]);
    for(const v of output){assert.ok(Number.isFinite(v)&&Math.abs(v)<=.75);afterPeak=Math.max(afterPeak,Math.abs(v))}
  }
  assert.ok(beforePeak>1);assert.ok(afterPeak>0);

});

test('帯内を弦に沿って動かすとβとworklet送信βが同じ向きに変わる',async()=>{
 for(const portrait of [false,true]){
  const h=appHarness();await h.read('start()');
  h.read(`vertical=()=>${portrait}`);
  const fire=(id,type,e)=>h.element(id).events[type].forEach(f=>f(e));
  // At open string length 740, the band spans s=722.4..866.7.
  const at=s=>({...h.event('', 'DIV',1),clientX:portrait?500:s,clientY:portrait?s/1000*300:164});
  fire('#bowarea','pointerdown',at(760));
  const before=h.read('beta'),sentBefore=h.messages.filter(m=>m.beta!==undefined).at(-1).beta;
  assert.ok(before>.045&&before<.24);assert.equal(sentBefore,before);
  h.clock.now=40;fire('#bowarea','pointermove',at(820));
  const after=h.read('beta'),sentAfter=h.messages.filter(m=>m.beta!==undefined).at(-1).beta;
  assert.ok(after>.045&&after<.24);assert.ok(after<before);assert.ok(sentAfter<sentBefore);assert.equal(sentAfter,after);
  assert.equal(h.read('bow'),0,'弦に沿う移動は弓速に入れない');
  h.clock.now=80;const cross={...at(820)};if(portrait)cross.clientX+=30;else cross.clientY+=30;
  fire('#bowarea','pointermove',cross);h.read('drawInstrument=()=>{};drawDiagram=()=>{};draw(80)');assert.notEqual(h.read('bow'),0);assert.equal(h.read('beta'),after);
  fire('#pressure-fader','pointerdown',{...h.event('','DIV',2),clientY:240});
  fire('#pressure-fader','pointermove',{...h.event('','DIV',2),clientY:60});
  assert.equal(h.read('pressure'),.8);assert.equal(h.read('bowPointer'),1);assert.equal(h.read('pressurePointer'),2);assert.notEqual(h.read('bow'),0);
  fire('#bowarea','wheel',{deltaY:-1,preventDefault(){}});assert.ok(h.read('pressure')>.8);
 }
});

test('40msの時間重みで速度を推定し、反転時にゼロを横切る',()=>{
 const h=appHarness();h.read('estimateSpeed(10,100)');assert.ok(h.read('estimatedSpeed')>.09);assert.ok(h.read('Math.abs(estimateSpeed(10,100))')>.012);
 h.read('estimatedSpeed=0');for(let i=0;i<30;i++)h.read('estimateSpeed(48,16)');assert.ok(h.read('estimateSpeed(48,16)')>.399);
 const values=[];for(let i=0;i<8;i++)values.push(h.read('estimateSpeed(-48,16)'));
 assert.ok(values[0]>0&&values.at(-1)<0);assert.ok(values.some(v=>Math.abs(v)<.1));
 const a=appHarness(),b=appHarness();for(let i=0;i<10;i++)a.read('estimateSpeed(2,10)');for(const dt of [3,17,8,22,5,15,30])b.read(`estimateSpeed(${.2*dt},${dt})`);assert.ok(Math.abs(a.read('estimatedSpeed')-b.read('estimatedSpeed'))<1e-12);
});
test('感圧の実効圧と基準圧を分け、入力往復で二重加算しない',async()=>{
 const h=appHarness();await h.read('start()');h.read('pressureInput({pressure:.3})');assert.equal(h.read('pressureActive'),false);
 h.read('pressureInput({pressure:.3})');assert.equal(h.read('pressureActive'),false);
 h.read('pressureInput({pressure:.7})');assert.equal(h.read('pressureActive'),true);assert.ok(Math.abs(h.read('sentPressure')-.745)<1e-9);
 assert.equal(h.element('#pressure').value,.5);assert.equal(h.element('#pressure-fader')['aria-valuenow'],'0.50');
 const input=h.element('#pressure');input.oninput({target:{value:input.value}});
 assert.ok(Math.abs(h.read('sentPressure')-.745)<1e-9,'表示された基準圧を入力しても実効圧は変わらない');
 assert.ok(Math.abs(h.messages.filter(m=>m.pressure!==undefined).at(-1).pressure-.745)<1e-9);
 const arcs=[];h.element('#schelleng').getContext=()=>new Proxy({},{get:(obj,key)=>obj[key]??((...args)=>{if(key==='arc')arcs.push(args)})});
 h.read('drawInstrument=()=>{};draw(100)');
 assert.ok(Math.abs(h.element('#pressure-meter').value-.745)<1e-9);assert.equal(h.element('#pressure-read').textContent,'0.74');
 const expectedY=320-Math.log(.745/.005)/Math.log(3/.005)*270;
 assert.ok(Math.abs(arcs.at(-1)[1]-expectedY)<1e-9,'図の点も実効圧');
 h.read('setPressure(.6)');assert.ok(Math.abs(h.read('sentPressure')-.845)<1e-9);
 assert.equal(input.value,.6);assert.equal(h.element('#pressure-fader')['aria-valuenow'],'0.60');
 h.read('setPressure(.5)');
 h.read('bowPointer=1;bowUp({pointerId:1})');assert.equal(h.read('sentPressure'),.5);assert.equal(h.read('pressureActive'),false);
});
test('圧フェーダーの高さ・別ID・全キーボード入力',()=>{
 const h=appHarness(),f=h.element('#pressure-fader'),fire=(type,e)=>f.events[type].forEach(fn=>fn({...h.event('','DIV',2),...e}));
 fire('pointerdown',{clientY:240});assert.ok(Math.abs(h.read('sentPressure')-.2)<1e-9);
 fire('pointermove',{pointerId:3,clientY:0});assert.ok(Math.abs(h.read('sentPressure')-.2)<1e-9);
 fire('pointermove',{clientY:60});assert.equal(h.read('sentPressure'),.8);
 for(const [key,expected] of [['Home',0],['ArrowUp',.01],['PageUp',.11],['PageDown',.01],['End',1],['ArrowDown',.99]]){fire('keydown',{key});assert.ok(Math.abs(h.read('sentPressure')-expected)<1e-9)}
});
test('松脂音を有効にしても音程・ヘルムホルツ判定を維持',()=>{
 const s=new BowedString(sr,440,.7),a=Float64Array.from({length:sr*2},()=>s.tick(.2,.5,.12,.1)+s.rosinOutput);
 assert.equal(s.status,'よく鳴っている');assert.ok(Math.abs(cents(pitch(a,440),440))<5);
});

test('停止猶予後にbowがゼロへ減衰したら推定速度も消え、再開に残らない',()=>{
 const h=appHarness();h.read('drawInstrument=()=>{};drawDiagram=()=>{};bowPointer=1;lastMotion=0;bow=.2;bandSpeed=.2;estimatedSpeed=1.5');
 h.read('draw(220)');assert.equal(h.read('bow'),.2,'220msまでは保持');
 for(let now=280;now<=2000;now+=60)h.read(`draw(${now})`);
 assert.equal(h.read('bow'),0);assert.equal(h.read('estimatedSpeed'),0);
 assert.equal(h.read('estimateSpeed(0,16)'),0,'再開時に古い速さで鳴らない');
 assert.ok(h.read('estimateSpeed(1.6,16)')>0);
});

// Request I regressions: real element targets, frame-level controls, no browser.
async function bowHarness(){
 const h=appHarness();await h.read('start()');h.read('drawInstrument=()=>{};drawDiagram=()=>{}');
 h.fire=(id,type,pid=1,x=500,y=164)=>{const e={...h.event('',h.element(id).tagName,pid),target:h.element(id),clientX:x,clientY:y};for(const f of h.element(id).events[type]||[])f(e);return e};
 h.frame=ms=>{const before=h.messages.length;h.clock.now+=ms;h.read(`draw(${h.clock.now})`);return h.messages.slice(before).filter(m=>m.bow!==undefined)};
 return h;
}
test('I1 held優先・毎フレーム1送信・解除後は帯入力か0',async()=>{
 const h=await bowHarness();h.fire('#bowarea','pointerdown',1);h.fire('#down','pointerdown',2);
 for(let i=0;i<30;i++){const sent=h.frame(16);assert.equal(sent.length,1);assert.equal(sent[0].bow,h.read('bow'))}
 assert.equal(h.read('bow'),.2);h.fire('#down','pointerup',2);h.frame(60);assert.equal(h.read('bow'),0,'静止した帯へボタン速度を残さない');
 h.clock.now+=40;h.fire('#bowarea','pointermove',1,500,44);h.frame(60);assert.ok(h.read('bow')<0);
 h.fire('#down','pointerdown',2);h.frame(60);assert.equal(h.read('bow'),.2);
 const betaBefore=h.read('beta');h.clock.now+=40;h.fire('#bowarea','pointermove',1,820,-76);h.frame(16);assert.equal(h.read('bow'),.2);assert.ok(h.read('beta')<betaBefore);
 h.read('pressureInput({pressure:.3});pressureInput({pressure:.7})');assert.ok(h.read('sentPressure')>.5);
 const sentBefore=h.messages.filter(m=>m.bow!==undefined).length;h.fire('#bowarea','pointerup',1);assert.equal(h.messages.filter(m=>m.bow!==undefined).length,sentBefore);h.frame(16);assert.equal(h.read('bow'),.2);
 h.fire('#bowarea','pointerdown',1,820,-76);h.clock.now+=40;h.fire('#bowarea','pointermove',1,820,-196);
 h.fire('#down','pointerup',2);h.frame(60);h.frame(60);assert.ok(h.read('bow')<0);
 h.fire('#bowarea','pointerup',1);h.frame(16);assert.equal(h.read('bow'),0);
});
test('I2 ボタン上Space/Enter・左右キーとフォーカス外keyup',async()=>{
 for(const [id,code,sign] of [['#down','Space',1],['#up','Space',-1],['#down','Enter',1],['#up','Enter',-1],['#up','ArrowRight',1],['#down','ArrowLeft',-1]]){
  const h=await bowHarness();const e={...h.event(code,'BUTTON'),target:h.element(id)};
  h.listeners.keydown.forEach(f=>f(e));h.frame(60);assert.equal(Math.sign(h.read('bow')),sign,`${id}/${code}`);
  h.listeners.keyup.forEach(f=>f(h.event(code,'INPUT')));h.frame(16);assert.equal(h.read('bow'),0);
 }
});
test('I3 長押し抑止CSSとボタンcontextmenu',async()=>{
 const css=fs.readFileSync(new URL('../docs/style.css',import.meta.url),'utf8');
 assert.match(css,/-webkit-user-select:none/);assert.match(css,/(?<!-)user-select:none/);assert.match(css,/-webkit-touch-callout:none/);
 const h=await bowHarness();for(const id of ['#down','#up']){let prevented=false;for(const f of h.element(id).events.contextmenu||[])f({preventDefault(){prevented=true}});assert.equal(prevented,true)}
});
test('I4 44px帯を最終指位置でも楽器内へ補正・縦画面高さ',()=>{
 const h=appHarness();h.read('vertical=()=>true');const el=h.element('#bowarea');
 h.element('#instrument').getBoundingClientRect=()=>({left:0,top:0,width:232,height:200});
 h.read('layoutHit(bowarea,811.2,883.35,16,286)');
 const pixels=(value,total)=>parseFloat(value)*(value.endsWith('%')?total/100:1);
 const top=pixels(el.style.top,198),height=Math.max(44,pixels(el.style.height,198));
 assert.ok(top+height<=198,`${top}+${height}>198`);
 const css=fs.readFileSync(new URL('../docs/style.css',import.meta.url),'utf8');
 assert.match(css,/height:clamp\(260px,calc\(100svh - 420px\),440px\)/);
});
test('I5 帯も送信速度×時間だけ位置を積算しイベント間も動く',async()=>{
 const h=await bowHarness();h.fire('#bowarea','pointerdown');h.frame(100);h.fire('#bowarea','pointermove',1,500,764);
 assert.equal(h.read('bowPosition'),5,'イベントでは位置を動かさない');
 for(let i=0;i<10;i++){const before=h.read('bowPosition'),sent=h.frame(10);assert.equal(sent.length,1);assert.ok(Math.abs(h.read('bowPosition')-before-sent[0].bow)<1e-10)}
 assert.ok(h.read('bowPosition')>5);assert.ok(h.read('bowPosition')<=9);
 const before=h.read('bowPosition'),sent=h.frame(100);assert.equal(sent.length,1);assert.ok(Math.abs(h.read('bowPosition')-before-sent[0].bow*10)<1e-10,'遅いフレームも実時間を積算');
});
test('I6 最大速反転120ms・端停止60msを共通加速度で処理',async()=>{
 const h=await bowHarness();h.read('setSpeed(.4);bowPosition=32');h.fire('#down','pointerdown');h.frame(60);assert.equal(h.read('bow'),.4);
 h.fire('#up','pointerdown',2);h.frame(30);assert.ok(Math.abs(h.read('bow')-.2)<1e-12);h.frame(30);assert.ok(Math.abs(h.read('bow'))<1e-12);h.frame(60);assert.equal(h.read('bow'),-.4);
 for(const band of [false,true]){
  const b=await bowHarness();if(band){b.fire('#bowarea','pointerdown');b.clock.now=100;b.fire('#bowarea','pointermove',1,500,764)}else{b.read('setSpeed(.4)');b.fire('#down','pointerdown')}
  b.frame(60);b.read('bowPosition=65');b.frame(30);assert.ok(Math.abs(b.read('bow')-.2)<1e-12);b.frame(30);assert.equal(b.read('bow'),0);assert.equal(b.read('bowPosition'),65);
 }
});
test('I7 harnessはHTMLのタグとwindowイベントを再現する',async()=>{
 const h=await bowHarness();assert.equal(h.element('#down').tagName,'BUTTON');assert.equal(h.element('#up').tagName,'BUTTON');assert.equal(h.element('#bowarea').tagName,'DIV');
 assert.equal(h.listeners['window:blur'].length,1);h.fire('#down','pointerdown');h.frame(60);h.listeners['window:blur'][0]();h.frame(16);assert.equal(h.read('bow'),0);assert.equal(h.read('held.length'),0);
});

test('I 4寸法・全指位置で帯の44pxと楽器への包含を検査',()=>{
 for(const [w,h,portrait] of [[232,280,true],[302,424,true],[332,200,false],[612,390,false],[232,200,true]]){
  const t=appHarness();t.read(`vertical=()=>${portrait}`);t.element('#instrument').getBoundingClientRect=()=>({width:w,height:h});
  for(const position of [0,.25,.5]){
   const length=740*(1-position);t.read(`layoutHit(bowarea,900-.24*${length},900-.045*${length},16,286)`);
   const s=t.element('#bowarea').style,x=parseFloat(s.left),y=parseFloat(s.top),bw=parseFloat(s.width),bh=parseFloat(s.height);
   assert.ok(bw>=44&&bh>=44);assert.ok(x>=0&&y>=0);assert.ok(x+bw<=w-2&&y+bh<=h-2);
  }
 }
});
test('I ボタンの取消・capture喪失・非表示は別IDを無視して解除',async()=>{
 for(const id of ['#down','#up'])for(const type of ['pointerup','pointercancel','lostpointercapture']){
  const h=await bowHarness();h.fire(id,'pointerdown',3);h.frame(60);h.fire(id,type,4);assert.equal(h.read('held.length'),1);h.fire(id,type,3);assert.equal(h.read('held.length'),0);h.frame(16);assert.equal(h.read('bow'),0);
 }
 const h=await bowHarness();h.fire('#down','pointerdown');h.frame(60);h.read('document.hidden=true');const before=h.messages.length;h.listeners.visibilitychange[0]();assert.equal(h.read('bow'),0);assert.ok(h.messages.slice(before).some(m=>m.bow===0),'停止はフレームを待たずに送る');
});
