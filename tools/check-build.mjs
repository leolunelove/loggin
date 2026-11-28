import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=path.resolve('dist'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.match(html,/Loggin/);assert.doesNotMatch(html,/(?:src|href)="\/(?!\/)/,'build must also work under a repository subpath');
for(const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)){
 const url=match[1];if(/^(?:https?:|data:)/.test(url))continue;
 assert.ok(fs.existsSync(path.join(root,url)),`Missing entry asset: ${url}`);
}
for(const file of ['pennant/outfitter-day.webp','pennant/outfitter-night.webp','changelog/rope-over-the-creek.webp','changelog/hauler-on-the-crossing.webp','changelog/wiping-the-mat.webp','changelog/coat-on-the-peg.webp','changelog/back-by-the-fire.mp4','changelog/palms-by-the-fire.webp','changelog/footprints-to-camp.webp','changelog/a-cold-landing.mp4','changelog/boots-in-the-river.webp','changelog/wading-to-shore.webp','changelog/across-the-river.mp4','changelog/balancing-over-the-river.webp','changelog/from-bank-to-bank.webp','changelog/over-the-timber.mp4','changelog/one-hand-on-the-trunk.webp','changelog/stepping-the-birch.webp','changelog/woodland-walk.mp4','changelog/a-hand-on-the-bark.webp','changelog/turning-in-and-waking.mp4','changelog/under-the-quilt.webp','changelog/shack-at-rest.mp4','changelog/at-the-workbench.webp','changelog/reading-the-ledger.webp','changelog/turning-in.webp','changelog/cabin-by-lamplight.webp','changelog/timber-to-the-pack.webp','changelog/river-at-last-light.webp','changelog/sky-over-the-camp.webp','changelog/limbing-birch.webp','changelog/packing-a-log.webp','changelog/working-birch.webp','changelog/running-grip.webp','changelog/directional-cuts.webp','changelog/directional-cuts.mp4','changelog/woodland-workwear.webp','changelog/fireside-kit.webp','changelog/shoulder-aim.webp','changelog/held-axe.webp','changelog/held-axe.mp4','changelog/interior.webp','changelog/chopping.webp','changelog/camp.webp','changelog/river.webp','figure/starter-man.glb','figure/starter-man-clips.glb','audio/axe-1.wav','audio/axe-2.wav','audio/axe-3.wav','audio/axe-4.wav','audio/trunk-crack.wav','audio/fall-rush.wav','audio/tree-land.wav','LICENSE.txt','LICENCE-NOTES.md','THIRD-PARTY-NOTICES.md']){
 const bytes=fs.readFileSync(path.join(root,file));assert.ok(bytes.length>0,`Missing ${file}`);assert.ok(!bytes.toString('utf8',0,100).includes('git-lfs.github.com/spec'),'release must contain actual assets');
}
console.log('Loggin’ build verified: entry assets, repository-relative URLs, models, sounds and licences.');
