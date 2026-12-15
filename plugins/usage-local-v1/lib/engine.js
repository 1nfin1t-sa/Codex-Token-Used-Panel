'use strict';
// Only loaded inside the on-demand Worker. One writer per source home.
// Every acquisition creates a fresh indexer and reloads committed cursors.
const fs=require('node:fs'), path=require('node:path');
const {build:workerBuild}=require('../package.json');
const {DatabaseSync}=require('node:sqlite');
const {indexer,openIndex}=require('./indexer');
const {snapshots}=require('./snapshots');
const {prepare}=require('./paths');
// Opt-in handoff only. Discovery and ordinary installations never signal
// another writer. Both guards are installed by the verified local migration.
const transition='usage-local-v1 2.1.0 -> 3.0.0\n';
function handoff(dir){
  const owned=name=>{
    const file=path.join(dir,name),st=fs.lstatSync(file,{throwIfNoEntry:false});
    return st?.isFile()&&st.nlink===1&&st.size===transition.length&&fs.readFileSync(file,'utf8')===transition;
  };
  if(!owned('v3-handoff')||!owned('maintenance'))return;
  try{fs.writeFileSync(path.join(dir,'paused'),transition,{flag:'wx',mode:0o600});}
  catch(e){if(e.code!=='EEXIST'||!owned('paused'))throw e;}
}
function engine(loc){
  prepare(loc);
  let lock,writer,feed,reader,get,status,failed=false,interval,lastPulse=0,checkedAt=0,started=false;
  const pulse=path.join(loc.data,'checked-v33');
  let pendingTick,lastCheck=0;
  function wake(){
    if(!pendingTick)pendingTick=setImmediate(()=>{
      pendingTick=null;
      if(!lock||!feed)return;
      if(closed())close();else tick();
    });
  }
  const closed=()=>fs.existsSync(path.join(loc.data,'v3-disabled'));
  function releaseReader(){
    get=null;reader?.close();reader=null;
  }
  function release(){
    clearInterval(interval);interval=null;clearImmediate(pendingTick);pendingTick=null;
    feed?.close();feed=null;
    writer?.close();writer=null;
    lock?.close();lock=null;status=null;
  }
  function close(){releaseReader();release();}
  function claim(){
    if(lock)return;
    const guard=new DatabaseSync(loc.writer,{timeout:0});
    try{guard.exec('BEGIN EXCLUSIVE');}
    catch(e){guard.close();if([5,6].includes(e.errcode))return;throw e;}
    lock=guard;
    try{
      if(closed()){release();return;}
      releaseReader();
      writer=openIndex(loc.file,350);
      require('./source').cleanup(loc.data);
      feed=indexer(writer,loc.home,{budget:85,notify:wake});
      feed.watch();
      interval=setInterval(()=>{if(closed()){close();return;}tick();},1400);
      interval.unref();
    }catch(e){release();throw e;}
  }
  function tick(){
    try{
      status=feed.tick(false,45000);
      checkedAt=Date.now();failed=false;
      // Timestamp only. The exclusive SQLite lock, never this timestamp,
      // determines ownership. No repeated DB writes for unmodified input.
      if(checkedAt-lastPulse>=3200||lastPulse>checkedAt||status.changed||!lastPulse){
        let fd;
        try{
          if(!fs.existsSync(pulse))fs.closeSync(fs.openSync(pulse,'wx',0o600));
          const st=fs.lstatSync(pulse);
          if(!st.isFile()||st.nlink!==1)throw Error('Invalid marker');
          fd=fs.openSync(pulse,'r+');
          fs.futimesSync(fd,new Date(),new Date(checkedAt));lastPulse=checkedAt;
        }finally{if(fd!==undefined)fs.closeSync(fd);}
      }
    }catch{failed=true;}
  }
  function read(args,thread){
    if(closed()){close();return {phase:'disabled'};}
    try{
      if(!started){handoff(loc.data);started=true;}
      if(!lock)claim();
      if(closed()){close();return {phase:'disabled'};}
      const {recheck,...params}=args;
      if(feed&&recheck&&(Date.now()-lastCheck>=5000||lastCheck>Date.now())){
        lastCheck=Date.now();feed.recheck();tick();
      }
      if(feed&&(!status||Date.now()-checkedAt>1850||Date.now()<checkedAt))tick();
      if(!get){
        if(!fs.existsSync(loc.file))return {phase:'indexing'};
        reader=new DatabaseSync(loc.file,{readOnly:true,timeout:250});
        reader.exec('PRAGMA query_only=ON;PRAGMA temp_store=MEMORY;PRAGMA cache_size=-8192');
        if(!reader.prepare("SELECT 1 FROM sqlite_master WHERE name='timing32'").get()){
          releaseReader();return {phase:'prior-writer'};
        }
        get=snapshots(reader);
      }
      const view=get(params,new Date(),thread);
      if(!view.status?.checked&&!status?.checked)return {phase:'indexing'};
      const shared=fs.statSync(pulse,{throwIfNoEntry:false})?.mtimeMs;
      if(!lock&&(!view.status?.sources||!shared||Date.now()-shared>8500&&fs.statSync(path.join(loc.data,'checked-v3'),{throwIfNoEntry:false})?.mtimeMs>shared))return {phase:'prior-writer'};
      const checked=Math.floor(status?.checked||shared||view.status.checked||0);
      const current={...view.status,...(status||{}),checked};
      const stale=Date.now()-checked;
      return {initialProject:null,...view,status:current,ready:!failed&&!!(lock||shared)&&!current.errors&&stale>=-50&&stale<8500,
        workerBuild,uiMs:1700,frameSupport:true,engine:'3.3.0',role:lock?'writer':'reader'};
    }catch(e){
      releaseReader();
      if(![5,6].includes(e.errcode))release();
      return {phase:[5,6].includes(e.errcode)?'busy':'unavailable'};
    }
  }
  return {read,close};
}
module.exports={engine,transition};
