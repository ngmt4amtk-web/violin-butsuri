'use strict';
const $=s=>document.querySelector(s), finger=$('#fingerboard'), bowarea=$('#bowarea'), stage=$('#instrument'), art=$('#instrument-art');
let ctx,node,started=false,startPromise=null,selected=2,position=0,beta=.12,pressure=.5,bow=0,auto=false,pizz=false,slow=true,shape=new Float32Array(160),frequency=440,modelStatus='かすれ';
const freqs=[196,293.66,440,659.26], names=['ド','ド♯','レ','レ♯','ミ','ファ','ファ♯','ソ','ソ♯','ラ','ラ♯','シ'], letters=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const NUT=160,BRIDGE=900,LENGTH=740,STRING_Y=[112,138,164,190];
window.__level=0;window.__outLevel=0;
let outAnalyser,outSamples,effectiveBeta=.12,sentPressure=.5;
function send(data){if(data.pressure!==undefined){sentPressure=data.pressure;window.__sentPressure=sentPressure}if(node)node.port.postMessage({type:'control',...data})}
function activeSpeed(){return pizz?0:Math.abs(bow)}
async function start(){
  if(started){try{await ctx.resume()}catch(e){$('#hint').textContent=`音声を再開できません：${e.message}`}return}
  if(startPromise)return startPromise;
  $('#start').textContent='音を準備中…';$('#start').disabled=true;
  startPromise=(async()=>{try{
    if(!window.AudioContext||!window.AudioWorkletNode||!window.isSecureContext)throw new Error('AudioWorklet対応ブラウザで、HTTPSまたはlocalhostから開いてください');
    try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch(e){/* Optional platform hint must not prevent audio startup. */}
    ctx=new AudioContext();await ctx.resume();
    await ctx.audioWorklet.addModule('dsp-core.js');await ctx.audioWorklet.addModule('string-worklet.js');await ctx.audioWorklet.addModule('peak-worklet.js');
    node=new AudioWorkletNode(ctx,'violin-string');
    const conv=ctx.createConvolver(),buf=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.4),ctx.sampleRate);
    buf.getChannelData(0).set(bodyImpulse(ctx.sampleRate));conv.normalize=false;conv.buffer=buf;
    const gain=ctx.createGain();gain.gain.value=1.5;
    const room=ctx.createConvolver(),roomBuffer=ctx.createBuffer(2,Math.floor(ctx.sampleRate*1.4),ctx.sampleRate);
    for(let ch=0;ch<2;ch++)roomBuffer.getChannelData(ch).set(roomImpulse(ctx.sampleRate,ch));
    room.normalize=false;room.buffer=roomBuffer;
    const wet=ctx.createGain();wet.gain.value=.12;
    const peak=new AudioWorkletNode(ctx,'violin-peak',{outputChannelCount:[2]});
    outAnalyser=ctx.createAnalyser();outAnalyser.fftSize=2048;outSamples=new Float32Array(outAnalyser.fftSize);
    node.connect(conv).connect(gain);gain.connect(peak);gain.connect(room).connect(wet).connect(peak);
    peak.connect(outAnalyser).connect(ctx.destination);
    node.port.onmessage=e=>{window.__level=e.data.level;window.__workletPressure=e.data.pressure;shape=e.data.shape;frequency=e.data.frequency;effectiveBeta=e.data.beta;modelStatus=e.data.status};
    node.onprocessorerror=()=>{$('#hint').textContent='音の計算が停止しました。ページを再読み込みしてください。'};
    started=true;send({selected,position,beta,pressure:sentPressure,auto,pizz,slow});
    if(pendingPluck){node.port.postMessage({type:'pluck',position:.2});pendingPluck=false}
    $('#start').classList.add('ready');$('#hint').textContent='帯をこする · 指板で音程';
  }catch(e){if(ctx)await ctx.close().catch(()=>{});ctx=null;$('#hint').textContent=`音を始められません：${e.message}`;$('#start').textContent='音を再試行';$('#start').disabled=false;startPromise=null}})();return startPromise;
}
function noteAt(p=position,j=selected){const m=69+12*Math.log2(freqs[j]/(1-p)/440),nearest=Math.round(m),idx=(nearest%12+12)%12;return {text:`${names[idx]} ${letters[idx]}${Math.floor(nearest/12)-1}`,short:letters[idx],cents:Math.round((m-nearest)*100)}}
function updateNote(){const n=noteAt();$('#note').textContent=n.text;$('#cents').textContent=`${n.cents>0?'+':''}${n.cents} セント`}
function select(n){if(n!==selected)send({position:0});selected=n;document.querySelectorAll('[data-string]').forEach((b,i)=>{b.classList.toggle('selected',i===n);b.setAttribute('aria-pressed',i===n)});send({selected,position});updateNote()}
function setPos(p){position=Math.max(0,Math.min(.5,p));send({position});updateNote()}
function setBeta(b){beta=Math.max(.045,Math.min(.24,b));$('#distance').value=beta;send({beta})}
// pressure is the base set by controls; sentPressure includes active sensor pressure.
function showPressure(){
  const v=pressure;$('#pressure').value=v;const f=$('#pressure-fader');
  f.setAttribute('aria-valuenow',v.toFixed(2));f.style.setProperty('--pressure',`${v*100}%`);
  $('#pressureValue').textContent=v<.2?'弱い':v>.8?'強い':'普通';
}
function applyPressure(){send({pressure:Math.min(1,pressure+(pressureActive?pressureSeen*.35:0))});showPressure()}
function setPressure(v){pressure=Math.max(0,Math.min(1,v));applyPressure()}
function vertical(){return matchMedia('(max-width: 600px) and (orientation: portrait)').matches}
function canonical(e){const r=stage.getBoundingClientRect();return vertical()?{s:(e.clientY-r.top)/r.height*1000,t:(e.clientX-r.left)/r.width*300}:{s:(e.clientX-r.left)/r.width*1000,t:(e.clientY-r.top)/r.height*300}}
let fingerPointer=null,bowPointer=null,pressurePointer=null,last=null,lastMotion=0,pendingPluck=false,pressureSeen=null,pressureActive=false,bowPosition=5;
function pressureInput(e){
  if(!Number.isFinite(e.pressure)||e.pressure<=0)return;
  if(pressureSeen!==null&&Math.abs(e.pressure-pressureSeen)>.001)pressureActive=true;
  pressureSeen=e.pressure;
  if(pressureActive){$('#pressure-hint').textContent='押し込みで圧';applyPressure()}
}
let estimatedSpeed=0,bandSpeed=0;
function estimateSpeed(delta,dt){estimatedSpeed+=(delta/dt-estimatedSpeed)*(1-Math.exp(-dt/40));return Math.sign(estimatedSpeed)*Math.min(.4,Math.abs(estimatedSpeed)*.4/3)}
function pluck(){if(node)node.port.postMessage({type:'pluck',position:.2});else pendingPluck=true}
finger.addEventListener('pointerdown',e=>{e.preventDefault();if(fingerPointer!==null)return;start();fingerPointer=e.pointerId;finger.setPointerCapture(e.pointerId);const p=canonical(e);select(Math.max(0,Math.min(3,Math.round((p.t-112)/26))));setPos((p.s-NUT)/LENGTH);if(pizz)pluck()});
finger.addEventListener('pointermove',e=>{if(e.pointerId===fingerPointer)setPos((canonical(e).s-NUT)/LENGTH)});
function fingerUp(e){if(e.pointerId===fingerPointer){fingerPointer=null;setPos(0);$('#semitone').value='0'}}
finger.addEventListener('pointerup',fingerUp);finger.addEventListener('pointercancel',fingerUp);finger.addEventListener('lostpointercapture',fingerUp);
bowarea.addEventListener('pointerdown',e=>{e.preventDefault();if(bowPointer!==null)return;start();bowarea.focus();bowPointer=e.pointerId;bowarea.setPointerCapture(e.pointerId);last={x:e.clientX,y:e.clientY,t:performance.now()};lastMotion=last.t;estimatedSpeed=0;bandSpeed=0;pressureSeen=null;pressureActive=false;pressureInput(e);setBeta((BRIDGE-canonical(e).s)/(LENGTH*(1-position)))});
bowarea.addEventListener('pointermove',e=>{if(e.pointerId!==bowPointer)return;const now=performance.now(),dt=Math.max(1,now-last.t),delta=vertical()?e.clientX-last.x:e.clientY-last.y;
  bandSpeed=estimateSpeed(delta,dt);pressureInput(e);
  if(Math.abs(delta)>.05)lastMotion=now;setBeta((BRIDGE-canonical(e).s)/(LENGTH*(1-position)));last={x:e.clientX,y:e.clientY,t:now};
});
function bowUp(e){if(e.pointerId===bowPointer){bowPointer=null;bandSpeed=0;last=null;pressureActive=false;$('#pressure-hint').textContent='上が強い';estimatedSpeed=0;applyPressure()}}
bowarea.addEventListener('pointerup',bowUp);bowarea.addEventListener('pointercancel',bowUp);bowarea.addEventListener('lostpointercapture',bowUp);
$('#start').onclick=start;
document.querySelectorAll('[data-string]').forEach(b=>b.onclick=()=>{start();select(+b.dataset.string)});
$('#pressure').oninput=e=>setPressure(+e.target.value);
const fader=$('#pressure-fader');
function faderAt(e){const r=fader.getBoundingClientRect();setPressure(1-(e.clientY-r.top)/r.height)}
fader.addEventListener('pointerdown',e=>{e.preventDefault();if(pressurePointer!==null)return;pressurePointer=e.pointerId;fader.setPointerCapture(e.pointerId);faderAt(e)});
fader.addEventListener('pointermove',e=>{if(e.pointerId===pressurePointer){e.preventDefault();faderAt(e)}});
for(const type of ['pointerup','pointercancel','lostpointercapture'])fader.addEventListener(type,e=>{if(e.pointerId===pressurePointer)pressurePointer=null});
fader.addEventListener('keydown',e=>{const steps={ArrowUp:.01,ArrowDown:-.01,PageUp:.1,PageDown:-.1};if(e.key in steps||e.key==='Home'||e.key==='End'){e.preventDefault();setPressure(e.key==='Home'?0:e.key==='End'?1:pressure+steps[e.key])}});
bowarea.addEventListener('wheel',e=>{e.preventDefault();setPressure(pressure-Math.sign(e.deltaY)*.03)},{passive:false});
bowarea.addEventListener('keydown',e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();setPressure(pressure+(e.key==='ArrowUp'?.03:-.03))}});
$('#distance').oninput=e=>setBeta(+e.target.value);
$('#mode').onclick=()=>{pizz=!pizz;$('#mode').textContent=pizz?'弓に戻す':'ピチカート';$('#mode').setAttribute('aria-pressed',pizz);send({pizz});$('#hint').textContent=pizz?'指板を押して、弦をはじく':'帯をこする · 指板で音程'};
$('#slow').onclick=()=>{slow=!slow;$('#slow').textContent=slow?'表示：スロー':'表示：そのまま';$('#view-label').textContent=slow?'スロー':'そのまま';$('#slow').setAttribute('aria-pressed',slow);send({slow})};
let speedSetting=.2,speedPointer=null,endBlocked=false,held=[],serial=0;
const speedFader=$('#speed-fader');
function setSpeed(v){speedSetting=Math.max(.02,Math.min(.4,v));speedFader.setAttribute('aria-valuenow',(speedSetting*100).toFixed(0));speedFader.style.setProperty('--speed',`${(speedSetting-.02)/.38*100}%`);$('#speed-setting').textContent=`${(speedSetting*100).toFixed(0)} cm/秒`}
function speedAt(e){const r=speedFader.getBoundingClientRect();setSpeed(.02+.38*(e.clientX-r.left)/r.width)}
speedFader.addEventListener('pointerdown',e=>{e.preventDefault();if(speedPointer!==null)return;speedPointer=e.pointerId;speedFader.setPointerCapture(e.pointerId);speedAt(e)});
speedFader.addEventListener('pointermove',e=>{if(e.pointerId===speedPointer){e.preventDefault();speedAt(e)}});
for(const type of ['pointerup','pointercancel','lostpointercapture'])speedFader.addEventListener(type,e=>{if(e.pointerId===speedPointer)speedPointer=null});
speedFader.addEventListener('keydown',e=>{const steps={ArrowUp:.01,ArrowDown:-.01,PageUp:.1,PageDown:-.1};if(e.key in steps||e.key==='Home'||e.key==='End'){e.preventDefault();setSpeed(e.key==='Home'?.02:e.key==='End'?.4:speedSetting+steps[e.key])}});
function hold(id,dir){held=held.filter(x=>x.id!==id);held.push({id,dir,order:++serial});endBlocked=false;refreshButtons()}
function release(id){held=held.filter(x=>x.id!==id);refreshButtons()}
function refreshButtons(){for(const [id,dir] of [['#down',1],['#up',-1]]){const on=held.some(x=>x.dir===dir);$(id).classList.toggle('selected',on);$(id).setAttribute('aria-pressed',on)}}
const buttonPointers=new Map();
for(const [selector,dir] of [['#down',1],['#up',-1]]){const button=$(selector);button.addEventListener('contextmenu',e=>e.preventDefault());button.addEventListener('pointerdown',e=>{e.preventDefault();if(buttonPointers.has(selector))return;buttonPointers.set(selector,e.pointerId);button.setPointerCapture(e.pointerId);start();hold(selector,dir)});for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,e=>{if(e.pointerId===buttonPointers.get(selector)){buttonPointers.delete(selector);release(selector)}})}
for(let k=1;k<=12;k++){const o=document.createElement('option');o.value=k;o.textContent=`+${k} 半音`;$('#semitone').append(o)}
$('#semitone').onchange=e=>{start();setPos(1-2**(-Number(e.target.value)/12));if(pizz)pluck()};
const keys='zxcvbnm,./',keys2='asdfghjkl;';let keyHeld=null;
function editable(e){return (['INPUT','SELECT','BUTTON','SUMMARY'].includes(e.target.tagName)||e.target.getAttribute?.('role')==='slider')}
document.addEventListener('keydown',e=>{
  const focusedDir=e.target===$('#down')?1:e.target===$('#up')?-1:0;
  if(focusedDir&&['Space','Enter','ArrowRight','ArrowLeft'].includes(e.code)){
    e.preventDefault();if(!e.repeat){start();hold(e.code,e.code==='ArrowLeft'?-1:e.code==='ArrowRight'?1:focusedDir)}return;
  }
  if(e.repeat||editable(e))return;if(['Space','ArrowRight','ArrowLeft'].includes(e.code)){e.preventDefault();start();hold(e.code,e.code==='ArrowLeft'?-1:1)}else if('1234'.includes(e.key)){start();select(+e.key-1)}else{let k=keys.indexOf(e.key.toLowerCase());if(k<0)k=keys2.indexOf(e.key.toLowerCase());if(k>=0){start();keyHeld=e.code;setPos(1-2**(-(k+1)/12));if(pizz)pluck()}}});
