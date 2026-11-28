import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import R from '../src/figure/rapier/rapier.mjs';
import {Player} from '../src/figure/player.js';
import {Animator} from '../src/figure/animator.js';
import {ChopAnimation} from '../src/figure/chop.js';
import {wadePosture,wadeArm} from '../src/figure/wade-pose.js';
import {WaterWake} from '../src/world/water-wake.js';
import {character} from './helpers/character.mjs';

await R.init();
const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const ground=x=>-.72+Math.min(1.05,Math.max(0,Math.abs(x)-1.85)*.28);
function channel({x=0,y=2.1,air=true,wall=false}={}){
  const world=new R.World(v(0,-9.81,0)),points=[],faces=[],xs=[-10,-5.6,-1.85,1.85,5.6,10];
  for(const [i,x] of xs.entries()){
    points.push(x,ground(x),-9,x,ground(x),9);
    if(i){const k=i*2;faces.push(k-2,k-1,k,k,k-1,k+1);}
  }
  world.createCollider(R.ColliderDesc.trimesh(new Float32Array(points),new Uint32Array(faces)));
  if(wall)world.createCollider(R.ColliderDesc.cuboid(.17,1.6,7).setTranslation(1.65,.60,0));
  const man=character(),anim=new Animator(man),axe=new THREE.Group(),chop=new ChopAnimation(man,anim,axe);
  const p=new Player({RAPIER:R,world,man,animator:anim,spawn:v(x,y)});
  p.waterAt=(x,z)=>Math.abs(x)<=5.25&&Math.abs(z)<8?0:-Infinity;
  p.bankHeightAt=ground;p.riverTangent=()=>v(0,0,1);
  if(air){p.mode='air';p.grounded=false;p.vel.y=-2;anim.enter(anim.oneShot('air','Jump_Loop',{loop:true}));}
  world.step();
  const input={device:'keyboard',playing:true,move:{x:0,y:0},strafe:true};
  function step(hz,change={},tier=0,pose=false){
    const dt=1/hz,inp={...input,...change};
    p.update(dt,inp,0);anim.update(dt,{speed:p.actualSpeed,moveAngle:p.moveAngle,grounded:p.grounded});
    if(pose){
      man.object.position.copy(p.visualRoot(dt));man.object.rotation.y=p.yaw;man.object.updateMatrixWorld(true);
      wadePosture(p,man,anim);chop.update(dt,null,tier,null,[],null,null,p);wadeArm(p,man,anim);
      p.water.bootfall(p,man,anim.phase);
    }
    return p.events.splice(0);
  }
  return {p,world,step,man,anim,chop,axe};
}

test('a fall breaks the surface once, finds the actual bed and wades hands-free to dry land at 30, 60 and 120 Hz',()=>{
  for(const hz of [30,60,120]){
    const f=channel({x:.47,wall:true}),{p}=f,entries=[];let contact=-1,plant=-1,gotTarget=false,peak=0;
    try{
      for(let i=0;i<hz*11;i++){
        const events=f.step(hz);
        for(const e of events.filter(e=>e.kind==='waterEntry')){entries.push(e);contact=i;}
        if(p.water.wet&&p.grounded&&plant<0)plant=i;
        if(p.water.shore){gotTarget=true;assert.ok(p.water.shore.x<0,'a solid wall blocks the closer east bank');}
        peak=Math.max(peak,p.water.catchStrength());
        if(gotTarget&&!p.water.wet&&!p.water.shore&&p.mode==='move')break;
      }
      assert.equal(entries.length,1);assert.ok(entries[0].falling&&entries[0].impact>.65);
      assert.equal(entries[0].point.y,0);assert.ok(plant>contact);
      assert.ok(gotTarget&&peak>.6);assert.ok(p.feet.x< -4.45&&Math.abs(p.feet.y-ground(p.feet.x))<.065,`bank at ${hz} Hz: ${p.feet.toArray()}, active ${!!p.water.shore}`);
      assert.equal(p.water.wet,false);assert.ok(p.water.wetStrength>.46);
    }finally{f.world.free();}
  }
});

test('when the banks are screened by wood he follows the channel to a clear opening',()=>{
  const f=channel();
  try{
    for(const side of [-1,1])
      f.world.createCollider(R.ColliderDesc.cuboid(.14,1.55,2.15).setTranslation(side*1.7,.6,0));
    f.world.step();
    let detour=false;
    for(let i=0;i<900;i++){
      f.step(60);
      const target=f.p.water.shore;
      if(target&&Math.abs(target.x)<.5&&Math.abs(target.z)>.9)detour=true;
      if(detour&&!f.p.water.wet&&!target)break;
    }
    assert.ok(detour);assert.ok(!f.p.water.wet&&Math.abs(f.p.feet.x)>4.4);
  }finally{f.world.free();}
});

