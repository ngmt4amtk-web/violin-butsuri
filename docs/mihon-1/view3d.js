import * as T from 'three'
import { OrbitControls } from './vendor/OrbitControls.js'
import { RoomEnvironment } from './vendor/RoomEnvironment.js'
import { hall } from './js3d/hall.js'
import { plates } from './js3d/plates.js'
import { finishes } from './js3d/finish.js'
import { fittings } from './js3d/fittings.js'
import { makeBow, makeBridge } from './js3d/bow.js'
import { strings } from './js3d/strings.js'

// Bake rigid parts into one indexed mesh per finish, retaining the original normals.
function batch(group){
  const sets=new Map()
  group.updateMatrixWorld(true)
  group.traverse(o=>{
    if(!o.isMesh)return
    const geo=o.geometry.clone().applyMatrix4(o.matrixWorld)
    if(!geo.attributes.normal)geo.computeVertexNormals()
    if(!sets.has(o.material))sets.set(o.material,{p:[],n:[],idx:[]})
    const {p,n,idx}=sets.get(o.material),offset=p.length/3
    for(const x of geo.attributes.position.array)p.push(x)
    for(const x of geo.attributes.normal.array)n.push(x)
    for(let i=0;i<(geo.index?.count??geo.attributes.position.count);i++)idx.push(offset+(geo.index?geo.index.array[i]:i))
    geo.dispose();o.geometry.dispose()
  })
  group.clear()
  for(const [mat,{p,n,idx}] of sets){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('normal',new T.Float32BufferAttribute(n,3))
    g.setIndex(idx);group.add(new T.Mesh(g,mat))
  }
}

