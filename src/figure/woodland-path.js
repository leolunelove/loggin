import * as THREE from 'three';
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const spacing=.8;

// The character still moves through the normal capsule controller. This small
// local search supplies waypoints around solid trunks, houses and the river.
export function woodlandPath(game,start,goal,clear){
  const open=[{x:0,z:0,cost:0,rank:distance(start,goal),parent:null}],seen=new Map();
  seen.set('0,0',0);
  for(let count=0;open.length&&count<1800;count++){
    open.sort((a,b)=>a.rank-b.rank);
    const node=open.shift(),p=V(start.x+node.x*spacing,0,start.z+node.z*spacing);
    if(distance(p,goal)<spacing){
      const path=[goal.clone()];let n=node;
      while(n?.parent){path.unshift(V(start.x+n.x*spacing,0,start.z+n.z*spacing));n=n.parent;}
      return path;
    }
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
      const x=node.x+dx,z=node.z+dz,key=x+','+z,cost=node.cost+Math.hypot(dx,dz)*spacing;
      if(Math.hypot(x,z)*spacing>36||cost>70||(seen.get(key)??Infinity)<=cost)continue;
      const point=V(start.x+x*spacing,0,start.z+z*spacing);
      if(!clear(point))continue;
      const a=game.creek?.surface(p.x,p.z)??game.heightAt(p.x,p.z);
      const b=game.creek?.surface(point.x,point.z)??game.heightAt(point.x,point.z);
      if(Math.abs(a-b)>.42)continue;
      seen.set(key,cost);open.push({x,z,cost,rank:cost+distance(point,goal),parent:node});
    }
  }
  return null;
}

