'use strict';
// Only this plugin's section, its isolated cache and receipted files are managed.
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {join,resolve,dirname}=path,{DatabaseSync}=require('node:sqlite');
const slug='usage-local-v1',market='local-usage-v1',identity=slug+'@'+market;
const v1='usage-local-v1.0.0',v2='usage-local-v2.0.0';
const root=resolve(process.env.LOCALAPPDATA,'CodexUsageMonitor'),data=join(root,'data');
const receipt=join(root,'install.json'),backup=join(root,'backup-v1');
const home=resolve(process.env.CODEX_HOME||join(os.homedir(),'.codex'));
const cfg=join(home,'config.toml'),cache=join(home,'plugins','cache',market,slug,'local');
const projectFiles={config:'.codex\\config.toml',market:'.agents\\plugins\\marketplace.json',plugin:'plugins\\usage-local-v1\\plugin.json',mcp:'plugins\\usage-local-v1\\mcp.json'};
const reg='[marketplaces.'+market+']\nsource_type = "local"\nsource = '+JSON.stringify(join(root,'marketplace'))+'\n';
const enabled='[plugins."'+identity+'"]\nenabled = true\n';
const header='# Local Token Usage 2.0 (managed)\n',boundary='# End Local Token Usage\n';
const json=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
function check(ok,detail){if(!ok)throw Error(detail);}
function plain(file){
  for(let p=resolve(file);dirname(p)!==p;p=dirname(p)){
    let stat;
    try{stat=fs.lstatSync(p);}catch(e){if(e.code==='ENOENT')continue;throw e;}
    check(!stat.isSymbolicLink()&&(!stat.isFile()||stat.nlink===1),'Linked path refused');
  }
  return file;
}
function within(base,name){
  const file=resolve(base,name);
  check(file.startsWith(resolve(base)+path.sep)&&!name.includes(':'),'Invalid relative path');
  return plain(file);
}
function tree(dir){
  if(!fs.existsSync(plain(dir)))return [];
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    const f=within(dir,e.name);
    check(e.isFile()||e.isDirectory(),'Unsupported entry');
    return e.isFile()?[e.name]:tree(f).map(n=>join(e.name,n));
  });
}
function put(file,b,expected){
  plain(file);fs.mkdirSync(dirname(file),{recursive:true});
  const tmp=file+'.tmp-'+crypto.randomUUID();
  fs.writeFileSync(tmp,b,{flag:'wx'});
  try{
    if(expected!==undefined)check(fs.existsSync(file)?hash(file)===expected:expected===null,'Concurrent change, cancelled');
    fs.renameSync(tmp,file);
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function save(file,val){put(file,JSON.stringify(val,null,2)+'\n');}
function copy(a,b){if(!fs.existsSync(b)||hash(a)!==hash(b))put(b,fs.readFileSync(plain(a)));}
function drop(base,rel,expected){
  const target=within(base,rel);
  if(!fs.existsSync(target))return;
  if(expected)check(hash(target)===expected,'File was modified, refused removal: '+rel);
  fs.unlinkSync(target);
  for(let p=dirname(target);p!==resolve(base)&&p.startsWith(resolve(base)+path.sep);p=dirname(p)){
    if(fs.readdirSync(p).length)break;
    fs.rmdirSync(p);
  }
}
function textConfig(){
  plain(cfg);
  if(!fs.existsSync(cfg))return {s:'',before:null};
  const b=fs.readFileSync(cfg),s=b.toString('utf8');
  check(Buffer.from(s).equals(b),'User settings must be lossless UTF-8');
  return {s,before:crypto.createHash('sha256').update(b).digest('hex').toUpperCase()};
}
const pluginRx=/^\[plugins\."usage-local-v1@local-usage-v1"\][ \t]*\r?\n[ \t]*enabled[ \t]*=[ \t]*(true|false)[ \t]*(?:\r?\n|$)/m;
function planConfig(){
  const {s,before}=textConfig();
  const previous=s.match(pluginRx)?.[0]||'';
  check(!s.includes(header.trim())&&!/^\s*\[marketplaces\.["']?local-usage-v1/m.test(s),'Existing registration retained, check configuration');
  check(previous||!s.includes(identity),'Unrecognized plugin entry');
  check(!previous||!previous.includes('false'),'Disabled user plugin was preserved');
  check(!/^\s*\[mcp_servers\.["']?usage-local-v1/m.test(s),'Existing server retained');
  const block=(s&&!s.endsWith('\n')?'\n':'')+header+reg+(previous?'':enabled)+boundary;
  return {before,previous,block,existed:before!==null};
}
function configChange(mode,meta,preview=false){
  const {s,before}=textConfig();
  let next=s;
  if(mode==='apply'){
    check(before===meta.before,'User settings changed since preflight');
    next+=meta.block;
  }else if(mode==='rollback'||mode==='remove'){
    const norm=meta.block.replace(/^\n/,'');
    const candidate=s.includes(meta.block)?meta.block:s.includes(norm)?norm:null;
    if(candidate)next=s.replace(candidate,'');
    else{
      // Codex may have rewritten whitespace/comments after a settings change.
      const lines=s.split(/(?=^\[)/m);
      const found=lines.find(x=>/^\[marketplaces\.["']?local-usage-v1["']?\]/.test(x));
      if(found){
        const entries=found.split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
        check(entries.length===3&&entries.includes('source_type = "local"')&&entries.includes('source = '+JSON.stringify(join(root,'marketplace'))),'Changed market preserved');
        next=s.replace(found,found.split(/\r?\n/).filter(x=>x.startsWith('#')&&x!==boundary.trim()).join('\n')+'\n');
      }
      next=next.replace(header,'').replace(boundary,'');
    }
    const previous=next.match(pluginRx)?.[0];
    if((mode==='remove'||!meta.previous)&&previous){
      const suffix=next.slice(next.indexOf(previous)+previous.length);
      check(!suffix.split(/(?=^\[)/m)[0].replace(/^\s*#.*$/gm,'').trim()||suffix.trimStart().startsWith('['),'Custom plugin fields retained');
      next=next.replace(previous,'');
    }else if(mode==='rollback'&&meta.previous&&previous!==meta.previous){
      next=previous?next.replace(previous,meta.previous):next+'\n'+meta.previous;
    }
    check(!next.includes('[marketplaces.'+market+']'),'Modified market retained');
  }else{
    const entry=s.match(pluginRx)?.[0];check(entry,'Missing plugin section');
    next=s.replace(entry,entry.replace(/true|false/,mode==='enable'?'true':'false'));
  }
  if(preview||next===s)return;
  if(!next&&!meta.existed){check(hash(cfg)===before,'Concurrent change');fs.unlinkSync(cfg);}
  else put(cfg,next,before);
}
function installed(){
  const item=json(plain(receipt));
  check([v1,v2].includes(item.id),'Unknown installation');
  if(item.id===v2)check(item.home===home&&item.root===root,'Different user or CODEX_HOME');
  return item;
}
function verify(item,allowMissing=false){
  for(const [rel,sum] of Object.entries(item.files)){
    const file=within(root,rel);
    if(allowMissing&&!fs.existsSync(file))continue;
    check(fs.existsSync(file)&&hash(file)===sum,'Modified component retained: '+rel);
  }
}
function verifyCache(manifest){
  for(const f of tree(cache))check(hash(within(cache,f))===manifest[f],'Unknown cache content retained');
}
function cacheOf(files){
  return Object.fromEntries(Object.entries(files).filter(([f])=>f.startsWith('cache\\')).map(([f,h])=>[f.slice(6),h]));
}
function state(){
  try{
    const r=json(plain(join(data,'run.json')));
    if(Number.isInteger(r.port)&&r.port>=1&&r.port<=65535&&/^[a-f0-9-]{36}$/.test(r.instance))return r;
  }catch{}
}
function health(r){
  return new Promise(ok=>{
    if(!r)return ok(false);
    const req=http.get({host:'127.0.0.1',port:r.port,path:'/api/health',agent:false,signal:AbortSignal.timeout(1200)},res=>{
      let b='';res.on('data',c=>{b+=c;if(b.length>1024)req.destroy(Error());});
      res.on('error',()=>ok(false));res.on('end',()=>{try{const v=JSON.parse(b);ok(v.name==='CodexUsageMonitor'&&v.instance===r.instance&&v);}catch{ok(false);}});
    });req.on('error',()=>ok(false));
  });
}
const nap=ms=>new Promise(ok=>setTimeout(ok,ms));
async function stop(){
  const r=state(),live=await health(r);
  put(join(data,'paused'),'paused');
  if(live)put(join(data,'stop-'+r.instance),'stop');
  for(let i=0;i<180;i++){
    if(!live||!fs.existsSync(join(data,'run.json'))){
      try{
        const lock=join(data,'supervisor.lock');
        if(fs.existsSync(lock))fs.closeSync(fs.openSync(plain(lock),'r+'));
        await nap(400);return;
      }catch{}
    }
    await nap(120);
  }
  throw Error('Stop not confirmed. No process was terminated.');
}
function verifyV1(item,project){
  check(resolve(item.workspace)===project,'Different V1 workspace');
  const panel=json(plain(join(data,'panel.json')));
  check(panel.cache===cache,'Different previous cache');
  for(const [k,f] of Object.entries(projectFiles))check(hash(within(project,f))===panel.hashes[k],'Project entry changed, retained: '+k);
  const previous={};
  for(const f of tree(cache)){
    if(f==='.codex-plugin\\plugin.json'){
      const m=json(within(cache,f));
      check(m.name===slug&&Object.keys(m).every(k=>['name','category','interface'].includes(k)),'Customized cache');
    }else check(['mcp.json','plugin.json'].includes(f)&&hash(within(cache,f))===panel.hashes[f==='mcp.json'?'mcp':'plugin'],'Changed V1 plugin cache retained');
    previous[f]=hash(within(cache,f));
  }
  return {panel,previous};
}
function snapshot(item,config,old){
  check(!fs.existsSync(backup),'Existing rollback snapshot preserved');
  const files={};
  function remember(file,rel){copy(file,within(backup,rel));files[rel]=hash(file);}
  if(item){
    for(const f of [...Object.keys(item.files),'install.json','data\\panel.json','data\\panel-enabled'])remember(within(root,f),join('installed',f));
    for(const f of Object.values(projectFiles))remember(within(item.workspace,f),join('project',f));
    for(const f of Object.keys(old.previous))remember(within(cache,f),join('cache',f));
    const db=new DatabaseSync(plain(join(data,'index.sqlite')),{readOnly:true,timeout:5000});
    try{
      const to=join(backup,'index.sqlite');
      db.prepare('VACUUM INTO ?').run(to);
      const copyDb=new DatabaseSync(to,{readOnly:true});
      check(copyDb.prepare('PRAGMA integrity_check').get().integrity_check==='ok','Invalid snapshot');
      copyDb.close();files['index.sqlite']=hash(to);
    }finally{db.close();}
  }
  save(join(backup,'settings.json'),{config,previous:old?.previous||{},files,workspace:item?.workspace||null});
  put(join(backup,'settings.diff'),(config.previous?'  '+config.previous:'')+config.block.split('\n').map(x=>'+ '+x).join('\n')+'\n');
}
function preflight(){
  const workspace=resolve(__dirname,'..','..'),build=join(workspace,'build');
  const p=json(join(build,'plan.json'));
  check(p.workspace===workspace&&p.home===home&&p.root===root&&p.node===process.execPath,'Mismatched build');
  const item=fs.existsSync(plain(receipt))?installed():null;
  check(item||!fs.existsSync(plain(root)),'Unknown installation directory');
  if(item)verify(item);
  const upgrade=item?.id===v1,update=item?.id===v2;
  const old=upgrade?verifyV1(item,workspace):null;
  if(!upgrade)verifyCache(update?cacheOf(item.files):{});
  const config=update?json(join(backup,'settings.json')).config:planConfig();
  if(update)configChange('rollback',config,true);
  const sources={};
  for(const [f,sum] of Object.entries(p.files)){
    const file=within(root,f);
    const src=f==='node.exe'?p.node:within(/^(cache\\|marketplace\\|LocalTokenUsage\.exe)/.test(f)?build:join(workspace,'monitor'),f);
    check(hash(src)===sum,'Rebuild required: '+f);
    check(!fs.existsSync(file)||item?.files[f]||hash(file)===sum,'Existing file not managed: '+f);
    sources[f]=src;
  }
  return {p,item,config,old,upgrade,update,sources};
}
async function deploy(){
  const {p,item,config,old,upgrade,update,sources}=preflight();
  const paused=fs.existsSync(join(data,'paused'));
  if(upgrade){
    const r=state();
    check(!r||await health(r),'Cannot confirm V1 service identity');
  }
  put(join(data,'maintenance'),'upgrade');
  await stop();
  if(!update)snapshot(item,config,old);
  for(const [f,src] of Object.entries(sources))copy(src,within(root,f));
  save(join(root,'runtime.json'),{home});
  const next={...p,id:v2,version:'2.0.0',panel:'2.1.0',speedIndex:1,upstream:'8c74ca639c7e391bc000feec8377f3a6c55120ee'};
  verify(next);
  if(!update)configChange('apply',config);
  for(const f of Object.keys(cacheOf(next.files)))copy(within(root,join('cache',f)),within(cache,f));
  verifyCache(cacheOf(next.files));
  if(upgrade)for(const [k,f] of Object.entries(projectFiles))drop(p.workspace,f,old.panel.hashes[k]);
  if(!update)put(join(data,'panel-enabled'),'enabled');
  save(receipt,next);
  if(!paused)drop(data,'paused');
  drop(data,'maintenance');
  console.log('Installed panel 2.1.0 (runtime protocol 2.0.0). Previous database retained. Managed components:',Object.keys(next.files).length);
}
function verifyRemoval(mode){
  const item=installed();check(item.id===v2,'Expected V2');
  verify(item,true);verifyCache(cacheOf(item.files));
  const snap=json(plain(join(backup,'settings.json')));
  for(const [f,sum] of Object.entries(snap.files))check(hash(within(backup,f))===sum,'Changed backup retained');
  if(mode==='rollback'){
    check(snap.workspace,'No V1 snapshot');
    for(const f of Object.values(projectFiles))check(!fs.existsSync(within(snap.workspace,f)),'Project paths now occupied. Aborted.');
  }
  configChange(mode,snap.config,true);
  const known=new Set([...Object.keys(item.files),'install.json','runtime.json','backup-v1\\settings.json','backup-v1\\settings.diff',...Object.keys(snap.files).map(f=>join('backup-v1',f))]);
  const artifacts=/^data\\(?:panel-enabled|panel\.json|paused|supervisor\.lock|startup-off|last-error\.txt|run\.json(?:\.next)?|index\.sqlite(?:-shm|-wal|-journal)?|writer\.sqlite(?:-journal)?|stage-(?:init|list|open|resource|view|data|visible-(?:light|dark|fallback|manual)-(?:fit|wide))|stop-[a-f0-9-]{36})$/;
  const all=tree(root);
  for(const f of all)check(known.has(f)||artifacts.test(f),'Unknown item retained: '+f);
  return {item,snap};
}
async function remove(mode){
  const {item,snap}=verifyRemoval(mode);
  put(join(data,'maintenance'),'stop');
  await stop();
  drop(data,'panel-enabled');
  // Allow a live stdio reader to exit and release Windows executable/DB locks.
  await nap(3600);
  configChange(mode,snap.config);
  for(const [f,sum] of Object.entries(cacheOf(item.files)))drop(cache,f,sum);
  const previous=mode==='rollback'?json(join(backup,'installed','install.json')):null;
  const keep=new Set(Object.keys(previous?.files||{}));
  for(const f of Object.keys(item.files))if(!keep.has(f)&&f!=='node.exe')drop(root,f,item.files[f]);
  drop(root,'runtime.json');
  drop(data,'maintenance');
  for(const f of tree(data)){
    if(previous&&/^index\.sqlite(?:-wal|-shm|-journal)?$/.test(f))continue;
    drop(data,f);
  }
  if(previous){
    for(const f of [...keep,'data\\panel-enabled','data\\panel.json'])copy(join(backup,'installed',f),within(root,f));
    for(const f of Object.values(projectFiles))copy(join(backup,'project',f),within(snap.workspace,f));
    for(const f of Object.keys(snap.previous))copy(join(backup,'cache',f),within(cache,f));
    copy(join(backup,'installed','install.json'),receipt);
    verify(previous);
  }else drop(root,'install.json');
  for(const f of [...Object.keys(snap.files),'settings.json','settings.diff'])drop(backup,f);
  for(const dir of [backup,data,cache,dirname(cache),dirname(dirname(cache))])if(fs.existsSync(plain(dir))&&!fs.readdirSync(dir).length)fs.rmdirSync(dir);
  console.log(previous?'V1 restored with latest index.':'Monitor removed. Original sessions untouched.');
}
async function main(action){
  if(action==='preflight'){preflight();console.log('Preflight OK');return;}
  if(action==='deploy')return deploy();
  const item=installed();check(item.id===v2,'V2 only');
  if(action==='verify'){verify(item);verifyCache(cacheOf(item.files));console.log('Component hashes verified');return;}
  if(action==='status'){const h=await health(state());console.log(JSON.stringify({alive:!!h,ready:!!h?.ready,version:h?.version,port:h?state().port:null,enabled:fs.existsSync(join(data,'panel-enabled'))}));return;}
  if(action==='stop')return stop();
  if(action==='enable'||action==='disable'){
    configChange(action);
    if(action==='enable')put(join(data,'panel-enabled'),'enabled');else drop(data,'panel-enabled');
    return;
  }
  if(action==='test-remove'||action==='test-rollback'){verifyRemoval(action.slice(5));console.log('Removal preflight OK');return;}
  if(action==='remove'||action==='rollback')return remove(action);
  throw Error('Unknown operation');
}
if(require.main===module)main(process.argv[2]).catch(e=>{console.error('Monitor:',e.message);process.exitCode=1;});
module.exports={hash,tree,save,identity,market,slug};
