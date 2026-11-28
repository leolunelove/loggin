import * as THREE from 'three';
import {CREEK_NAME,creekComplete,contributeCrossing,buildCreekCart,crossingPage} from '../creek.js';
import {hireHauler,noteFreight} from '../woodland.js';
import {depositWood} from '../economy.js';
import {riverCenter,riverSurfaceAt} from './river.js';
import {FallenTree} from './fallen-tree.js';
import {buildTrack} from './trail.js';
import {palmOn} from '../figure/hand-contact.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z),UP=V(0,1,0);
const {lerp,clamp,smoothstep}=THREE.MathUtils;
const range=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

// Read the endpoints of the original solid trunk, including a player's own cuts.
export function spanningTrunk(part,game){
  if(part.inFlight||part.length<10||!part.body.isDynamic())return null;
  const {owner}=part,{wood}=owner;
  let a=owner.worldPoint(part,wood.centre(part.lo)),b=owner.worldPoint(part,wood.centre(part.hi));
  if(a.x>b.x)[a,b]=[b,a];
  if(a.x>riverCenter(a.z)-5.15||b.x<riverCenter(b.z)+5.15)return null;
  if(range(a,b)>26||Math.abs(a.z-b.z)>12)return null;
  const d=b.clone().sub(a),side=V(d.z,0,-d.x).normalize();
  let top=-Infinity;
  for(let i=0;i<=14;i++){
    const at=lerp(part.lo,part.hi,i/14),p=owner.worldPoint(part,wood.centre(at)),r=wood.radius(at);
    const water=riverSurfaceAt(p.x,p.z,game.heightAt);
    if(Number.isFinite(water)&&p.y+r<water-.12)return null;
    top=Math.max(top,p.y+r);
  }
  const deck=Math.max(top+.10,a.y+.10,b.y+.10);
  if(deck-game.heightAt(a.x,a.z)>1.35||deck-game.heightAt(b.x,b.z)>1.35)return null;
  return {part,a,b,side,deck,length:range(a,b),yaw:Math.atan2(d.x,d.z)};
}

