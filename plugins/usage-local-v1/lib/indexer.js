'use strict';
const io=require('./source'),{catalog}=require('./catalog');
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {initClocks,clockWriter,CLOCK_VERSION}=require('./metrics');
const {header}=require('./project');
const {initial,hash,walkFiles,parseTail,fields,SESSION_PARSER_VERSION}=require('./session-parser');
const speed=require('./speed-index');
const columns=['id','pair','thread','turn','model','ms','source','duration','basis',...fields,'issues'];
// A ledger-backed turn is authoritative. Legacy-only turns keep distinct advancing
// counters. Never let a UI replay, even after task_complete, duplicate the ledger.
const visible=`(e.source='token_usage_record' OR (
 NOT EXISTS(SELECT 1 FROM mirrors m WHERE m.pair=e.pair)
 AND NOT EXISTS(SELECT 1 FROM events l WHERE l.thread=e.thread AND l.turn=e.turn AND l.source='token_usage_record')
 AND NOT EXISTS(SELECT 1 FROM events l INDEXED BY byPair WHERE l.pair=e.pair AND l.source='token_usage_record')
 AND (e.turn IS NOT NULL OR NOT EXISTS(SELECT 1 FROM events l WHERE l.thread=e.thread AND l.source='token_usage_record' AND l.ms IS e.ms AND l.total_tokens IS e.total_tokens))))`;
