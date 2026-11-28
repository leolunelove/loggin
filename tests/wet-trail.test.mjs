import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {RiverFooting} from '../src/figure/river-footing.js';
import {WetTrail} from '../src/world/wet-trail.js';
import {seatedPose} from '../src/figure/sit.js';
import {Animator} from '../src/figure/animator.js';
import {createShared} from '../src/oilpaint/common.js';
import {character} from './helpers/character.mjs';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const node=(x,y,z)=>{const o=new THREE.Object3D();o.position.set(x,y,z);return o;};

function soak(depth,hz=60){
  const w=new RiverFooting(),feet=V(0,-depth,0);
  const p={feet,waterAt:()=>0,bankHeightAt:()=>-depth,grounded:true,vel:V(),events:[],load:0};
  w.before.copy(feet);
  for(let i=0;i<hz*2;i++)w.observe(1/hz,p,true,0,0);
  p.waterAt=()=>-Infinity;w.observe(1/hz,p,true,0,0);
  return w;
}

test('soaking depth carries into the cloth, transfers per boot and dries at the lit fire',()=>{
  for(const hz of [30,60,120]){
    const air=soak(.69,hz),fire=soak(.69,hz),shallow=soak(.06,hz);
    assert.ok(air.dampHem>shallow.dampHem+.55&&air.wetStrength>shallow.wetStrength+.4);
    const right=fire.soles.r;
    for(let i=0;i<16;i++)assert.ok(fire.printFrom('l')>.60);
    assert.equal(fire.soles.r,right);
    for(let i=0;i<hz*14;i++){air.dry(1/hz,0);fire.dry(1/hz,1);}
    assert.ok(air.wetStrength>.85&&fire.wetStrength>.17&&fire.wetStrength<.31);
    assert.ok(air.dripping>fire.dripping&&fire.dampHem<air.dampHem);
    const paused=[fire.wetStrength,fire.dampHem,fire.dripping,fire.soles.r];fire.dry(0,1);
    assert.deepEqual([fire.wetStrength,fire.dampHem,fire.dripping,fire.soles.r],paused);
    for(let i=0;i<hz*9;i++)fire.dry(1/hz,1);
    assert.deepEqual([fire.wetStrength,fire.dampHem,fire.dripping,fire.printFrom('r')],[0,0,0,0]);
    air.dryClothes();assert.deepEqual(air.soles,{l:0,r:0});assert.equal(air.wetStrength,0);
  }
});

function walkingRig(){
  const grass={uBootCount:{value:0},uBoots:{value:Array.from({length:8},()=>new THREE.Vector4())},uPressTime:{value:0}};
  const fx=new WetTrail(createShared(),grass,()=>.46),w=soak(.69),normal=V(.15,.98,0).normalize();
  const p={water:w,vel:V(0,0,1),feet:V(),actualSpeed:1,grounded:true,events:[],waterAt:()=>-Infinity,
    ground:()=>({y:0,normal}),facing:()=>V(0,0,1),R:{ShapeType:{HeightField:7}}};
  const bones={pelvis:node(0,1,0)};
  for(const [s,x] of [['l',.12],['r',-.12]]){
    bones['foot_'+s]=node(x,.10,0);bones['ball_'+s]=node(x,.045,.16);bones['calf_'+s]=node(x,.48,0);
  }
  const anim={phase:0,lock:{l:null,r:null}};
  fx.footprints(p,{bones},anim,true,false);p.events=[];
  for(const b of Object.values(bones))b.position.z+=.50;
  return {p,bones,fx,anim,grass};
}

test('animated heels stamp in their own direction on supported dry ground and stay planted at rest',()=>{
  const {p,bones,fx,anim,grass}=walkingRig(),swing=()=>fx.footprints(p,{bones},anim,true,false);
  anim.phase=.55;swing();const count=fx.prints.count,mark=p.events.at(-1),m=new THREE.Matrix4();fx.prints.getMatrixAt(count-1,m);
  assert.equal(mark.kind,'dampStep');assert.ok(mark.point.x<0);assert.equal(grass.uBootCount.value,count);
  assert.ok(new THREE.Vector3().setFromMatrixColumn(m,1).z>.98);
  assert.ok(new THREE.Vector3().setFromMatrixColumn(m,2).dot(p.ground().normal)>.999);
  assert.equal(fx.prints.geometry.getAttribute('aPrint').getZ(count-1),-1);
  p.actualSpeed=0;anim.phase=.1;swing();anim.phase=.6;swing();assert.equal(fx.prints.count,count);
  p.actualSpeed=1;p.grounded=false;anim.phase=.1;swing();assert.equal(fx.prints.count,count);
  p.grounded=true;p.waterAt=()=>.3;swing();assert.equal(fx.prints.count,count);
  p.waterAt=()=>-Infinity;p.ground=()=>({y:0,normal:V(0,1,0),collider:{parent:()=>({isDynamic:()=>true})}});
  anim.phase=.6;swing();assert.equal(fx.prints.count,count);
  p.ground=()=>null;anim.phase=.1;swing();assert.equal(fx.prints.count,count);
});

test('the wet trail has finite pools, freezes with the game and rain washes older treads away',()=>{
  const {fx,p,bones,anim,grass}=walkingRig(),n=V(0,1,0),f=V(0,0,1);
  for(let i=0;i<400;i++)fx.stamp(i%2?'l':'r',V(i,0,0),n,f,.75);
  assert.equal(fx.prints.count,fx.prints.instanceMatrix.count);assert.equal(grass.uBootCount.value,8);
  for(let i=0;i<180;i++)fx.update(1/60,p,{bones},anim,{walking:false});
  assert.ok(fx.spray.count>0&&fx.spray.count<=fx.spray.instanceMatrix.count);
  assert.equal(grass.uBootCount.value,0);assert.equal(fx.prints.count,160);
  const pos=fx.drops[0].point.clone(),clock=fx.clock.value;
  fx.update(0,p,{bones},anim);assert.equal(fx.clock.value,clock);assert.ok(pos.equals(fx.drops[0].point));
  p.water.dryClothes();for(let i=0;i<32;i++)fx.update(1,p,{bones},anim,{rain:1});
  assert.equal(fx.spray.count,0);assert.equal(fx.prints.count,0);assert.equal(fx.group.visible,false);
});

test('palms face the hearth and move together for a rub while the pelvis and boots remain on the bench',()=>{
  const seat={position:V(3,1,4),yaw:Math.PI},palm=(m,s)=>m.bones['hand_'+s].localToWorld(V(0,.075,.015));
  function sample(age){
    const man=character(),anim=new Animator(man);
    man.object.position.copy(seat.position);man.object.updateMatrixWorld(true);
    seatedPose(man,anim,{arm(){}},seat,1,{age,reach:1});
    const left=palm(man,'l'),right=palm(man,'r');
    for(const s of ['l','r']){
      const ankle=man.bones['foot_'+s].getWorldPosition(V());
      assert.ok(Math.abs(ankle.y-seat.position.y-.11)<.045);
      const hand=man.bones['hand_'+s];
      const normal=V(s==='l'?1:-1,0,0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
      if(age===1.3)assert.ok(normal.dot(V(0,0,-1))>.6);
    }
    assert.ok(Math.abs(man.bones.pelvis.getWorldPosition(V()).y-seat.position.y-.59)<.001);
    assert.ok(left.z<seat.position.z-.30&&right.z<seat.position.z-.30);
    return left.distanceTo(right);
  }
  assert.ok(sample(1.3)>.28);assert.ok(sample(4.1)<.095);assert.ok(sample(6.5)>.28);
});