document.addEventListener('keyup',e=>{if(['Space','Enter','ArrowRight','ArrowLeft'].includes(e.code))release(e.code);if(e.code===keyHeld){setPos(0);keyHeld=null}});
function stop(){pressurePointer=null;pressureActive=false;pressureSeen=null;estimatedSpeed=0;bandSpeed=0;$('#pressure-hint').textContent='上が強い';applyPressure();held=[];buttonPointers.clear();refreshButtons();speedPointer=null;endBlocked=false;bowPointer=null;fingerPointer=null;keyHeld=null;setPos(0);bow=0;send({bow:0})}
window.addEventListener('blur',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
// A4, brightness .70, 48 kHz, bow .2. Each probe: 2 seconds; final second has
// 47 worklet-equivalent 1024-sample classifications. Boundary = >35 good frames.
// 12 bisections in [.005,1]. At beta .045 no good range was found up to 1.
const LOWER_BOUNDARY=[[.045,null],[.06,.922994384765625],[.08,.73181640625],[.10,.515860595703125],[.12,.26881103515625],[.16,.005242919921875],[.20,.15512451171875],[.24,.725986328125]];
function lowerAt(b){for(let i=1;i<LOWER_BOUNDARY.length;i++){const [x,y]=LOWER_BOUNDARY[i],[a,z]=LOWER_BOUNDARY[i-1];if(b<=x){if(z===null)return null;const t=Math.log(b/a)/Math.log(x/a);return Math.exp(Math.log(z)*(1-t)+Math.log(y)*t)}}return LOWER_BOUNDARY.at(-1)[1]}
function layoutHit(el,s0,s1,t0,t1){
  const v=vertical();let left=v?t0/300:s0/1000,top=v?s0/1000:t0/300,width=v?(t1-t0)/300:(s1-s0)/1000,height=v?(s1-s0)/1000:(t1-t0)/300;
  if(el===bowarea){
    const r=stage.getBoundingClientRect(),w=stage.clientWidth||r.width-2,h=stage.clientHeight||r.height-2;
    const bw=Math.max(44,width*w),bh=Math.max(44,height*h);
    Object.assign(el.style,{left:`${Math.max(0,Math.min(left*w,w-bw))}px`,top:`${Math.max(0,Math.min(top*h,h-bh))}px`,width:`${bw}px`,height:`${bh}px`});return;
  }
  Object.assign(el.style,{left:`${left*100}%`,top:`${top*100}%`,width:`${width*100}%`,height:`${height*100}%`});
}
function drawInstrument(){
  const w=art.clientWidth,h=art.clientHeight,dpr=devicePixelRatio||1,v=vertical();
  if(art.width!==Math.round(w*dpr)||art.height!==Math.round(h*dpr)){art.width=Math.round(w*dpr);art.height=Math.round(h*dpr)}
  const c=art.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
  const map=(s,t)=>v?[t/300*w,s/1000*h]:[s/1000*w,t/300*h];
  const text=(str,s,t,size=12,color='#63513e',align='center')=>{const [x,y]=map(s,t);c.save();c.setTransform(dpr,0,0,dpr,0,0);c.font=`${size}px system-ui`;c.fillStyle=color;c.textAlign=align;c.textBaseline='middle';c.fillText(str,x,y);c.restore()};
  c.save();if(v)c.transform(0,h/1000,w/300,0,0,0);else c.scale(w/1000,h/300);
  function path(points,fill,stroke='#68432c',line=2){c.beginPath();points(c);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=line;c.stroke()}}
  // Connected neck, scroll and a simplified carved body, in one physical coordinate system.
  path(p=>{p.moveTo(90,123);p.lineTo(590,105);p.lineTo(590,199);p.lineTo(90,180);p.closePath()},'#966c44');
  path(p=>{p.moveTo(545,150);p.bezierCurveTo(535,76,570,33,627,39);p.bezierCurveTo(676,42,679,86,707,82);p.bezierCurveTo(747,80,723,39,774,23);p.bezierCurveTo(874,-5,982,54,978,150);p.bezierCurveTo(982,248,874,307,774,278);p.bezierCurveTo(723,263,747,222,707,220);p.bezierCurveTo(679,216,676,260,627,263);p.bezierCurveTo(570,270,535,224,545,150);p.closePath()},'#ad7947','#724b2d',4);
  c.save();c.globalAlpha=.16;c.strokeStyle='#51341d';c.lineWidth=.7;for(let t=48;t<260;t+=8){c.beginPath();c.moveTo(785,t);c.lineTo(940,t+4);c.stroke()}c.restore();
  path(p=>{p.moveTo(160,105);p.lineTo(650,87);p.lineTo(665,216);p.lineTo(160,198);p.closePath()},'#34302b','#25231f',2);
  c.fillStyle='#392d23';for(let s of [104,133]){c.fillRect(s,90,9,29);c.fillRect(s,185,9,29)}
  path(p=>p.ellipse(70,151,37,43,0,0,Math.PI*2),'#a8794a','#69452b',3);
  c.beginPath();c.ellipse(70,151,22,28,0,0,Math.PI*1.8);c.strokeStyle='#6e482c';c.lineWidth=4;c.stroke();
  c.fillStyle='#d7bc8a';c.fillRect(NUT-4,101,8,101);
  for(const t of [64,238]){c.save();c.translate(800,t);c.beginPath();c.moveTo(-40,-4);c.bezierCurveTo(-20,-24,-2,19,22,8);c.bezierCurveTo(44,-1,20,-24,15,-7);c.strokeStyle='#49321f';c.lineWidth=5;c.stroke();c.beginPath();c.arc(-40,-4,5,0,7);c.fillStyle='#49321f';c.fill();c.restore()}
  c.fillStyle='#ddc398';c.strokeStyle='#735439';c.lineWidth=2;c.beginPath();c.moveTo(887,90);c.quadraticCurveTo(875,151,887,212);c.lineTo(906,212);c.quadraticCurveTo(898,150,906,90);c.closePath();c.fill();c.stroke();
  const startS=NUT+position*LENGTH,length=BRIDGE-startS,band0=BRIDGE-.24*length,band1=BRIDGE-.045*length,bowS=BRIDGE-(started?effectiveBeta:beta)*length;
  c.fillStyle='rgba(245,226,183,.42)';c.fillRect(band0,22,band1-band0,260);c.setLineDash([4,5]);c.strokeStyle='#82633e';c.lineWidth=1;c.strokeRect(band0,22,band1-band0,260);c.setLineDash([]);
  const hairStart=STRING_Y[selected]-bowPosition/65*520;
  c.fillStyle='#f2e4bd';c.fillRect(bowS-3,hairStart,6,520);c.fillStyle='#624832';c.fillRect(bowS+4,hairStart-8,7,536);
  c.fillStyle='#352c25';c.fillRect(bowS-5,hairStart,20,22);
  path(p=>{p.moveTo(bowS-3,hairStart+520);p.lineTo(bowS+11,hairStart+528);p.lineTo(bowS+11,hairStart+508);p.closePath()},'#624832',null);
  // Semitone marks use actual open-string lengths. Labels are secondary references.
  for(let k=1;k<=12;k++){const s=NUT+(1-2**(-k/12))*LENGTH;c.strokeStyle=k===12?'#b09b72':'#5f5747';c.lineWidth=.8;c.beginPath();c.moveTo(s,104);c.lineTo(s,200);c.stroke();for(let j=0;j<4;j++)text(noteAt(1-2**(-k/12),j).short,s-5,STRING_Y[j]-7,v?9:10,'#d8c8a6')}
  for(let j=0;j<4;j++){
    const y=STRING_Y[j],weight=[3.4,2.7,2,1.3][j],on=j===selected;
    function stringPath(){c.beginPath();c.moveTo(NUT,y);if(on){c.lineTo(startS,y);for(let i=0;i<shape.length;i++)c.lineTo(startS+i/(shape.length-1)*length,y+(shape[i]||0)*17)}else c.lineTo(BRIDGE,y)}
    if(on){stringPath();c.strokeStyle='rgba(255,214,119,.22)';c.lineWidth=weight+6;c.stroke()}
    stringPath();c.strokeStyle=on?'#ffe0a0':['#b5a28a','#c6b8a2','#d8cdb6','#e8decb'][j];c.lineWidth=weight;c.stroke();
    text(['G','D','A','E'][j],145,y,12,on?'#ffe3a4':'#b7aa94');
  }
  if(position>0){c.beginPath();c.arc(startS,STRING_Y[selected],10,0,7);c.fillStyle='#e7b365';c.fill();c.strokeStyle='#3d2e20';c.lineWidth=2;c.stroke();text(noteAt().text,startS-22,230,13,'#362a20')}
  c.beginPath();c.arc(bowS,STRING_Y[selected],5,0,7);c.fillStyle='#fff3c4';c.fill();c.strokeStyle='#55452c';c.lineWidth=2;c.stroke();
  for(const [label,t] of [['元',18],['中',260],['先',504]]){const at=hairStart+t;if(at>20&&at<280)text(label,bowS+23,at,11)}
  text('ナット',NUT,69,11);text('駒',BRIDGE,67,12);text(v?'← こする →':'↕ こする', (band0+band1)/2,264,15,'#4d3925');
  c.restore();
  layoutHit(finger,NUT,NUT+LENGTH*.5,78,224);layoutHit(bowarea,band0,band1,16,286);
}
function drawDiagram(){
  const canvas=$('#schelleng'),c=canvas.getContext('2d'),W=620,H=420;c.clearRect(0,0,W,H);
  const left=80,right=578,top=50,bottom=320,x=b=>left+Math.log(.24/b)/Math.log(.24/.045)*(right-left),y=p=>bottom-Math.log(Math.max(.005,p)/.005)/Math.log(3/.005)*(bottom-top);
  const speed=activeSpeed(),factor=Math.max(.01,speed)/.2,lower=b=>{const p=lowerAt(b);return p===null?null:p*factor},upper=b=>2.4*.12/b*factor;
  c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
  // Only fill where the measured lower boundary exists and is below the reference upper limit.
  for(let i=0;i<160;i++){const b=.24*Math.pow(.045/.24,i/160),b2=.24*Math.pow(.045/.24,(i+1)/160),p=lower(b),p2=lower(b2);if(p===null||p2===null)continue;c.beginPath();c.moveTo(x(b),y(p));c.lineTo(x(b2),y(p2));c.lineTo(x(b2),y(upper(b2)));c.lineTo(x(b),y(upper(b)));c.closePath();c.fillStyle='#d9e4d2';c.fill()}
  for(let k=0;k<2;k++){c.beginPath();let pen=false;for(let i=0;i<=160;i++){const b=.24*Math.pow(.045/.24,i/160),p=k?upper(b):lower(b);if(p===null){pen=false;continue}if(pen)c.lineTo(x(b),y(p));else c.moveTo(x(b),y(p));pen=true}c.strokeStyle=k?'#b9a38d':'#4d7864';c.lineWidth=k?2:3;c.setLineDash(k?[7,6]:[]);c.stroke()}c.restore();c.setLineDash([]);
  c.font='23px system-ui';c.fillStyle='#655343';c.textAlign='right';for(const p of [.01,.1,1]){c.fillText(String(p),left-12,y(p)+7);c.beginPath();c.moveTo(left,y(p));c.lineTo(right,y(p));c.strokeStyle='#d9cebd';c.lineWidth=1;c.stroke()}
  c.strokeStyle='#9b8a74';c.strokeRect(left,top,right-left,bottom-top);c.font='24px system-ui';c.fillStyle='#534331';c.textAlign='left';c.fillText('強い',0,28);c.fillText('弱い',0,bottom+8);c.fillText('圧',15,180);
  c.textAlign='center';for(const b of [.24,.12,.06,.045]){c.font='22px system-ui';c.fillText(`${Math.round(b*1000)/10}%`,x(b),bottom+30)}
  c.font='24px system-ui';c.textAlign='left';c.fillText('指板寄り',left,bottom+66);c.textAlign='right';c.fillText('駒寄り',right,bottom+66);c.textAlign='center';c.font='22px system-ui';c.fillText('駒からの距離 β',330,H-5);
  c.globalAlpha=speed>.005?1:.25;c.beginPath();c.arc(x(started?effectiveBeta:beta),Math.min(bottom,Math.max(top,y(sentPressure))),speed>.005?11:7,0,7);c.fillStyle='#4a3220';c.fill();c.strokeStyle='#fffaf0';c.lineWidth=3;c.stroke();c.globalAlpha=1;
}
let lastFrame=performance.now(),lastUi=0;
function draw(now){if(outAnalyser){outAnalyser.getFloatTimeDomainData(outSamples);window.__outLevel=Math.sqrt(outSamples.reduce((sum,v)=>sum+v*v,0)/outSamples.length)}const dt=Math.max(0,now-lastFrame);lastFrame=now;
  // Only draw owns the rendered/sent velocity. Band input stays independent of held input.
  if(bowPointer!==null&&now-lastMotion>220){
    bandSpeed*=Math.exp(-dt/160);
    if(Math.abs(bandSpeed)<.001){bandSpeed=0;estimatedSpeed=0}
  }
  const targetInput=held.length?held[held.length-1].dir*speedSetting:bowPointer!==null?bandSpeed:0;
  const blocked=(targetInput>0&&bowPosition>=65)||(targetInput<0&&bowPosition<=0);
  endBlocked=blocked;
  const target=blocked?0:targetInput,step=.4*dt/60;
  // Releasing every source stops on this frame; reversals and endpoints share acceleration.
  bow=held.length||bowPointer!==null?bow+Math.max(-step,Math.min(step,target-bow)):0;
  if(Math.abs(bow)<1e-12)bow=0;
  bowPosition=Math.max(0,Math.min(65,bowPosition+bow*dt/10));
  if((targetInput>0&&bowPosition===65)||(targetInput<0&&bowPosition===0))endBlocked=true;
  send({bow});
  $('#bow-dot').style.left=`${bowPosition/65*100}%`;
  if(now-lastUi>60){const speed=activeSpeed(),stopped=speed<.005;let label='弓が止まっている',state='stopped';
    if(endBlocked){label='弓が足りない、返して';state='weak'}
    else if(pizz){label=window.__level>.0001?'ピチカートの余韻':'ピチカート：指板を押す'}
    else if(!stopped){if(modelStatus==='よく鳴っている'){label='よく鳴っている（ヘルムホルツ）';state='good'}else if(modelStatus==='ギー'){label='ギー（圧が強すぎ）';state='harsh'}else{label='かすれ（圧が弱い・駒に近すぎ）';state='weak'}}
    $('#status').textContent=label;$('#status').dataset.state=state;$('#speed').value=speed;$('#speed-value').textContent=(speed*100).toFixed(0)+' cm/秒';$('#pressure-meter').value=sentPressure;$('#beta-meter').value=started?effectiveBeta:beta;$('#speed-word').textContent=stopped?'停止':speed<.08?'遅い':speed<.25?'普通':'速い';$('#pressure-read').textContent=sentPressure.toFixed(2);$('#beta-read').textContent=`${((started?effectiveBeta:beta)*100).toFixed(1)} %`;drawDiagram();lastUi=now;
  }
  drawInstrument();requestAnimationFrame(draw);
}
showPressure();setSpeed(.2);updateNote();requestAnimationFrame(draw);
