import { roomIR } from './room.js'
import { createViolinView } from './view3d.js'
import { drawGraphs } from './ui/graphs.js'
import { createTrouble } from './ui/trouble.js'
import { makeCoach } from './coach.js'

const $ = id => document.getElementById(id)
const clamp = (v,a=0,b=1) => Math.max(a,Math.min(b,v))
const LEVEL = {wood:1,gold:4.14,aluminium:3.7,glass:3.06}
const materials = {wood:'木',gold:'14金',aluminium:'アルミ',glass:'ガラス'}
const rooms = {none:'なし',room:'部屋',hall:'ホール'}
const cameras = {whole:'全体',bridge:'駒',body:'胴',contact:'接点'}
const bodies = new Map()
let material='wood', room='hall', camera=innerHeight<500&&innerWidth>innerHeight?'bridge':'whole', equal=false, coaches={}
let view, ctx, node, limiter, wet, starting, pending=[]
let string=2, stop=0, pos=.44, beta=.1, speed=0, force=0, piece=null
let playId=0, viewing=false
let trouble
let meter, snap, reference=0, phase=0, shape=new Float32Array(72), q=new Float32Array(40)
const json = async path => {
  const res=await fetch('data/'+path)
  if(!res.ok) throw Error(path)
  return res.json()
}
async function loadBody(key){
  const [body,bytes]=await Promise.all([json('body_'+key+'.json'),
    fetch('data/modes_'+key+'.bin').then(r=>r.arrayBuffer())])
  const K=body.visScale.length, size=body.grid.nx*body.grid.ny
  const data=new Int8Array(bytes)
  if(data.length!==2*K*size) throw Error('modes '+key)
  const top=new Float32Array(K*size), back=new Float32Array(K*size)
  for(let k=0;k<K;k++){
    const factor=body.visScale[k]*1000/127
    for(let j=0;j<size;j++){
      top[k*size+j]=data[2*k*size+j]*factor
      back[k*size+j]=data[(2*k+1)*size+j]*factor
    }
  }
  bodies.set(key,{body,modes:{...body.grid,K,top,back}})
}
// 初回入力の前にモジュールをブラウザのキャッシュに入れておく。
for(const file of ['engine','performer','student','worklet']) fetch('./'+file+'.js').catch(()=>{})
let woodLoad
const wood=()=>woodLoad??=loadBody('wood').catch(e=>{woodLoad=null;throw e})
async function discover(){
  if(bodies.size===4)return
  for(const key of Object.keys(materials)){
    if(key==='wood'||bodies.has(key)) continue
    loadBody(key).then(()=>{
      const item=$('menu').querySelector('[data-value="'+key+'"]')
      if(item) item.disabled=false
    }).catch(()=>{})
  }
}
function send(message){
  if(node) node.port.postMessage(message)
  else pending.push(message)
}
function gain(){send({type:'gain',value:.22*(equal?LEVEL[material]:1)})}
function acoustics(){
  if(!node)return
  const from=node, now=ctx.currentTime
  if(wet){
    const old=wet
    wet=null
    old.level.gain.setTargetAtTime(0,now,.03)
    setTimeout(()=>{from.disconnect(old.echo);old.echo.disconnect();old.level.disconnect()},300)
  }
  const ir=roomIR(ctx,room)
  if(ir){
    const echo=ctx.createConvolver(), level=ctx.createGain()
    echo.normalize=false
    echo.buffer=ir
    level.gain.value=0
    level.gain.setTargetAtTime(1,now,.03)
    node.connect(echo).connect(level).connect(limiter)
    wet={echo,level}
  }
}
async function connect(){
  for(const file of ['engine','performer','student','worklet']) await ctx.audioWorklet.addModule('./'+file+'.js')
  await wood()
  node=new AudioWorkletNode(ctx,'violin-body',{numberOfInputs:0,outputChannelCount:[2],
    processorOptions:{body:bodies.get(material).body}})
  node.port.onmessage=e=>receive(e.data)
  limiter=ctx.createDynamicsCompressor()
  limiter.threshold.value=-3
  limiter.ratio.value=20
  limiter.attack.value=.002
  limiter.knee.value=0
  node.connect(limiter).connect(ctx.destination)
  gain()
  send({type:'finger',string,stop})
  for(const m of pending) send(m)
  pending=[]
  window.audioReady=true
  acoustics()
}
function hint(words){
  $('hint').hidden=!words
  if(words)$('hint').textContent=words
}
// 電話などで音が止まると、状態は「再生中」でも時計が進まない事がある。その時は作り直す。
let watching=false, dead=false
function watch(){
  if(watching)return
  watching=true
  const watched=ctx, t=ctx.currentTime
  setTimeout(()=>{
    watching=false
    if(watched!==ctx||document.hidden||ctx.currentTime!==t)return
    dead=true
    hint('もう一度さわると鳴ります')
  },1500)
}
function unlock(){
  hint('')
  if(!view&&!viewing)init()
  if(dead){
    ctx.close().catch(()=>{})
    ctx=node=wet=starting=null
    dead=false
  }
  if(!ctx){
    try {if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
    const made=ctx=new AudioContext({latencyHint:'interactive'})
    made.onstatechange=()=>{
      if(made!==ctx||dead)return
      hint(made.state==='running'?'':'さわると音が戻ります')
    }
  }
  if(ctx.state!=='running')ctx.resume().catch(()=>{})
  watch()
  starting??=connect().catch(error=>{
    starting=null
    hint('音を準備できませんでした。もう一度さわってください')
    console.error(error)
  })
}
window.addEventListener('pointerdown',unlock,true)
window.addEventListener('keydown',unlock,true)
window.addEventListener('contextmenu',e=>e.preventDefault())

const names='C C♯ D E♭ E F F♯ G G♯ A B♭ B'.split(' ')
const open=[55,62,69,76]
const ratio=n=>1-2**(-n/12)
const semitones=r=>-12*Math.log2(1-r)
const rows=[], fingers=new Map()
const enabled=id=>$(id).getAttribute('aria-pressed')==='true'
function show(i,r){
  const midi=open[i]+semitones(r), nearest=Math.round(midi), cents=Math.round(100*(midi-nearest))
  $('note').textContent=names[nearest%12]
  $('cents').textContent=(cents>0?'+':'')+cents+' ¢'
  rows.forEach((row,j)=>{
    row.classList.toggle('current',i===j)
    const dot=row.querySelector('i')
    dot.hidden=i!==j
    if(i===j)dot.style.left=200*r+'%'
  })
}
function select(i,r,pluck=false){
  takeover()
  if(i!==string)send({type:'finger',string,stop:0})
  string=i
  stop=clamp(r,0,.5)
  send({type:'finger',string,stop})
  bow()
  if(pluck && enabled('pizz'))send({type:'pluck',string,force:1.2,beta:.2})
  show(string,stop)
}
function latest(map){return Array.from(map.values()).at(-1)}
for(let i=3;i>=0;i--){
  const row=document.createElement('div')
  row.className='row'
  row.dataset.string=i
  row.innerHTML='<button>'+names[open[i]%12]+'</button><div class="track"><i></i></div>'
  const track=row.lastChild
  track.style.setProperty('--thickness',(.7+(3-i)*.42)+'px')
  for(let n=1;n<=12;n++){
    const name=names[(open[i]+n)%12]
    if(name.length>1) continue
    const label=document.createElement('span')
    label.textContent=name
    label.style.left=ratio(n)*200+'%'
    track.prepend(label)
  }
  row.onpointerdown=e=>{
    row.setPointerCapture(e.pointerId)
    const rect=track.getBoundingClientRect(), width=2*rect.width
    const x=clamp((e.clientX-rect.left)/width,0,.5)
    const r=enabled('tune')?ratio(Math.round(semitones(x))):x
    fingers.set(e.pointerId,{i,r,offset:r-x,width,left:rect.left,open:e.clientX<rect.left})
    select(i,r,true)
  }
  row.onpointermove=e=>{
    const f=fingers.get(e.pointerId)
    if(!f||f.open)return
    f.r=clamp((e.clientX-f.left)/f.width+f.offset,0,.5)
    if(f===latest(fingers))select(i,f.r)
  }
  row.onlostpointercapture=row.onpointerup=row.onpointercancel=e=>{
    const last=latest(fingers)
    if(!fingers.delete(e.pointerId))return
    const f=latest(fingers)
    if(f&&last!==f)select(f.i,f.r)
  }
  rows[i]=row
  $('board').append(row)
}
show(string,stop)

// 弓の場と鍵・ボタンを押した順に保持する。
const holds=new Map()
let attack=0, tickTime=0, timer
// ボタンを押しながら上下だけ動かす指は、接点だけを移す。
function driver(){
  return [...holds.values()].reverse().find(h=>!h.vertical) || latest(holds)
}
function bow(){
  force=0
  if(holds.size){
    // つまみの真ん中は鳴る幅の中ほど、下の端は足りない側、上の端は強すぎる側。自動を切ると、30cm/秒・弦長の1/10 で合う圧のまま動かない
    const auto=enabled('follow'), v=auto?Math.abs(speed):.3, b=auto?beta:.1
    const at=1.8*$('pressure').value-.4
    force=Math.min(6,coaches[material]?.forceAt({string,stop,beta:b,speed:v},at) ?? 3*[.342,.224,.187,.173][string]*v/b*3**(at-.5))
  }
  send({type:'bow',string,speed,force,beta})
}
function updateBow(){
  const now=performance.now(), h=driver(), dt=clamp((now-tickTime)/1000,0,.05)
  tickTime=now
  if(!h){
    clearInterval(timer)
    speed=0
  }else if(h.field){
    speed=h.velocity*clamp(1-(now-h.moved-40)/28)
    pos=clamp(pos+speed*dt/.65)
  }else{
    speed=h.dir*Number($('speed').value)/100*clamp((now-h.start)/25)
    pos=clamp(pos+speed*dt/.65)
    if((speed>0&&pos===1)||(speed<0&&pos===0))h.dir*=-1
  }
  for(const [id,dir] of [['down',1],['up',-1]])$(id).classList.toggle('active',h?.dir===dir)
  bow()
}
function begin(id,h){
  takeover()
  const now=performance.now()
  if(!holds.size){
    tickTime=attack=now
    timer=setInterval(updateBow,8)
  }
  if(h.dir && (pos===1&&h.dir>0||pos===0&&h.dir<0))pos=h.dir>0?0:1
  holds.set(id,{...h,start:now})
  updateBow()
}
function release(id){
  if(!holds.delete(id))return
  const h=driver()
  if(h?.vertical)h.vertical=false
  updateBow()
}
function distance(e,r){beta=.2*4**(-clamp((e.clientY-r.top)/r.height))}
for(const id of ['down','up','field']){
  const el=$(id)
  el.onpointerdown=e=>{
    el.setPointerCapture(e.pointerId)
    if(id==='field'){
      const rect=el.getBoundingClientRect()
      distance(e,rect)
      begin(e.pointerId,{field:true,rect,vertical:!!driver()?.dir,origin:e.clientX,points:[e],velocity:0,moved:performance.now()})
    }else begin(e.pointerId,{dir:id==='down'?1:-1})
  }
  el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>release(e.pointerId)
}
$('field').onpointermove=e=>{
  const h=holds.get(e.pointerId)
  if(!h)return
  const batch=e.getCoalescedEvents?.()
  for(const p of batch?.length?batch:[e]){
    distance(p,h.rect)
    const a=h.points
    a.push(p)
    while(a.length>2 && p.timeStamp-a[1].timeStamp>=25)a.shift()
    // 25ms の境界をまたぐ2標本から、窓の始点を補間。
    const age=p.timeStamp-a[0].timeStamp
    const gap=a[1].timeStamp-a[0].timeStamp
    const fraction=gap>40?0:clamp((age-25)/(gap||1))
    const x0=a[0].clientX+fraction*(a[1].clientX-a[0].clientX)
    if(Math.abs(p.clientX-h.origin)>3)h.vertical=false
    if(age>0)h.velocity=clamp(650*(p.clientX-x0)/h.rect.width/Math.min(age,25),-1.2,1.2)
    h.moved=performance.now()
    if(driver()===h)speed=h.velocity
    bow()
  }
}
$('speed').oninput=()=>{$('rate').textContent=$('speed').value+' cm/秒';updateBow()}
$('pressure').oninput=bow
for(const id of ['tune','follow','pizz'])$(id).onclick=()=>{
  $(id).setAttribute('aria-pressed',!enabled(id))
  if(id==='follow')bow()
}
function halt(){
  holds.clear()
  fingers.clear()
  updateBow()
}
function restore(){
  piece=null
  $('demo').textContent='お手本'
  send({type:'finger',string,stop})
  bow()
  show(string,stop)
}
function takeover(){
  trouble?.close()
  if(!piece)return
  send({type:'stop'})
  restore()
}
function play(key){
  trouble?.close()
  halt()
  piece=key
  playId++
  $('demo').textContent='停止'
  send({type:'play',piece,id:playId})
}
function silence(){halt();takeover()}
window.addEventListener('blur',silence)
window.addEventListener('pagehide',silence)
document.addEventListener('visibilitychange',()=>{if(document.hidden)silence()})
const directions={Space:1,ArrowRight:1,ArrowLeft:-1}
let tabbed=false
window.addEventListener('pointerdown',()=>tabbed=false,true)
window.onkeydown=e=>{
  if(e.code==='Tab')tabbed=true
  if(tabbed&&(e.target.matches('input')&&e.code.startsWith('Arrow')||e.target.matches('button:not(#down,#up,.row button)')&&e.code==='Space'))return
  if($('guide').open||trouble?.picking||e.metaKey||e.ctrlKey||e.altKey)return
  const code=e.code, n='AWSEDFTGYHUJK'.indexOf(code.slice(3))
  if(code==='Escape'){trouble?.close();dismiss();return}
  if(code in directions){
    e.preventDefault()
    if(!e.repeat)begin(code,{dir:directions[code]})
  }else if(code==='ArrowUp'||code==='ArrowDown'){
    e.preventDefault()
    $('pressure').value=+$('pressure').value+(code==='ArrowUp'?.025:-.025)
    bow()
  }else if(code==='BracketLeft'||code==='BracketRight'){
    beta=clamp(beta*(code==='BracketLeft'?.95:1/.95),.05,.2)
    bow()
  }else if(!e.repeat){
    if(/^Digit[1-4]$/.test(code))select(4-Number(code.at(-1)),0,true)
    else if(code.startsWith('Key')&&n>=0)select(string,ratio(n),true)
    else if(code==='KeyP')piece?takeover():play('open')
  }
}
window.onkeyup=e=>release(e.code)

const menu=$('menu')
let owner
function dismiss(){
  if(owner)owner.setAttribute('aria-expanded','false')
  owner=null
  menu.hidden=true
  $('charts').classList.remove('open')
  $('mechanism').setAttribute('aria-expanded','false')
}
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('#menu,header,#charts'))dismiss()
},true)
function options(items,current,action,available=()=>true){
  for(const [value,title] of Object.entries(items)){
    const b=document.createElement('button')
    b.textContent=title
    b.dataset.value=value
    b.disabled=!available(value)
    b.classList.toggle('selected',value===current)
    b.onclick=()=>{dismiss();action(value)}
    menu.append(b)
  }
}
function popup(id,fill){
  $(id).onclick=()=>{
    const same=owner===$(id)
    dismiss()
    if(same)return
    owner=$(id)
    owner.setAttribute('aria-expanded','true')
    menu.replaceChildren()
    fill()
    menu.hidden=false
    const rect=owner.getBoundingClientRect(), header=owner.parentNode.getBoundingClientRect()
    menu.style.left=clamp(rect.x+(rect.width-menu.offsetWidth)/2,header.left,header.right-menu.offsetWidth)+'px'
  }
}
popup('material',()=>{
  discover()
  options(materials,material,key=>{
    if(key===material)return
    material=key
    $('material').textContent=materials[key]
    snap=null
    const {body,modes}=bodies.get(key)
    view?.setMaterial(key)
    view?.setModes(modes)
    send({type:'body',body})
    trouble.refresh()
    gain()
  },key=>bodies.has(key))
  menu.append(document.createElement('hr'))
  options({mic:'同じマイクの音量',equal:'聞こえる大きさにそろえる'},equal?'equal':'mic',v=>{equal=v==='equal';gain()})
})
popup('room',()=>options(rooms,room,v=>{room=v;$('room').textContent=rooms[v];acoustics()}))
popup('camera',()=>options(cameras,camera,v=>{camera=v;$('camera').textContent=cameras[v];view?.setView(v)}))
popup('demo',()=>options({open:'開放弦',scale:'音階',largo:'ラルゴ',bach:'バッハ'},piece,play))
$('demo').addEventListener('click',e=>{
  trouble?.close()
  if(piece){e.stopImmediatePropagation();takeover();dismiss()}
},true)
$('mechanism').onclick=()=>{
  const open=$('charts').classList.contains('open')
  dismiss()
  $('charts').classList.toggle('open',!open)
  $('mechanism').setAttribute('aria-expanded',!open)
  discover()
}
$('closeGraphs').onclick=dismiss
$('help').onclick=()=>{dismiss();$('guide').showModal()}
$('close').onclick=()=>$('guide').close()

