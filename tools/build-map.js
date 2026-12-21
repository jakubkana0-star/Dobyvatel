// Převod GeoJSON krajů na zjednodušené SVG cesty + výpočet sousedností
const fs = require('fs');
const src = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const CODES = {
 'Hlavní město Praha':['PHA','Praha'],'Středočeský kraj':['STC','Středočeský'],'Jihočeský kraj':['JHC','Jihočeský'],
 'Plzeňský kraj':['PLK','Plzeňský'],'Karlovarský kraj':['KVK','Karlovarský'],'Ústecký kraj':['ULK','Ústecký'],
 'Liberecký kraj':['LBK','Liberecký'],'Královéhradecký kraj':['HKK','Královéhradecký'],'Pardubický kraj':['PAK','Pardubický'],
 'Kraj Vysočina':['VYS','Vysočina'],'Jihomoravský kraj':['JHM','Jihomoravský'],'Olomoucký kraj':['OLK','Olomoucký'],
 'Zlínský kraj':['ZLK','Zlínský'],'Moravskoslezský kraj':['MSK','Moravskoslezský']};
const lat0 = 49.8 * Math.PI/180, k = Math.cos(lat0);
let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;
const proj = ([lon,lat]) => [lon*k, -lat];
const feats = src.features.map(f => {
  const polys = f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
  const rings = polys.map(p=>p[0].map(proj));
  rings.flat().forEach(([x,y])=>{minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);});
  return {name:f.name, rings, raw:polys.map(p=>p[0])};
});
const W=1000, s = W/(maxX-minX), H=Math.ceil((maxY-minY)*s);
function dp(pts, eps){ if(pts.length<3) return pts; let dmax=0,idx=0; const [a,b]=[pts[0],pts[pts.length-1]];
  for(let i=1;i<pts.length-1;i++){const d=segDist(pts[i],a,b); if(d>dmax){dmax=d;idx=i;}}
  if(dmax>eps){const l=dp(pts.slice(0,idx+1),eps),r=dp(pts.slice(idx),eps);return l.slice(0,-1).concat(r);} return [a,b];}
function segDist(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1];const L=dx*dx+dy*dy; let t=L?((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L:0; t=Math.max(0,Math.min(1,t)); const x=a[0]+t*dx,y=a[1]+t*dy; return Math.hypot(p[0]-x,p[1]-y);}
const regions = {};
for (const f of feats){
  const [id,label]=CODES[f.name]; if(!id) throw new Error(f.name);
  let d='', cx=0, cy=0, area=0;
  for(const r of f.rings){
    const pts=r.map(([x,y])=>[(x-minX)*s,(y-minY)*s]);
    const simp=dp(pts,0.9); if(simp.length<4) continue;
    d+='M'+simp.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join('L')+'Z';
    // těžiště
    for(let i=0;i<pts.length-1;i++){const c=pts[i][0]*pts[i+1][1]-pts[i+1][0]*pts[i][1]; area+=c; cx+=(pts[i][0]+pts[i+1][0])*c; cy+=(pts[i][1]+pts[i+1][1])*c;}
  }
  regions[id]={id,label,d,cx:+(cx/(3*area)).toFixed(1),cy:+(cy/(3*area)).toFixed(1)};
}
// sousednosti: sdílené body hranic (zaokrouhlené)
const ptsets={};
for(const f of feats){const id=CODES[f.name][0]; const set=new Set(); f.raw.forEach(r=>r.forEach(([a,b])=>set.add(a.toFixed(3)+','+b.toFixed(3)))); ptsets[id]=set;}
const ids=Object.keys(ptsets), adj={}; ids.forEach(i=>adj[i]=[]);
for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){let n=0;for(const p of ptsets[ids[i]]){if(ptsets[ids[j]].has(p)){n++; if(n>5)break;}} if(n>5){adj[ids[i]].push(ids[j]);adj[ids[j]].push(ids[i]);}}
fs.writeFileSync(process.argv[3], JSON.stringify({width:W,height:H,regions,adjacency:adj}));
console.log(W,H, JSON.stringify(adj,null,0), fs.statSync(process.argv[3]).size);
