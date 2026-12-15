'use strict';
// One pending decode, owned by the SQLite writer. No locations in persistent state.
const fs=require('node:fs'),path=require('node:path');
const io=require('./source');
const {hash,walkFiles,SESSION_PARSER_VERSION}=require('./session-parser');
function init(db){
 db.exec('CREATE TABLE IF NOT EXISTS sources33(file TEXT PRIMARY KEY,physical TEXT,stem TEXT,format TEXT,archived INT,identity TEXT,generation TEXT,zgen TEXT,compressed INT,logical INT,offset INT,proof TEXT,restored INT,transition TEXT,version INT);'+
 'CREATE INDEX IF NOT EXISTS physical33 ON sources33(physical);'+
 'CREATE INDEX IF NOT EXISTS stem33 ON sources33(stem);');
}
function catalog(db,roots,options){
 init(db);
 const q=s=>db.prepare(s),store=q('INSERT OR REPLACE INTO sources33 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)');
 const dir=db.location()?path.dirname(db.location()):null;
 const abort=new AbortController(),failures=new Map(),missing=new Map();
 const unsynced=q('SELECT c.file FROM cursors c LEFT JOIN speedFiles s USING(file) LEFT JOIN cursor32 b USING(file) WHERE c.offset IS NOT s.offset OR c.signature IS NOT s.signature OR c.offset IS NOT b.offset OR c.signature IS NOT b.signature');
 const stats={decodes:0,compressedBytes:0,logicalBytes:0,peakTemp:0,peakRSS:0,skips:0,checks:0};
 const waiting=new Set();
 let files=new Map(),unexpected=0,errors=0,task=null,prepared=null,closed=false,plain=0,zipped=0,archived=0,duplicates=0;
 const key=f=>hash(SESSION_PARSER_VERSION+'|'+f);
 const measure=()=>{stats.peakRSS=Math.max(stats.peakRSS,process.memoryUsage().rss);};
 function fail(k,kind,version){
  const now=Date.now(),old=failures.get(k),tries=old?.version===version?old.tries+1:1;
  failures.set(k,{kind,version,tries,at:old?.version===version?old.at:now,
   retry:now+Math.min(300000,(kind==='changing'?1200:5000)*2**Math.min(tries-1,7))});
 }
 function discover(){
  const list=new Map();unexpected=errors=plain=zipped=archived=duplicates=0;
  const add=(f,a,limit)=>{
   const z=/\.zst$/i.test(f),canonical=z?f.slice(0,-4):f,k=key(canonical);
   const v=list.get(k)||{key:k,physical:k,canonical,stem:hash(path.basename(canonical)),archived:a,limit};
   if(z){v.z=f;zipped++;}else{v.plain=f;plain++;}
   if(a)archived++;list.set(k,v);
  };
  if(options.fixed){for(const s of options.fixed)add(s.f,s.dir==='archived_sessions',s);}
  else for(const dir of roots){
   try{
    const st=fs.lstatSync(dir,{throwIfNoEntry:false});if(!st)continue;
    if(!st.isDirectory()){errors++;continue;}
    for(const f of walkFiles(dir,n=>{
     const name=path.basename(n);
     if(/^rollout-[\w.-]+\.jsonl(?:\.zst)?$/i.test(name))return true;
     if(/\.(?:jsonl|ndjson)(?:\.(?:gz|zst|zstd|xz))?$|^rollout-.*\.(?:json|zst)$/i.test(name))unexpected++;
     return false;
    },[],()=>errors++))add(f,dir===roots[1]);
   }catch{errors++;}
  }
  const saved=q('SELECT * FROM sources33').all(),byFile=new Map(saved.map(x=>[x.file,x]));
  const displaced=saved.filter(x=>!list.has(x.physical));
  const used=new Set();files=new Map();
  // A name is a candidate only. Reuse a moved cursor after proving its entire prefix.
  for(const e of list.values()){
   let old=saved.find(x=>x.physical===e.physical)||byFile.get(e.physical);
   if(!old){
    const candidates=displaced.filter(x=>x.stem===e.stem&&!used.has(x.file));
    if(candidates.length===1)old=candidates[0];
   }
   if(old&&!used.has(old.file)&&(old.physical===e.physical||!list.has(old.physical))){
    e.key=old.file;e.saved=old;
   }
   if(files.has(e.key)){duplicates++;errors++;continue;}
   used.add(e.key);files.set(e.key,e);
  }
  for(const k of failures.keys())if(!files.has(k))failures.delete(k);
  for(const k of missing.keys())if(files.has(k))missing.delete(k);
 }
 const safeStat=(e,f)=>{
  const s=io.stat(f);
  if(e.limit){
   if(s.size<e.limit.end)throw io.fault('changing');
   if(!e.limit.zipped){s.size=e.limit.end;s.stamp=e.limit.stamp;s.version='snapshot:'+e.limit.sha;}
  }
  return s;
 };
 function schedule(e,z){
  if(task||prepared||closed)return;
  stats.decodes++;stats.compressedBytes+=z.size;
  task=io.decode(e.z,dir,{signal:abort.signal,expected:z.version}).then(view=>{
   if(closed){view.dispose();return;}
   stats.logicalBytes+=view.length;stats.peakTemp=Math.max(stats.peakTemp,view.disk);measure();
   prepared={key:e.key,z:e.z,version:z.version,view};
  }).catch(err=>{if(!closed)fail(e.key,err.kind||'unreadable',e.ver);}).finally(()=>{
   task=null;if(!closed)options.notify?.();
  });
 }
 function release(){if(prepared){prepared.view.dispose();prepared=null;}}
 function resolve(e,prev,needs){
  const k=e.key,old=e.saved;
  let p,z;
  try{
   if(e.plain)p=safeStat(e,e.plain);
   if(e.z)z=safeStat(e,e.z);
  }catch(err){fail(k,err.code==='ENOENT'?'changing':'unreadable','stat');return;}
  const ver=e.ver=(p?.version||'')+'|'+(z?.version||'');
  let failure=failures.get(k);
  if(failure&&failure.version!=='stat'&&failure.version!==ver){failures.delete(k);failure=null;}
  if(failure&&failure.retry>Date.now()&&failure.version!=='stat')return;
  const current=prepared?.key===k;
  if(current&&(prepared.z!==e.z||prepared.version!==z?.version))release();
  const stable=!!(prev&&old&&old.physical===e.physical&&old.generation===ver&&prev.offset===old.offset);
  if(stable&&!needs&&!failure){stats.skips++;failures.delete(k);return {f:e.plain,stable:true};}
  // Once the complete shorter archive was proven, a live append only
  // needs prefix checking. A new compressed generation still gets decoded.
  const validated=z&&p&&old?.format==='plain'&&old.zgen===z.version&&old.identity===p.dev&&
    old.logical<p.size&&!failure&&!old.generation.startsWith('conflict:');
  if(z&&!validated&&prepared?.key!==k){
   waiting.add(k);schedule(e,z);
   // Prioritize an active uncompressed log even while history is decoding.
   if(!p||old?.format==='zstd'||old?.generation===ver)return;
  }
  const view=prepared?.key===k?prepared.view:null;
  let useZ=!p,conflict=false;
  if(view&&p){
   const n=Math.min(p.size,view.length);
   conflict=io.proof(e.plain,n).digest!==io.proof(view,n).digest;
   // Do not merge diverging siblings or use a truncated materialization.
   if(!conflict&&view.length>p.size)useZ=true;
   if(conflict&&old?.format==='zstd')throw io.fault('conflict');
  }
  const f=useZ?view:e.plain;
  if(!f)return;
  const st=useZ?{size:view.length,stamp:z.stamp,dev:z.dev}:p;
  const format=useZ?'zstd':'plain';
  const awaiting=z&&!view&&!validated;
  if(!awaiting)waiting.delete(k);
  const generation=awaiting?p.version+'|':ver;
  if(old?.generation===generation&&prev?.offset===old.offset&&old.physical===e.physical&&!needs&&!failure)return {f,stable:true};
  return {f,st,format,conflict,generation,z,p,e,awaiting};
 }
 function validate(a){
  const {e,p,z}=a;
  if(p&&safeStat(e,e.plain).version!==p.version||z&&safeStat(e,e.z).version!==z.version)throw io.fault('changing');
 }
 function save(a,file,offset,proof,added){
  const {e,format,st,generation,z,awaiting}=a,prev=e.saved;
  const oldFormat=prev?.format||a.priorFormat;
  const transition=oldFormat&&format!==oldFormat?format==='plain'?'restored':'compressed':
   prev&&prev.physical!==e.physical?'moved':prev?.transition||'indexed';
  store.run(file,e.physical,e.stem,format,Number(e.archived),st.dev,a.conflict?'conflict:'+generation:generation,awaiting?null:z?.version||null,
   z?.size||0,st.size,offset,JSON.stringify(proof),(prev?.restored||0)+(format==='zstd'?added:0),transition);
 }
 function start(){
  stats.checks++;waiting.clear();
  if(prepared&&!files.has(prepared.key))release();
  return new Set(unsynced.all().map(x=>x.file));
 }
 function finish(){
  if(prepared){const k=prepared.key;if(failures.has(k)||!unsynced.all().some(x=>x.file===k))release();}
  measure();
 }
 function health(gone){
  const now=Date.now(),reasons={},inc=name=>{reasons[name]=(reasons[name]||0)+1;};
  for(const [k,v] of failures)if(files.has(k))inc(v.kind);
  for(const g of gone){
   if(!missing.has(g.file))missing.set(g.file,now);
   inc(now-missing.get(g.file)<5000?'replacing':'missing');
  }
  for(const k of missing.keys())if(!gone.some(g=>g.file===k))missing.delete(k);
  const r=q("SELECT count(*) n,coalesce(sum(restored),0) restored,sum(format='zstd' AND offset<logical) incomplete,sum(transition='compressed') compressed,sum(transition='restored') materialized FROM sources33").get();
  const partial=Number(r.incomplete||0);if(partial)reasons.partial=partial;
  let outstanding=0;for(const k of waiting)if(!failures.has(k))outstanding++;
  const compressedErrors=[...failures.keys()].filter(k=>files.get(k)?.z).length;
  return {schema:1,plain,compressed:zipped,archived,logical:files.size,duplicates:plain+zipped-files.size,
   restored:r.restored,converted:r.compressed||0,materialized:r.materialized||0,
   pending:outstanding,done:Math.max(0,zipped-outstanding-compressedErrors-partial),unavailable:failures.size+gone.length+errors+partial,
   reasons,unexpected,discoveryErrors:errors,unsupported:!io.supported()};
 }
 function reload(){
  const current=new Map(q('SELECT * FROM sources33').all().map(r=>[r.file,r]));
  for(const e of files.values())e.saved=current.get(e.key);
 }
 return {retry(){for(const v of failures.values())v.retry=0;},discover,resolve,save,validate,fail,start,finish,health,stats,reload,files:()=>files,
  failed:k=>failures.has(k),ok:k=>failures.delete(k),waiting:()=>waiting.size,
  idle:async()=>{if(task)await task;},close(){closed=true;abort.abort();release();}};
}
module.exports={catalog,init};
