import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import R from '../src/figure/rapier/rapier.mjs';
import {Player} from '../src/figure/player.js';
import {Animator} from '../src/figure/animator.js';
import {ChopAnimation} from '../src/figure/chop.js';
import {findBalance,advanceBalance} from '../src/figure/timber-balance.js';
import {balancePosture,balanceArm} from '../src/figure/balance-pose.js';
import {FallenTree} from '../src/world/fallen-tree.js';
import {createForest} from '../src/world/forest.js';
import {HINGE} from '../src/timber-harvest.js';
import {character} from './helpers/character.mjs';

await R.init();
const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const forest=createForest({}),tree=forest.trees.find(t=>t.type===0&&t.r>.27&&t.r<.36);
const wood=forest.fallenWood(tree),tip=12.7,mark={at:tip,hits:3,azimuth:0};
function river({reverse=false,farBank=true,saved=null}={}){
  const world=new R.World(v(0,-9.81,0)),cutPaint=new THREE.MeshBasicMaterial();
  const game={RAPIER:R,physics:world,scene:new THREE.Scene(),forest,cutPaint};
  const record=saved||{until:12345,bearing:0,kerfs:[mark],harvest:{yield:16,limbed:wood.limbs.map(l=>l.id),taken:[[tip,wood.top]]}};
  const fallen=new FallenTree(game,tree,wood,record);
  if(saved)fallen.begin(1.51,false);
  else{
    const q=new THREE.Quaternion().setFromUnitVectors(v(0,1,0),v(.14,.035,1).normalize());
    const part=fallen.create(HINGE,tip,v(0,.30,0),q);part.body.sleep();
  }
  const bank=z=>world.createCollider(R.ColliderDesc.cuboid(10,.16,4).setTranslation(0,-.16,z));
  bank(-7.6);if(farBank)bank(7.6);
  else world.createCollider(R.ColliderDesc.cuboid(2,.18,.19).setTranslation(0,-.18,4.6));
  world.createCollider(R.ColliderDesc.cuboid(9,.10,8).setTranslation(0,-1.25,0));
  for(let i=0;i<370;i++)world.step();
  const part=fallen.parts[0],ends=[part.lo+.10,part.hi-.10].map(s=>fallen.worldPoint(part,wood.centre(s)));
  const dir=ends[1].clone().sub(ends[0]).setY(0).normalize();
  if(reverse)dir.negate();
  const start=ends[reverse?1:0].clone().addScaledVector(dir,-.42).addScaledVector(v(dir.z,0,-dir.x),.17).setY(0);
  const player=new Player({RAPIER:R,world,spawn:start,yaw:Math.atan2(dir.x,dir.z),animator:{phase:.2}});
  player.crossController=world.createCharacterController(.016);
  player.waterAt=(x,z)=>z>-3.59&&(!farBank||z<3.59)?-.39:-Infinity;
  world.step();
  const want={dir,speed:1.45,mag:1};
  return {world,fallen,record,part,player,want,dir,close(){fallen.dispose();world.free();cutPaint.dispose();}};
}
function mount(f){
  const a=findBalance(f.player,f.want);
  assert.ok(a,'reachable bark at the bank');a.lead='l';return a;
}

