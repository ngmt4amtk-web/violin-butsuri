import * as T from 'three';

// Millimetres: y along the instrument and z towards the player.
export function fittings(group, m) {
  const add = (g, material, x=0, y=0, z=0) => {
    const mesh = new T.Mesh(g, material);
    mesh.position.set(x, y, z); group.add(mesh); return mesh;
  };
  const ellipsoid = (x,y,z,rx,ry,rz,mat) => {
    const o=add(new T.SphereGeometry(1,24,12),mat,x,y,z);
    o.scale.set(rx,ry,rz); return o;
  };
  const rod = (a,b,r,mat,r2=r) => {
    const v=new T.Vector3(...b).sub(new T.Vector3(...a));
    const o=add(new T.CylinderGeometry(r2,r,v.length(),16),mat);
    o.position.copy(new T.Vector3(...a).add(new T.Vector3(...b)).multiplyScalar(.5));
    o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize()); return o;
  };
  const tube = (pts,r,mat,seg=48) => add(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(...p))),seg,r,8,false),mat);
  // Parametric closed, arched slab; independent top and underside give real thickness.
  function slab(y0,y1,width,zTop,depth,mat,ny=36,nx=20) {
    const pos=[], idx=[];
    for(let side=0;side<2;side++) for(let j=0;j<=ny;j++) {
      const t=j/ny, y=y0+(y1-y0)*t, w=width(t);
      for(let i=0;i<=nx;i++) {
        const u=2*i/nx-1, x=u*w;
        pos.push(x,y,zTop(t,x)-(side ? depth(t,x):0));
      }
    }
    const row=nx+1, layer=(ny+1)*row;
    for(let s=0;s<2;s++) for(let j=0;j<ny;j++) for(let i=0;i<nx;i++) {
      const a=s*layer+j*row+i,b=a+1,c=a+row,d=c+1;
      if(!s) idx.push(a,b,d,a,d,c); else idx.push(a,d,b,a,c,d);
    }
    for(let j=0;j<ny;j++) for(const i of [0,nx]) {
      const a=j*row+i,b=a+row,c=a+layer,d=b+layer;
      if(i===0) idx.push(a,b,d,a,d,c); else idx.push(a,d,b,a,c,d);
    }
    for(const j of [0,ny]) for(let i=0;i<nx;i++) {
      const a=j*row+i,b=a+1,c=a+layer,d=b+layer;
      if(j===0) idx.push(a,c,d,a,d,b); else idx.push(a,b,d,a,d,c);
    }
    const g=new T.BufferGeometry(); g.setAttribute('position',new T.Float32BufferAttribute(pos,3)); g.setIndex(idx); g.computeVertexNormals(); return add(g,mat);
  }
  // Maple neck, heel and back button.
  slab(350,487,t=>17-4*t,(t,x)=>19.1-13.2*t-x*x/84+1.15*t*t,(t,x)=>19-3*t-10*(x/(17-4*t))**2,m.maple);
  ellipsoid(0,357,-12,22,25,17,m.maple);
  ellipsoid(0,350,-37,15,11,4,m.maple);
  // Board crown is below string centres, with longitudinal scoop and a rounded underside.
  slab(219,487,t=>21-9*t,(t,x)=>39.5-28.4*t-x*x/84-1.3*Math.sin(Math.PI*t),()=>5.2,m.ebony,48,24);
  slab(485,489,()=>12,(t,x)=>11.65-x*x/84,()=>4,m.ebony,2,16);
  // Four short slots make the nut's string spacing visible.
  for(let i=0;i<4;i++) {
    const x=(i-1.5)*5.5; rod([x,485.8,11.75-x*x/84],[x,489,11.75-x*x/84],.32,m.dark);
  }
  // Open pegbox: floor, sides and end block retain a dark recessed cavity.
  const box=(w,h,d,x,y,z,mat)=>add(new T.BoxGeometry(w,h,d),mat,x,y,z);
  const headStart=group.children.length;
  // The wooden back of the pegbox follows the bend of both cheeks.
  slab(486,554,t=>10.15-1.2*t**6,(t,x)=>-8.3+1.15*t-.009*(100-x*x),
    (t,x)=>3.8+1.25*Math.sin(Math.PI*t)-.012*x*x,m.maple,24,10);
  const cheek=new T.Shape();
  cheek.moveTo(486,-11);
  cheek.bezierCurveTo(503,-14,520,-12,540,-12);
  cheek.bezierCurveTo(547,-12,549,-18,552,-17);
  cheek.bezierCurveTo(557,-16,556,-10,553,-6);
  cheek.bezierCurveTo(550,-2,548,4,543,5);
  cheek.bezierCurveTo(522,11,503,9,489,11);
  cheek.lineTo(486,6);cheek.closePath();
  for(const side of [-1,1]){
    const wall=new T.ExtrudeGeometry(cheek,{depth:2.7,bevelSegments:3,bevelThickness:.63,bevelSize:.58,curveSegments:16});
    wall.rotateZ(Math.PI/2);wall.rotateY(Math.PI/2);
    add(wall,m.maple,side*10.7-1.35,0,0);
  }
  ellipsoid(0,550,-6,10.3,6.6,6.5,m.maple);
  slab(488,547,t=>9.12,(t,x)=>-7.85+1.1*t-.009*(100-x*x),
    ()=>.9,m.cavity,24,6);
  // Peg shafts pass through the pegbox, with collars and flattened oval heads.
  for(let i=0;i<4;i++) {
    const side=i%2===0?-1:1, y=497+i*13.6, z=0;
    rod([-13,y,z],[13,y,z],2.5,m.ebony,2.1);
    rod([side*12,y,z],[side*27,y,z],2.7,m.ebony,3.8);
    ellipsoid(side*31,y,z,5.9,9.5,4.2,m.ebony).rotation.x=(i-1.6)*.57;
    ellipsoid(side*36.7,y,z,.75,1.32,1.32,m.gold);
    rod([side*26,y,z],[side*26.7,y,z],4.1,m.gold);
    ellipsoid(-side*13,y,z,1.3,2.7,2.7,m.ebony);
  }
  for(let i=0;i<4;i++) {
    // From the nut upward the pegs are G, E, D, A. Keep the longer
    // strings above earlier shafts until they meet their own winding.
    const slot=[0,2,3,1][i], x=(i-1.5)*5.5, side=i<2?-1:1, y=497+slot*13.6
    const anchor=side*(slot<2?6.6:3.45)
    const radius=side<0?2.66:2.53
    const route=[[x,487,12-x*x/84],[x*.97,490,10.7-x*x/84]]
    if(slot>0)route.push([x*.92,y-10,4.2])
    route.push([anchor,y-1,radius+.13],[anchor,y,radius])
    tube(route,i===3?.19:.34,m.silver,22)
    const turns=[]
    for(let k=0;k<=66;k++){
      const t=k/66,a=t*6*Math.PI
      turns.push([anchor+side*2.04*t,y+radius*Math.sin(a),radius*Math.cos(a)])
    }
    turns.push([anchor+side*2.04,y+.65,1.8])
    tube(turns,i===3?.19:.34,m.silver,68)
  }
  // Carve a continuous 2.5-turn volute into each cheek, with a raised eye.
  // The groove follows an Archimedean spiral rather than concentric rings.
  {
    const pos=[],idx=[],segments=80,radial=40;
    const outline=a=>19.2-1.8*Math.sin(a)+.9*Math.sin(2*a);
    for(const side of [-1,1]) {
      const base=pos.length/3;
      for(let j=0;j<=radial;j++) for(let i=0;i<=segments;i++) {
        const a=2*Math.PI*i/segments, t=j/radial;
        const r=.08+t*(outline(a)-.08);
        let distance=100;
        for(let turn=0;turn<3;turn++) {
          const theta=a+turn*2*Math.PI;
          if(theta<=5*Math.PI) distance=Math.min(distance,Math.abs(r-(2.7+theta*1.01)));
        }
        const groove=3.25*Math.exp(-Math.pow(distance/1.02,2));
        const eye=3.2*Math.exp(-Math.pow(r/3.7,4));
        const x=10.4+eye+3.65*(1-t)-groove*(1-t**18);
        pos.push(side*x,570+1.06*r*Math.sin(a),-2+r*Math.cos(a));
      }
      const row=segments+1;
      for(let j=0;j<radial;j++) for(let i=0;i<segments;i++) {
        const a=base+j*row+i,b=a+1,c=a+row,d=c+1;
        if(side<0) idx.push(a,b,d,a,d,c); else idx.push(a,d,b,a,c,d);
      }
      ellipsoid(side*16.4,570,-2,1.65,2.8,2.8,m.maple);
    }
    // Fluted crown joins the two cheeks without a stack of separate discs.
    const base=pos.length/3, across=20;
    for(let j=0;j<=across;j++) for(let i=0;i<=segments;i++) {
      const u=2*j/across-1,a=2*Math.PI*i/segments;
      const r=outline(a)-2.05*Math.sin(Math.PI*u)**2;
      pos.push(u*10.4,570+1.06*r*Math.sin(a),-2+r*Math.cos(a));
    }
    for(let j=0;j<across;j++) for(let i=0;i<segments;i++) {
      const a=base+j*(segments+1)+i,b=a+1,c=a+segments+1,d=c+1;
      idx.push(a,b,d,a,d,c);
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
    geo.setIndex(idx);geo.computeVertexNormals();add(geo,m.maple)
    ellipsoid(0,551,-5,9.3,9.7,8.8,m.maple)
  }
  // Bend the whole head, including the bushings and windings, back from the nut.
  for(const part of group.children.slice(headStart)){
    part.updateMatrix()
    const geo=part.geometry
    geo.applyMatrix4(part.matrix)
    part.position.setScalar(0);part.scale.setScalar(1);part.rotation.set(0,0,0)
    const p=geo.attributes.position
    for(let i=0;i<p.count;i++){
      const t=Math.min(1,Math.max(0,(p.getY(i)-488)/72))
      p.setZ(i,p.getZ(i)-16*t*(2-t))
    }
    geo.computeVertexNormals()
  }
  // Ebony tailpiece, bowed crown and the four string attachment holes.
  slab(29,105,t=>8+14*Math.sin(t*Math.PI/2)**0.65,(t,x)=>17+13*t-x*x/96,()=>5,m.ebony,32,20);
  for(let i=0;i<4;i++) {
    const x=(i-1.5)*10, z=30-x*x/96;
    ellipsoid(x,99,z+.4,2.1,3,1,m.black);
    rod([x,100,z+1],[x,105,34-x*x/96],.55,m.silver);
  }
  // Raised ebony fret supports the strings just before their anchors.
  tube(Array.from({length:17},(_,i)=>{const x=(i-8)*2.1;return [x,104,32.85-x*x/96];}),1.15,m.ebony,32);
  // E-string fine tuner with screw and hook.
  box(5,15,1.5,15,100,31,m.silver);
  rod([15,92,32],[15,88,36],1,m.silver);
  ellipsoid(15,87.5,36,2.2,1.4,1.4,m.silver);
  tube([[15,104,32],[15,107,33],[15,108,35]],.9,m.silver,12);
  // Saddle, tailgut and end button.
  box(28,5,4,0,2,3,m.ebony);
  tube([[-5,31,16],[-6,12,10],[-5,-4,3],[0,-10,-12],[5,-4,3],[6,12,10],[5,31,16]],1.1,m.black,50);
  rod([0,-2,-15],[0,-12,-15],3.6,m.ebony,4.3);
  ellipsoid(0,-12,-15,5.5,2.8,5.5,m.ebony);
  // A single sculpted asymmetric cup: the shallow bowl rises at its rim.
  {
    const pos=[],idx=[],rings=16,segments=64,cx=-56,cy=38;
    for(let j=0;j<=rings;j++) for(let i=0;i<=segments;i++) {
      const r=Math.max(.0001,j/rings),a=2*Math.PI*i/segments;
      const x=cx+46*r*Math.cos(a), y=cy+31*r*Math.sin(a)*(1-.23*Math.cos(a))+5*r*Math.cos(a);
      const z=20+5.8*r*r+1.5*r*Math.sin(a)-1.2*r*Math.cos(a);
      pos.push(x,y,z);
    }
    for(let j=0;j<rings;j++) for(let i=0;i<segments;i++) {
      const a=j*(segments+1)+i,b=a+1,c=a+segments+1,d=c+1;
      idx.push(a,b,d,a,d,c);
    }
    const center=pos.length/3
    pos.push(cx,cy,20)
    for(let i=0;i<segments;i++)idx.push(center,i+1,i)
    const count=pos.length/3, row=segments+1
    for(let i=0;i<count;i++){
      const x=pos[3*i],y=pos[3*i+1],z=pos[3*i+2]
      pos.push(cx+(x-cx)*.98,cy+(y-cy)*.98,z-6.5)
    }
    const faces=idx.length
    for(let i=0;i<faces;i+=3)idx.push(count+idx[i+2],count+idx[i+1],count+idx[i])
    for(let i=rings*row;i<center-1;i++)idx.push(i,i+1,i+count,i+count,i+1,i+count+1)
    const lip=[]
    for(let i=rings*row;i<center;i++)lip.push(pos.slice(i*3,i*3+3))
    tube(lip,1.2,m.ebony,80)
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();
    add(g,m.ebony);
  }
  // Clamp crossbars bridge from the chinrest to the lower bout rim.
  for(const [x,y] of [[-68,12],[-32,1]]) {
    rod([x,y,16],[x,y,-37],1.32,m.silver);
    rod([x,y,-9],[x,y,-24],2.15,m.silver);
    rod([x,y,-37],[x,y+13,-36],2.2,m.silver);
    ellipsoid(x,y+11,-35,6,5,2.5,m.ebony);
    rod([x,y,18],[x,y+14,12],2.6,m.ebony);
    ellipsoid(x,y+13,10,6,6,8,m.ebony);
    rod([x-5,y,-39],[x+5,y,-39],1.5,m.silver);
    ellipsoid(x,y,-39,2.6,2.6,2.6,m.silver);
  }
}
