import {RANGE_GLSL,tileDabs,tileTrunks,silhouettes,nearTile} from './forest-distance.js';
import {WORLD} from './seed.js';
import {riverDistance,riverSurfaceAt} from './river.js';
// The wood: tall beeches with a scatter of birch, maple and old oak, thinned along the way and opened at the
// clearing. Trunks and limbs are real shapes that carry the underpainting; bark, twigs and every leaf mass are
// dabs. Trees close to the way are painted in full, those behind them with fewer, larger touches, and the furthest
// are little more than a pole and a few blots, which is all the mist lets through.
import * as THREE from 'three';
import {FallenWood} from './fallen-wood.js';
import {brushContacts} from './brush-contact.js';
import {trunkHull} from './woodland-physics.js';
import { COMMON } from '../oilpaint/common.js';
import { dabMaterial, dabGeometry, dabMesh } from '../oilpaint/dabs.js';
import { heightAt, wayDist, clearingAt, noise, rng, CLEARING, START } from './land.js';
import { homeSite } from './home-site.js';
import {prepareNotch,deepestCut,cutSample} from './bark-cut.js';
import {cutSurface} from './cut-surface.js';

const BEECH = 0, BIRCH = 1, OAK = 2, MAPLE = 3;

export const BARK = /* glsl */ `
const vec3 BARK_L[4] = vec3[4](vec3(0.88, 0.6, 0.33), vec3(1.0, 0.94, 0.74), vec3(0.84, 0.6, 0.34), vec3(0.86, 0.62, 0.4));
const vec3 BARK_M[4] = vec3[4](vec3(0.37, 0.3, 0.31), vec3(0.76, 0.71, 0.68), vec3(0.3, 0.22, 0.2), vec3(0.33, 0.25, 0.25));
const vec3 BARK_S[4] = vec3[4](vec3(0.15, 0.12, 0.19), vec3(0.4, 0.4, 0.53), vec3(0.12, 0.09, 0.14), vec3(0.14, 0.1, 0.16));
vec3 bark(int k, vec3 P, vec3 Nn, float r, float foot) {
  // a trunk is lit as a round thing by a low sun, and from below by the bright leaves on the ground
  float lit = sunAt(P + Nn * 0.35) * clamp(dot(Nn, uSunDir) * 1.2 + 0.25, 0.0, 1.0);
  vec3 c = paint3(BARK_L[k], BARK_M[k], BARK_S[k], lit, r);
  c += vec3(0.1, 0.045, 0.0) * (1.0 - lit) * exp(-foot * 0.45);
  return c;
}
`;

const CUT_GUIDE = /* glsl */ `
uniform vec4 uGuideCentre; uniform vec4 uGuideFrame; uniform float uGuideLength;
vec3 inkSurface(vec3 colour,vec3 position,vec3 normal){
  if(uGuideLength<=0.)return colour;
  vec3 d=position-uGuideCentre.xyz;vec2 n=uGuideFrame.xy,axis=uGuideFrame.zw;
  vec2 plane=vec2(dot(d.xz,vec2(n.y,-n.x)),d.y);
  float along=abs(dot(plane,axis)),across=abs(dot(plane,vec2(-axis.y,axis.x)));
  float aa=clamp(fwidth(across),.0007,.009);
  float cap=1.-smoothstep(uGuideLength-.009,uGuideLength,along);
  float face=(1.-smoothstep(.12,.18,abs(dot(d.xz,n))))*smoothstep(-.12,.38,dot(normal.xz,n));
  float line=(1.-smoothstep(.004-aa*.45,.004+aa,across))*cap*face;
  float outline=(1.-smoothstep(.007,.009+aa,across))*cap*face;
  float chalk=.74+.25*smoothstep(.055,.12,along);
  return mix(mix(colour,colour*.39,outline*.74),vec3(1.,.86,.54),line*chalk);
}`;

const LEAF = /* glsl */ `
const vec3 LEAF_L[5] = vec3[5](vec3(1.0, 0.8, 0.2), vec3(1.0, 0.57, 0.12), vec3(0.94, 0.26, 0.09), vec3(0.86, 0.82, 0.24), vec3(1.0, 0.9, 0.36));
const vec3 LEAF_M[5] = vec3[5](vec3(0.76, 0.49, 0.11), vec3(0.72, 0.33, 0.09), vec3(0.61, 0.15, 0.08), vec3(0.52, 0.52, 0.14), vec3(0.82, 0.62, 0.17));
const vec3 LEAF_S[5] = vec3[5](vec3(0.46, 0.25, 0.1), vec3(0.42, 0.17, 0.09), vec3(0.34, 0.09, 0.11), vec3(0.24, 0.29, 0.13), vec3(0.5, 0.33, 0.13));
`;

function tube(out, pts, radii, sides, kind, seed) {
  // a tapered pipe through pts; the frame is carried along it, which keeps it from twisting
  const base = out.position.length / 3;
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
  let ref = new THREE.Vector3(1, 0, 0.3).normalize();
  for (let i = 0; i < pts.length; i++) {
    t.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
    n.copy(ref).addScaledVector(t, -ref.dot(t)).normalize();
    ref = n.clone();
    b.crossVectors(t, n);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const dx = Math.cos(a), dy = Math.sin(a);
      p.copy(pts[i]).addScaledVector(n, dx * radii[i]).addScaledVector(b, dy * radii[i]);
      out.position.push(p.x, p.y, p.z);
      out.normal.push(n.x * dx + b.x * dy, n.y * dx + b.y * dy, n.z * dx + b.z * dy);
      out.data.push(kind, seed, pts[i].y - pts[0].y);
      out.ring.push(dx,dy);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const a = base + i * sides + s, c = base + i * sides + ((s + 1) % sides);
      out.index.push(a, c, a + sides, c, c + sides, a + sides);
    }
  }
}

