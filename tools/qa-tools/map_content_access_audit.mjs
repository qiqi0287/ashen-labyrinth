// Audit: can the player physically walk close enough to collect every core / open every chest?
import { readFile, writeFile } from 'node:fs/promises';
import { SEALED_ARMORY_ROOMS, EXTRA_GATE_ZONES, PASS_THROUGH_DOOR_IDS } from '../../game/play/sealedRooms.js';
const layout = JSON.parse(await readFile('tools/dania-maze/data/maze_layout_v2.json', 'utf8'));
const RES=0.25, N=Math.round(96/RES), WALL_HALF=0.25, RAW_R=0.16, SCALE=2;
const key=e=>e.join(':');
const allInteractive=(layout.interactive_doors||[]).filter(d=>d.edge&&d.edge[0]!=='boundary');
const closedDoorKeys=new Set(process.env.DOORS_OPEN==='1'?[]:allInteractive.filter(d=>!PASS_THROUGH_DOOR_IDS.includes(d.id)).map(d=>key(d.edge)));
const sealKeys=new Set([...SEALED_ARMORY_ROOMS.flatMap(r=>r.sealEdges.map(key)), ...EXTRA_GATE_ZONES.flatMap(z=>z.sealEdges.map(key))]);
// solids, mirroring setupStaticColliders
const boxes=[], circles=[];
for (const f of [...(layout.room_features||[]),...(layout.landmarks||[])]) if (f.footprint_rect_m) boxes.push({x0:f.footprint_rect_m[0],y0:f.footprint_rect_m[1],x1:f.footprint_rect_m[2],y1:f.footprint_rect_m[3],tag:f.id});
for (const w of (layout.ruin?.collapsed_walls||[])) { const yaw=(Number(w.yaw_deg)||0)*Math.PI/180; const hL=(Number(w.length_m)||1.5)/2, hT=(Number(w.thickness_m)||0.45)/2; const sx=Math.abs(Math.cos(yaw))*hL+Math.abs(Math.sin(yaw))*hT, sy=Math.abs(Math.sin(yaw))*hL+Math.abs(Math.cos(yaw))*hT; boxes.push({x0:w.center_m[0]-sx,y0:w.center_m[1]-sy,x1:w.center_m[0]+sx,y1:w.center_m[1]+sy,tag:w.id}); }
const lootR={supply_crate:.42,drop_pod:.68,ring_cache:.4,armory_locker:.62,plaza_cache:.48,hive_relic:.42,vault_seal_south:.62,vault_seal_north:.62,dead_end_cache:.42};
const sealedZones=new Set(SEALED_ARMORY_ROOMS.map(r=>r.zone));
for (const p of layout.loot.points) circles.push({x:p.pos_m[0],y:p.pos_m[1],r:(p.kind==='armory_locker'&&sealedZones.has(p.zone)?0.36:(lootR[p.kind]||.4)),tag:p.id});
for (const d of (layout.ruin?.debris_fields||[])) circles.push({x:d.center_m[0],y:d.center_m[1],r:(Number(d.radius_m)||.4)*.55,tag:d.id});
const chestDefs=[[21,67.4,'bell'],[35.8,29.2,'workshop'],[76.4,58.8,'quench'],[71,18,'muster'],[68.6,18.45,'high'],[30,71.2,'armory_nw'],[63,20.8,'armory_se']];
for(const c of chestDefs) circles.push({x:c[0],y:c[1],r:0.39,tag:'chest:'+c[2]});
// walls + seals + closed doors
const segs=[];
for(let i=0;i<=32;i++)for(let j=0;j<32;j++){ const k='v:'+i+':'+j; if(sealKeys.has(k)||closedDoorKeys.has(k)||(layout.walls.v[i]&&layout.walls.v[i][j])) segs.push([i*3,j*3,i*3,(j+1)*3]); }
for(let j=0;j<=32;j++)for(let i=0;i<32;i++){ const k='h:'+i+':'+j; if(sealKeys.has(k)||closedDoorKeys.has(k)||(layout.walls.h[i]&&layout.walls.h[i][j])) segs.push([i*3,j*3,(i+1)*3,j*3]); }
function sd(px,py,x1,y1,x2,y2){const dx=x2-x1,dy=y2-y1,L=dx*dx+dy*dy;let t=L>0?((px-x1)*dx+(py-y1)*dy)/L:0;t=Math.max(0,Math.min(1,t));return Math.hypot(px-(x1+t*dx),py-(y1+t*dy));}
const pass=new Uint8Array(N*N);
for(let iy=0;iy<N;iy++)for(let ix=0;ix<N;ix++){ const x=(ix+.5)*RES,y=(iy+.5)*RES; let b=false; if(x<RAW_R||y<RAW_R||x>96-RAW_R||y>96-RAW_R)b=true; if(!b){ for(const s of segs) if(sd(x,y,...s)<WALL_HALF+RAW_R){b=true;break;} } if(!b){ for(const bx of boxes) if(x>bx.x0-RAW_R&&x<bx.x1+RAW_R&&y>bx.y0-RAW_R&&y<bx.y1+RAW_R){b=true;break;} } if(!b){ for(const c of circles) if(Math.hypot(x-c.x,y-c.y)<c.r+RAW_R){b=true;break;} } pass[iy*N+ix]=b?0:1; }
function nearestFree(x,y,maxR=12){ const cx=Math.round(x/RES-0.5),cy=Math.round(y/RES-0.5); if(pass[cy*N+cx]) return [cx,cy]; let best=null,bd=Infinity; const R=Math.ceil(maxR/RES); for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){const ix=cx+dx,iy=cy+dy; if(ix<0||iy<0||ix>=N||iy>=N||!pass[iy*N+ix])continue; const d=Math.hypot((ix+.5)*RES-x,(iy+.5)*RES-y); if(d<bd){bd=d;best=[ix,iy];}} return best; }
const s=nearestFree(9,9); const reach=new Int32Array(N*N).fill(-1); const qx=new Int32Array(N*N), qy=new Int32Array(N*N); let h=0,t=0; reach[s[1]*N+s[0]]=0; qx[t]=s[0];qy[t]=s[1];t++; const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
while(h<t){const ix=qx[h],iy=qy[h];h++;const d=reach[iy*N+ix]; for(const [dx,dy] of dirs){const nx=ix+dx,ny=iy+dy; if(nx<0||ny<0||nx>=N||ny>=N)continue; const k=ny*N+nx; if(reach[k]!==-1||!pass[k])continue; reach[k]=d+1; qx[t]=nx;qy[t]=ny;t++;}}
function minDistance(x,y,radius){ let best=Infinity, cell=null; const R=Math.ceil(radius/RES); for(let iy=0;iy<N;iy++)for(let ix=0;ix<N;ix++){ if(reach[iy*N+ix]<0) continue; const cx=(ix+.5)*RES,cy=(iy+.5)*RES; if(Math.abs(cx-x)>radius||Math.abs(cy-y)>radius) continue; const d=Math.hypot(cx-x,cy-y); if(d<best){best=d;cell=[cx,cy];} } return {best,cell}; }
const chests=chestDefs.map(([x,y,id])=>{const m=minDistance(x,y,2.0); return {id, threshold_m:1.35, nearestReachableLayout:Number.isFinite(m.best)?+m.best.toFixed(2):null, nearestCell:m.cell, accessible:Number.isFinite(m.best)&&m.best<=1.35, cellFree:pass[Math.round(y/RES-.5)*N+Math.round(x/RES-.5)]};});
const cores=[[34.5,31.5,'core1'],[49.5,34.5,'core2'],[49.5,10.5,'core3']].map(([x,y,id])=>{const m=minDistance(x,y,3); return {id, pickThreshold_m:1.7, autoCollectThreshold_m:0.725, nearestReachableLayout:Number.isFinite(m.best)?+m.best.toFixed(2):null, nearestCell:m.cell, accessiblePick:Number.isFinite(m.best)&&m.best<=1.7, nearestAuto:Number.isFinite(m.best)?m.best<=0.725:false, insideBuildings:boxes.filter(b=>x>b.x0&&x<b.x1&&y>b.y0&&y<b.y1).map(b=>b.tag)};});
const out = {doors:process.env.DOORS_OPEN==='1'?'open':'closed',resolution_m:RES,reachableCells:[...reach].filter(d=>d>=0).length, chests, cores};
console.log(JSON.stringify(out, null, 2));
await writeFile('docs/game/map_content_access_' + out.doors + '.json', JSON.stringify(out, null, 2));
