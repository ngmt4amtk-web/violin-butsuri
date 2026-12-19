import * as T from 'three'

// Each sample owns one ring. Adjacent samples are joined directly, including at the corner.
function wire(group,mat,r){
  const geo=new T.BufferGeometry(),mesh=new T.Mesh(geo,mat),sides=10
  group.add(mesh);mesh.frustumCulled=false
  let count=0,positions
  function resize(n){
    if(count===n)return
    if(count)geo.dispose()
    count=n
    const ids=[],normals=[]
    for(let i=0;i<n;i++)for(let j=0;j<sides;j++){
      const a=i*sides+j,b=i*sides+(j+1)%sides
      if(i)ids.push(a-sides,a,b,b,b-sides,a-sides)
      const angle=2*Math.PI*j/sides
      normals.push(Math.cos(angle),0,Math.sin(angle))
    }
    positions=new T.BufferAttribute(new Float32Array(n*sides*3),3)
    geo.setAttribute('position',positions);geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
    geo.setIndex(ids)
  }
  function point(i,x,y,z){
    const normal=geo.attributes.normal.array
    for(let j=3*i*sides,end=j+3*sides;j<end;j+=3){
      positions.array[j]=x+r*normal[j];positions.array[j+1]=y;positions.array[j+2]=z+r*normal[j+2]
    }
    positions.needsUpdate=true
  }
  return {resize,point}
}
export function strings(scene,bow,bridge,m,geometry){
  const radii=[.45,.42,.38,.19],wires=radii.map(r=>wire(scene,r>.2?m.wound:m.steel,r))
  const direction=new T.Vector3(),focus=new T.Vector3(),contact=new T.Vector3(),light=new T.PointLight(0xff6926,0,14,2)
  const warmth=new T.Mesh(new T.PlaneGeometry(13,13),new T.ShaderMaterial({
    uniforms:{heat:{value:0}},transparent:true,depthWrite:false,depthTest:true,
    blending:T.AdditiveBlending,
    vertexShader:`varying vec2 v;void main(){
      v=uv-.5;
      vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
      center.z+=3.7;center.xy+=position.xy;gl_Position=projectionMatrix*center;
    }`,
    fragmentShader:`varying vec2 v;uniform float heat;void main(){
      float d=dot(v,v);
      gl_FragColor=vec4(1.,.36,.055,heat*(.58*exp(-23.*d)+.9*exp(-185.*d)));
    }`
  }))
  warmth.renderOrder=10
  scene.add(light,warmth)
  const Y=geometry.bridgeY, crown=x=>51.5-x*x/84
  function frame({string=2,stopRatio=0,shape,shapeGain=1,bridgeX=0,bridgeGain=1,bow:b={},heat=0}){
    const dx=bridgeX*bridgeGain
    bridge.rotation.y=Math.asin(T.MathUtils.clamp(dx/34.5,-1,1))
    const rotC=Math.cos(bridge.rotation.y),rotS=Math.sin(bridge.rotation.y)
    for(let i=0;i<4;i++){
      const active=i===string,r=radii[i],u=i-1.5,x=u*11.5,nut=u*5.5
      const z=crown(x),zn=12-nut*nut/84
      // The vibrating length includes the height drop and lateral convergence.
      const run=Math.sqrt(geometry.scaleLength**2-(z-zn)**2-(x-nut)**2)
      const stop=active?stopRatio:0, length=run*(1-stop),t=(b.beta??.095)*(1-stop)
      const angle=Math.atan(-u*((1-t)*11.5**2+t*5.5**2)/(42*(11.5-6*t)))
      const c=Math.cos(angle),s=Math.sin(angle)
      const xb=x*rotC+(z-17)*rotS,zb=17+(z-17)*rotC-x*rotS
      const sampled=active&&shape?.length>1,n=sampled?shape.length:2
      const w=wires[i]
      w.resize(n+1+(stop>0?1:0))
      w.point(0,u*10,105,34-(u*10)**2/96)
      for(let j=0;j<n;j++){
        const f=(j/(n-1))*(1-stop),d=sampled?shape[n-1-j]*shapeGain:0
        w.point(j+1,xb+(nut-xb)*f+c*d,Y+run*f,zb+(zn-zb)*f+s*d)
      }
      if(stop>0)w.point(n+1,nut,Y+run,zn)
      if(active){
        const index=(1-(b.beta??.095))*(n-1),a=Math.floor(index)
        const offset=sampled?T.MathUtils.lerp(shape[a],shape[Math.min(n-1,a+1)],index-a)*shapeGain:0
        contact.set(xb+(nut-xb)*t+c*offset-s*r,Y+length*(b.beta??.095),zb+(zn-zb)*t+s*offset+c*r)
        focus.set(x+(nut-x)*t,contact.y,z+(zn-z)*t)
        const lift=b.on?-.04*(b.force||0):10
        bow.rotation.set(Math.atan(((zn-zb)*c-(nut-xb)*s)/run),-angle,0,'YXZ')
        bow.position.copy(contact).addScaledVector(direction.set(c,0,s),-650*(b.pos??.5))
        bow.position.x-=lift*s;bow.position.z+=lift*c
        warmth.position.copy(contact);warmth.material.uniforms.heat.value=heat;warmth.visible=heat>0&&b.on
        light.position.copy(contact);light.position.z+=.6;light.position.y-=3.6;light.intensity=b.on?heat*34:0
      }
    }
  }
  frame({})
  return {frame,focus,dispose(){warmth.material.dispose()}}
}
