// Grid reachability check for the expanded web game: walls + all ground solids, with doors passable.
import { readFile, writeFile } from 'node:fs/promises';
import { SEALED_ARMORY_ROOMS, EXTRA_GATE_ZONES } from '../../game/play/sealedRooms.js';

const LAYOUT = 'tools/dania-maze/data/maze_layout_v2.json';
const layout = JSON.parse(await readFile(LAYOUT, 'utf8'));
const RAW_R = 0.16; // player radius in unscaled layout coordinates
const WALL_HALF = 0.25; // unscaled wall half-thickness
const RES = 0.5;
const N = Math.round(96 / RES);
const doors = new Set();
for (const d of layout.interactive_doors) if (d.edge) doors.add(d.edge.join(':'));
for (const a of layout.archways) if (a.edge) doors.add(a.edge.join(':'));
const sealEdges = new Set([...SEALED_ARMORY_ROOMS.flatMap((room) => room.sealEdges.map((edge) => edge.join(':'))), ...EXTRA_GATE_ZONES.flatMap((zone) => zone.sealEdges.map((edge) => edge.join(':')))]);

function clamp(v,a,b){return Math.min(b,Math.max(a,v));}
const boxes = [];
for (const f of [...(layout.room_features||[]), ...(layout.landmarks||[])]) {
  if (f.footprint_rect_m) boxes.push({x0:f.footprint_rect_m[0], y0:f.footprint_rect_m[1], x1:f.footprint_rect_m[2], y1:f.footprint_rect_m[3], tag:f.id});
}
for (const w of (layout.ruin.collapsed_walls||[])) {
  const yaw = (Number(w.yaw_deg)||0) * Math.PI/180;
  const halfL = (Number(w.length_m)||1.5)*0.5, halfT = (Number(w.thickness_m)||0.45)*0.5;
  const sx = Math.abs(Math.cos(yaw))*halfL + Math.abs(Math.sin(yaw))*halfT;
  const sy = Math.abs(Math.sin(yaw))*halfL + Math.abs(Math.cos(yaw))*halfT;
  boxes.push({x0:w.center_m[0]-sx, y0:w.center_m[1]-sy, x1:w.center_m[0]+sx, y1:w.center_m[1]+sy, tag:w.id});
}
const lootR = { supply_crate:0.42, drop_pod:0.68, ring_cache:0.4, armory_locker:0.62, plaza_cache:0.48, hive_relic:0.42, vault_seal_south:0.62, vault_seal_north:0.62, dead_end_cache:0.42 };
const circles = [];
const sealedZones = new Set(SEALED_ARMORY_ROOMS.map((room) => room.zone));
for (const p of layout.loot.points) circles.push({x:p.pos_m[0], y:p.pos_m[1], r:(p.kind === 'armory_locker' && sealedZones.has(p.zone) ? 0.36 : (lootR[p.kind]||0.4)), tag:p.id});
for (const d of (layout.ruin.debris_fields||[])) circles.push({x:d.center_m[0], y:d.center_m[1], r:(Number(d.radius_m)||0.4)*0.55, tag:d.id});
for (const c of [[21,67.4],[35.8,29.2],[76.4,58.8],[71,18],[30.0,71.2],[63.0,20.8]]) circles.push({x:c[0], y:c[1], r:0.78/2, tag:'chest'});
const wallSegs = [];
for(let i=0;i<=32;i++){ const row=layout.walls.v[i]; for(let j=0;j<32;j++){ const key=['v',i,j].join(':'); if(!(row && row[j]) && !sealEdges.has(key)) continue; if(doors.has(key)) continue; wallSegs.push([i*3,j*3,i*3,(j+1)*3]); } }
for(let j=0;j<=32;j++){ for(let i=0;i<32;i++){ const h=layout.walls.h[i]; const key=['h',i,j].join(':'); if(!(h && h[j]) && !sealEdges.has(key)) continue; if(doors.has(key)) continue; wallSegs.push([i*3,j*3,(i+1)*3,j*3]); } }
function segDist(px,py,x1,y1,x2,y2){ const dx=x2-x1,dy=y2-y1; const L=dx*dx+dy*dy; let t=L>0?((px-x1)*dx+(py-y1)*dy)/L:0; t=clamp(t,0,1); return Math.hypot(px-(x1+t*dx), py-(y1+t*dy)); }
function blocked(x,y){
  if (x<0||x>96||y<0||y>96) return true;
  for (const s of wallSegs) if (segDist(x,y,s[0],s[1],s[2],s[3]) < WALL_HALF + RAW_R) return true;
  for (const b of boxes) { if (x>b.x0-RAW_R && x<b.x1+RAW_R && y>b.y0-RAW_R && y<b.y1+RAW_R) return true; }
  for (const c of circles) if (Math.hypot(x-c.x,y-c.y)<c.r+RAW_R) return true;
  return false;
}
function idx(ix,iy){return iy*N+ix;}
const passable=new Uint8Array(N*N);
for(let iy=0;iy<N;iy++) for(let ix=0;ix<N;ix++){ const x=(ix+0.5)*RES, y=(iy+0.5)*RES; passable[idx(ix,iy)] = blocked(x,y)?0:1; }
function nearestFree(x,y){
  const cx=Math.floor(x/RES), cy=Math.floor(y/RES);
  if (passable[idx(cx,cy)]) return [cx,cy];
  let best=null,bd=Infinity;
  for(let dy=-4;dy<=4;dy++) for(let dx=-4;dx<=4;dx++){ const ix=cx+dx, iy=cy+dy; if(ix<0||iy<0||ix>=N||iy>=N||!passable[idx(ix,iy)]) continue; const d=Math.hypot((ix+0.5)*RES-x,(iy+0.5)*RES-y); if(d<bd){bd=d;best=[ix,iy];} }
  return best;
}
const start=nearestFree(9,9);
const dist=new Int32Array(N*N).fill(-1); const qx=new Int32Array(N*N), qy=new Int32Array(N*N); let head=0, tail=0;
dist[idx(start[0],start[1])]=0; qx[tail]=start[0]; qy[tail]=start[1]; tail++;
const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
while(head<tail){ const ix=qx[head], iy=qy[head]; head++; const base=dist[idx(ix,iy)];
  for(const [dx,dy] of dirs){ const nx=ix+dx, ny=iy+dy; if(nx<0||ny<0||nx>=N||ny>=N||!passable[idx(nx,ny)]) continue; if(dist[idx(nx,ny)]!==-1) continue; dist[idx(nx,ny)]=base+1; qx[tail]=nx; qy[tail]=ny; tail++; }
}
const targets={spawn:[9,9], core1:[34.5,31.5], core2:[49.5,34.5], core3:[49.5,10.5], evac:[48,2.3], chest_bell:[21,67.4], chest_workshop:[35.8,29.2], chest_quench:[76.4,58.8], chest_muster:[71,18], chest_armory_nw:[30.0,71.2], chest_armory_se:[63.0,20.8], high_stairs_base:[66.6,18.45]};
const results={};
for(const [name,xy] of Object.entries(targets)){ const c=nearestFree(xy[0],xy[1]); const d=c?dist[idx(c[0],c[1])]:-1; results[name]={ target:xy, nearestFree:c?[(c[0]+0.5)*RES,(c[1]+0.5)*RES]:null, reachable:d>=0, pathCells:d }; }
console.log(JSON.stringify({resolution_m:RES, passableCells:[...passable].reduce((a,b)=>a+b,0), totalCells:N*N, wallSegments:wallSegs.length, solidBoxes:boxes.length, solidCircles:circles.length, sealedEdges:[...sealEdges], results}, null, 2));
await writeFile('docs/game/maze_expanded_nav_check.json', JSON.stringify({generatedAt:new Date().toISOString(), resolution_m:RES, sealedEdges:[...sealEdges], results}, null, 2));