test('a felled and crosscut curved bole carries the capsule bank to bank in both directions after reload',()=>{
  let saved;
  for(const [hz,reverse] of [[30,false],[60,true],[120,false]]){
    const f=river({reverse,saved});
    try{
      const a=mount(f);let end,riverFrames=0,maxStride=0;
      for(let i=0;i<hz*15&&!end;i++){
        end=advanceBalance(f.player,a,1/hz,f.want,true,true,false);
        if(end)break;
        maxStride=Math.max(maxStride,Math.hypot(f.player.feet.x-f.player.prevFeet.x,f.player.feet.z-f.player.prevFeet.z));
        if(a.stage==='walk'&&Math.abs(f.player.feet.z)<3.4){
          riverFrames++;assert.ok(f.player.feet.y>f.player.waterAt(0,0)+.35);
          assert.ok(Math.abs(f.player.feet.y-a.support.solid)<.11);
        }
      }
      assert.equal(end,'leave');assert.ok(riverFrames>hz*3);
      assert.ok((reverse?-1:1)*f.player.feet.z>4.2);assert.ok(Math.abs(f.player.feet.y)<.16);
      assert.ok(maxStride<3.9/hz,`unexpected position change ${maxStride} at ${hz} Hz`);
      assert.ok(f.player.events.filter(e=>e.kind==='timberStep').length>8);
      assert.deepEqual(f.record.harvest.taken,[[tip,wood.top]]);
      f.fallen.snapshot();saved=JSON.parse(JSON.stringify(f.record));
    }finally{f.close();}
  }
});

test('releasing movement holds the same spot above water, turning reverses and gentle diagonals stay on the bark',()=>{
  const f=river();
  try{
    const a=mount(f),dt=1/60,step=want=>advanceBalance(f.player,a,dt,want,true,true,false);
    const diagonal={...f.want,dir:f.dir.clone().applyAxisAngle(v(0,1,0),.36)};
    for(let i=0;i<560&&f.player.feet.z<-.25;i++)assert.equal(step(diagonal),undefined);
    assert.ok(Math.abs(f.player.feet.z)<.40);
    const idle={...f.want,dir:v(),mag:0,speed:0};
    for(let i=0;i<80;i++)step(idle);
    const stood=f.player.feet.clone(),sounds=f.player.events.length;
    for(let i=0;i<90;i++)step(idle);
    assert.ok(f.player.feet.distanceTo(stood)<.006);assert.equal(f.player.events.length,sounds);
    const before=a.age;
    for(let i=0;i<20;i++)advanceBalance(f.player,a,dt,diagonal,false,false,false);
    assert.equal(a.age,before);assert.ok(f.player.feet.distanceTo(stood)<.006);
    const reverse={...f.want,dir:f.dir.clone().negate()};
    for(let i=0;i<120;i++)assert.equal(step(reverse),undefined);
    assert.ok(f.player.feet.z<stood.z-1.7);assert.ok(f.player.facing().dot(reverse.dir)>.97);
    const sideways={...f.want,dir:v(f.dir.z,0,-f.dir.x)};let exit;
    for(let i=0;i<20&&!exit;i++)exit=step(sideways);
    assert.equal(exit,'leave');
  }finally{f.close();}
});

test('an unsupported tip stops at the wood above the riverbed and still lets the player jump',()=>{
  const f=river({farBank:false});
  try{
    const a=mount(f);
    for(let i=0;i<920;i++)assert.equal(advanceBalance(f.player,a,1/60,f.want,true,true,false),undefined);
    const reached=f.player.feet.clone();assert.ok(reached.z>4.5&&reached.y>0);
    for(let i=0;i<65;i++)advanceBalance(f.player,a,1/60,f.want,true,true,false);
    assert.ok(f.player.feet.distanceTo(reached)<.012);assert.equal(a.stage,'walk');
    assert.equal(advanceBalance(f.player,a,1/60,f.want,true,true,true),'leave');
  }finally{f.close();}
});

test('a sideways approach, a rolling log, submerged bark and a removed support never start an invisible path',()=>{
  const f=river();
  try{
    assert.equal(findBalance(f.player,{...f.want,dir:v(f.dir.z,0,-f.dir.x)}),null);
    const block=f.player.feet.clone().addScaledVector(f.dir,.19);
    const wall=f.world.createCollider(R.ColliderDesc.cuboid(.70,1.1,.085).setTranslation(block.x,1.1,block.z));
    f.world.step();assert.equal(findBalance(f.player,f.want),null,'the approach cannot cross a wall');
    f.world.removeCollider(wall,true);f.world.step();
    const a=mount(f);f.part.body.setAngvel(v(1.6,0,0),true);
    assert.equal(findBalance(f.player,f.want),null);
    assert.equal(advanceBalance(f.player,a,1/60,f.want,true,true,false),'lost');
    f.part.body.setAngvel(v(),true);f.part.body.sleep();
    f.player.waterAt=()=>2.4;assert.equal(findBalance(f.player,f.want),null);f.player.waterAt=()=>-Infinity;
    f.fallen.divide(f.part,5.3);
    assert.equal(advanceBalance(f.player,a,1/60,f.want,true,true,false),'lost');
  }finally{f.close();}
});

