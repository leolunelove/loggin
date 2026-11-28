import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CoatPeg} from '../src/world/coat-peg.js';
import {Animator} from '../src/figure/animator.js';
import {createShared} from '../src/oilpaint/common.js';
import {defaultAppearance} from '../src/appearance.js';
import {character} from './helpers/character.mjs';

const dt=1/60;
function doorway(coat,soles,cut=0){
  const man=character(), changes=[],group=new THREE.Group();
  const player={feet:new THREE.Vector3(-.475,.14,1.12),yaw:Math.PI,
    water:{wetStrength:coat,soles:{l:soles,r:soles}},facing(){return new THREE.Vector3(Math.sin(this.yaw),0,Math.cos(this.yaw));},
    intent(inp){return {dir:new THREE.Vector3(0,0,inp.move.y)};}};
  const game={home:{group},player,figure:{man,setCoatOff:(...args)=>changes.push(args)},animator:new Animator(man),
    state:{appearance:{...defaultAppearance(),workwear:cut}},shared:createShared(),follow:{movementYaw:0}};
  const peg=new CoatPeg(game);
  function step(outward=0){
    const input={move:{x:0,y:outward},playing:true};
    peg.drive(dt,input,true);
    if(input.workStep){player.feet.x+=input.workStep.x*dt;player.feet.z+=input.workStep.z*dt;}
    if(input.facingYaw!=null)player.yaw=input.facingYaw;
    man.object.position.copy(player.feet);man.object.rotation.y=player.yaw;man.object.updateMatrixWorld(true);
    peg.pose();peg.update(dt);
  }
  return {peg,player,changes,step};
}

test('dry entry stays free and wet soles alone get just the mat',()=>{
  const dry=doorway(0,0);dry.step();assert.equal(dry.peg.busy,false);
  const boots=doorway(0,.9);boots.step();assert.equal(boots.peg.busy,true);
  for(let i=0;i<90;i++)boots.step();
  assert.equal(boots.peg.busy,false);assert.ok(boots.player.water.soles.l<.25);
  assert.ok(boots.player.water.soles.r<.25);assert.deepEqual(boots.changes,[]);
});

for(const cut of [0,1,2])test('workwear cut '+cut+' transfers, drips, dries and returns at the doorway',()=>{
  const {peg,player,changes,step}=doorway(.94,1,cut);
  for(let i=0;i<330;i++)step();
  assert.equal(peg.busy,false);assert.equal(peg.parked,true);
  assert.deepEqual(changes,[[true,0]]);assert.ok(peg.layer.group.visible);
  assert.ok(peg.marks.count>0);assert.ok(peg.marks.count<=12);
  const wet=peg.wet;peg.update(0);assert.equal(peg.wet,wet);
  if(cut===1){
    peg.overnight();assert.equal(peg.wet,0);assert.equal(peg.marks.count,0);assert.equal(peg.beads.count,0);
  }
  player.feet.set(-.475,.14,1.17);
  for(let i=0;i<160;i++)step(1);
  assert.equal(peg.parked,false);assert.equal(peg.busy,false);assert.equal(peg.layer.group.visible,false);
  assert.equal(changes.length,2);assert.equal(changes[1][0],false);assert.ok(changes[1][1]<=wet);
  if(cut===1){
    peg.drive(dt,{playing:true},false);player.feet.set(-.475,.14,1.17);step();assert.equal(peg.busy,false);
  }
});