test('a deliberate move takes over the return, releasing the controls plants the boots, and pause freezes the recovery',()=>{
  const f=channel(),{p}=f;
  try{
    for(let i=0;i<150&&!p.water.shore;i++)f.step(60);
    assert.ok(p.water.shore);
    const paused=p.feet.clone(),age=p.water.plantAge;
    for(let i=0;i<50;i++)f.step(60,{playing:false});
    assert.ok(p.feet.distanceTo(paused)<1e-5);assert.equal(p.water.plantAge,age);
    for(let i=0;i<24;i++)f.step(60,{move:{x:0,y:1}});
    assert.equal(p.water.shore,null);assert.ok(p.feet.z>.18);
    for(let i=0;i<30;i++)f.step(60);
    const still=p.feet.clone();
    for(let i=0;i<80;i++)assert.equal(f.step(60).filter(e=>e.kind==='waterStep').length,0);
    assert.ok(p.feet.distanceTo(still)<.018);
  }finally{f.world.free();}
});

test('walking down a bank makes a small entry, sprint input respects depth, and a dry bridge overhead has no splash',()=>{
  const f=channel({x:5.58,y:ground(5.58),air:false}),{p}=f,entries=[];
  try{
    for(let i=0;i<400&&p.water.depth<.62;i++)entries.push(...f.step(60,{move:{x:1,y:0},sprint:true,strafe:false,packLoad:1}).filter(e=>e.kind==='waterEntry'));
    assert.equal(entries.length,1);assert.equal(entries[0].falling,false);assert.ok(entries[0].impact<.43);
    assert.ok(p.water.depth>.60);assert.ok(p.actualSpeed<1.24);assert.equal(p.water.shore,null);
    const stamina=p.endurance.value;
    for(let i=0;i<35;i++)f.step(60,{move:{x:0,y:1},sprint:true,packLoad:1});
    assert.ok(p.endurance.value>=stamina);assert.ok(p.water.raise>.90);
  }finally{f.world.free();}
  const b=channel({y:.85,air:false});
  try{
    b.world.createCollider(R.ColliderDesc.cuboid(6,.15,1.3).setTranslation(0,.66,0));b.world.step();
    for(let i=0;i<75;i++)assert.equal(b.step(60,{move:{x:.35,y:0}}).filter(e=>e.kind==='waterEntry').length,0);
    assert.equal(b.p.water.wet,false);assert.equal(b.p.water.raise,0);
  }finally{b.world.free();}
});

test('restoring or spawning in the water silently acquires footing and never starts a bank return',()=>{
  const f=channel({y:ground(0),air:false});
  try{
    for(let i=0;i<90;i++)assert.equal(f.step(60).filter(e=>e.kind==='waterEntry').length,0);
    assert.ok(f.p.water.wet&&f.p.water.raise>.9);assert.equal(f.p.water.shore,null);
    assert.ok(Math.abs(f.p.feet.x)<.006);
  }finally{f.world.free();}
});

test('all five axes stay in the right palm above the water, with alternating sloshes at the animated feet',()=>{
  const f=channel({x:.18,y:ground(.18),air:false}),{p,man,chop,axe}=f;
  try{
    const steps=[];
    for(let i=0;i<230;i++){
      const tier=Math.floor(i/38)%5,events=f.step(60,{move:{x:0,y:.85}},tier,true);
      steps.push(...events.filter(e=>e.kind==='waterStep'));
      if(i<34)continue;
      const palm=man.bones.hand_r.localToWorld(v(0,.075,.015));
      assert.ok(palm.distanceTo(chop.metrics.grip)<.025);
      assert.ok(chop.metrics.blade.y>.30&&axe.localToWorld(v(0,-.34,0)).y>.14);
      assert.ok(chop.metrics.leftWeight<.01);
    }
    assert.ok(steps.length>=3);assert.ok(steps.every(s=>s.point.y===0));
    assert.ok(steps.some(e=>e.point.x>p.feet.x)&&steps.some(e=>e.point.x<p.feet.x));
  }finally{f.world.free();}
});

test('splashes reuse bounded geometry, rings spread and expire, and a step throws less spray than a fall',()=>{
  const wake=new WaterWake({},()=>0,()=>.4);
  wake.disturb(v(),.25,v(1,0,0));const bootCount=wake.drops.length;wake.update(.016);
  wake.disturb(v(),.9,v(2,0,.3),true);assert.ok(wake.drops.length-bootCount>bootCount*3);wake.update(.1);
  assert.equal(wake.sheets.count,1);assert.ok(wake.uniforms.uWaveCount.value>=2);
  for(let i=0;i<50;i++)wake.disturb(v(i*.04,0,0),1,v(),true);
  wake.update(.016);assert.ok(wake.spray.count<=96&&wake.sheets.count<=4&&wake.uniforms.uWaveCount.value<=12);
  for(let i=0;i<200;i++)wake.update(1/60);
  assert.equal(wake.group.visible,false);assert.equal(wake.uniforms.uWaveCount.value,0);
});
