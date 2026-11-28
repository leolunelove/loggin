import * as THREE from 'three';
import {characterPalettes} from '../appearance.js';
import {paint} from '../figure/figure.js';
import {palmOn} from '../figure/hand-contact.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const ease=THREE.MathUtils.smoothstep;
const mat=V(-.475,.14,1.12),stand=V(-.84,.12,.92),peg=V(-1.26,1.54,1.22);
const timber=[[.72,.49,.29],[.37,.24,.15],[.17,.12,.095]];

// A loose garment falls from its neck loop. Narrower shoulders and longer
// folds than the worn silhouette let it settle against the boards.
function hangingLayer(shared,look){
  const cut=look.workwear||0,shirt=characterPalettes(look).SHIRT;
  const waxed=[[.79,.66,.45],[.50,.385,.24],[.25,.205,.16]];
  const leather=[[.63,.43,.24],[.34,.23,.16],[.18,.15,.13]];
  const dye=cut===2?leather:cut===1?shirt.map((c,i)=>c.map((v,k)=>.30*v+.70*waxed[i][k])):shirt;
  const fabric=paint(shared,dye,{material:cut===2?'leather':'cloth'});
  const trim=paint(shared,dye.map(c=>c.map(v=>v*.70)),{material:'cloth'});
  const group=new THREE.Group(),length=[.70,.56,.82][cut];
  function piece(geo,material,x,y,z){
    const m=new THREE.Mesh(geo,material);m.position.set(x,y,z);group.add(m);return m;
  }
  const xyz=[],indices=[],rings=7,slices=24;
  for(let j=0;j<rings;j++)for(let i=0;i<slices;i++){
    const t=j/(rings-1),a=i*2*Math.PI/slices;
    const width=(cut===2?.16:.20)*(.22+Math.min(1,t*5)*.78),fold=.023*Math.sin(7*a+.5*t)*Math.sin(Math.PI*t*.75);
    xyz.push(Math.cos(a)*(width+fold),-length*t+.022*Math.sin(3*a)*t*t,Math.sin(a)*(.055+fold)+.035*t);
    if(j<rings-1){const a0=j*slices+i,a1=j*slices+(i+1)%slices;indices.push(a0,a1,a1+slices,a0,a1+slices,a0+slices);}
  }
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));geo.setIndex(indices);geo.computeVertexNormals();piece(geo,fabric,0,0,0);
  if(cut===0)for(const side of [-1,1]){
    const sleeve=piece(new THREE.CylinderGeometry(.075,.049,.44,7),fabric,side*.17,-.30,.009);sleeve.rotation.z=side*.22;
    piece(new THREE.CylinderGeometry(.052,.052,.042,7),trim,side*.215,-.51,.009);
  }
  const loop=piece(new THREE.TorusGeometry(.037,.009,5,12),trim,0,.014,0);loop.scale.y=1.45;
  if(cut===0)for(let i=0;i<4;i++)piece(new THREE.SphereGeometry(.012,6,4),trim,.017,-.19-i*.111,-.057);
  if(cut===2)piece(new THREE.BoxGeometry(.15,.12,.013),trim,0,-.46,-.047);
  return {group,length,shade(wet){for(const [i,k] of ['uL','uM','uS','uOwn'].entries()){
    const c=dye[i]||dye[0];fabric.uniforms[k].value.setRGB(...c).multiplyScalar(1-.38*wet);
  }}};
}