export function createCreekCrossing(game,craft){
  const {scene,shared,heightAt,home}=game,{group,box,pole,stone,join,mats}=craft;
  const root=group(scene),ropes=group(root),landing=group(root),decor=group(root);
  let plan,signature='',candidate=null,work=null,scan=0,lastStage=-1;
  const origin=home.group.position,c=game.state.woodland.creek;
  const template=game.forest.trees.filter(t=>t.tier===0&&t.type===1&&t.bole.top>15)
    .sort((a,b)=>range(a,origin)-range(b,origin))[0]||game.forest.trees.find(t=>t.bole.top>15);
  const stock=game.forest.fallenWood(template);
  if(template.down)game.forest.poseTree(template,0,0,1,true);
  // A windthrow gives every seed a welcoming first project. It uses the same
  // painted stock and solid bole as a tree felled by the player.
  let site;
  for(const offset of [-18,-24,-10,12,20]){
    const z=origin.z+offset,x=riverCenter(z),a=V(x-7,0,z),b=V(x+7,0,z+.65);
    const rise=Math.abs(heightAt(a.x,a.z)-heightAt(b.x,b.z));
    if(!site||rise<site.rise)site={a,b,rise};
  }
  const lo=.38,hi=14.4,from=stock.centre(lo),to=stock.centre(hi),axis=to.clone().sub(from);
  const a=site.a,b=site.b;
  a.y=heightAt(a.x,a.z)+stock.radius(lo)*.70;
  b.y=heightAt(b.x,b.z)+stock.radius(hi)*.70;
  const direction=b.clone().sub(a).normalize(),rotation=new THREE.Quaternion().setFromUnitVectors(axis.clone().normalize(),direction);
  const rest=stock.centre((lo+hi)/2),position=rest.clone().sub(from).applyQuaternion(rotation).add(a);
  const record={until:-1,mask:0,kerfs:[],harvest:{yield:1,limbed:stock.limbs.map(l=>l.id),taken:[]}};
  const tree={...template,id:'creek-windthrow',x:a.x,y:a.y,z:a.z,regrow:-1};
  const windthrow=new FallenTree(game,tree,stock,record);
  const fallback=windthrow.create(lo,hi,position,rotation);
  fallback.creekAnchor=true;fallback.body.lockTranslations(true,true);fallback.body.lockRotations(true,true);fallback.body.sleep();
  candidate=spanningTrunk(fallback,game);
  if(!candidate)throw new Error('The guided creek trunk must reach both banks');
  const route={length:1,points:[],sample:()=>({x:origin.x,z:origin.z,y:origin.y,yaw:0}),nearest:()=>({distance:Infinity,progress:0})};
  let routeGroup=null,approaches=[],colliders=[],stageGroups=[],marker=null,rack=null,rackStack=[],lampGlass=null,lampPoint=V(),lunchSeat=null;
  let buildingAge=10;
  function freeze(p){
    p.creekAnchor=true;p.guides&&(p.guides.visible=false);
    p.body.setLinvel(V(),true);p.body.setAngvel(V(),true);
    p.body.lockTranslations(true,true);p.body.lockRotations(true,true);p.body.sleep();
  }
  function sourcePart(){
    const s=game.state.woodland.creek.source;
    return s&&game.forest.trees[s.tree]?.fallen?.parts.find(p=>Math.abs(p.lo-s.lo)<.001&&Math.abs(p.hi-s.hi)<.001);
  }
  function point(t,side=0,y=plan.deck){
    return plan.a.clone().lerp(plan.b,t).setY(y).addScaledVector(plan.side,side);
  }
  function buildWorld(next){
    plan=next;signature=plan.part.tree.id+':'+plan.part.lo+':'+plan.part.hi;
    for(const m of stageGroups){m.removeFromParent();m.traverse(o=>o.geometry?.dispose());}
    stageGroups=[];ropes.clear();landing.clear();decor.clear();
    for(const col of colliders)game.physics.removeCollider(col,true);colliders=[];
    const {a,b,yaw,length}=plan;
    // Rope turns around the real bark, crossed over a bank post with a visible knot.
    for(const t of [.055,.945]){
      const centre=point(t,0,lerp(a.y,b.y,t));
      const r=plan.part.owner.wood.radius(t<.5?plan.part.lo:plan.part.hi)+.06;
      for(let n=0;n<4;n++){
        const ring=new THREE.Mesh(new THREE.TorusGeometry(r,.017,5,18),mats.chalk);
        ring.quaternion.setFromUnitVectors(V(0,0,1),b.clone().sub(a).normalize());
        ring.position.copy(centre).addScaledVector(b.clone().sub(a).normalize(),n*.044);ropes.add(ring);
      }
      const pin=point(t,1.4);pin.y=heightAt(pin.x,pin.z);
      pole(ropes,'dark',pin.toArray(),pin.clone().add(V(0,1.06,0)).toArray(),.09);
      pole(ropes,'chalk',centre.toArray(),pin.clone().add(V(0,.71,0)).toArray(),.025);
      stone(ropes,'chalk',centre.x,centre.y+.07,centre.z,.06,.055,.075);
    }join(ropes);
    const count=Math.ceil(length/.37);
    for(let stage=0;stage<2;stage++){
      const g=group(root),boxes=[];
      for(let i=0;i<count;i++){
        if((i<count/2?0:1)!==stage)continue;
        const t=(i+.5)/count,p=point(t),m=box(g,i%5?'cut':'bark',p.x,p.y-.063,p.z,2.16,.125,length/count-.016);
        m.rotation.y=yaw;
        boxes.push({p:p.clone().add(V(0,-.067,0)),half:V(1.09,.067,length/count/2+.005),rotation:new THREE.Quaternion().setFromAxisAngle(UP,yaw)});
      }
      for(const side of [-1,1]){
        const start=point(stage*.5,side*.80,plan.deck-.21),end=point((stage+1)*.5,side*.80,plan.deck-.21);
        pole(g,'bark',start.toArray(),end.toArray(),.09);
        // Low wheel curbs guide the cart and leave a clear view of the trunk.
        pole(g,'cut',point(stage*.5,side*1.05,plan.deck+.075).toArray(),point((stage+1)*.5,side*1.05,plan.deck+.075).toArray(),.045);
      }
      join(g);stageGroups.push(g);g.userData.boxes=boxes;
    }
    const west=point(0).addScaledVector(b.clone().sub(a).setY(0).normalize(),-2.6);
    const east=point(1).addScaledVector(b.clone().sub(a).setY(0).normalize(),2.6);
    const start=game.exploration.routes[0].sample(0),westPoints=[];
    const curve=new THREE.CatmullRomCurve3([V(start.x,0,start.z),V(origin.x+9,0,origin.z+5),V(a.x-4,0,a.z+3),V(west.x,0,west.z),V(a.x,0,a.z)]);
    for(const p of curve.getSpacedPoints(30))westPoints.push({x:p.x,z:p.z});
    const rackPoint=east.clone().addScaledVector(plan.side,1.4);
    rack=group(landing,rackPoint.x,heightAt(rackPoint.x,rackPoint.z),rackPoint.z);rack.rotation.y=yaw;
    for(const x of [-.94,.94])for(const z of [-.40,.40])pole(rack,'bark',[x,0,z],[x,.88,z],.067);
    for(const z of [-.31,.31])box(rack,'cut',0,.27,z,2.14,.10,.14);
    rackStack=[];
    for(let i=0;i<12;i++){
      const bundle=group(rack,0,.48+Math.floor(i/4)*.16,(i%4-1.5)*.17);
      pole(bundle,'bark',[-.82,0,0],[.82,0,0],.085);pole(bundle,'cut',[.82,0,0],[.835,0,0],.082);join(bundle);rackStack.push(bundle);
    }
    const end=east.clone().addScaledVector(b.clone().sub(a).setY(0).normalize(),1.6);
    const points=[...westPoints,point(.25),point(.5),point(.75),{x:b.x,z:b.z},{x:east.x,z:east.z},{x:end.x,z:end.z}];
    const surface=(x,z)=>{
      const dx=b.x-a.x,dz=b.z-a.z,l=length;
      const t=((x-a.x)*dx+(z-a.z)*dz)/(l*l);
      const near=range({x,z},point(clamp(t,0,1)));
      if(t>=0&&t<=1&&near<1.2)return plan.deck;
      if(t<0&&t>-2.6/l&&near<3)return lerp(plan.deck,heightAt(west.x,west.z),-t*l/2.6);
      if(t>1&&t<1+2.6/l&&near<3)return lerp(plan.deck,heightAt(east.x,east.z),(t-1)*l/2.6);
      return heightAt(x,z);
    };
    routeGroup?.removeFromParent();approaches.forEach(r=>r.group.removeFromParent());
    const track=buildTrack(points,surface,mats.bark,shared);routeGroup=track.group;
    Object.assign(route,track);routeGroup.visible=false;root.add(routeGroup);
    approaches=[buildTrack(westPoints.slice(0,-1),heightAt,mats.bark,shared),buildTrack([{x:east.x,z:east.z},{x:end.x,z:end.z}],heightAt,mats.bark,shared)];
    approaches.forEach(r=>root.add(r.group));
    // Short, solid ramps keep the wheels and walking feet on the same boards.
    const ramps=group(stageGroups[1]);
    for(const [bank,sign] of [[a,-1],[b,1]]){
      const edge=bank.clone().addScaledVector(b.clone().sub(a).setY(0).normalize(),sign*2.6),ground=heightAt(edge.x,edge.z);
      for(let i=0;i<9;i++){
        const t=(i+.5)/9,p=bank.clone().lerp(edge,t);p.y=lerp(plan.deck,ground,t);
        const pitch=-Math.atan2((ground-plan.deck)*sign,2.6);
        const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch,yaw,0,'YXZ'));
        const m=box(ramps,'cut',p.x,p.y-.055,p.z,2.14,.11,2.6/9+.01);m.quaternion.copy(q);
        stageGroups[1].userData.boxes.push({p:p.clone().add(V(0,-.055,0)),half:V(1.07,.055,2.6/18+.02),rotation:q});
      }
    }join(ramps);
    marker=group(decor,a.x-plan.side.x*1.7,heightAt(a.x-plan.side.x*1.7,a.z-plan.side.z*1.7),a.z-plan.side.z*1.7);
    pole(marker,'bark',[0,0,0],[0,1.5,0],.066);box(marker,'cut',0,1.30,0,.63,.25,.06);
    for(const x of [-.16,.16]){const diamond=box(marker,'blue',x,1.30,.037,.105,.105,.015);diamond.rotation.z=Math.PI/4;}
    const coil=group(decor,a.x+plan.side.x*1.6,heightAt(a.x+plan.side.x*1.6,a.z+plan.side.z*1.6)+.035,a.z+plan.side.z*1.6);
    for(let i=0;i<5;i++){const r=new THREE.Mesh(new THREE.TorusGeometry(.17+i*.03,.022,5,20),mats.chalk);r.rotation.x=Math.PI/2;coil.add(r);}
    const stool=point(1,1.7);stool.y=heightAt(stool.x,stool.z);
    pole(landing,'bark',stool.toArray(),stool.clone().add(V(0,.42,0)).toArray(),.22);
    lunchSeat={position:stool.clone().add(V(0,-.07,0)),yaw:Math.atan2((a.x+b.x)/2-stool.x,(a.z+b.z)/2-stool.z)};
    const table=stool.clone().addScaledVector(plan.side,.72);
    box(landing,'bark',table.x,table.y+.22,table.z,.54,.44,.42);
    lunchSeat.table=table.clone().add(V(0,.45,0));
    const lamp=point(1,-1.42);lamp.y=heightAt(lamp.x,lamp.z);
    pole(landing,'bark',lamp.toArray(),lamp.clone().add(V(0,2.05,0)).toArray(),.065);
    for(const y of [1.51,1.89])box(landing,'iron',lamp.x,lamp.y+y,lamp.z,.29,.045,.29);
    for(const x of [-.124,.124])for(const z of [-.124,.124])box(landing,'iron',lamp.x+x,lamp.y+1.70,lamp.z+z,.026,.35,.026);
    lampGlass=new THREE.MeshBasicMaterial({color:0xffd193});
    box(landing,lampGlass,lamp.x,lamp.y+1.70,lamp.z,.22,.29,.22);lampPoint.copy(lamp).add(V(0,1.7,0));
    for(const p of [a,b,rackPoint,end])game.exploration.clearAt(p,2.3);
    lastStage=-1;
  }
  function sync(){
    const s=game.state,c=s.woodland.creek;
    const p=sourcePart(),savedPlan=p&&spanningTrunk(p,game);
    if(c.source&&!savedPlan)c.source=null;
    const selected=savedPlan||candidate;
    if(!plan||c.stage===0&&selected&&signature!==selected.part.tree.id+':'+selected.part.lo+':'+selected.part.hi)buildWorld(selected);
    if(c.stage>0)freeze(plan.part);
    plan.part.creekDeck=c.stage>=2;
    if(lastStage!==c.stage){
      for(let i=0;i<stageGroups.length;i++){
        const show=c.stage>=i+2,g=stageGroups[i];g.visible=show;
        if(show&&!g.userData.solid){
          g.userData.solid=true;
          for(const b of g.userData.boxes){const shape=game.RAPIER.ColliderDesc.cuboid(...b.half.toArray()).setTranslation(...b.p.toArray()).setRotation(b.rotation).setFriction(.9);
            colliders.push(game.physics.createCollider(shape));}
        }
      }
      ropes.visible=c.stage>=1;landing.visible=c.stage===3;
      approaches.forEach(r=>{r.group.visible=c.stage===3;if(c.stage===3)r.build(40,game.exploration.clearAt);});
      lastStage=c.stage;
    }
    rackStack.forEach((g,i)=>g.visible=i<Math.min(12,Math.ceil(s.woodland.freight[3]/8)));
    fallback.mesh.visible=!c.source;fallback.shadow.visible=!c.source;
    fallback.body.setEnabled(!c.source);
  }
  function inspect(){
    game.state.woodland.creek.found=true;
    game.paused=true;game.held=false;game.input.lockable=false;game.input.release();game.syncCapture();
    document.getElementById('creek-project').innerHTML=crossingPage(game.state,plan,range(game.player.feet,rack.getWorldPosition(V()))<3.3);
    document.getElementById('creek-panel').showModal();
  }
  function action(id){
    const s=game.state,c=s.woodland.creek;
    if(range(game.player.feet,plan.a)>4.5&&range(game.player.feet,plan.b)>4.5&&range(game.player.feet,rack.getWorldPosition(V()))>3)return false;
    let changed=false;
    if(id==='build'){
      if(c.stage===0&&plan.part!==fallback)c.source={tree:plan.part.tree.id,lo:plan.part.lo,hi:plan.part.hi};
      changed=contributeCrossing(s);
      if(changed){buildingAge=0;work={age:0};
        if(c.stage===1){freeze(plan.part);for(const limb of [...plan.part.limbs.keys()])plan.part.owner.cutBranch(plan.part,limb);}
      }
    }else if(id==='cart')changed=buildCreekCart(s);
    else if(id==='hire')changed=hireHauler(s);
    else if(id==='unload'&&creekComplete(s)&&range(game.player.feet,rack.getWorldPosition(V()))<3.3){const n=depositWood(s);noteFreight(s,3,n);changed=n>0;}
    else if(id==='round'&&creekComplete(s)&&s.woodland.cart.hired&&!s.woodland.cart.running){
      changed=game.cart.sendToCrossing();
      if(!changed)game.toast('Pull the handcart onto a connected trail, then send it on a round.');
    }
    if(!changed)return false;
    if(id==='hire')game.cart.sendToCrossing();
    sync();game.cart.update(0);game.renderHud();game.save();game.shade.refresh();
    game.audio.unload(game.player.feet);game.closeToForest(document.getElementById('creek-panel'));
    game.toast(id==='build'?[null,'Rope secured · Ready for planks','Near deck laid · Your progress is saved','Crossing open · A new route to the timber landing'][c.stage]:
      id==='hire'?'The hauler is trying the new crossing':id==='unload'?'Timber stacked · Available at every home':id==='cart'?'Handcart ready at the eastern landing':'Hauler heading for the crossing');
    return true;
  }
  function nearby(p){
    if(!plan)return null;
    const atA=range(p,plan.a)<3.25,atB=range(p,plan.b)<3.25,atRack=range(p,rack.getWorldPosition(V()))<2.4;
    if(atA||atB||atRack)return {type:'creek',title:creekComplete(game.state)?'Crossing & timber landing':'Build '+CREEK_NAME.toLowerCase(),note:creekComplete(game.state)?game.state.carried?(atB||atRack?'Stack your bag or check the hauler':'The timber rack is on the far bank'):'Your work connects the two banks':'Rope first · Then two deliveries of 4 planks'};
    return null;
  }
  function update(dt){
    if(dt<=0)return;
    const c=game.state.woodland.creek;
    if(!c.found&&range(game.player.feet,plan.a)<11){
      c.found=true;game.toast('Birch crossing · A rope coil and a way over');game.renderHud();game.save();
    }
    if(c.stage===0&&(scan-=dt)<=0){
      scan=.65;let best=null;
      for(const tree of game.looseTimber)for(const p of tree.fallen.parts){
        const test=spanningTrunk(p,game);
        const near=v=>Math.min(range(game.player.feet,v.a),range(game.player.feet,v.b));
        if(test&&near(test)<6&&(!best||near(test)<near(best)))best=test;
      }
      candidate=best||spanningTrunk(fallback,game);
      sync();
    }
    if(work){work.age+=dt;if(work.age>1.35)work=null;}
    buildingAge+=dt;
    const g=stageGroups[c.stage-2];
    if(g?.visible)g.position.y=.19*(1-smoothstep(buildingAge,0,.65));
    const night=shared.uNight?.value||0;
    shared.uCampLights.value[11].set(lampPoint.x,lampPoint.y,lampPoint.z,c.stage===3?night*2.4:0);
    lampGlass.color.setRGB(1,.70+night*.12,.37+night*.20);
  }
  function pose(){
    if(!work)return;
    const {player,figure,animator}=game,b=figure.man.bones;
    const weight=Math.sin(Math.PI*clamp(work.age/1.35,0,1))*.85;
    const side=V(Math.cos(player.yaw),0,-Math.sin(player.yaw));
    animator.rotateWorld(b.spine_01,side,.32*weight);
    const target=player.feet.clone().addScaledVector(player.facing(),.43);target.y+=.73;
    for(const [s,sign] of [['l',1],['r',-1]])palmOn(figure.man,animator,s,target.clone().addScaledVector(side,.11*sign),player.yaw,.45,weight,-.6);
  }
  sync();
  return {group:root,route,inspect,action,nearby,update,sync,pose,
    surface(x,z){if(!creekComplete(game.state))return null;const n=route.nearest({x,z});return n.distance<1.18?route.sample(n.progress).y:null;},
    onTrail:p=>creekComplete(game.state)&&route.nearest(p).distance<1.12,
    get lunchSeat(){return lunchSeat;},get plan(){return plan;},get busy(){return !!work;},get rack(){return rack;},fallback,
    bearing:()=>({id:'creek',label:CREEK_NAME,position:plan.a,delivery:false})};
}