export async function createViolinView(canvas,{geometry,quality='auto'}){
  const low=quality==='low'
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'})
  renderer.setPixelRatio(Math.min(devicePixelRatio,low?1.5:2))
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.96
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(29,1,1,5500)
  const controls=new OrbitControls(cam,canvas)
  controls.enablePan=false;controls.minDistance=35;controls.maxDistance=2600
  controls.minPolarAngle=.21;controls.maxPolarAngle=Math.PI-.21
  const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
  const env=pmrem.fromScene(room,.03)
  scene.environment=env.texture;scene.environmentIntensity=.34
  room.dispose();pmrem.dispose()
  const stage=hall(scene)
  const finish=finishes(),{m}=finish
  const shell=plates(scene,geometry,m)
  const hardware=new T.Group(),bow=new T.Group(),bridge=new T.Group()
  fittings(hardware,m);makeBow(bow,m);makeBridge(bridge,m,x=>shell.arch(x,geometry.bridgeY))
  for(const group of [hardware,bow,bridge]){batch(group);scene.add(group)}
  bridge.children.forEach(o=>o.position.z-=17)
  bridge.position.set(0,geometry.bridgeY,17)
  const playing=strings(scene,bow,bridge,m,geometry)
  const key=new T.DirectionalLight(0xffe2c4,2.15)
  key.position.set(-320,520,520);key.target.position.set(0,230,0)
  const rim=new T.DirectionalLight(0xffc280,3.5);rim.position.set(320,330,-390)
  const fill=new T.DirectionalLight(0xc7dfff,0.8);fill.position.set(350,30,210)
  const bounce=new T.DirectionalLight(0xffdbb5,.91)
  bounce.position.set(-100,-380,85)
  scene.add(bounce,key,key.target,rim,fill,new T.HemisphereLight(0xffeee0,0xad8171,.38))
  if(!low){
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
    key.castShadow=true;key.shadow.mapSize.set(1536,1536)
    Object.assign(key.shadow.camera,{left:-255,right:255,top:345,bottom:-330,near:100,far:1250})
    key.shadow.normalBias=.37;key.shadow.bias=-.00014;key.shadow.radius=3
    // Only the fittings, bow and bridge cast onto the sound box. No duplicate
    // displacement pass for the plates, or opaque shadow from the heat sprite.
    for(const group of [hardware,bow,bridge])for(const mesh of group.children)mesh.castShadow=true
    scene.traverse(o=>{if(o.isMesh)o.receiveShadow=[m.top,m.rib,m.back,m.bridge,m.maple].includes(o.material)})
  }
  let name='whole',width,height,ratio,transition=true,first=true
  const insets={top:0,bottom:0,left:0,right:0}
  const target=new T.Vector3(),eye=new T.Vector3()
  function pose(){
    const h=height-insets.top-insets.bottom,w=width-insets.left-insets.right
    const mobile=width<height
    let span
    if(name==='whole'){
      // Projected bounds of the scroll and end button at this angle give 4% margins.
      target.set(0,mobile?269.13:275,0);eye.set(.39,-.24,1)
      span=mobile?Math.max(634,234/ratio):Math.max(692,810/ratio)
    }else if(name==='bridge'){
      target.set(0,geometry.bridgeY,34);eye.set(.027,-1,.46);span=Math.max(61,68/ratio)
    }else if(name==='body'){
      target.set(0,171,0);eye.set(-.245,.28,1);span=Math.max(419,231/ratio)
    }else{
      target.copy(playing.focus);eye.set(.16,-1,.28);span=Math.max(33,40/ratio)
    }
    eye.setLength(span/(2*Math.tan(cam.fov*Math.PI/360))).add(target)
  }
  function resize(){
    width=canvas.clientWidth||1;height=canvas.clientHeight||1
    renderer.setSize(width,height,false)
    const w=Math.max(1,width-insets.left-insets.right),h=Math.max(1,height-insets.top-insets.bottom)
    stage.resize(width,height,h,insets)
    ratio=w/h
    cam.setViewOffset(w,h,-insets.left,-insets.top,width,height)
    cam.updateProjectionMatrix();transition=true
  }
  resize()
  controls.addEventListener('start',()=>transition=false)
  const stats={fps:0,drawCalls:0,triangles:0}
  let last,frames=0,oldContact=playing.focus.clone(),hallAmount=1
  // Observe actual frame intervals, not the simulation step or a capped dt.
  // Two one-way decisions avoid quality oscillation after startup.
  let stageIndex=quality==='auto'?0:2,started,observed=0
  function measure(now){
    if(last===undefined){last=started=now;return}
    frames++
    if(now-last>=1000){
      stats.fps=Math.round(frames*1000/(now-last))
      last=now;frames=0
    }
    if(stageIndex===2)return
    observed++
    const elapsed=now-started
    if(elapsed<(stageIndex===0?2000:1000))return
    if(observed*1000/elapsed>=50){stageIndex=2;return}
    if(stageIndex===0){
      key.castShadow=false
      renderer.shadowMap.enabled=false
      key.shadow.dispose()
      scene.traverse(o=>{if(o.material)o.material.needsUpdate=true})
    }else{
      const ratio=renderer.getPixelRatio()
      if(ratio>1)renderer.setPixelRatio(Math.max(1,ratio*.75))
    }
    stageIndex++;started=now;observed=0
  }
  function render(dt=1/60){
    const a=first?1:1-Math.exp(-Math.max(0,dt)*8)
    finish.update(a)
    finish.body.value+=((name==='body'?1:0)-finish.body.value)*a
    if(transition){
      pose()
      cam.position.lerp(eye,a);controls.target.lerp(target,a)
      if(cam.position.distanceToSquared(eye)<.0001){cam.position.copy(eye);controls.target.copy(target);transition=false}
    }else if(name==='contact'){
      oldContact.sub(playing.focus)
      controls.target.sub(oldContact);cam.position.sub(oldContact)
    }
    oldContact.copy(playing.focus)
    controls.update()
    cam.updateMatrixWorld()
    hallAmount+=((name==='whole'?1:0)-hallAmount)*a
    stage.update(cam,hallAmount)
    renderer.render(scene,cam);first=false
    stats.drawCalls=renderer.info.render.calls;stats.triangles=renderer.info.render.triangles
    measure(performance.now())
  }
  return {stats,resize,render,setMaterial:finish.set,setModes:shell.modes,
    setFrame(f){playing.frame(f);shell.frame(f.q,f.bodyGain??1)},
    setView(v){name=v;transition=true},
    setInsets(i){Object.assign(insets,i);resize()},
    dispose(){
      controls.dispose();scene.traverse(o=>o.geometry?.dispose())
      playing.dispose();stage.dispose();finish.dispose();env.dispose();key.shadow.dispose()
      renderer.dispose()
    }}
}
