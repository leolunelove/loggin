import * as THREE from 'three';
import {bagCapacity} from '../economy.js';
import {CARRY_LENGTH,layoutCuts} from '../timber-harvest.js';
import {woodlandPath} from './woodland-path.js';
import {CHOP_REACH} from '../mechanics.js';
import {PLAYER_GROUPS} from '../world/woodland-physics.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const identity=new THREE.Quaternion();


export class AutoChop{
  constructor(game){
    this.game=game;this.active=false;this.ignored=new Map();this.path=[];this.label='';
    this.shape=new game.RAPIER.Capsule(.48,.28);this.last=V();this.scanAge=0;this.stuck=0;
  }
  stop(message){
    if(!this.active)return;
    this.active=false;this.tree=null;this.path=[];this.game.drawStroke=null;this.game.queuedStroke=null;
    this.game.renderHud();if(message)this.game.toast(message);
  }
  toggle(){
    if(this.active){this.stop('Automatic woodcutting stopped');return;}
    const g=this.game;
    if(g.seat||g.cabin||g.cart?.towing||g.delivery||g.home.contains(g.player.feet,g.state)||g.indoorPlace>=0){
      g.toast('Head outside with your axe to start automatic woodcutting.');return;
    }
    this.active=true;this.tree=null;this.path=[];this.stuck=0;this.progressAge=0;this.progressKey='';
    this.ignored.clear();g.lockedTree=null;this.last.copy(g.player.feet);
    g.toast('Automatic woodcutting · O or movement to stop');
  }
  clear(point){
    const g=this.game,deck=g.creek?.surface(point.x,point.z),floor=deck??g.heightAt(point.x,point.z);
    const water=g.player.waterAt?.(point.x,point.z);
    if(Number.isFinite(water)&&water>floor+.06)return false;
    const collider=g.physics.intersectionWithShape({x:point.x,y:floor+.91,z:point.z},identity,this.shape,
      g.RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,PLAYER_GROUPS,g.player.collider,g.heldAxe?.body);
    return !collider;
  }
  choose(){
    const g=this.game,feet=g.player.feet;
    const usable=t=>t.tier===0&&!t.routeCleared&&!t.down&&g.workAllowed(t)&&(this.ignored.get(t.id)||0)<g.time;
    let best=null,rank=28;
    for(const tree of g.forest.trees){
      if(!usable(tree))continue;
      const d=distance(tree,feet)-tree.r;
      if(d<rank){best=tree;rank=d;}
    }
    if(!best)for(const tree of g.looseTimber){
      if((this.ignored.get(tree.id)||0)>=g.time||!g.workAllowed(tree))continue;
      if(tree.sections.some(p=>!p.creekAnchor)&&distance(tree,feet)<rank){best=tree;rank=distance(tree,feet);}
    }
    this.tree=best;this.path=[];this.scanAge=5;this.progressAge=0;this.progressKey='';this.lastGood=g.time;
    return best;
  }
  job(){
    const tree=this.tree,g=this.game,feet=g.player.feet;
    if(!tree.down)return {kind:'standing',point:V(tree.x,tree.y+1.12,tree.z),tree};
    if(!tree.fallen)return null;
    if(tree.sections.some(p=>!p.creekAnchor&&(!p.body.isDynamic()||V().copy(p.body.linvel()).lengthSq()>.36)))return {kind:'waiting'};
    const parts=tree.sections.filter(p=>!p.creekAnchor&&!p.inFlight&&p.body.isDynamic());
    let best=null,rank=Infinity;
    const consider=job=>{const spot=this.stand(job);if(!spot)return;const d=distance(spot,feet)+(job.kind==='section'?1.5:0);if(d<rank){best={...job,spot};rank=d;}};
    for(const part of parts){
      const owner=part.owner,wood=owner.wood,amount=owner.available(part);
      if(amount!==null){
        consider({kind:'pickup',point:V().copy(part.body.translation()),part,amount});continue;
      }
      if(part.limbs.size){
        for(const limb of part.limbs.keys()){
          const p=limb.path[0].clone().lerp(limb.path[Math.min(1,limb.path.length-1)],.28);
          const point=owner.worldPoint(part,p);point.y+=limb.radius*.82;
          consider({kind:'branch',point,part,limb,tree,normal:V(0,1,0)});
        }
      }
      if(part.length>CARRY_LENGTH+.001){
        const at=layoutCuts(part.lo,part.hi)[0],point=owner.worldPoint(part,wood.centre(at));
        point.y+=wood.radius(at)*.95;
        consider({kind:'section',point,part,tree,normal:V(0,1,0)});
      }
    }
    return best;
  }
  stand(job){
    const feet=this.game.player.feet,p=job.point;
    if(job.kind==='pickup')return V(p.x,0,p.z);
    const radius=job.kind==='standing'?this.tree.r+.84:.91;
    let best=null,rank=Infinity;
    const nearAngle=Math.atan2(feet.x-p.x,feet.z-p.z);
    for(let i=0;i<12;i++){
      const angle=nearAngle+i*Math.PI/6,spot=V(p.x+Math.sin(angle)*radius,0,p.z+Math.cos(angle)*radius);
      if(!this.clear(spot))continue;
      const floor=this.game.creek?.surface(spot.x,spot.z)??this.game.heightAt(spot.x,spot.z);
      if(job.kind!=='standing'&&(p.y-floor>1.5||p.y-floor<-.45))continue;
      const d=distance(feet,spot);if(d<rank){best=spot;rank=d;}
    }
    return best;
  }
  update(dt,inp){
    const g=this.game;
    if(inp.autoPressed&&inp.playing)this.toggle();
    if(!this.active||!inp.playing)return;
    if(!inp.autoPressed&&(Math.hypot(inp.move.x,inp.move.y)>.1||inp.jump||inp.aimHeld||inp.aimPressed||inp.interactPressed||inp.swingPressed||inp.fieldPressed||g.input.mouse.left||g.input.keys.has('KeyX'))){
      this.stop();return;
    }
    if(g.seat||g.cabin||g.cart?.towing||g.delivery){this.stop();return;}
    if(g.state.carried>=bagCapacity(g.state)){this.stop('Bag full · Bring your logs home');return;}
    if(!this.tree&&!this.choose()){this.stop('No usable trees nearby · Walk to a new patch of woods');return;}
    if(this.tree.routeCleared||!g.workAllowed(this.tree)){this.tree=null;return;}
    if(g.swing){
      this.label='Automatic · Chopping · O to stop';
      if(g.time-this.lastGood>25){this.ignored.set(this.tree.id,g.time+45);this.tree=null;}
      return;
    }
    const job=this.job();
    if(job?.kind==='waiting'){this.label='Automatic · Letting the tree settle';return;}
    if(!job){
      if(g.falling.some(f=>f.t===this.tree)){this.label='Automatic · Letting the tree settle';return;}
      this.tree=null;return;
    }
    const record=this.tree.fallen?.record;
    const key=this.tree.hp+'|'+record?.harvest?.limbed.length+'|'+record?.kerfs?.map(k=>k.at+':'+k.hits).join(',')+'|'+g.state.carried;
    if(key!==this.progressKey){this.progressKey=key;this.progressAge=0;this.lastGood=g.time;}else this.progressAge+=dt;
    if(this.progressAge>16){this.ignored.set(this.tree.id,g.time+45);this.tree=null;return;}
    if(job.kind==='pickup'){
      const room=bagCapacity(g.state)-g.state.carried;
      if(job.amount>room){this.stop('Empty your bag to make room for the next log');return;}
      if(distance(job.point,g.player.feet)<1.85){this.label='Automatic · Gathering logs';return;}
    }
    const spot=job.spot||this.stand(job);
    if(!spot){this.ignored.set(this.tree.id,g.time+45);this.tree=null;return;}
    const feet=g.player.feet,d=distance(spot,feet);
    if(d>.20){
      this.label='Automatic · Walking to '+(job.kind==='standing'?'a tree':'the fallen timber');
      this.scanAge+=dt;
      if(!this.path.length||this.scanAge>1.8||distance(this.goal||spot,spot)>.55){
        this.path=woodlandPath(g,feet,spot,p=>this.clear(p))||[];this.goal=spot;this.scanAge=0;
        if(!this.path.length){this.ignored.set(this.tree.id,g.time+45);this.tree=null;return;}
      }
      while(this.path.length>1&&distance(feet,this.path[0])<.24)this.path.shift();
      const next=this.path[0],dx=next.x-feet.x,dz=next.z-feet.z,len=Math.hypot(dx,dz);
      const speed=Math.min(2.1,len*6);
      inp.workStep={x:dx/(len||1)*speed,z:dz/(len||1)*speed};
      inp.move={x:0,y:0};inp.walk=true;inp.strafe=false;inp.sprint=false;inp.jump=false;inp.blockJump=true;
      inp.facingYaw=Math.atan2(dx,dz);
      this.stuck=distance(feet,this.last)<.002?this.stuck+dt:0;this.last.copy(feet);
      if(this.stuck>3){this.ignored.set(this.tree.id,g.time+45);this.tree=null;this.stuck=0;}
      return;
    }
    this.path=[];inp.move={x:0,y:0};inp.sprint=false;inp.jump=false;
    inp.facingYaw=Math.atan2(job.point.x-feet.x,job.point.z-feet.z);
    const off=Math.atan2(Math.sin(inp.facingYaw-g.player.yaw),Math.cos(inp.facingYaw-g.player.yaw));
    if(Math.abs(off)>.30)return;
    if(job.kind==='standing'){
      inp.autoTree=this.tree;inp.autoChop=true;inp.chopPressed=true;
      this.label='Automatic · Felling · O to stop';
    }else if(job.kind!=='pickup'&&distance(job.point,feet)<=CHOP_REACH+.03){
      job.local=job.point.clone().sub(job.part.body.translation()).applyQuaternion(new THREE.Quaternion().copy(job.part.body.rotation()).invert());
      Object.assign(job,{x:job.point.x,y:job.point.y,z:job.point.z,r:.12,type:this.tree.type});
      inp.autoWork=job;inp.swingPressed=true;inp.autoChop=true;
      this.label='Automatic · '+(job.kind==='branch'?'Trimming branches':'Cutting logs')+' · O to stop';
    }
  }
}