const tables=json('playable.json').then(t=>{
  for(const key in t)coaches[key]=makeCoach(t[key])
  $('region').hidden=false
})
trouble=createTrouble({send,ready:tables,getCoach:()=>coaches[material]??coaches.wood,prepare:()=>{silence();unlock()},restore,dismiss,
  getSelection:()=>({string,stop}),
  setSelection:(i,r)=>{string=i;stop=r;show(i,r)}
})

const words={idle:'',start:'',helmholtz:'よく鳴っている',flat:'音が低くなっている（圧が強い）',surface:'うわすべり（圧が足りない）',
  raucous:'つぶれ（圧が強すぎる）',stuck:'弦が止まっている（圧が強すぎる）'}
let candidate,since,sure=0
function receive(m){
  if(m.type==='ended'){if(piece&&m.id===playId)restore();return}
  if(m.type==='snap'){
    snap=m
    reference=Math.max(meter?.rms||0,1e-7)
    $('slow').textContent='実際の 1/'+Math.round(1.2/m.period)+' の速さ'
    return
  }
  if(m.type!=='meter')return
  window.meter=meter=m
  if((piece||trouble?.active&&m.perf?.stroke)&&m.perf){show(m.string,m.stop);pos=m.perf.pos}
  if(m.regime!==candidate){candidate=m.regime;since=performance.now()}
  if(m.force<.02)$('status').textContent=''
  else if(performance.now()-since>=150){sure=performance.now();$('status').textContent=words[candidate]}
  else if(performance.now()-sure>500)$('status').textContent='' // 定まらない間は、古い言葉を残さない
}
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
function fit(){
  const r=$('scene').getBoundingClientRect()
  view?.setInsets({top:r.top,left:r.left,right:innerWidth-r.right,bottom:innerHeight-r.bottom+Math.min(56,r.height*.2)})
}
let last=0
function frame(t){
  // 立ち上がりの25msは、3Dの描画より先に弓速の更新を通す。
  if(driver()?.dir && t-attack<25){requestAnimationFrame(frame);return}
  const dt=Math.max(0,(t-last)/1000)
  last=t
  const m=(piece||trouble?.active&&meter?.perf?.stroke)&&meter?.perf?meter:{string,stop,beta,force}
  const on=m.force>.001
  const amp=on&&Math.abs(m.speed??speed)>.001?1:meter?.rms>1e-5?clamp(meter.rms/reference):0
  if(amp)phase=(phase+dt/1.2)%1
  let bridgeX=0,slip=0,heat=0
  if(snap&&amp&&snap.string===m.string){
    const {PH,M,KV,buf}=snap, stride=M+KV+4, p=phase*PH, i=Math.floor(p), f=p-i
    const a=i*stride,b=(i+1)%PH*stride
    const at=j=>amp*((1-f)*buf[a+j]+f*buf[b+j])
    if(shape.length!==M)shape=new Float32Array(M)
    if(q.length!==KV)q=new Float32Array(KV)
    for(let j=0;j<M;j++)shape[j]=1000*at(j)
    for(let j=0;j<KV;j++)q[j]=at(M+j)
    bridgeX=1000*at(M+KV)
    slip=clamp(Math.abs(at(M+KV+2)))
    heat=clamp(at(M+KV+3))
  }else{shape.fill(0);q.fill(0)}
  $('hair').style.top=(Math.log(.2/m.beta)/Math.log(4)*100)+'%'
  $('hair').style.setProperty('--pos',pos*100+'%')
  if(view){
    view.setFrame({string:m.string,stopRatio:m.stop,shape,shapeGain:7,q,bodyGain:120,bridgeX,bridgeGain:120,
      bow:{on,pos,beta:m.beta,force:clamp(m.force),slip},heat})
    view.render(reduce.matches?10:dt)
    window.viewReady=true
  }
  if($('charts').offsetWidth)drawGraphs(snap,meter,coaches[material],phase)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
discover()
async function init(){
  viewing=true
  try {await build()} catch(error){
    console.error(error)
    hint('読み込めませんでした。もう一度さわってください')
  } finally {viewing=false}
}
async function build(){
  const geometry=await json('geometry.json')
  await wood()
  view=await createViolinView($('stage'),{geometry,quality:matchMedia('(pointer:coarse)').matches?'low':'auto'})
  view.setMaterial(material)
  view.setModes(bodies.get(material).modes)
  view.setView(camera)
  $('camera').textContent=cameras[camera]
  fit()
  new ResizeObserver(fit).observe($('scene'))
}
init()
