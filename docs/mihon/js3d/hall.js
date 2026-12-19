import * as T from 'three'

// Out-of-focus folds and a polished stage. The broad reflection follows the
// projected end button, so it can fade out of close views without a mirror pass.
export function hall(scene){
  const center=new T.Vector2(),foot=new T.Vector3(),frame=new T.Vector2()
  const material=new T.ShaderMaterial({
    depthWrite:false,depthTest:false,
    uniforms:{center:{value:center},frame:{value:frame},foot:{value:foot}},
    vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,1.,1.);}`,
    fragmentShader:`
      varying vec2 st;
      uniform vec2 center,frame;
      uniform vec3 foot;
      float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711,.005837))));}
      void main(){
        vec2 p=(st-center)*frame;
        float u=p.x+.012*sin(9.*p.x+1.8*p.y)+.014*p.y;
        float folds=.53+.23*sin(26.*u+.8)+.14*sin(45.*u)+.1*cos(70.*u+.7);
        float pool=exp(-3.7*dot(p+vec2(.09,-.04),p+vec2(.09,-.04)));
        vec3 wall=vec3(.027,.026,.044)+pool*vec3(.178,.113,.078)*(.62+.61*folds);
        vec2 r=(st-foot.xy)*frame;
        float level=r.y-.058;
        float depth=max(.025,-level+.02);
        float x=r.x/depth;
        float boards=sin(5.*x+.4)+.35*sin(11.*x);
        float fibres=sin(62.*x+.83*sin(155.*level)+.4*sin(24.*x));
        float glow=exp(-r.x*r.x*5.-r.y*r.y*54.);
        vec3 floorColor=vec3(.034,.028,.035)+glow*vec3(.116,.067,.036)
          *(.92+.047*boards+.035*fibres+.09*hash(gl_FragCoord.xy));
        float reflection=exp(-r.x*r.x*82.-abs(r.y)*23.)*(1.-smoothstep(-.012,.004,r.y));
        floorColor+=reflection*vec3(.235,.106,.035)*(.79+.32*hash(gl_FragCoord.xy));
        floorColor*=1.-.76*exp(-r.x*r.x*53.-r.y*r.y*2850.);
        vec3 color=mix(wall,floorColor,foot.z*(1.-smoothstep(-.035,.04,level)));
        gl_FragColor=vec4(color+(hash(gl_FragCoord.xy)-.5)/255.,1.);
      }`
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),material)
  mesh.frustumCulled=false;mesh.renderOrder=-100
  scene.add(mesh)
  const anchor=new T.Vector3()
  return {
    resize(w,h,areaH,insets){
      center.set((w+insets.left-insets.right)/(2*w),(h+insets.bottom-insets.top)/(2*h))
      frame.set(w/areaH,h/areaH)
    },
    update(cam,amount){
      anchor.set(0,-15,-15).project(cam)
      foot.set(.5+.5*anchor.x,.5+.5*anchor.y,amount)
    },
    dispose(){material.dispose()}
  }
}