function plant() {
  const rand = rng(4471);
  const trees = [];
  const add = (x, z, type, tier, scale = 1) => {
    const r = (type === BIRCH ? 0.13 + rand() * 0.08 : type === OAK ? 0.75 + rand() * 0.3 : 0.26 + rand() * rand() * 0.42) * scale;
    const h = type === BIRCH ? 15 + rand() * 6 : type === OAK ? 19 + rand() * 4 : 21 + rand() * 8 + r * 5;
    const family = type === BIRCH ? 4 : type === MAPLE ? (rand() < 0.75 ? 2 : 1) : type === OAK ? (rand() < 0.5 ? 3 : 0) : [0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 3, 3][Math.floor(rand() * 12)];
    trees.push({ x, z, y: heightAt(x, z), type, tier, r, h, family, seed: rand() * 1000, lean: [(rand() - 0.5) * 0.09, (rand() - 0.5) * 0.09] });
  };
  const G = 7.2;
  for (let gz = -40; gz <= 40; gz++) {
    for (let gx = -40; gx <= 40; gx++) {
      const x = (gx + 0.15 + rand() * 0.7) * G, z = (gz + 0.15 + rand() * 0.7) * G - 8;
      if(WORLD.seed && (riverDistance(x,z)<5.8||(x>-8&&x<17&&z>65&&z<86)||[[-5,88],[-11,75],[-8,61],[-8,53],[14,45]].some(([a,b])=>Math.hypot(x-a,z-b)<4)))continue;
      const corridor = Math.hypot(Math.max(0, Math.abs(x) - 10), Math.max(0, Math.abs(z + 8) - 100));
      if (corridor > 185 || rand() > 0.84) continue;
      const wd = corridor < 60 ? wayDist(x, z) : 99;
      if (wd < 2.7 || clearingAt(x, z) > 0.25) continue;
      // stands of one kind: birch and maple come in groups
      const stand = noise(x / 46 + 5, z / 46 - 3), other = noise(x / 31 - 7, z / 31 + 2);
      const type = stand > 0.42 ? BIRCH : other > 0.5 ? MAPLE : rand() < 0.04 ? OAK : BEECH;
      add(x, z, type, corridor < 40 ? 0 : corridor < 92 ? 1 : 2);
    }
  }
  if(WORLD.seed){
   add(0,78,BIRCH,0);trees[trees.length-1].tutorial=true;
   for(const [x,z] of [[-5,88],[-11,75],[-8,61]])add(x,z,BIRCH,0);
   add(-8,53,MAPLE,0);add(14,45,OAK,0);
  }
  // the old oak that stands in the clearing, and two great beeches that make a gate where the way begins
  const hero = { x: CLEARING.x + 3, z: CLEARING.z - 2 };
  trees.push({ ...hero, y: heightAt(hero.x, hero.z), type: OAK, tier: 0, r: 1.25, h: 23, family: 0, seed: 77, lean: [0.03, -0.02], hero: true });
  for (const [x, z, s] of [[START.x - 5.5, START.z - 13, 1.9], [START.x + 6.2, START.z - 19, 1.6]]) add(x, z, BEECH, 0, s);
  if(WORLD.seed)trees.sort((a,b)=>Math.hypot(a.x-START.x,a.z-START.z)-Math.hypot(b.x-START.x,b.z-START.z));
  return trees;
}

