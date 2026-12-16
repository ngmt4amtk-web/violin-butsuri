import {test} from 'node:test';import assert from 'node:assert/strict';import {measure} from './chain_measure.mjs';
test('胴・部屋・ゲイン・上限後の4弦の音量',()=>{const results=Array.from({length:4},(_,i)=>measure(i));console.log(results);assert.ok(results[2].db>=-22&&results[2].db<=-12);assert.ok(Math.max(...results.map(x=>x.db))-Math.min(...results.map(x=>x.db))<=4);assert.ok(results.every(x=>x.peak<=.75))});