test('he steps onto a low attached bough and clears it while the capsule still stops at a head-high obstruction',()=>{
  const f=river();
  try{
    const {world,part,player,want}=f,station=(part.hi+part.lo)*.5;
    const centre=part.owner.worldPoint(part,wood.centre(station)),radius=wood.radius(station);
    const limb=world.createCollider(R.ColliderDesc.capsule(.65,.072)
      .setRotation(new THREE.Quaternion().setFromAxisAngle(v(0,0,1),Math.PI/2))
      .setTranslation(centre.x,centre.y+radius+.115,centre.z));
    limb.fallenPart=part;part.limbs.set({id:462},[limb]);
    const wall=world.createCollider(R.ColliderDesc.cuboid(1.2,.82,.12).setTranslation(centre.x,.95,centre.z+1.85));
    world.step();const a=mount(f);let cleared=false,stepped=false;
    for(let i=0;i<470;i++){
      assert.equal(advanceBalance(player,a,1/60,want,true,true,false),undefined);
      if(Math.abs(player.feet.z-centre.z)<.16&&player.feet.y>centre.y+radius+.14)stepped=true;
      if(player.feet.z>centre.z+.55)cleared=true;
    }
    assert.ok(stepped&&cleared);assert.ok(player.feet.z<wall.translation().z-.26);
  }finally{f.close();}
});

test('the boot can roll over an off-centre fork that rises beside the walking line',()=>{
  const f=river();
  try{
    const {world,part,player,want}=f,at=(part.hi+part.lo)*.5,dir=f.dir;
    const base=part.owner.worldPoint(part,wood.centre(at)),left=v(dir.z,0,-dir.x);
    const bark=base.y+wood.radius(at);
    const start=base.clone().addScaledVector(dir,-1.4).addScaledVector(left,.10).setY(bark-.08);
    const tip=base.clone().addScaledVector(dir,1.3).addScaledVector(left,.17).setY(bark+.89);
    const length=tip.clone().sub(start),mid=start.clone().lerp(tip,.5);
    const limb=world.createCollider(R.ColliderDesc.capsule(length.length()/2,.044)
      .setRotation(new THREE.Quaternion().setFromUnitVectors(v(0,1,0),length.normalize())).setTranslation(mid.x,mid.y,mid.z));
    limb.fallenPart=part;part.limbs.set({id:463},[limb]);world.step();
    const a=mount(f);let high=0;
    for(let i=0;i<600&&player.feet.clone().sub(base).dot(dir)<2;i++){
      assert.equal(advanceBalance(player,a,1/60,want,true,true,false),undefined);
      high=Math.max(high,player.feet.y-bark);
    }
    assert.ok(high>.45,'the boot took the weight of the rising branch');
    assert.ok(player.feet.clone().sub(base).dot(dir)>=2,'the next stride cleared the fork');
  }finally{f.close();}
});