export function createForest(shared) {
  const trees = plant();
  const home = homeSite(trees);
  const rand = rng(99173);
  const wood = { position: [], normal: [], data: [], ring: [], index: [] };
  const trunkMarks=[];
  const barkDabs = []; // pos 3, dir 3, nrm 3, data 4 (seed, across, kind, along)
  const leafDabs = []; // pos 3, nrm 3, data 4 (seed, size, family, core)
  const lobes = []; // x y z r, for the shade they cast
  const colliders = [];
  const v = new THREE.Vector3();

  for (const t of trees) {
    t.indexStart=wood.index.length;t.limbs=[];t.leafBunches=[];
    t.ranges = { wood: [wood.position.length / 3], bark: [barkDabs.length / 13], leaf: [leafDabs.length / 10], lobes: [lobes.length / 4] };
    const full = t.tier === 0, some = t.tier === 1;
    const top = t.h * (t.type === BIRCH ? 0.95 : 0.8);
    // --- trunk ---
    const ringCount = full ? 9 : some ? 5 : 3;
    const levels=Array.from({length:ringCount},(_,i)=>{const u=i/(ringCount-1);return u*u*.4+u*.6;});
    // Extra rings around chopping height let the actual trunk acquire a deep V-shaped cut.
    if(full)for(let h=.45;h<2.1;h+=.08)levels.push((h+.3)/(top+.3));
    levels.sort((a,b)=>a-b);const rings=levels.length;
    const pts = [], radii = [];
    for (let i = 0; i < rings; i++) {
      const y=levels[i],u=(-.6+Math.sqrt(.36+1.6*y))/.8;
      const bend = Math.sin(u * 2.4 + t.seed) * 0.25 * (t.type === BIRCH ? 1.6 : 1);
      pts.push(new THREE.Vector3(t.x + t.lean[0] * y * top + bend * t.lean[1] * 8, t.y - 0.3 + y * (top + 0.3), t.z + t.lean[1] * y * top - bend * t.lean[0] * 8));
      radii.push(t.r * (1 - 0.6 * y) * (1 + 0.5 * Math.exp(-(y * top) / (0.35 + t.r * 0.6))));
    }
    const sides=full?18:some?7:5;
    tube(wood,pts,radii,sides,t.type,t.seed);
    // Keep the reachable rings of the rendered bole, including the first ring above a raised axe.
    const lastRing=pts.findIndex(p=>p.y>t.y+3.65);
    t.toolRings={sides,count:lastRing<0?pts.length:lastRing+1};
    t.bole={sides,rings,top};
    // the trunk's middle and radius at a height above its foot
    const trunkAt = (y, outP) => {
      let i = 0;
      while (i < rings - 2 && pts[i + 1].y - t.y < y) i++;
      const k = THREE.MathUtils.clamp((y - (pts[i].y - t.y)) / (pts[i + 1].y - pts[i].y), 0, 1);
      outP.lerpVectors(pts[i], pts[i + 1], k);
      return radii[i] + (radii[i + 1] - radii[i]) * k;
    };
    if (Math.abs(t.x)<95 && t.z>-176 && t.z<179 && wayDist(t.x,t.z)<81) {
      t.hull=trunkHull(t,trunkAt,top);colliders.push(t);
    }

    // --- crown: limbs, and the lobes of leaves they hold up ---
    const crown = new THREE.Vector3(t.x + t.lean[0] * top, t.y + t.h * (t.hero ? 0.66 : 0.8), t.z + t.lean[1] * top);
    const spread = t.hero ? 11.5 : t.type === OAK ? 7.5 : t.type === BIRCH ? 2.6 + rand() : 4 + rand() * 1.8 + t.r * 2;
    const treeLobes = [];
    if (full) {
      const limbs = t.hero ? 9 : t.type === BIRCH ? 4 : 5 + Math.floor(rand() * 3);
      for (let i = 0; i < limbs; i++) {
        const a = (i / limbs) * Math.PI * 2 + rand() * 1.2;
        const from = top * (t.hero ? 0.2 + 0.5 * (i / limbs) : 0.48 + 0.45 * (i / limbs));
        const p0 = new THREE.Vector3();
        const r0 = trunkAt(from, p0);
        const tilt = t.hero ? 0.9 + rand() * 0.5 : t.type === BIRCH ? 0.35 : 0.45 + rand() * 0.45;
        const len = (spread / Math.sin(tilt)) * (0.7 + rand() * 0.4) * (1 - 0.35 * (i / limbs));
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const p2 = p0.clone().addScaledVector(out, len * Math.sin(tilt)).add(new THREE.Vector3(0, len * Math.cos(tilt), 0));
        const p1 = p0.clone().lerp(p2, 0.45).add(new THREE.Vector3(0, -len * 0.1, 0)).addScaledVector(out, len * 0.12);
        const lp = [], lr = [];
        for (let k = 0; k <= 5; k++) {
          const u = k / 5, w = 1 - u;
          lp.push(new THREE.Vector3().addScaledVector(p0, w * w).addScaledVector(p1, 2 * w * u).addScaledVector(p2, u * u));
          lr.push(Math.max(0.035, r0 * (t.hero ? 0.62 : 0.5) * (1 - 0.82 * u)));
        }
        const limb={at:from,first:wood.position.length/3,firstBark:barkDabs.length/13};
        tube(wood, lp, lr, 6, t.type, t.seed + i);limb.end=wood.position.length/3;
        limb.joints=lp.map((p,j)=>[p.x-t.x,p.y-t.y,p.z-t.z,lr[j]]);t.limbs.push(limb);
        // dark strokes for the limb and the branches off it
        for (let k = 0; k < (t.hero ? 12 : 6); k++) {
          const u = 0.15 + rand() * 0.8, seg = Math.min(4, Math.floor(u * 5));
          const dir = lp[seg + 1].clone().sub(lp[seg]).normalize();
          const at = lp[seg].clone().lerp(lp[seg + 1], u * 5 - seg);
          const twig = rand() < 0.55;
          if (twig) { dir.add(v.set(rand() - 0.5, rand() * 0.6, rand() - 0.5).multiplyScalar(1.5)).normalize(); at.addScaledVector(dir, 0.8); }
          barkDabs.push(at.x, at.y, at.z, dir.x, dir.y, dir.z, -dir.z, 0.3, dir.x, rand() * 1000, twig ? 0.09 : lr[seg] * 2.4, t.type, twig ? 1.7 + rand() * 1.5 : 1.6);
        }
        limb.endBark=barkDabs.length/13;
        for (const u of t.hero ? [0.5, 0.68, 0.86, 1.02] : [0.7, 1.0]) {
          const w = 1 - u;
          const c = new THREE.Vector3().addScaledVector(p0, w * w).addScaledVector(p1, 2 * w * u).addScaledVector(p2, u * u);
          c.add(v.set(rand() - 0.5, rand() * 0.9, rand() - 0.5).multiplyScalar(1.6));
          treeLobes.push([c.x, c.y, c.z, (t.hero ? 2.3 : 1.25) + rand() * 1.0 + t.r * 0.6,from]);
        }
      }
      for (let i = 0; i < (t.hero ? 8 : 3); i++) treeLobes.push([crown.x + (rand() - 0.5) * spread * 0.9, t.y + t.h * (t.hero ? 0.92 : 0.96) + (rand() - 0.5) * 3, crown.z + (rand() - 0.5) * spread * 0.9, 1.5 + rand() * (t.hero ? 1.6 : 0.9)]);
    } else {
      const n = some ? 7 : 4;
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * spread;
        treeLobes.push([crown.x + Math.cos(a) * d, crown.y + (rand() - 0.45) * t.h * 0.3, crown.z + Math.sin(a) * d, (some ? 2.3 : 3.4) + rand() * 1.2]);
      }
    }
    // The simpler crowns use their existing leaf clusters as endpoints. Give
    // reachable trees actual branch wood without changing the seeded forest.
    if(!full&&t.hull){
      const count=some?3:2;
      for(let i=0;i<count;i++){
        const at=top*(.53+.33*i/count),start=new THREE.Vector3(),r=trunkAt(at,start);
        const lobe=treeLobes[Math.floor(i*treeLobes.length/count)],end=new THREE.Vector3(...lobe.slice(0,3));
        if(Math.hypot(end.x-start.x,end.z-start.z)<r*2+.5){
          const a=t.seed+i*2*Math.PI/count;end.x=start.x+Math.cos(a)*(r*2+.65);end.z=start.z+Math.sin(a)*(r*2+.65);
        }
        const mid=start.clone().lerp(end,.48);mid.y-=.2;
        const points=[start,mid,end],radii=[r*.42,r*.28,.038];
        const limb={at,first:wood.position.length/3,firstBark:barkDabs.length/13,endBark:barkDabs.length/13};
        tube(wood,points,radii,6,t.type,t.seed+i);limb.end=wood.position.length/3;
        limb.joints=points.map((p,j)=>[p.x-t.x,p.y-t.y,p.z-t.z,radii[j]]);t.limbs.push(limb);
      }
    }
    const perLobe = full ? (t.hero ? 150 : 54) : some ? 20 : 11;
    const touch = full ? (t.hero ? 0.2 : 0.27) : 0.4;
    for (const [lx, ly, lz, lr,at=top] of treeLobes) {
      const bunch={at,first:leafDabs.length/10,lobe:[lx-t.x,ly-t.y,lz-t.z,lr]};t.leafBunches.push(bunch);
      lobes.push(lx, ly, lz, lr);
      const away = v.set(lx - crown.x, ly - crown.y, lz - crown.z).normalize().clone();
      for (let k = 0; k < perLobe; k++) {
        const d = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().addScaledVector(away, 0.5).add(new THREE.Vector3(0, 0.15, 0)).normalize();
        const reach = lr * (0.72 + rand() * 0.4);
        const px = lx + d.x * reach, py = ly + d.y * reach, pz = lz + d.z * reach;
        const n = d.multiplyScalar(0.6).addScaledVector(v.set(px - crown.x, py - crown.y, pz - crown.z).normalize(), 0.55).normalize();
        // a tree is mostly one colour, with a branch here and there that has turned ahead of the rest
        const family = rand() < 0.14 ? Math.floor(rand() * 4) : t.family;
        leafDabs.push(px, py, pz, n.x, n.y, n.z, rand() * 1000, lr * touch * (1 + rand() * 0.6), family, 0);
      }
      // the dark of the inside of the lobe, laid first
      for (let k = 0; k < 2; k++) leafDabs.push(lx + (rand() - 0.5) * lr * 0.5, ly - lr * 0.15 * k, lz + (rand() - 0.5) * lr * 0.5, 0, -1, 0, rand() * 1000, lr * 1.25, t.family, 1);
      bunch.end=leafDabs.length/10;
    }

    // --- bark ---
    const firstTrunkMark=barkDabs.length/13;
    const marks = full ? Math.round(110 + t.r * 150) : some ? 36 : 0;
    const barkTop = Math.min(top, full ? 14 : 18);
    for (let k = 0; k < marks; k++) {
      const y = Math.pow(rand(), 1.3) * barkTop, a = rand() * Math.PI * 2;
      const p = new THREE.Vector3();
      const r = trunkAt(y, p);
      const nx = Math.cos(a), nz = Math.sin(a);
      const across = Math.min(0.5, r * (t.type === BIRCH ? 1.5 : 0.75)) * (some ? 1.5 : 1);
      barkDabs.push(p.x + nx * r, p.y, p.z + nz * r, t.lean[0], 1, t.lean[1], nx, 0, nz, rand() * 1000, across, t.type, (t.type === BIRCH ? Math.min(0.5, r * 2.3) : 1.0 + rand() * 1.5) * (some ? 1.6 : 1));
    }
    trunkMarks.push([firstTrunkMark,barkDabs.length/13,t.r]);
    t.indexEnd=wood.index.length;
    t.ranges.wood.push(wood.position.length / 3);
    t.ranges.bark.push(barkDabs.length / 13);
    t.ranges.leaf.push(leafDabs.length / 10);
    t.ranges.lobes.push(lobes.length / 4);
  }

  const brushStart={leaf:leafDabs.length/10,bark:barkDabs.length/13},brushPlants=[];
  // --- the understorey: saplings and bushes that hold their leaves at eye height ---
  for (let i = 0; i < 620; i++) {
    const x = (rand() - 0.5) * 150, z = -125 + rand() * 235;
    const wd = wayDist(x, z);
    if (Math.abs(x-home.x)<5.5 && Math.abs(z-home.z)<4.4) continue;
    if (wd < 2.3 || wd > 62 || clearingAt(x, z) > 0.6) continue;
    const y = heightAt(x, z), tall = 1.1 + rand() * rand() * 3.4;
    const family = rand() < 0.4 ? 3 : rand() < 0.6 ? 0 : rand() < 0.5 ? 1 : 2;
    const n = 3 + Math.floor(rand() * 4);
    const plant={x,y,z,height:tall,radius:Math.min(1.8,.48+tall*.34),crowns:[],leaf:[leafDabs.length/10],bark:[barkDabs.length/13]};
    for (let k = 0; k < n; k++) {
      const lx = x + (rand() - 0.5) * tall * 0.9, ly = y + tall * (0.45 + rand() * 0.6), lz = z + (rand() - 0.5) * tall * 0.9, lr = 0.38 + rand() * 0.5;
      plant.crowns.push({x:lx,y:ly,z:lz,r:lr});
      for (let j = 0; j < 12; j++) {
        const d = new THREE.Vector3(rand() - 0.5, rand() - 0.3, rand() - 0.5).normalize();
        leafDabs.push(lx + d.x * lr, ly + d.y * lr, lz + d.z * lr, d.x, d.y, d.z, rand() * 1000, 0.22 + rand() * 0.2, rand() < 0.2 ? Math.floor(rand() * 4) : family, 0);
      }
      // its stem
      const dir = v.set(lx - x, ly - y, lz - z).normalize();
      barkDabs.push(x + dir.x * tall * 0.3, y + tall * 0.3, z + dir.z * tall * 0.3, dir.x, dir.y, dir.z, dir.z, 0, -dir.x, rand() * 1000, 0.05, MAPLE, tall * 0.75);
    }
    // Preserve the seed sequence for every other plant on the banks.
    if(riverSurfaceAt(x,z,heightAt)>y+.16){
      leafDabs.length=plant.leaf[0]*10;
      barkDabs.length=plant.bark[0]*13;
      continue;
    }
    plant.leaf.push(leafDabs.length/10);plant.bark.push(barkDabs.length/13);brushPlants.push(plant);
  }

  // --- the shapes that carry the underpainting ---
  const woodGeometry = new THREE.BufferGeometry();
  woodGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wood.position, 3));
  woodGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(wood.normal, 3));
  woodGeometry.setAttribute('aData', new THREE.Float32BufferAttribute(wood.data, 3));
  woodGeometry.setAttribute('aRing',new THREE.Float32BufferAttribute(wood.ring,2));
  woodGeometry.setAttribute('aCut',new THREE.Float32BufferAttribute(new Float32Array(wood.position.length/3),1));
  woodGeometry.setAttribute('aCutFace',new THREE.Float32BufferAttribute(new Float32Array(wood.position.length/3),1));
  woodGeometry.setIndex(wood.index);
  const guideCentre=new THREE.Vector4(),guideFrame=new THREE.Vector4(),guideLength={value:0};
  const guideUniforms={uGuideCentre:{value:guideCentre},uGuideFrame:{value:guideFrame},uGuideLength:guideLength};
  const woodMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms:{...shared,...guideUniforms},
    vertexShader: /* glsl */ `
      ${COMMON}
      in vec3 aData; in float aCut; in float aCutFace; in vec2 aRing;
      out vec3 vWorld; out vec3 vN; out vec3 vData; out float vCut; out float vCutFace; out vec2 vRing;
      void main() { vRing=aRing;vWorld = (modelMatrix*vec4(position,1.)).xyz; vN = mat3(modelMatrix)*normal; vData = aData; vCut=aCut; vCutFace=aCutFace; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      ${BARK}
      ${RANGE_GLSL}
      in vec3 vWorld; in vec3 vN; in vec3 vData; in float vCut; in float vCutFace; in vec2 vRing;
      ${CUT_GUIDE}
      layout(location = 0) out vec4 outC;
      void main() {
        float detail=woodDetail(length(vWorld.xz-cameraPosition.xz));
        if(detail<.999 && detail<=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))))discard;
        vec3 Nn = normalize(vN);
        vec2 ring=normalize(vRing+vec2(.00001));
        float azimuth=atan(ring.y,ring.x)/TAU+.5,seed=fract(vData.y*.417),h=vData.z;
        float grain=texture(tNoise,vec2(dot(ring,vec2(.87,.58))+seed,h*.078)).r;
        int kind=int(vData.x+.5);
        vec3 c=bark(kind,vWorld,Nn,grain,h)*(.76+.28*grain);
        float close=1.-smoothstep(4.,16.,length(vWorld-cameraPosition));
        if(close>.001){
          if(kind==1){
            // Short lenticels are painted on the bending trunk; their position
            // stays fixed through a cut and through the fall.
            vec2 tiles=vec2(azimuth*12.,h*6.8+seed*17.);
            tiles.x+=floor(tiles.y)*.37;
            vec2 cell=floor(tiles),uv=fract(tiles);vec4 r=hash4(vec2(mod(cell.x,12.),cell.y),seed+.31);
            float x=(uv.x-(.35+.30*r.y))/(.10+.24*r.z);
            float y=(uv.y-(.34+.33*r.w)+.055*x)/(.040+.072*r.x);
            float scar=(1.-smoothstep(.48,1.04,length(vec2(x,y))))*smoothstep(.38,.75,r.y);
            float paper=texture(tNoise,vec2(dot(ring,vec2(.57,1.04))*.62,h*2.15)).g;
            c=mix(c,c*(.87+.22*paper)+vec3(.031,.024,.014),close*.58);
            c=mix(c,c*vec3(.37,.35,.40),scar*close*.82);
          }else{
            vec2 fibre=vec2(dot(ring,vec2(1.12,-.73))*2.4+seed,h*.18);
            float furrow=texture(tNoise,fibre+vec2(.16*grain,0.)).g;
            float depth=kind==2?.27:kind==3?.16:.11;
            c*=1.+(furrow-.48)*depth*close;
          }
        }
        float cutLit=max(.28,sunAt(vWorld+Nn*.025)*clamp(dot(Nn,uSunDir)*.8+.4,0.0,1.0));
        vec3 exposed=paint3(vec3(.98,.8,.48),vec3(.63,.43,.24),vec3(.27,.19,.14),cutLit,grain);
        // The two hewn faces catch different amounts of sky even under the canopy.
        float fibres=texture(tNoise,vec2(azimuth*105.+seed,h*2.7)).g;
        exposed*=mix(.64,1.28,smoothstep(-.8,.8,vCutFace))*(.88+.18*fibres);
        exposed*=1.-.17*smoothstep(.78,1.,vCut);
        c=mix(c,exposed,smoothstep(.025,.26,vCut+(.5-fibres)*.034));
        float lip=smoothstep(.006,.035,vCut)*(1.-smoothstep(.055,.17,vCut));
        c=mix(c,mix(BARK_S[kind],exposed,.16),lip*.5);
        if(abs(vData.y-uGuideCentre.w)<.001)c=inkSurface(c,vWorld,Nn);
        outC = vec4(hazed(c, vWorld), 1.0);
      }`,
  });
  const woodMesh = new THREE.Mesh(woodGeometry, woodMaterial);
  woodMesh.frustumCulled = false;

  // --- bark, limbs and stems as dabs ---
  const nb = barkDabs.length / 13;
  const bp = new Float32Array(nb * 3), bd = new Float32Array(nb * 3), bn = new Float32Array(nb * 3), bx = new Float32Array(nb * 4);
  for (let i = 0; i < nb; i++) {
    for (let k = 0; k < 3; k++) { bp[i * 3 + k] = barkDabs[i * 13 + k]; bd[i * 3 + k] = barkDabs[i * 13 + 3 + k]; bn[i * 3 + k] = barkDabs[i * 13 + 6 + k]; }
    for (let k = 0; k < 4; k++) bx[i * 4 + k] = barkDabs[i * 13 + 9 + k];
  }
  const barkVisible=new Float32Array(nb).fill(1),bole=new Float32Array(nb);
  for(const [first,end,radius] of trunkMarks)bole.fill(radius,first,end);
  const barkMesh = dabMesh(dabGeometry(nb, { aPos: [bp, 3], aDir: [bd, 3], aNrm: [bn, 3], aData: [bx, 4], aVisible:[barkVisible,1], aBole:[bole,1] }), dabMaterial(shared, {
    uniforms:guideUniforms,surfaceInk:CUT_GUIDE,
    head: BARK + RANGE_GLSL + /* glsl */ `in vec3 aPos; in vec3 aDir; in vec3 aNrm; in vec4 aData; in float aVisible; in float aBole;`,
    body: /* glsl */ `
      void makeDab(inout Dab d) {
        vec3 root=(modelMatrix*vec4(aPos,1.)).xyz;vec3 axis=mat3(modelMatrix)*aDir;vec3 face=mat3(modelMatrix)*aNrm;
        d.alive=woodDetail(length(root.xz-cameraPosition.xz));if(aVisible<.5||d.alive<.004){d.alive=0.0;return;}
        vec4 r = hash4(aData.x);
        int k = int(aData.z + 0.5);
        vec3 Nn = normalize(face);
        float foot = root.y - heightAt(root.xz);
        vec3 c = bark(k, root, Nn, r.x, foot);
        d.dir = axis;
        // a birch is banded across; here and there one of its black scars
        if (k == 1) { d.dir = cross(axis, Nn); if (r.y < 0.16) c = vec3(0.13, 0.11, 0.15); }
        // moss on the cold side, low down
        if (k != 1 && foot < 2.2 && r.z < 0.3 * (1.0 - foot / 2.2) + 0.1 * max(-dot(Nn, uSunDir), 0.0)) c = mix(c, vec3(0.34, 0.4, 0.14) * (0.5 + 0.9 * sunAt(root + Nn * 0.3)), 0.8);
        // lichen, and the cold light of the sky on the shaded side
        if (r.w < 0.1) c = mix(c, vec3(0.56, 0.58, 0.4) * (0.45 + 0.6 * dot(c, vec3(0.6))), 0.7);
        else if (r.w > 0.9 && dot(Nn, uSunDir) < 0.0) c = mix(c, vec3(0.3, 0.33, 0.48), 0.6);
        c = jitter(c, r.yzw, 0.7);
        d.turnabout = 1.0;
        d.pos = root;
        d.size = vec2(aData.y, aData.w);
        d.c1 = hazed(c, root);
        d.c2 = hazed(jitter(c * 1.2 + vec3(0.02, 0.02, 0.05), r.wxy, 0.6), root);
        d.seed = aData.x;
        d.lift = 0.5;
        if(aBole>0.){
          vec3 eye=cameraPosition-root;
          float facing=dot(Nn,normalize(eye));
          if(facing<=0.){d.alive=0.;return;}
          float near=1.-smoothstep(3.,14.,length(eye));
          vec2 hugging=k==1?vec2(min(.049,aData.y*.24),min(aBole*.69,aData.w*.61)):
            vec2(min(aBole*.40,aData.y*.52),min(.61,aData.w*.41));
          d.size=mix(d.size,hugging,near);d.alive*=smoothstep(0.,.16,facing);
          d.lie=1.;d.nrm=Nn;d.height=.0016;
        }
      }`,
    minPx: [3, 10], maxPx: [120, 500], cells: [0, 4],
  }), 3);

  // --- leaves ---
  const nl = leafDabs.length / 10;
  const lp = new Float32Array(nl * 3), ln = new Float32Array(nl * 3), lx = new Float32Array(nl * 4);
  for (let i = 0; i < nl; i++) {
    for (let k = 0; k < 3; k++) { lp[i * 3 + k] = leafDabs[i * 10 + k]; ln[i * 3 + k] = leafDabs[i * 10 + 3 + k]; }
    for (let k = 0; k < 4; k++) lx[i * 4 + k] = leafDabs[i * 10 + 6 + k];
  }
  const leafMesh = dabMesh(dabGeometry(nl, { aPos: [lp, 3], aNrm: [ln, 3], aData: [lx, 4] }), dabMaterial(shared, {
    head: LEAF + RANGE_GLSL + /* glsl */ `in vec3 aPos; in vec3 aNrm; in vec4 aData;`,
    body: /* glsl */ `
      void makeDab(inout Dab d) {
        vec3 root=(modelMatrix*vec4(aPos,1.)).xyz;vec3 face=mat3(modelMatrix)*aNrm;
        vec4 r = hash4(aData.x);
        vec4 q = hash4(aData.x + 271.3);
        vec3 toEye = cameraPosition - root;
        float dist = length(toEye);
        // far crowns are fewer, larger touches
        float keep = mix(1.0, 0.3, smoothstep(35.0, 106.0, dist));
        // (they leave and come back by growing, never at a stroke)
        d.alive = aData.w > 0.5 ? 1.0 : smoothstep(0.0, 1.0, (keep - q.w) / 0.12);
        d.alive*=woodDetail(length(toEye.xz));if (d.alive <= 0.0) return;
        float gust = gustAt(root.xz);
        vec3 P = root;
        float high = clamp((P.y - heightAt(P.xz)) / 20.0, 0.1, 1.0);
        P.xz += uWind.xy * (gust * 0.5 + sin(uTime * (1.1 + r.x) + r.y * 30.0) * (0.05 + 0.16 * gust)) * high;
        P.y += sin(uTime * (1.7 + r.z) + r.w * 30.0) * (0.03 + 0.1 * gust) * high;
        vec3 Nn = face;
        vec3 view = -toEye / dist;
        int k = int(aData.z + 0.5);
        vec3 c;
        if (aData.w > 0.5) {
          c = mix(LEAF_S[k] * 0.6, vec3(0.12, 0.1, 0.17), 0.3);
        } else {
          // a crown is never wholly dark: light comes down through all the leaves above it
          float sun = mix(0.5, 1.0, sunAt(P + Nn * 0.9));
          // a leaf with the sun behind it is a lamp: the light comes through it
          float through = pow(max(dot(view, uSunDir), 0.0), 2.0);
          float x = sun * clamp(0.55 + 0.45 * dot(Nn, uSunDir) + 0.6 * through, 0.0, 1.0);
          x *= mix(0.6, 1.0, smoothstep(-0.7, 0.1, Nn.y));
          c = paint3(LEAF_L[k], LEAF_M[k], LEAF_S[k], x, r.x);
          c = mix(c, vec3(0.2, 0.16, 0.25), (1.0 - smoothstep(0.1, 0.4, x)) * 0.14);
          // turned in a gust, the pale back of the leaf
          if (q.x < gust * 0.3) c = mix(c, vec3(1.0, 0.92, 0.6), 0.4 * sun);
        }
        c = jitter(c, r.yzw, aData.w > 0.5 ? 0.3 : 0.55);
        float turn = (q.y - 0.5) * 2.0 + sin(uTime * 3.0 + r.w * 50.0) * 0.5 * gust;
        vec3 round_ = cross(Nn, view);
        d.dir = dot(round_, round_) > 1e-4 ? normalize(round_) : vec3(0.0, 1.0, 0.0);
        d.spin = turn;
        d.pos = P;
        float s = aData.y / sqrt(aData.w > 0.5 ? 1.0 : keep);
        d.size = vec2(s, s * (aData.w > 0.5 ? 1.2 : 1.5 + 0.5 * q.z));
        d.c1 = hazed(c, P);
        d.c2 = hazed(jitter(c * 1.16, q.zxy, 0.7), P);
        d.seed = aData.x;
        d.lift = aData.w > 0.5 ? -0.2 : 0.5;
        d.turnabout = 1.0;
      }`,
    minPx: [5, 8], maxPx: [64, 100], cells: [4, 2],
  }), 4);

  // --- what stands in the sun's way ---
  const shade = new THREE.Scene();
  const black = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  shade.add(new THREE.Mesh(woodGeometry, black));
  const balls = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), black, lobes.length / 4);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < lobes.length / 4; i++) {
    const r = lobes[i * 4 + 3] * 0.36;
    m4.makeScale(r, r * 0.8, r).setPosition(lobes[i * 4], lobes[i * 4 + 1], lobes[i * 4 + 2]);
    balls.setMatrixAt(i, m4);
  }
  balls.frustumCulled = false;
  shade.add(balls);

  const group = new THREE.Group();
  woodMesh.visible=false;group.add(woodMesh);
  const barkTiles=tileDabs(barkMesh),leafTiles=tileDabs(leafMesh),far=silhouettes(shared,trees,lobes);
  const tiles=[...tileTrunks(woodMesh,trees),...barkTiles.tiles,...leafTiles.tiles];
  group.add(far.mesh);for(const t of tiles)group.add(t.mesh);
  function updateDistance(eye){for(const t of tiles)t.mesh.visible=nearTile(t,eye,124);}
  // Keep each tree's own brush marks together when it falls. Unchanged trees retain their original buffers.
  function poseTree(t, angle, dx, dz, hidden = false, sink = 0, scale = 1) {
    if (!t.original) {
      t.original = [];
      for (const [g, names, range] of [[woodGeometry, ['position', 'normal'], t.ranges.wood], [barkMesh.geometry, ['aPos', 'aDir', 'aNrm'], t.ranges.bark], [leafMesh.geometry, ['aPos', 'aNrm'], t.ranges.leaf]]) {
        for (const name of names) t.original.push({ attr: g.attributes[name], name, start: range[0], end: range[1], data: g.attributes[name].array.slice(range[0]*3, range[1]*3) });
      }
    }
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz, 0, -dx).normalize(), angle);
    const origin = new THREE.Vector3(t.x, t.y + (scale===1?.38:0), t.z), v = new THREE.Vector3();
    if(t.detailMesh){
      const mesh=t.detailMesh;mesh.visible=!hidden;mesh.quaternion.copy(q);mesh.scale.setScalar(scale);
      mesh.position.set(t.x,t.y,t.z).sub(origin).multiplyScalar(scale).applyQuaternion(q).add(origin);mesh.position.y-=sink;
    }
    for (const {attr, name, start, end, data} of t.original) {
      const point = name === 'position' || name === 'aPos';
      for (let i = start; i < end; i++) {
        v.fromArray(data, (i-start)*3);
        if (point) v.sub(origin).multiplyScalar(scale);
        v.applyQuaternion(q);
        if (point) v.add(origin);
        if (point) v.y -= hidden ? 250 : sink;
        attr.setXYZ(i, v.x, v.y, v.z);
      }
      attr.needsUpdate = true;
    }
    for (let i = t.ranges.lobes[0]; i < t.ranges.lobes[1]; i++) {
      const r = lobes[i*4+3]*0.36*scale;
      v.set(lobes[i*4], lobes[i*4+1], lobes[i*4+2]).sub(origin).multiplyScalar(scale).applyQuaternion(q).add(origin);
      v.y -= hidden ? 250 : sink;
      m4.makeScale(r,r*0.8,r).setPosition(v); balls.setMatrixAt(i,m4);
    }
    balls.instanceMatrix.needsUpdate = true;
    barkTiles.sync(...t.ranges.bark);leafTiles.sync(...t.ranges.leaf);far.set(t,!hidden&&scale>.84&&Math.abs(angle)<.07);
  }
  function barkSurface(t){
    if(t.detailMesh){
      const g=t.detailMesh.geometry;return {vertices:g.attributes.position.array,indices:g.index.array};
    }
    const {sides,count}=t.toolRings,vertices=new Float32Array(count*sides*3),indices=new Uint32Array((count-1)*sides*6);
    const pos=woodGeometry.attributes.position,start=t.ranges.wood[0];
    for(let i=0;i<count*sides;i++){
      vertices[i*3]=pos.getX(start+i)-t.x;vertices[i*3+1]=pos.getY(start+i)-t.y;vertices[i*3+2]=pos.getZ(start+i)-t.z;
    }
    let index=0;
    for(let row=0;row<count-1;row++)for(let i=0;i<sides;i++){
      const a=row*sides+i,b=row*sides+(i+1)%sides;
      indices.set([a,b,a+sides,b,b+sides,a+sides],index);index+=6;
    }
    return {vertices,indices};
  }
  function uncutNormal(t,point){
    // A bevel can touch the lip of an earlier V. Lay the next groove into the
    // original trunk face, even when the collision normal belongs to that lip.
    if(!t.uncut)return null;
    const stock=t.uncut[0],{sides,count}=t.toolRings,triangle=new THREE.Triangle(),nearest=new THREE.Vector3(),normal=new THREE.Vector3();
    let distance=Infinity;
    const sample=(a,b,c)=>{
      triangle.a.fromArray(stock,a*3);triangle.b.fromArray(stock,b*3);triangle.c.fromArray(stock,c*3);
      triangle.closestPointToPoint(point,nearest);const d=nearest.distanceToSquared(point);
      if(d<distance){distance=d;triangle.getNormal(normal);}
    };
    for(let row=0;row<count-1;row++)for(let side=0;side<sides;side++){
      const a=row*sides+side,b=row*sides+(side+1)%sides;
      sample(a,b,a+sides);sample(b,b+sides,a+sides);
    }
    if(normal.x*(point.x-t.x)+normal.z*(point.z-t.z)<0)normal.negate();
    return normal;
  }
  function setBarkDetail(t,active){
    t.detailActive=active;
    if(!t.cut&&!t.detailMesh)return;
    const {sides,count}=t.toolRings,length=(count-1)*sides*6;
    const index=t.woodTile.mesh.geometry.index,start=t.tileIndex;
    if(active){
      const geometry=cutSurface(t,woodGeometry,t.uncut[0],t.uncut[1]);
      if(t.detailMesh){t.detailMesh.geometry.dispose();t.detailMesh.geometry=geometry;}
      else{
        t.detailMesh=new THREE.Mesh(geometry,woodMaterial);t.detailMesh.position.set(t.x,t.y,t.z);group.add(t.detailMesh);
        // The complete original bole remains available for shadows and distant views.
        index.array.fill(t.ranges.wood[0],start,start+length);
      }
    }else if(t.detailMesh){
      group.remove(t.detailMesh);t.detailMesh.geometry.dispose();t.detailMesh=null;
      index.array.set(woodGeometry.index.array.subarray(t.indexStart,t.indexStart+length),start);
    }else return;
    index.addUpdateRange(start,length);index.needsUpdate=true;
  }
  function carveTree(t,contact,nx,nz,damage){
    poseTree(t,0,1,0);
    if(!t.uncut)t.uncut=t.original.map(o=>o.data.slice());
    t.original.forEach((o,i)=>o.data.set(t.uncut[i]));
    const records=contact.notches?.length?contact.notches:[{x:contact.x,y:contact.y,z:contact.z,nx,nz,angle:contact.angle,damage}];
    t.notches=records.map(r=>prepareNotch(r,t.r,t.type===OAK||t.type===MAPLE));t.cut=t.notches.at(-1);
    const pos=t.original[0],normal=t.original[1],marks=woodGeometry.attributes.aCut,faces=woodGeometry.attributes.aCutFace;
    for(let i=0;i<pos.data.length;i+=3){
      const p=pos.data,s=deepestCut(p[i],p[i+1],p[i+2],t.notches);
      marks.setX(pos.start+i/3,s?s.depth/s.cut.depth:0);
      faces.setX(pos.start+i/3,s?THREE.MathUtils.clamp(-s.h/.011,-1,1):0);
      if(!s)continue;
      const c=s.cut;p[i]-=c.nx*s.depth;p[i+2]-=c.nz*s.depth;
      v.fromArray(normal.data,i);v.x+=c.nz*s.sideSlope;v.y+=s.riseSlope;v.z-=c.nx*s.sideSlope;
      v.normalize().toArray(normal.data,i);
    }
    const bark=t.original.find(o=>o.attr===barkMesh.geometry.attributes.aPos);
    for(let i=0;i<bark.data.length;i+=3){
      const j=bark.start+i/3,p=bark.data;
      const split=t.notches.some(c=>cutSample(p[i],p[i+1],p[i+2],{...c,height:c.height+Math.min(.45,bx[j*4+3]*.36),width:c.width+bx[j*4+1]*.35}).depth>0);
      barkVisible[j]=split?0:1;
    }
    marks.needsUpdate=faces.needsUpdate=true;barkMesh.geometry.attributes.aVisible.needsUpdate=true;
    if(t.detailActive||t.axeBark)setBarkDetail(t,true);
    poseTree(t,0,1,0);return t.cut;
  }
  function resetCut(t){
    if(!t.uncut)return;
    t.original.forEach((o,i)=>o.data.set(t.uncut[i]));
    for(let i=t.ranges.wood[0];i<t.ranges.wood[1];i++)woodGeometry.attributes.aCut.setX(i,0);
    for(let i=t.ranges.bark[0];i<t.ranges.bark[1];i++)barkVisible[i]=1;
    woodGeometry.attributes.aCut.needsUpdate=true;barkMesh.geometry.attributes.aVisible.needsUpdate=true;
    setBarkDetail(t,false);t.uncut=null;t.cut=null;t.notches=null;poseTree(t,0,1,0);
  }
  function guideCut(sight){
    const tree=sight?.tree,line=sight?.cutLine;
    if(!tree||tree.windthrow||!sight.reachable||!line){guideLength.value=0;return;}
    const face=sight.cutFace,n=Math.hypot(face.x,face.z);
    if(n<.20){guideLength.value=0;return;}
    const nx=face.x/n,nz=face.z/n;
    const angle=Math.atan2(line.y,line.x*nz-line.z*nx);
    guideFrame.set(nx,nz,Math.cos(angle),Math.sin(angle));
    guideCentre.set(sight.point.x,sight.point.y,sight.point.z,tree.seed);
    guideLength.value=Math.min(.19,Math.max(.11,tree.r*1.02));
  }
  const brushLayers=[['leaf',leafMesh,leafTiles],['bark',barkMesh,barkTiles]].map(([kind,mesh,tiles])=>{
    const attr=mesh.geometry.attributes.aPos,first=brushStart[kind];
    return {kind,attr,first,rest:attr.array.slice(first*3),tiles};
  });
  const brush=brushContacts(brushPlants,(plant,dx,dz,hidden)=>{
    for(const {kind,attr,first,rest,tiles} of brushLayers){
      const [a,b]=plant[kind];
      for(let i=a;i<b;i++){
        const j=(i-first)*3,h=rest[j+1]-plant.y,flex=Math.min(1.25,Math.max(0,h/plant.height));
        attr.setXYZ(i,rest[j]+dx*flex,hidden?-250:rest[j+1]-(dx*dx+dz*dz)*flex*.26,rest[j+2]+dz*flex);
      }
      tiles.sync(a,b,['aPos']);
    }
  });
  function fallenWood(t){
    poseTree(t,0,1,0);
    if(t.cut&&!t.detailMesh)setBarkDetail(t,true);
    return new FallenWood(t,woodMesh,barkMesh,leafMesh);
  }
  return { fallenWood,shadeMaterial:black,barkSurface,uncutNormal,setBarkDetail,guideCut,updateDistance,clearBrush:brush.clear,nearCrown:brush.nearCrown,touchBrush:brush.update,strikeBrush:brush.strike,brushPlants,group, shade, colliders, trees, poseTree, carveTree,resetCut, home, counts: { trees: trees.length, bark: nb, leaves: nl } };
}
