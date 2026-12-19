"""バイオリンの形（mm）。FEM と 3D の絵の両方がこの1つの定義を使う。y=0 が下端、y=356 が上端（ネック側）、x>0 が E 線側。"""
import numpy as np, json
from scipy.interpolate import CubicSpline
from shapely.geometry import Polygon, Point, LineString
from shapely.ops import unary_union
L=356.0; Y_BRIDGE=161.0; RIB=30.0
H_TOP=15.5; H_BACK=14.5
def spl(P,n,d0=None,d1=None):
    P=np.array(P,float); t=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T)**.5)]
    bc=lambda d:(2,(0,0)) if d is None else (1,d)
    def cs(k):
        a=(2,0.) if d0 is None else (1,d0[k]); b=(2,0.) if d1 is None else (1,d1[k]); return CubicSpline(t,P[:,k],bc_type=(a,b))
    u=np.linspace(0,t[-1],n); return np.stack([cs(0)(u),cs(1)(u)],1)
def half_outline():
    s=[]
    s.append(spl([(0,0),(38,3.2),(72,17.5),(96,45),(104,78),(99.5,106),(91.5,124),(89.8,133),(92.6,141.2)],90,d0=(10,0)))
    s.append(spl([(89.6,144.2),(79,146.6),(66.5,156),(57.5,172),(54.9,190),(57,207),(64.5,219.5),(76.8,228.2)],60))
    s.append(spl([(78.4,231.4),(74.8,238.5),(75.6,249),(80.6,266),(84,287),(80.5,311),(67,333),(45,346.8),(22,353.6),(0,356)],90,d1=(-8,0)))
    return np.concatenate(s)
def outline():
    r=half_outline(); l=r[::-1].copy(); l[:,0]*=-1; return np.concatenate([r,l[1:-1]])
def body_poly(inset=0.0):
    p=Polygon(outline()).buffer(0); return p.buffer(-inset,join_style=2,mitre_limit=3) if inset else p
def f_hole(side=1):
    sp=spl([(27.2,196.5),(27.6,202.2),(32,206.2),(36.6,202.5),(38.2,191),(39.4,163),(41.2,139),(44.2,127.6),(49.6,123.6),(54.8,127.6),(54.0,134.2)],90)
    s=np.r_[0,np.cumsum(np.hypot(*np.diff(sp,axis=0).T))]; s/=s[-1]
    w=1.3+1.75*np.exp(-((s-.5)/.2)**4)+.4*np.exp(-((s-.5)/.35)**2)
    ds=[Point(*p).buffer(r) for p,r in zip(sp,w)]
    body=unary_union([unary_union([a,b]).convex_hull for a,b in zip(ds[:-1],ds[1:])])
    g=unary_union([body,Point(26.9,195.6).buffer(3.3),Point(54.2,134.6).buffer(4.5)]).buffer(.25).buffer(-.25).simplify(.05)
    xy=np.array(g.exterior.coords)[:-1]; xy[:,0]*=side; return xy
# --- アーチ（板の膨らみ）
_yy=np.linspace(0,L,713)
def _halfwidth():
    o=half_outline(); P=Polygon(np.r_[o,[(0,0)]]); w=[]
    for y in _yy:
        g=P.intersection(LineString([(-1,min(max(y,.05),L-.05)),(200,min(max(y,.05),L-.05))])); w.append(g.bounds[2] if not g.is_empty else 0)
    w=np.array(w); m=(_yy>118)&(_yy<250)
    # 角を無視した滑らかな幅（角の先は縁の高さのまま）
    k=np.r_[np.arange(0,236),np.arange(300,440,12),np.arange(500,713)]; ws=CubicSpline(_yy[k],w[k])(_yy); return np.minimum(ws,np.maximum(w,ws*0+1e-3)),w
_WS,_W=_halfwidth()
def arch(x,y,H):
    x=np.asarray(x,float);y=np.asarray(y,float); w=np.interp(y,_yy,_WS); u=np.clip(np.abs(x)/np.maximum(w-5,1),0,1)
    yc=178.0; v=np.clip(np.abs(y-yc)/(yc-5),0,1); lon=(1-v**2.6)**.95
    c=.5*(1+np.cos(np.pi*u**1.12)); return H*lon*c
def export(path):
    d=dict(units='mm',length=L,bridgeY=Y_BRIDGE,ribHeight=RIB,topArch=H_TOP,backArch=H_BACK,scaleLength=328,
      outline=np.round(outline(),3).tolist(),fholeRight=np.round(f_hole(1),3).tolist(),fholeLeft=np.round(f_hole(-1),3).tolist())
    gx=np.linspace(-108,108,73); gy=np.linspace(0,356,90); X,Y=np.meshgrid(gx,gy)
    d['archGrid']=dict(x0=-108,x1=108,nx=73,y0=0,y1=356,ny=90,top=np.round(arch(X,Y,H_TOP),2).ravel().tolist(),back=np.round(arch(X,Y,H_BACK),2).ravel().tolist())
    json.dump(d,open(path,'w'),separators=(',',':'))
if __name__=='__main__':
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt, os
    export(os.path.join(os.path.dirname(__file__),'geometry.json'))
    o=outline(); fig,a=plt.subplots(1,3,figsize=(17,10)); a[0].plot(*np.r_[o,o[:1]].T,'k'); [a[0].fill(*f_hole(s).T,'k') for s in(1,-1)]
    X,Y=np.meshgrid(np.linspace(-108,108,200),np.linspace(0,356,300)); a[0].contour(X,Y,arch(X,Y,H_TOP),12); a[0].set_aspect('equal')
    for y in (40,80,130,161,190,230,290): a[1].plot(np.linspace(-108,108,300),arch(np.linspace(-108,108,300),np.full(300,y),H_TOP)+y/4)
    a[1].set_aspect('equal'); a[2].plot(_yy,arch(0*_yy,_yy,H_TOP)); a[2].plot(_yy,_WS/5); a[2].plot(_yy,_W/5); plt.savefig('work3/geo.png',dpi=70)
