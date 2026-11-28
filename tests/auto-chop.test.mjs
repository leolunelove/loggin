import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {AutoChop} from '../src/figure/auto-chop.js';
import {woodlandPath} from '../src/figure/woodland-path.js';
import {freshState} from '../src/economy.js';

test('automatic work yields to movement and O without cancelling a committed axe stroke',()=>{
  let notes=[],renders=0;
  const g={RAPIER:{Capsule:class{}},player:{feet:new THREE.Vector3()},home:{contains:()=>false},indoorPlace:-1,
    input:{mouse:{},keys:new Set()},state:freshState(),forest:{trees:[]},time:1,drawStroke:{},queuedStroke:{},
    swing:{committed:true},renderHud(){renders++;},toast:t=>notes.push(t)};
  const auto=new AutoChop(g);auto.toggle();assert.ok(auto.active);
  auto.update(.1,{playing:true,move:{x:1,y:0}});assert.equal(auto.active,false);assert.ok(g.swing.committed);
  assert.equal(g.drawStroke,null);assert.equal(g.queuedStroke,null);
  auto.toggle();auto.toggle();assert.equal(auto.active,false);assert.ok(renders>=2);
  g.state.carried=24;auto.toggle();auto.update(.1,{playing:true,move:{x:0,y:0}});
  assert.equal(auto.active,false);assert.match(notes.at(-1),/Bag full/);
  assert.equal(g.state.wood,0);assert.equal(g.state.woodcutting.xp,0);
});

test('automatic navigation finds a way around a solid wall and refuses a closed riverbank',()=>{
  const game={heightAt:()=>0},start=new THREE.Vector3(0,0,0),goal=new THREE.Vector3(5.6,0,0);
  const around=p=>!(p.x>1&&p.x<4&&Math.abs(p.z)<1.6);
  const route=woodlandPath(game,start,goal,around);
  assert.ok(route);assert.ok(route.some(p=>Math.abs(p.z)>=1.6));
  assert.ok(route.every(around));
  const closed=woodlandPath(game,start,goal,p=>p.x<1);assert.equal(closed,null);
});
