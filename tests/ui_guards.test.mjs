import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';

test('圧フェーダーの親が縦flexで高さを配分する',()=>{
  const css=fs.readFileSync(new URL('../docs/style.css',import.meta.url),'utf8');
  const rule=css.match(/\.fader-label\{([^}]+)\}/)[1];
  assert.match(rule,/display:flex/);assert.match(rule,/flex-direction:column/);
});

test('画面試験の判定は4寸法で縮み・狭い操作域・重なり・無音を拒否する（ブラウザなし）',()=>{
  // Extract only pure geometry/output guards. Never import or run ui_test.py.
  const result=spawnSync('python3',['-c',`
import ast
from pathlib import Path
tree=ast.parse(Path('tests/ui_test.py').read_text())
names={'check_performance_layout','check_output'}
functions=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in names]
assert len(functions)==2, 'geometry/output guards missing'
scope={}
exec(compile(ast.Module(body=functions,type_ignores=[]),'ui-guards','exec'),scope)
check=scope['check_performance_layout']
def rejected(fn):
    try: fn()
    except AssertionError: return
    raise AssertionError('invalid geometry/output was accepted')
for width,height,ih in [(320,700,290),(390,844,434),(844,390,185),(1280,800,390)]:
    def box(x,y,w,h): return dict(x=x,y=y,width=w,height=h)
    boxes={'#instrument':box(0,0,200,ih),'#bowarea':box(140,20,44,100),
           '#fingerboard':box(30,20,80,100),'#pressure-fader':box(210,18,56,ih-54)}
    boxes.update({'#down':box(0,ih+90,70,64),'#up':box(75,ih+90,70,64),'#speed-fader':box(150,ih+90,70,64),'#bow-position':box(0,ih+160,220,20)})
    for i in range(3): boxes[f'.readings > div:nth-child({i+1})']=box(i*90,ih+10,80,70)
    check(boxes,width,height)
    if (width,height) in [(320,700),(390,844)]:
        bad={k:dict(v) for k,v in boxes.items()};bad['#instrument']['height']={(320,700):259,(390,844):359}[(width,height)]
        rejected(lambda:check(bad,width,height))
    for key,field,value in [('#pressure-fader','height',100),('#pressure-fader','width',43),
                            ('#bowarea','width',43),('#fingerboard','height',43)]:
        bad={k:dict(v) for k,v in boxes.items()};bad[key][field]=value
        rejected(lambda:check(bad))
    for key in ['#pressure-fader']+[f'.readings > div:nth-child({i+1})' for i in range(3)]:
        bad={k:dict(v) for k,v in boxes.items()};bad[key]['x']=10;bad[key]['y']=10
        rejected(lambda:check(bad))
    bad={k:dict(v) for k,v in boxes.items()};bad['#bowarea']['x']=190
    rejected(lambda:check(bad))
scope['check_output'](.001)
for level in [0,-.1,float('nan')]: rejected(lambda:scope['check_output'](level))
`],{cwd:new URL('..',import.meta.url),encoding:'utf8'});
  assert.equal(result.status,0,result.stdout+result.stderr);
});
