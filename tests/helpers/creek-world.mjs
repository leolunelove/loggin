import {WORLD} from '../../src/world/seed.js';
WORLD.seed=Number(process.argv[2]||0);
const {prepareLand,heightAt}=await import('../../src/world/land.js');await prepareLand();
const THREE=await import('three'),{createShared}=await import('../../src/oilpaint/common.js');
const {createForest}=await import('../../src/world/forest.js');
const {woodcraft}=await import('../../src/world/woodcraft.js');
const {freshState,sanitize}=await import('../../src/economy.js');
const {createCreekCrossing}=await import('../../src/world/creek-crossing.js');
const {buildTrack}=await import('../../src/world/trail.js');
const R=(await import('../../src/figure/rapier/rapier.mjs')).default;await R.init();
const world=new R.World({x:0,y:-9.8,z:0}),shared=createShared(),forest=createForest(shared),state=freshState();
const scene=new THREE.Scene(),home=new THREE.Group();home.position.set(forest.home.x,heightAt(forest.home.x,forest.home.z),forest.home.z);
const track=buildTrack([{x:home.position.x-7,z:home.position.z+4.2},{x:home.position.x-12,z:home.position.z-12}],heightAt,new THREE.MeshBasicMaterial(),shared);
const game={scene,shared,forest,state,heightAt,home:{group:home},cutPaint:new THREE.MeshBasicMaterial(),physics:world,RAPIER:R,looseTimber:new Set(),
 exploration:{routes:[track],clearAt(){}},player:{feet:home.position.clone()}};
const creek=createCreekCrossing(game,woodcraft(shared));state.woodland.creek.found=true;state.woodland.creek.stage=3;creek.sync();
world.step();
const plan=creek.plan,ground=[];
for(let i=0;i<=18;i++){
 const p=plan.a.clone().lerp(plan.b,i/18);
 const hit=world.castRay(new R.Ray({x:p.x,y:plan.deck+2,z:p.z},{x:0,y:-1,z:0}),4,true);
 ground.push(hit?plan.deck+2-hit.timeOfImpact:null);
}
console.log(JSON.stringify({seed:WORLD.seed,a:plan.a.toArray(),b:plan.b.toArray(),deck:plan.deck,length:creek.route.length,ground,saved:sanitize({...state,destination:'creek'}).destination}));
world.free();
