'use strict';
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
  initClocks(db);speed.init(db);
  return db;
  } catch (e) {db.close();throw e;}
}
function signature(file,end) {
  const fd=fs.openSync(file,'r'),len=Math.min(512,end),b=Buffer.alloc(len*2);
  try {fs.readSync(fd,b,0,len,0);fs.readSync(fd,b,len,len,end-len);} finally {fs.closeSync(fd);}
  return hash(b);
}
function indexer(db,home) {
  const roots=['sessions','archived_sessions'].map(n=>path.join(home,n));
  const q=s=>db.prepare(s);
  const old=q('SELECT * FROM cursors WHERE file=?');
  const save=q('INSERT OR REPLACE INTO cursors VALUES(?,?,?,?,?,?)');
  const add=q('INSERT OR IGNORE INTO events VALUES(?, '+columns.map(()=>'?').join(',')+',?)');
  const end=q('INSERT OR REPLACE INTO ends VALUES(?,?,?,?)');
  const seen=q("SELECT 1 FROM events WHERE file=? AND thread=? AND turn IS ? AND source='token_usage_record' LIMIT 1");
  const meta=q('INSERT OR REPLACE INTO info VALUES(?,?)');
  const remember=q('INSERT OR IGNORE INTO mirrors VALUES(?,?)');
  const mirrored=q('SELECT 1 FROM mirrors WHERE pair=? LIMIT 1');
  const resetClock=['clockTurns','clockItems','clockRequests'].map(t=>q('DELETE FROM '+t+' WHERE file=?'));
  const remove=[...resetClock,...['cursors','events','ends','mirrors','scopes'].map(t=>q('DELETE FROM '+t+' WHERE file=?'))];
  const writer=clockWriter(db);
  speed.init(db); // A legacy writer can supply an already-open pre-3.1 connection.
  const pending=speed.backfill(db,signature);
  const extra=require('./extension').active(db,signature,home);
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
  const refresh=q(refreshSQL+visible+priority);
  // Compute visibility in RAM, then write *only* newly visible rows and
  // superseded legacy snapshots. A long thread should not rewrite its history
  // for every append. File replacements still use the authoritative rebuild.
  db.exec('CREATE TEMP TABLE delta AS SELECT * FROM records WHERE 0;CREATE UNIQUE INDEX temp.deltaId ON delta(id)');
  const update=q(refreshSQL.replace('INTO records','INTO delta')+'e.thread=? AND '+visible+priority);
  const resetDelta=q('DELETE FROM delta');
  const clear=q('DELETE FROM records WHERE thread=? AND NOT EXISTS (SELECT 1 FROM delta d WHERE d.id=records.id AND d.source=records.source)');
  const commitDelta=q('INSERT OR IGNORE INTO records SELECT * FROM delta d WHERE NOT EXISTS (SELECT 1 FROM records r WHERE r.id=d.id)');
  let known=new Map(),dirty=true,lastScan=0,failed=0,lastStatus=null,watching=false;
  const watchers=new Map(),rootIds=new Map();
  const touched=new Set();
  const watchKey=f=>process.platform==='win32'?f.toLowerCase():f;
  // A missing tree is not evidence of deletion. Retain the committed rows
  // unless the same source is already indexed under a new archive path.
  let missing=[];
  const missingFiles=()=>q('SELECT file,offset,signature FROM cursors').all().filter(x=>!known.has(x.file));
  function relocated(item){
    if(!item.offset)return false;
    const copies=q('SELECT file FROM cursors WHERE offset=? AND file<>? AND signature=?').all(item.offset,item.file,item.signature);
    // Same length and edge hashes alone do not prove an archive move.
    // Never discard an indexed request, scope or timing row on that basis.
    // Only use constant table names. Compare every persisted field except
    // the source path key and local ingestion time.
    return copies.some(x=>known.has(x.file)&&
      ['events','ends','mirrors','scopes','clockTurns','clockRequests','clockItems'].every(t=>{
        const cols=q('PRAGMA table_info('+t+')').all().map(r=>r.name)
          .filter(n=>n!=='file'&&n!=='indexed').map(n=>'"'+n.replaceAll('"','""')+'"').join(',');
        const select='SELECT '+cols+' FROM '+t+' WHERE file=?';
        return !q('SELECT 1 FROM ('+select+' EXCEPT '+select+') LIMIT 1').get(item.file,x.file);
      }));
  }
  let lastStat=0;
  function discover() {
    const list=new Map(); let errors=0;
    for(const dir of roots){
      if(!fs.existsSync(dir))continue;
      if(fs.lstatSync(dir).isSymbolicLink()){errors++;continue;}
      for(const f of walkFiles(dir,n=>/^rollout-[\w.-]+\.jsonl$/i.test(path.basename(n)),[],()=>errors++))
        list.set(hash(SESSION_PARSER_VERSION+'|'+f),f);
    }
    if(!errors)known=list;
    else for(const [k,f] of list)known.set(k,f);
    failed=errors;lastScan=Date.now();dirty=false;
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
  function tick(force=false,interval=45000){
    if(watching)syncRoots();
    const uncovered=watching&&roots.some(dir=>rootIds.get(dir)&&!watchers.has(dir));
    const full=force||dirty||Date.now()-lastScan>=(uncovered?2800:interval)||Date.now()<lastScan;
    if(full)discover();
    let errors=failed,changed=0,bytes=0;
    const startCheck=Date.now();
    const candidates=[],modified=new Set(),migration=[];
    const scan=full||!watchers.size||startCheck-lastStat>=2600;
    if(scan)lastStat=startCheck;
    let rebuild=false;
    for(const [key,f] of known){
      if(!scan&&!touched.has(watchKey(f)))continue;
      try{
        const st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink()){errors++;continue;}
        const prev=old.get(key);
        if(!prev||st.size!==prev.size||st.mtimeMs!==prev.stamp)candidates.push({key,f,st,prev});
        else if(full&&staleClock(prev))candidates.push({key,f,st,prev,backfill:true});
        else if(full&&!hasScope.get(key))migration.push({key,f,prev});
      }catch{dirty=true;errors++;}
    }
    touched.clear();
    if(full)missing=missingFiles();
    const gone=full&&!errors&&known.size?missing:[];
    const now=Date.now();
    if(!candidates.length&&!gone.length&&!migration.length&&!missing.length&&lastStatus&&!errors&&!lastStatus.errors&&!full){
      const advancing=more;
      if(more)advance();
      extra.step(known,advancing);
      lastStatus={...lastStatus,startCheck,checked:now,elapsed:now-startCheck};
      return {...lastStatus,changed:0,bytes:0};
    }
    const previous=lastStatus||{};
    const priorCount=q('SELECT COUNT(*) n FROM records').get().n;
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const {key,f,prev} of migration)mapFile(key,f,prev.offset,JSON.parse(prev.state).thread);
      let reanalyzed=0,migrationBytes=0;
      for(const {key,f,st,prev,backfill} of candidates){
        db.exec('SAVEPOINT singleFile');
        try {
          const append=prev && (backfill||prev.size<st.size) && prev.offset<=st.size && signature(f,prev.offset)===prev.signature;
          const state=append?JSON.parse(prev.state):initial(f), start=append?prev.offset:0;
          if(prev&&!append){pending.reset(key);extra.reset(key);rebuild=true;for(const stmt of remove)stmt.run(key);}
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
          const offset=parseTail(f,start,st.size,state,r=>{
            // Save only the hash of a mirrored cumulative UI snapshot. Hours
            // later the same counter can be replayed under a different turn.
            if(r.mirror){
              if(r.pair && remember.run(key,r.pair).changes)modified.add(r.thread);
              return false;
            }
            if(r.source==='token_count' && r.pair && mirrored.get(r.pair))return false;
            const inserted=add.run(key,...columns.map(c=>r[c]??null),Date.now()).changes;
            if(inserted)modified.add(r.thread);
            return inserted && (r.source==='token_usage_record'||!seen.get(key,r.thread,r.turn));
          },(thread,turn,status)=>end.run(key,thread,turn,status),clock.observe);
          clock.flush();
          state.clockV=CLOCK_VERSION;state.clockOffset=offset;
          if(prev&&!append&&(!offset||state.bad>0&&!state.header))throw Error('incomplete replacement');
          if(!append||!prev.offset||!hasScope.get(key))mapFile(key,f,offset,state.thread);
          save.run(key,offset,st.mtimeMs,st.size,signature(f,offset),JSON.stringify(state));
          db.exec('RELEASE singleFile');changed++;bytes+=st.size-start;
        }catch{db.exec('ROLLBACK TO singleFile; RELEASE singleFile');errors++;}
      }
      if(gone.length){
        for(const item of gone){
          if(!relocated(item))continue;
          for(const stmt of remove)stmt.run(item.file);
          changed++;
        }
        missing=missingFiles();
      }
      errors+=missing.length;
      if(changed){
        if(rebuild||gone.length||modified.size>10){
          db.exec('DELETE FROM records');refresh.run();
        }else for(const id of modified){
          resetDelta.run();update.run(id);clear.run(id);commitDelta.run();
        }
        meta.run('revision',String(Date.now()));
      }
      // Bound the latency of a newly appended, complete event by the previous
      // stat pass and the end of this transaction. Ignore startup and migrations.
      if(changed && !full && !errors && previous.startCheck && startCheck-previous.startCheck<8000 &&
         !gone.length && candidates.every(x=>x.prev&&x.st.size>x.prev.size) &&
         q('SELECT COUNT(*) n FROM records').get().n>priorCount){
        meta.run('sample',JSON.stringify({after:previous.startCheck,through:Date.now()}));
      }
      const states=q('SELECT state FROM cursors').all().map(x=>JSON.parse(x.state));
      const clockPending=states.filter(s=>s.clockV!==CLOCK_VERSION).length;
      if(!clockPending&&!errors&&(!lastStatus||changed)&&q("SELECT value FROM info WHERE key='clockVersion'").get()?.value!==String(CLOCK_VERSION))meta.run('clockVersion',String(CLOCK_VERSION));
      if(reanalyzed)meta.run('clockMigration',JSON.stringify({reanalyzed,migrationBytes,elapsed:Date.now()-now}));
      const sum=k=>states.reduce((n,s)=>n+s[k],0);
      const status={startCheck,clockPending,checked:Date.now(),files:known.size,errors:errors+(!known.size&&states.length?1:0),bad:sum('bad'),
        excluded:sum('excluded'),inherited:sum('inherited'),elapsed:Date.now()-now};
      const stored=lastStatus||JSON.parse(q("SELECT value FROM info WHERE key='status'").get()?.value||'{}');
      if(changed||migration.length||status.errors!==stored.errors)meta.run('status',JSON.stringify(status));
      db.exec('COMMIT');lastStatus=status;
      const advancing=changed||more||full;
      if(advancing){try{advance();}catch{more=true;retryAfter=Date.now()+45000;}}
      extra.step(known,advancing);
      return {...status,changed,bytes};
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return {tick,watch,close:()=>{
    watching=false;watchers.forEach(w=>w.close());watchers.clear();rootIds.clear();
  }};
}
module.exports={openIndex,indexer,signature};
