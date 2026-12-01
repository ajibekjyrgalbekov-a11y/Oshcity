// Квартиры из site/data/blocks, у которых сайт не находит планировку (та же логика, что layoutFor в site/js/app.js).
const fs=require('fs'),vm=require('vm');const R='/workspace/oshcity-plans/site/';
const ctx={window:{}};vm.runInNewContext(fs.readFileSync(R+'js/config.js','utf8'),ctx);const CFG=ctx.window.CONFIG;
const P=JSON.parse(fs.readFileSync(R+'data/plans.json'));const plans=new Map(P.plans.map(p=>[p.id,p]));
const byBlock=P.byBlock||{},byBlockUnit={};
// записи, созданные этим же инструментом (src: "pdf"), не считаем — пересчитываем их заново
for(const [b,m] of Object.entries(P.byBlockUnit||{})){byBlockUnit[b]={};for(const [k,v] of Object.entries(m)) if(v.src!=='pdf') byBlockUnit[b][k]=v;}
function newLayout(a){const area=Number(a.a).toFixed(2);const unit=byBlockUnit[a.b]?.[`${a.n}/${area}/${a.r}`];
const e=unit&&(!unit.maxFloor||a.f<=unit.maxFloor)?unit:byBlock[a.b]?.[area];const plan=e&&plans.get(e.plan);
const tol=e===unit&&e?.typical&&[1,2,3].includes(a.r)?200:0;
return plan&&!e.approx&&plan.rooms===a.r&&Math.abs(Math.round(plan.area*100)-Math.round(a.a*100))<=tol?e:null;}
function layoutFor(a){const blk=CFG.blocks[a.b];if(blk&&!CFG.layouts[blk.type]){const e=newLayout(a);return e?plans.get(e.plan):null;}
if(!blk)return null;const map=CFG.layouts[blk.type];const key=blk.type==='k'?a.a.toFixed(2):a.n;const plan=plans.get(map[key]);
return plan&&plan.area===a.a&&plan.rooms===a.r?plan:null;}
const idx=JSON.parse(fs.readFileSync(R+'data/index.json'));const out=[];let tot=0;
for(const b of Object.keys(idx.blocks)){const f=R+'data/blocks/'+b.replace('/','_')+'.json';const d=JSON.parse(fs.readFileSync(f));
for(const x of d.apartments){tot++;const a=Object.assign({b},x);const L=layoutFor(a);if(!L)out.push({b,lot:CFG.blocks[b]?.lot,type:CFG.blocks[b]?.type,inCfg:!!CFG.blocks[b],p:a.p,f:a.f,n:a.n,a:a.a,r:a.r,
 why:(byBlockUnit[b]?.[`${a.n}/${Number(a.a).toFixed(2)}/${a.r}`]||byBlock[b]?.[Number(a.a).toFixed(2)])?'entry-rejected':'no-entry'});}}
fs.writeFileSync('missing.json',JSON.stringify(out,null,0));
console.log('total',tot,'missing',out.length);const g={};out.forEach(o=>{const k=o.b+' lot'+o.lot;g[k]=(g[k]||0)+1});console.log(g);
console.log(out.filter(o=>o.why!=='no-entry').length,'rejected entries');