test('normal movement boards from the bank, stops on the wood and lets Space take off with the usual stamina cost',()=>{
  const f=river();
  try{
    const player=f.player,man=character(),anim=new Animator(man);
    player.man=man;player.anim=anim;
    const input={device:'keyboard',move:{x:0,y:1},walk:false,sprint:true,playing:true,allowTimber:true};
    const yaw=player.yaw;
    for(let i=0;i<160;i++)player.update(1/60,input,yaw);
    assert.equal(player.mode,'balance');assert.equal(player.balance.stage,'walk');
    assert.ok(player.actualSpeed<1.82);assert.ok(player.balanceWeight>.95);
    for(let i=0;i<90;i++)player.update(1/60,{...input,move:{x:0,y:0}},yaw);
    assert.ok(player.actualSpeed<.01);
    const stamina=player.endurance.value;
    player.update(1/60,{...input,jump:true},yaw);
    assert.equal(player.balance,null);assert.equal(player.mode,'jump');
    assert.ok(player.vel.y>0&&player.endurance.value<stamina);
  }finally{f.close();}
});

test('adjacent trail sections transfer by foot and a missing middle section leaves a gap',()=>{
  for(const missing of [false,true]){
    const world=new R.World(v(0,-9.81,0));
    try{
      const q=new THREE.Quaternion().setFromAxisAngle(v(1,0,0),Math.PI/2);
      for(const z of [-1.1,0,1.1]){
        if(missing&&z===0)continue;
        const c=world.createCollider(R.ColliderDesc.cylinder(.55,.26).setTranslation(0,.26,z).setRotation(q));
        c.fieldSection={g:new THREE.Group(),r:.26};
      }
      world.createCollider(R.ColliderDesc.cuboid(3,.1,1).setTranslation(0,-.10,-2.7));
      const player=new Player({world,RAPIER:R,spawn:v(0,0,-2),animator:{phase:.1}});
      player.waterAt=()=>-.3;player.crossController=world.createCharacterController(.016);world.step();
      const want={dir:v(0,0,1),mag:1,speed:1.45},a=findBalance(player,want);assert.ok(a);
      const supports=new Set();
      for(let i=0;i<300;i++){
        assert.equal(advanceBalance(player,a,1/60,want,true,true,false),undefined);supports.add(a.collider);
      }
      assert.equal(supports.size,missing?1:3);
      assert.ok(missing?player.feet.z<-.48:player.feet.z>1.46);
    }finally{world.free();}
  }
});

test('the free arm extends across the walking and resting poses while the other palm keeps each axe grip',()=>{
  const f=river();
  try{
    const a=mount(f),man=character(),anim=new Animator(man),axe=new THREE.Group(),chop=new ChopAnimation(man,anim,axe);
    Object.assign(f.player,{man,anim,balance:a,balanceWeight:1});
    let frames=0,still=0;
    for(let i=0;i<160;i++){
      const want=i<100?f.want:{...f.want,dir:v(),mag:0,speed:0};
      advanceBalance(f.player,a,1/60,want,true,true,false);
      man.object.position.copy(f.player.visualRoot(1/60));man.object.rotation.y=f.player.yaw;
      anim.update(1/60,{speed:f.player.actualSpeed,moveAngle:0,grounded:true});man.object.updateMatrixWorld(true);
      balancePosture(f.player,man,anim);chop.update(1/60,null,i%5,null,[],null,null,f.player);balanceArm(f.player,man,anim);
      if(a.stage!=='walk')continue;
      const palm=side=>man.bones['hand_'+side].localToWorld(v(0,.075,.015));
      const left=v(Math.cos(f.player.yaw),0,-Math.sin(f.player.yaw));
      assert.ok(palm('l').sub(man.bones.upperarm_l.getWorldPosition(v())).dot(left)>.40);
      assert.ok(palm('r').distanceTo(chop.metrics.grip)<.022);
      assert.ok(chop.metrics.leftWeight<.001);
      for(const side of ['l','r']){
        const foot=man.bones['foot_'+side].getWorldPosition(v());
        assert.ok(Math.abs(foot.clone().sub(a.support.centre).dot(a.support.left))<a.support.radius+.045);
      }
      frames++;if(f.player.actualSpeed<.03)still++;
    }
    assert.ok(frames>65&&still>20);
  }finally{f.close();}
});
