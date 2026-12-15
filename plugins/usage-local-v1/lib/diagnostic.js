'use strict';
// V3.2 private reader. Only sanitized metadata leaves the projection function.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {hash}=require('./session-parser');
const stream='codex_core::stream_events_utils',parallel='codex_core::tools::parallel';
const schemaCache=new Map();
const fmt=1,cap=30000,ttl=14*86400000;
const key=(domain,...ids)=>ids.every(s=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(s))?
  hash(JSON.stringify(['usage32',domain,...ids])):null;
const fields=['turn_id','thread_id','item_id','item_type','call_id','codex.response.receive_wait_ms',
 'execution_started','dispatch_duration_ms','handler_duration_ms','total_duration_ms','tool_source','aborted'];
function project(target,b,thread,processId,sec,nano){
 if(![stream,parallel].includes(target)||typeof b!=='string'||b.length>8192||
   !Number.isSafeInteger(sec)||sec<1||!Number.isSafeInteger(nano)||nano<0||nano>=1e9)return null;
 const f=Object.create(null);
 // The names are delimited span fields. Reject conflicting copies, including
 // nested spans. Never use values supplied by tool results or model content.
 for(const m of b.matchAll(/(?:^|[\s{,:])([a-z_.]+)=(?:"([^"\r\n]{1,256})"|([A-Za-z0-9_.-]+))(?=$|[\s},:])/g)){
   const k=m[1],v=m[2]??m[3];if(!fields.includes(k))continue;
   if(k in f&&f[k]!==v)return null;f[k]=v;
 }
 const ctx=key('scope',thread,f.turn_id),proc=key('process',processId);
 if(!ctx||!proc||thread!==f.thread_id)return null;
 const w=f['codex.response.receive_wait_ms'];
 if(w!=null&&!/^\d{1,10}(?:\.\d{1,25})?(?:e-?\d{1,3})?$/i.test(w))return null;
 const trace=/\bhandle_output_item_done\b/.test(b),wait=w??null;
 let type=f.item_type,kind,item=null,call=null,dispatch=null,handler=null,total=null,ran=null;
 if(target===stream&&b.includes('Output item')){
   if(!['reasoning','message','custom_tool_call','function_call'].includes(type))return null;
   item=key('item',type,f.item_id);if(!item)return null;
   if(!trace&&!w)kind='open';
   else if(trace&&w)kind='end';
   else return null;
 }else{
   if(!trace||!w)return null;
   const match=[...b.matchAll(/\botel\.name="(custom_tool_call|function_call)"/g)];
   if(match.length!==1)return null;
   type=match[0][1];
   if(target===stream&&b.includes('ToolCall:'))kind='receipt';
   else if(target===parallel&&b.includes('tool call completed')&&b.includes('event.name="codex.tool_call"')&&f.tool_source==='direct'){
     kind='run';call=key('call',f.call_id);if(!call)return null;
     const number=s=>/^\d{1,10}$/.test(s)?Number(s):null;
     dispatch=number(f.dispatch_duration_ms);handler=number(f.handler_duration_ms);total=number(f.total_duration_ms);
     ran=+(f.execution_started==='true'&&f.aborted!=='true');
   }else return null;
 }
 return {ctx,proc,sec,nano,kind,type,item,call,wait,dispatch,handler,total,ran};
}
function init(db){
 db.exec("CREATE TABLE IF NOT EXISTS format33(name TEXT PRIMARY KEY,value TEXT);"+
 "CREATE TABLE IF NOT EXISTS logSource32(slot INTEGER PRIMARY KEY,source TEXT,gen TEXT,high INTEGER,anchor TEXT,status TEXT,format INTEGER);"+
 "CREATE TABLE IF NOT EXISTS logFact32(fingerprint TEXT PRIMARY KEY,ctx TEXT,gen TEXT,proc TEXT,sec INTEGER,nano INTEGER,kind TEXT,type TEXT,item TEXT,call TEXT,wait TEXT,dispatch INTEGER,handler INTEGER,total INTEGER,ran INTEGER,seen INTEGER,pinned INTEGER DEFAULT 0) WITHOUT ROWID;"+
 "CREATE INDEX IF NOT EXISTS logByTurn32 ON logFact32(ctx); CREATE INDEX IF NOT EXISTS logAge32 ON logFact32(pinned,seen);"+
 "CREATE TABLE IF NOT EXISTS dirtyLog32(ctx TEXT PRIMARY KEY) WITHOUT ROWID;");
}
function source(home){
 if(!fs.lstatSync(home,{throwIfNoEntry:false})?.isDirectory())return null;
 const names=fs.readdirSync(home).filter(n=>/^logs(?:_\d{1,5})?\.sqlite$/.test(n));
 names.sort((a,b)=>Number(b.match(/\d+/)?.[0]||0)-Number(a.match(/\d+/)?.[0]||0));
 if(!names.length)return null;
 const file=path.join(home,names[0]),st=fs.lstatSync(file,{bigint:true});
 if(!st.isFile()||st.nlink!==1n)throw Error('Unsupported source');
 for(const ext of ['-shm','-wal','-journal']){
   const entry=fs.lstatSync(file+ext,{throwIfNoEntry:false});
   if(entry&&(!entry.isFile()||entry.nlink!==1))throw Error('Unsupported companion');
 }
 // Do not cause SQLite to create missing sidecars for an active WAL source.
 const fd=fs.openSync(file,'r'),header=Buffer.alloc(20);
 try{if(fs.readSync(fd,header)!==20)throw Error('Incomplete header');}finally{fs.closeSync(fd);}
 if(header.toString('latin1',0,16)!=='SQLite format 3\0'||![1,2].includes(header[18])||![1,2].includes(header[19]))throw Error('Invalid header');
 if(header[18]===2&&(!fs.existsSync(file+'-wal')||!fs.existsSync(file+'-shm')))throw Error('Wait for WAL');
 return {file,identity:hash([names[0],st.dev,st.ino,st.birthtimeNs].join('/'))};
}
const columns=['id','ts','ts_nanos','target','thread_id','process_uuid','feedback_log_body'];
const filtered="SELECT id,usage_metadata(target,feedback_log_body,thread_id,process_uuid,ts,ts_nanos) meta FROM logs WHERE id>? AND id<=? AND target IN (?,?) AND length(CAST(feedback_log_body AS BLOB))<=8192 ORDER BY id";
function read(home,last,batch,inspect=false){
 const a=source(home);if(!a)return {status:'Unavailable'};
 const d=new DatabaseSync(a.file,{readOnly:true,timeout:35,enableDoubleQuotedStringLiterals:false,allowExtension:false});
 try{
   d.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; BEGIN');
   const cookie=d.prepare('PRAGMA schema_version').get().schema_version;
   const userVersion=d.prepare('PRAGMA user_version').get().user_version;
   const cacheKey=a.identity+'/'+cookie+'/'+userVersion;
   let schema=schemaCache.get(cacheKey);
   if(!schema||inspect){
   const def=d.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='logs'").get();
   const cols=d.prepare('PRAGMA table_info(logs)').all();
   if(!def||!/^\s*CREATE TABLE/i.test(def.sql)||cols.filter(x=>x.pk).length!==1||!columns.every((c,i)=>cols.some(x=>x.name===c&&
     (i<3?/^(INT|INTEGER|BIGINT)$/i:/^TEXT$/i).test(x.type)))||
     !cols.some(x=>x.name==='id'&&x.pk===1&&x.type.toUpperCase()==='INTEGER'))return {status:'Unsupported schema'};
   schema={identity:hash(a.identity+def.sql+fmt),cookie,userVersion,shape:hash(JSON.stringify(cols.map(c=>[columns.indexOf(c.name),c.type,c.pk]))).slice(0,12)};
   if(schemaCache.size>=8)schemaCache.clear();
   schemaCache.set(cacheKey,schema);
   }
   const identity=schema.identity,high=d.prepare('SELECT max(id) AS n FROM logs').get().n??0;
   if(!Number.isSafeInteger(high)||high<0)return {status:'Unsupported IDs'};
   const at=d.prepare('SELECT id,ts,ts_nanos,process_uuid,thread_id,target,substr(feedback_log_body,1,8192) FROM logs WHERE id=?');
   const anchor=id=>hash(JSON.stringify(at.get(id)??null));
   const fresh=!last?.gen||identity!==last.source||last.high>high||last.high>0&&anchor(last.high)!==last.anchor;
   const start=fresh?0:last.high;
   const gen=fresh?hash(identity+'|'+high+'|'+anchor(high)+'|'+(last?.gen||'')):last.gen;
   if(!fresh&&start===high&&!inspect)return {...last,status:'Ready',schema};
   const up=d.prepare('SELECT max(id) AS top,count(*) AS n FROM (SELECT id FROM logs WHERE id>? ORDER BY id LIMIT ?)').get(start,batch);
   const stop=up.top??start;
   let invalid=0,accepted=0;
   d.function('usage_metadata',{directOnly:true},(target,body,thread,proc,sec,nano)=>{
     const f=project(target,body,thread,proc,sec,nano);
     if(f&&sec<=9999999999)accepted++;
     else if(typeof body==='string'&&/\b(?:item_type|item_id|dispatch_duration_ms|codex\.response\.receive_wait_ms)=/.test(body)&&
      (nano<0||nano>=1e9||sec>9999999999||/\b(?:receive_wait_us|dispatch_duration_ns|receive_wait_ns)=/.test(body)))invalid++;
     return f&&sec<=9999999999?JSON.stringify(f):null;
   });
   // A tiny overlap protects the tip. Exact projections are idempotent.
   const from=start>0?(d.prepare('SELECT min(id) m FROM (SELECT id FROM logs WHERE id<=? ORDER BY id DESC LIMIT 32)').get(start).m??start)-1:0;
   const rows=d.prepare(filtered).all(from,stop,stream,parallel);
   return {schema,invalid,accepted,status:stop<high?'Catching up':'Ready',source:identity,gen,high:stop,anchor:anchor(stop),fresh,pending:stop<high,
     scanned:up.n,overlap:start?32:0,rows:rows.filter(x=>x.meta).map(x=>x.meta),
     ...(inspect?{plan:d.prepare('EXPLAIN QUERY PLAN '+filtered).all(from,stop,stream,parallel).map(x=>x.detail),indexes:d.prepare('PRAGMA index_list(logs)').all().length}:{} )};
 }finally{d.close();}
}
function collect(db,home,{batch=1500,now=Date.now(),inspect=false}={}){
 const start=performance.now(),last=db.prepare('SELECT * FROM logSource32 WHERE slot=1').get();
 let result;
 try{result=read(home,last,batch,inspect);}
 catch(e){result={status:[5,6].includes(e.errcode)?'Busy':'Unsupported or unavailable'};}
 const {rows=[],status,source,gen,high,anchor,pending=false,scanned=0,overlap=0,plan,indexes}=result;
 const key='logs',was=JSON.parse(db.prepare('SELECT value FROM format33 WHERE name=?').get(key)?.value||'{}');
 const previous=result.fresh?{}:was;
 const meta=result.schema?{cookie:result.schema.cookie,userVersion:result.schema.userVersion,shape:result.schema.shape,
   issues:result.invalid>=3&&!result.accepted?true:result.accepted>=3?false:!!previous.issues}:was;
 const schemaChanged=JSON.stringify(meta)!==JSON.stringify(was);
 const readMs=performance.now()-start;
 let inserted=0,expired=0;
 const insert=db.prepare('INSERT OR IGNORE INTO logFact32 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)');
 const dirty=db.prepare('INSERT OR IGNORE INTO dirtyLog32 VALUES(?)');
 const due=db.prepare('SELECT seen FROM logFact32 WHERE pinned=0 ORDER BY seen LIMIT 1').get()?.seen;
 if(schemaChanged||scanned||rows.length||!last||last.status!==status||last.gen!==gen&&gen||due<now-ttl){
  db.exec('BEGIN IMMEDIATE');
  try{
   if(schemaChanged)db.prepare('INSERT OR REPLACE INTO format33 VALUES(?,?)').run(key,JSON.stringify(meta));
   for(const body of rows){
     const x=JSON.parse(body);
     if(insert.run(hash(body),x.ctx,gen,x.proc,x.sec,x.nano,x.kind,x.type,x.item,x.call,x.wait,x.dispatch,x.handler,x.total,x.ran,now).changes){
       dirty.run(x.ctx);inserted++;
     }
   }
   if(!last||last.high!==high&&gen||last.status!==status||gen&&last.gen!==gen){
     db.prepare('INSERT OR REPLACE INTO logSource32 VALUES(1,?,?,?,?,?,?)').run(source??last?.source??null,gen??last?.gen??null,high??last?.high??0,anchor??last?.anchor??null,status,fmt);
   }
   if(inserted||due<now-ttl){
     expired=db.prepare('DELETE FROM logFact32 WHERE pinned=0 AND seen<?').run(now-ttl).changes;
     expired+=db.prepare('DELETE FROM logFact32 WHERE fingerprint IN(SELECT fingerprint FROM logFact32 WHERE pinned=0 ORDER BY seen DESC LIMIT -1 OFFSET ?)').run(cap).changes;
   }
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 return {status,scanned,overlap,projected:rows.length,inserted,expired,pending,readMs,elapsed:performance.now()-start,plan,indexes};
}
module.exports={init,collect,project,key,fmt,cap,ttl};
