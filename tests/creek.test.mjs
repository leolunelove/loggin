import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {freshState,sanitize,depositWood} from '../src/economy.js';
import {readSave,writeSave} from '../src/save.js';
import {readCreek,creekComplete,contributeCrossing,buildCreekCart,crossingPage} from '../src/creek.js';
import {haulRouteReady,advanceHaul,hireHauler,noteFreight} from '../src/woodland.js';
import {riverCenter} from '../src/world/river.js';
import {spanningTrunk} from '../src/world/creek-crossing.js';
import * as THREE from 'three';

test('rope and two small plank deliveries persist without duplicate spending',()=>{
  let s=freshState();s.planks=7;
  assert.equal(contributeCrossing(s),false);s.woodland.creek.found=true;
  assert.ok(contributeCrossing(s));assert.equal(s.planks,7);
  assert.ok(contributeCrossing(s));assert.equal(s.planks,3);
  assert.equal(contributeCrossing(s),false);assert.equal(s.planks,3);
  s=sanitize(JSON.parse(JSON.stringify(s)));assert.equal(s.woodland.creek.stage,2);
  assert.equal(haulRouteReady(s,3),false);
  s.planks++;assert.ok(contributeCrossing(s));assert.equal(s.planks,0);assert.ok(creekComplete(s));
  assert.equal(contributeCrossing(s),false);assert.ok(haulRouteReady(s,3));
  assert.match(crossingPage(s,true),/8 planks/);
  assert.deepEqual(readCreek({stage:50,source:{tree:1,lo:.38,hi:Infinity}}),{found:false,stage:3,source:null});
});

test('a crossing can be the first cart route and freight credits shared wood exactly once',()=>{
  let s=freshState();s.woodland.creek={found:true,stage:3,source:{tree:2,lo:.38,hi:15}};
  Object.assign(s,{planks:8,wood:16,carried:12,carriedHardwood:2,destination:'creek'});
  assert.ok(buildCreekCart(s));assert.equal(s.planks,0);assert.equal(buildCreekCart(s),false);
  assert.ok(hireHauler(s));assert.equal(hireHauler(s),false);
  noteFreight(s,3,depositWood(s));assert.deepEqual([s.wood,s.hardwood,s.woodland.freight[3]],[12,2,12]);
  const memory=new Map(),storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
  writeSave(storage,s);s=readSave(storage).state;assert.equal(s.destination,'creek');assert.equal(s.woodland.cart.route,3);
  assert.deepEqual(s.woodland.creek.source,{tree:2,lo:.38,hi:15});
  const c=s.woodland.cart;Object.assign(c,{running:true,returning:false,progress:.99,wait:0});
  const lengths=[50,60,70,45];
  assert.equal(advanceHaul(s,0,lengths),false);assert.equal(c.progress,.99);
  assert.ok(advanceHaul(s,1,lengths));assert.equal(c.load,12);assert.equal(s.woodland.freight[3],0);
  advanceHaul(s,4,lengths);assert.ok(advanceHaul(s,40,lengths));assert.equal(c.load,0);
  assert.equal(c.route,3);assert.deepEqual([s.wood,s.hardwood],[12,2]);
});

test('a spanning player trunk is accepted from either end and unsafe lengths are ignored',()=>{
  const v=(x,y,z)=>new THREE.Vector3(x,y,z);
  const part={length:15,lo:.38,hi:15.38,body:{isDynamic:()=>true}};
  part.owner={wood:{centre:at=>v(riverCenter(66)+7.5-(at-.38),1.3,66),radius:()=>.25},worldPoint:(_p,v)=>v};
  const game={heightAt:()=>.65};
  const candidate=spanningTrunk(part,game);assert.ok(candidate);assert.ok(candidate.a.x<candidate.b.x);
  part.length=2;assert.equal(spanningTrunk(part,game),null);part.length=15;
  part.inFlight=true;assert.equal(spanningTrunk(part,game),null);part.inFlight=false;
  part.owner.wood.centre=at=>v(riverCenter(66)+7.5-(at-.38),-5,66);assert.equal(spanningTrunk(part,game),null);
});

test('the guided trunk and solid deck reach both banks in several generated worlds',()=>{
  for(const seed of [0,1,9876,740281]){
    const raw=execFileSync(process.execPath,['tests/helpers/creek-world.mjs',String(seed)],{encoding:'utf8',maxBuffer:1e6});
    const result=JSON.parse(raw.trim().split('\n').at(-1));
    assert.ok(result.length>20&&result.length<180);
    assert.equal(result.saved,'creek');
    for(const floor of result.ground)assert.ok(floor!==null&&Math.abs(floor-result.deck)<.012,JSON.stringify(result));
  }
});