function openIndex(file,timeout=5000) {
  const db=new DatabaseSync(file,{timeout});
  try {
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY;');
  db.exec('CREATE TABLE IF NOT EXISTS cursors (file TEXT PRIMARY KEY,offset INT,stamp REAL,size INT,signature TEXT,state TEXT);'+
    'CREATE TABLE IF NOT EXISTS events (file TEXT, id TEXT, pair TEXT, thread TEXT, turn TEXT, model TEXT, ms INT, source TEXT, duration INT, basis TEXT,'+
    fields.map(k=>k+' INT').join(',')+',issues TEXT, indexed INT, PRIMARY KEY(file,source,id));'+
    'CREATE INDEX IF NOT EXISTS byTurn ON events(thread,turn,source); CREATE INDEX IF NOT EXISTS byPair ON events(pair);'+
    'CREATE INDEX IF NOT EXISTS ledger ON events(thread,source,ms); CREATE INDEX IF NOT EXISTS byId ON events(id);'+
    'CREATE TABLE IF NOT EXISTS ends (file TEXT,thread TEXT,turn TEXT,status TEXT, PRIMARY KEY(file,thread,turn));'+
    'CREATE TABLE IF NOT EXISTS mirrors (file TEXT,pair TEXT,PRIMARY KEY(file,pair)); CREATE INDEX IF NOT EXISTS mirrorPair ON mirrors(pair);'+
    'CREATE TABLE IF NOT EXISTS scopes (file TEXT PRIMARY KEY,thread TEXT,project TEXT,label TEXT);'+
    'CREATE INDEX IF NOT EXISTS byThreadScope ON scopes(thread,project);'+
    'CREATE VIEW IF NOT EXISTS directories AS SELECT thread,MIN(project) project,MIN(label) label FROM scopes WHERE thread IS NOT NULL GROUP BY thread HAVING COUNT(DISTINCT project)=1;'+
    'CREATE TABLE IF NOT EXISTS info (key TEXT PRIMARY KEY,value TEXT);'+
    'CREATE TABLE IF NOT EXISTS records AS SELECT '+columns.join(',')+',indexed FROM events WHERE 0;'+
    'CREATE UNIQUE INDEX IF NOT EXISTS uniqueRecord ON records(id); CREATE INDEX IF NOT EXISTS d ON records(ms);'+
    'CREATE INDEX IF NOT EXISTS t ON records(thread,turn);');
  require('./accounting').init(db);
  initClocks(db);speed.init(db);require('./integrity').init(db);require('./catalog').init(db);
  return db;
  } catch (e) {db.close();throw e;}
}
function signature(file,end) {
  const fd=io.openSync(file,'r'),len=Math.min(512,end),b=Buffer.alloc(len*2);
  try {io.readSync(fd,b,0,len,0);io.readSync(fd,b,len,len,end-len);} finally {io.closeSync(fd);}
  return hash(b);
}
function indexer(db,home,options={}) {
  const roots=['sessions','archived_sessions'].map(n=>path.join(home,n));
  const q=s=>db.prepare(s);
  const save=q('INSERT OR REPLACE INTO cursors VALUES(?,?,?,?,?,?)');
  const add=q('INSERT OR IGNORE INTO events VALUES(?, '+columns.map(()=>'?').join(',')+',?)');
  const end=q('INSERT OR REPLACE INTO ends VALUES(?,?,?,?)');
  const seen=q("SELECT 1 FROM events WHERE file=? AND thread=? AND turn IS ? AND source='token_usage_record' LIMIT 1");
  const meta=q('INSERT OR REPLACE INTO info VALUES(?,?)');
  const remember=q('INSERT OR IGNORE INTO mirrors VALUES(?,?)');
  const mirrored=q('SELECT 1 FROM mirrors WHERE pair=? LIMIT 1');
  const resetClock=['clockTurns','clockItems','clockRequests'].map(t=>q('DELETE FROM '+t+' WHERE file=?'));
  const writer=clockWriter(db);
  speed.init(db); // A legacy writer can supply an already-open pre-3.1 connection.
  const registry=catalog(db,roots,options);
  const accounts=require('./accounting').account(db);
  const audit=require('./integrity').monitor(db,options.adapter);
  const pending=speed.backfill(db,signature);
  const extra=require('./extension').active(db,signature,home,!!options.fixed);
  let more=true,retryAfter=0;
  function advance(){
    if(Date.now()<retryAfter)return;
    const task=pending.batch(known);
    more=task.pending>0;
    retryAfter=task.errors?Date.now()+45000:0;
  }
  const staleClock=prev=>{
    const s=JSON.parse(prev.state);
    return s.clockV!==CLOCK_VERSION||s.clockOffset!==prev.offset;
  };
  const scope=q('INSERT OR REPLACE INTO scopes VALUES(?,?,?,?)');
  const hasScope=q('SELECT 1 FROM scopes WHERE file=?');
  function mapFile(key,f,end,thread){
    const proj=header(f,end,thread);
    scope.run(key,thread,proj?.key??null,proj?.label??null);
  }
  const refreshSQL='INSERT OR IGNORE INTO records SELECT '+columns.join(',')+',indexed FROM events e WHERE ';
  const priority=" ORDER BY (source='token_usage_record') DESC, indexed";
  // Compute visibility in RAM, then write *only* newly visible rows and
  // superseded legacy snapshots. A long thread should not rewrite its history
  // for every append. Confirmed history is protected from replacement.
  db.exec('DROP TABLE IF EXISTS temp.delta;CREATE TEMP TABLE delta AS SELECT * FROM records WHERE 0;CREATE UNIQUE INDEX temp.deltaId ON delta(id)');
  const update=q(refreshSQL.replace('INTO records','INTO delta')+'e.thread=? AND '+visible+priority);
  const resetDelta=q('DELETE FROM delta');
  const clear=q('DELETE FROM records WHERE thread=? AND NOT EXISTS (SELECT 1 FROM delta d WHERE d.id=records.id AND d.source=records.source)');
  const commitDelta=q('INSERT OR IGNORE INTO records SELECT * FROM delta d WHERE NOT EXISTS (SELECT 1 FROM records r WHERE r.id=d.id)');
  let known=new Map(),dirty=true,lastScan=0,lastStat=0,lastStatus=null,watching=false;
  const watchers=new Map(),rootIds=new Map(),touched=new Set();
  const watchKey=f=>process.platform==='win32'?f.toLowerCase():f;
  const identity=q('SELECT thread,turn,ms,input_tokens,cached_input_tokens,output_tokens,reasoning_output_tokens,total_tokens FROM records WHERE id=?');
  const eventsFor=q('SELECT id FROM events WHERE file=? AND source=?');
  const recordFor=q('SELECT id FROM events WHERE file=? AND id=? AND source=?');
  // V3.2 did not retain a middle hash. A format change on that first pass
  // must reproduce the stored usage identities, values, line count and scope.
  function verifyLegacy(key,f,prev){
    const s=initial(f),a=JSON.parse(prev.state),ids=new Set();
    const pos=parseTail(f,0,prev.offset,s,r=>{
      if(r.mirror)return false;
      if(r.source==='token_usage_record'){
        if(!recordFor.get(key,r.id,r.source))throw io.fault('conflict');
        const was=identity.get(r.id);
        if(was&&Object.keys(was).some(k=>was[k]!==r[k]))throw io.fault('conflict');
        ids.add(r.id);
      }
      return true;
    },()=>{});
    if(s.line!==a.line||s.thread!==a.thread||s.bad!==a.bad||pos!==prev.offset||
       eventsFor.all(key,'token_usage_record').some(x=>!ids.has(x.id)))throw io.fault('conflict');
    const saved=q('SELECT project FROM scopes WHERE file=?').get(key);
    if(saved&&saved.project!==(header(f,prev.offset,s.thread)?.key??null))throw io.fault('conflict');
  }
  function prefix(a,prev){
    const {e,f,st,format}=a,record=e.saved;
    if(!prev)return;
    if(st.size<prev.offset||signature(f,prev.offset)!==prev.signature)throw io.fault('conflict');
    if(!record){
      if(format==='zstd'||st.size!==prev.size&&st.size<=prev.offset)verifyLegacy(e.key,f,prev);
      return;
    }
    const saved=JSON.parse(record.proof);
    const append=record.format==='plain'&&format==='plain'&&record.identity===st.dev&&
      st.size>record.logical&&record.physical===e.physical&&record.offset===prev.offset;
    if(record.offset>prev.offset||io.proof(f,record.offset,append?saved:null).digest!==saved.digest)
      throw io.fault('conflict');
    return saved;
  }
  function syncRoots(){
    for(const dir of roots){
      let id;
      try{
        const st=fs.lstatSync(dir,{throwIfNoEntry:false,bigint:true});
        if(st?.isDirectory())id=st.dev+'-'+st.ino;
      }catch{dirty=true;continue;}
      if(rootIds.get(dir)===id)continue;
      dirty=true;
      watchers.get(dir)?.close();watchers.delete(dir);rootIds.set(dir,id);
      if(id)try{
        const w=fs.watch(dir,{recursive:true},(type,name)=>{
          if(type==='rename'||!name)dirty=true;
          else touched.add(watchKey(path.join(dir,name)));
        });
        w.on('error',()=>{dirty=true;w.close();if(watchers.get(dir)===w)watchers.delete(dir);});
        watchers.set(dir,w);
      }catch{}
    }
  }
  function watch(){watching=true;syncRoots();}
  let backlog=false,remaining=0;
  function tick(force=false,interval=45000){
    const startCheck=Date.now();
    if(watching)syncRoots();
    const uncovered=watching&&roots.some(dir=>rootIds.get(dir)&&!watchers.has(dir));
    const full=force||dirty||startCheck-lastScan>=(uncovered?2800:interval)||startCheck<lastScan;
    if(full){registry.discover();lastScan=startCheck;dirty=false;}
    const scan=full||backlog||!watchers.size||startCheck-lastStat>=2600||registry.waiting()>0;
    if(!scan&&!touched.size&&lastStatus&&!lastStatus.errors){
      const advancing=more;if(more)advance();extra.step(known,advancing);
      lastStatus={...lastStatus,startCheck,checked:Date.now(),elapsed:Date.now()-startCheck};
      if(!lastStatus.bad&&!lastStatus.sources.pending&&!lastStatus.sources.catchingUp)lastStatus.synced=lastStatus.checked;
      return {...lastStatus,bytes:0,changed:0};
    }
    lastStat=startCheck;touched.clear();backlog=false;remaining=0;
    const needs=registry.start(),files=registry.files(),candidates=[],modified=new Set(),addedIds=new Map(),migration=[];
    for(const key of accounts.needs())needs.add(key);
    for(const key of audit.needs())needs.add(key);
    const cursors=new Map(q('SELECT * FROM cursors').all().map(x=>[x.file,x]));
    known=new Map();
    for(const e of files.values()){
      const prev=cursors.get(e.key);
      try{
        const backfill=prev&&staleClock(prev);
        const r=registry.resolve(e,prev,needs.has(e.key)||backfill);
        if(!r)continue;
        if(r.f)known.set(e.key,r.f);
        if(!r.stable)candidates.push({...r,key:e.key,prev,backfill});
        else if(prev&&!hasScope.get(e.key)&&r.f)migration.push({key:e.key,f:r.f,prev});
      }catch(err){registry.fail(e.key,err.kind||'unreadable',e.ver);}
    }
    // Process live changes first. Bound a cold pass to whole-file commits.
    candidates.sort((a,b)=>Number(!!b.prev&&b.st.size>b.prev.size)-Number(!!a.prev&&a.st.size>a.prev.size));
    const previous=lastStatus||{},priorCount=q('SELECT COUNT(*) n FROM records').get().n;
    let changed=0,bytes=0,reanalyzed=0,migrationBytes=0,now=Date.now();
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const {key,f,prev} of migration)mapFile(key,f,prev.offset,JSON.parse(prev.state).thread);
      for(const a of candidates){
        if(options.budget&&changed&&Date.now()-now>=options.budget&&a.format==='plain'&&!a.awaiting){
          backlog=true;remaining++;continue;
        }
        let {key,prev,f,st,e}=a;
        db.exec('SAVEPOINT singleFile');
        try{
          let prior;
          try{prior=prefix(a,prev);}catch(error){
            if(error.kind!=='conflict'||e.key===e.physical||cursors.has(e.physical))throw error;
            // A different source at an archive candidate must not erase the absent original.
            registry.fail(e.key,'conflict',e.ver);
            prev=null;key=e.physical;known.set(key,f);
          }
          const append=!!prev,state=append?JSON.parse(prev.state):initial(f),start=append?prev.offset:0;
          a.priorFormat=prev?'plain':null;
          const clock=writer(key);
          if(append&&staleClock(prev)){
            pending.reset(key);extra.reset(key);
            // One historical pass, no insert/replace of usage, IDs or legacy timing.
            for(const stmt of resetClock)stmt.run(key);
            const t=initial(f);
            if(parseTail(f,0,start,t,()=>false,()=>{},clock.observe,true)!==start||t.thread!==state.thread)throw Error('clock cursor');
            state.clock=t.clock;state.clockBad=t.clockBad;
            reanalyzed++;migrationBytes+=start;
          }
          const emit=r=>{
            // Save only the hash of a mirrored cumulative UI snapshot. Hours
            // later the same counter can be replayed under a different turn.
            if(r.mirror){
              if(r.pair && remember.run(key,r.pair).changes)modified.add(r.thread);
              return false;
            }
            if(r.source==='token_count' && r.pair && mirrored.get(r.pair))return false;
            const inserted=add.run(key,...columns.map(c=>r[c]??null),Date.now()).changes;
            if(inserted){
              modified.add(r.thread);
              if(a.format==='zstd'&&!identity.get(r.id)&&!addedIds.has(r.id))addedIds.set(r.id,key);
            }
            return inserted && (r.source==='token_usage_record'||!seen.get(key,r.thread,r.turn));
          };
          const review=audit.begin(key,f,start,emit,e.saved);
          const finishAccount=accounts.begin(key,f,start,review.hook);
          const offset=parseTail(f,start,st.size,state,emit,(thread,turn,status)=>end.run(key,thread,turn,status),clock.observe,false,review.hook);
          review.finish(offset);finishAccount(state,offset);
          clock.flush();
          state.clockV=CLOCK_VERSION;state.clockOffset=offset;
          if(!append||!prev.offset||!hasScope.get(key))mapFile(key,f,offset,state.thread);
          if(a.format==='zstd'&&offset!==st.size)throw io.fault('partial');
          if(a.format==='zstd'&&state.bad>(prev?JSON.parse(prev.state).bad:0))throw io.fault('invalid');
          const proof=io.proof(f,offset,prior);
          registry.validate(a);
          if(!prev||offset!==prev.offset||a.backfill||prev.size!==st.size||prev.stamp!==st.stamp)
            save.run(key,offset,st.stamp,st.size,signature(f,offset),JSON.stringify(state));
          registry.save(a,key,offset,proof,0);
          db.exec('RELEASE singleFile');changed++;bytes+=st.size-start;
          if(a.conflict)registry.fail(key,'conflict',e.ver);else registry.ok(key);
        }catch(err){
          db.exec('ROLLBACK TO singleFile; RELEASE singleFile');
          if([5,6].includes(err.errcode))throw err;
          if(options.strict)throw err;
          if(err.kind==='conflict'&&prev&&a.format==='plain'&&!e.z){
            // A copy with a different header makes the thread's directory ambiguous.
            const thread=JSON.parse(prev.state).thread;
            if(q('SELECT 1 FROM scopes WHERE thread=? AND file<>?').get(thread,key)&&header(f,st.size,thread))mapFile(key,f,st.size,thread);
          }
          registry.fail(e.key,err.kind||'unreadable',e.ver);
        }
      }
      const gone=[];
      for(const c of cursors.values()){
        if(files.has(c.file))continue;
        const source=q('SELECT proof FROM sources33 WHERE file=?').get(c.file);
        const same=source&&q('SELECT file FROM sources33 WHERE proof=? AND offset=? AND file<>?').all(source.proof,c.offset,c.file);
        if(c.offset&&same?.some(x=>files.has(x.file)&&!registry.failed(x.file)))continue;
        gone.push(c);
      }
      if(changed){
        // A late ledger can be in another file and a different thread.
        // Replace the lower authority atomically, even when its owner was not touched.
        const promote=q("DELETE FROM records WHERE source='token_count' AND id IN (SELECT id FROM events WHERE thread=? AND source='token_usage_record')");
        for(const id of modified){
          promote.run(id);
          resetDelta.run();update.run(id);clear.run(id);commitDelta.run();
        }
        const newlyVisible=new Map();
        for(const [id,file] of addedIds)if(identity.get(id))newlyVisible.set(file,(newlyVisible.get(file)||0)+1);
        for(const [file,count] of newlyVisible)q('UPDATE sources33 SET restored=restored+? WHERE file=?').run(count,file);
        meta.run('revision',String(Date.now()));
      }
      const sources=registry.health(gone);
      sources.catchingUp=remaining;
      const errors=sources.unavailable;
      // Bound the latency of a newly appended, complete event by the previous
      // stat pass and the end of this transaction. Ignore startup and migrations.
      if(changed && !full && !errors && previous.startCheck && startCheck-previous.startCheck<8000 &&
         !gone.length && candidates.every(x=>x.prev&&x.st.size>x.prev.size) &&
         q('SELECT COUNT(*) n FROM records').get().n>priorCount){
        meta.run('sample',JSON.stringify({after:previous.startCheck,through:Date.now()}));
      }
      const states=!changed&&lastStatus?[{...lastStatus,clockV:CLOCK_VERSION}]:q('SELECT state FROM cursors').all().map(x=>JSON.parse(x.state));
      const clockPending=!changed&&lastStatus?lastStatus.clockPending:states.filter(s=>s.clockV!==CLOCK_VERSION).length;
      if(!clockPending&&!errors&&(!lastStatus||changed)&&q("SELECT value FROM info WHERE key='clockVersion'").get()?.value!==String(CLOCK_VERSION))meta.run('clockVersion',String(CLOCK_VERSION));
      if(reanalyzed)meta.run('clockMigration',JSON.stringify({reanalyzed,migrationBytes,elapsed:Date.now()-now}));
      const sum=k=>states.reduce((n,s)=>n+(s[k]||0),0);
      const complete=!errors&&!sources.pending&&!remaining&&!sum('bad');
      accounts.reconcile(complete&&!sources.unexpected&&!q('SELECT 1 FROM integrity33 WHERE gaps>0 LIMIT 1').get(),
        !!(changed&&!lastStatus),!!(sources.pending||remaining));
      const status={startCheck,clockPending,checked:Date.now(),files:files.size,errors,bad:sum('bad'),
        excluded:sum('excluded'),inherited:sum('inherited'),elapsed:Date.now()-startCheck,sources};
      const stored=lastStatus||JSON.parse(q("SELECT value FROM info WHERE key='status'").get()?.value||'{}');
      status.synced=complete?status.checked:(stored.synced||null);
      if(changed||migration.length||errors!==stored.errors||JSON.stringify(sources)!==JSON.stringify(stored.sources))meta.run('status',JSON.stringify(status));
      db.exec('COMMIT');lastStatus=status;
      if(changed)registry.reload();
      const advancing=changed||more||full||needs.size;
      if(advancing){try{advance();}catch{more=true;retryAfter=Date.now()+45000;}}
      extra.step(known,advancing);
      registry.finish();
      if(backlog||sources.pending&&changed)options.notify?.();
      return {...status,changed,bytes};
    }catch(err){if(db.isTransaction)db.exec('ROLLBACK');dirty=true;throw err;}
  }
  async function drain(){
    let s,total=0,ms=0,maxBatch=0,steps=0;
    const t=performance.now();
    do{
      if(++steps>Math.max(3000,registry.files().size*4+100))throw Error('Recovery did not settle');
      const start=performance.now();
      s=tick(steps===1);total+=s.bytes;
      maxBatch=Math.max(maxBatch,performance.now()-start);
      await registry.idle();
      if(options.progress)options.progress(s);
    }while(s.sources.pending||backlog||(!s.errors&&(more||q('SELECT 1 FROM queue32 LIMIT 1').get()||
      q('SELECT 1 FROM cursors a LEFT JOIN cursor32 b USING(file) WHERE a.offset IS NOT b.offset OR a.signature IS NOT b.signature LIMIT 1').get())));
    ms=performance.now()-t;
    return {...s,total,ms,maxBatch,steps,...registry.stats,...audit.stats,...accounts.stats};
  }
  return {tick,watch,drain,recheck(){registry.retry();extra.retry();dirty=true;},audit:audit.stats,stats:registry.stats,close:()=>{
    registry.close();watching=false;watchers.forEach(w=>w.close());watchers.clear();rootIds.clear();
  }};
}
module.exports={openIndex,indexer,signature};