export class CoatPeg {
  constructor(game){
    this.game=game;this.root=new THREE.Group();game.home.group.add(this.root);
    this.hook=peg.clone().add(game.home.group.position);
    const wood=paint(game.shared,timber,{material:'bark'});
    for(const [w,h,d,x,y,z] of [[.36,.085,.05,peg.x,peg.y-.06,1.385],[.038,.045,.18,peg.x,peg.y-.025,1.30],[.044,.078,.045,peg.x,peg.y,1.22]]){
      const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),wood);m.position.set(x,y,z);this.root.add(m);
    }
    const wetInk=new THREE.MeshBasicMaterial({color:0x322f27,transparent:true,opacity:.62,depthWrite:false});
    const bead=new THREE.MeshBasicMaterial({color:0xa6c4bf,transparent:true,opacity:.84});
    this.marks=new THREE.InstancedMesh(new THREE.CircleGeometry(1,12),wetInk,12);
    this.beads=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),bead,5);
    for(const m of [this.marks,this.beads]){m.count=0;m.frustumCulled=false;m.renderOrder=7;this.root.add(m);}
    this.dummy=new THREE.Object3D();this.spots=[];this.drops=[];this.due=0;this.wet=0;this.lastInside=false;this.parked=false;this.busy=false;
  }
  drive(dt,inp,inside){
    const g=this.game,p=g.player,water=p.water,origin=g.home.group.position;
    const x=p.feet.x-origin.x,z=p.feet.z-origin.z;
    if(!inp.playing)return this.busy;
    if(!inside){
      if(water?.wet||g.weather?.rain>.25)this.returnWet=null;
      if(this.parked)this.take();
      this.busy=false;this.lastInside=false;return false;
    }
    const soaked=Math.min(this.returnWet??1,Math.max(water?.wetStrength||0,g.rainWet||0));
    const entering=!this.lastInside&&Math.abs(x-mat.x)<.83&&z>.73;
    const outward=p.intent(inp,g.follow.movementYaw).dir.z>.24&&Math.hypot(inp.move.x,inp.move.y)>.10;
    const wetBoots=Math.max(water?.soles.l||0,water?.soles.r||0)>.38;
    const arrive=entering&&!this.parked&&(soaked>.28||wetBoots);
    const leave=this.parked&&outward&&z>1.04&&Math.abs(x-mat.x)<.68;
    if(!this.busy&&(arrive||leave)){
      this.onlyBoots=arrive&&soaked<=.28;
      this.busy=true;this.out=this.parked;this.age=0;this.align=0;
    }
    this.lastInside=true;
    if(!this.busy)return false;
    const dest=this.out||(!this.onlyBoots&&this.age>1.05)?stand:mat,dx=dest.x-x,dz=dest.z-z,d=Math.hypot(dx,dz);
    inp.move={x:0,y:0};inp.look={x:0,y:0};inp.jump=false;inp.sprint=false;inp.blockJump=true;inp.roomWalk=true;inp.strafe=false;
    inp.workStep=d>.035?{x:dx*Math.min(7,1.5/d),z:dz*Math.min(7,1.5/d)}:null;
    inp.facingYaw=this.age<1&&!this.out?Math.PI:Math.atan2(peg.x-x,peg.z-z);
    if(d>.12&&this.align<1.15){this.align+=dt;return true;}
    this.age+=dt;
    if(!this.out&&this.age>=1.04&&this.age-dt<1.04){water.soles.l*=.23;water.soles.r*=.23;this.align=0;}
    if(this.age>(this.onlyBoots?1.13:this.out?1.32:2.98)){this.busy=false;if(this.out)this.take();}
    return true;
  }
  take(){
    if(!this.parked)return;
    this.returnWet=this.wet;this.parked=false;this.game.figure.setCoatOff(false,this.wet);if(this.layer)this.layer.group.visible=false;
  }
  pose(){
    if(!this.busy)return;
    const {figure,animator,player,state,home}=this.game,b=figure.man.bones,t=this.age;
    const foot=side=>b['foot_'+side].getWorldPosition(V());
    if(!this.out&&t<1.14){
      const weight=ease(t,0,.11)*(1-ease(t,.98,1.12));
      for(const [i,side] of ['l','r'].entries()){
        const phase=THREE.MathUtils.clamp((t-.08-i*.46)/.43,0,1),s=Math.sin(Math.PI*phase);
        const target=home.group.position.clone().add(mat);target.x+=(i?1:-1)*.123;
        target.y+=.087+.029*s;target.z+=.135*Math.sin(2*Math.PI*phase)*s;
        animator.legIK(side,target.sub(foot(side)).multiplyScalar(weight));
      }
      animator.rotateWorld(b.spine_01,V(1,0,0),-.13*weight);
      return;
    }
    const a=this.out?2.89-t*1.22:t;
    const weight=ease(a,1.18,1.65)*(1-ease(a,2.56,2.96));
    const shoulder=b.upperarm_l.getWorldPosition(V()),collar=shoulder.clone().lerp(b.upperarm_r.getWorldPosition(V()),.30);
    collar.y+=.025;collar.addScaledVector(player.facing(),.11);
    const lift=ease(a,1.70,2.43),target=collar.clone().lerp(this.hook,lift);target.y+=.12*Math.sin(Math.PI*lift);
    const side=V(Math.cos(player.yaw),0,-Math.sin(player.yaw));
    animator.rotateWorld(b.spine_01,side,.15*weight);
    palmOn(figure.man,animator,'l',target,player.yaw,.67,weight,-.52);
    const right=collar.clone().addScaledVector(side,-.10);right.y-=.16;
    palmOn(figure.man,animator,'r',right,player.yaw,.36,weight*(1-.82*lift),-.44);
    if(a>=1.70&&!this.parked){
      this.parked=true;this.wet=Math.min(this.returnWet??1,Math.max(player.water.wetStrength,this.game.rainWet||0));
      figure.setCoatOff(true,0);
      const look=state.appearance,signature=look.shirt+'-'+look.workwear;
      if(signature!==this.signature){
        if(this.layer){this.root.remove(this.layer.group);const materials=new Set();this.layer.group.traverse(m=>{m.geometry?.dispose();if(m.material)materials.add(m.material);});for(const m of materials)m.dispose();}
        this.layer=hangingLayer(this.game.shared,look);this.root.add(this.layer.group);this.signature=signature;
      }
      this.layer.group.visible=true;
    }else if(a<1.70&&this.out&&this.parked)this.take();
    if(this.parked){
      const cloth=this.layer.group,hand=b.hand_l.localToWorld(V(0,.075,.015)).sub(home.group.position);
      cloth.position.copy(hand).lerp(peg,ease(lift,.80,1));cloth.rotation.z=.18*Math.sin(Math.PI*lift);
    }
  }
  overnight(){this.wet=0;this.spots.length=0;this.drops.length=0;this.beads.count=this.marks.count=0;if(this.layer)this.layer.shade(0);}
  update(dt){
    if(dt<=0)return;
    if(this.parked){
      this.wet=Math.max(0,this.wet-dt*.026);this.layer.shade(this.wet);
      if(!this.busy){this.layer.group.position.copy(peg);this.layer.group.rotation.z=0;}
      this.due-=dt;
      if(this.wet>.17&&this.due<=0&&(!this.busy||this.age>2.48)&&this.drops.length<5){
        this.due=(.65+Math.random()*.75)/Math.max(.26,this.wet);
        this.drops.push({x:peg.x+(Math.random()-.5)*.31,z:peg.z+(Math.random()-.5)*.075,y:peg.y-this.layer.length,v:0});
      }
    }
    const o=this.dummy;this.beads.count=0;
    for(let i=this.drops.length-1;i>=0;i--){
      const d=this.drops[i];d.v+=9.4*dt;d.y-=d.v*dt;
      if(d.y<=.119){
        this.drops.splice(i,1);if(this.spots.length>=12)this.spots.shift();
        this.spots.push({...d,age:0,r:.025+Math.random()*.027});continue;
      }
      o.position.set(d.x,d.y,d.z);o.rotation.set(0,0,0);o.scale.set(.012,.017+d.v*.004,.012);
      o.updateMatrix();this.beads.setMatrixAt(this.beads.count++,o.matrix);
    }
    this.marks.count=0;
    for(let i=this.spots.length-1;i>=0;i--){
      const s=this.spots[i];s.age+=dt;if(s.age>=33){this.spots.splice(i,1);continue;}
      const r=s.r*(.28+.72*ease(s.age,0,.22))*(1-ease(s.age,8,33));
      o.position.set(s.x,.119+i*.00008,s.z);o.rotation.set(-Math.PI/2,0,.31*i);o.scale.set(r,r*.72,1);o.updateMatrix();this.marks.setMatrixAt(this.marks.count++,o.matrix);
    }
    if(this.marks.count)this.marks.instanceMatrix.needsUpdate=true;if(this.beads.count)this.beads.instanceMatrix.needsUpdate=true;
  }
}
