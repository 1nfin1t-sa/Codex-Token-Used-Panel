'use strict';
const diag=require('./diagnostic');
const {extra}=require('./timeline');
const format=1;
function init(db){
 diag.init(db);
 db.exec(
 'CREATE TABLE IF NOT EXISTS cursor32(file TEXT PRIMARY KEY,offset INTEGER,signature TEXT,state TEXT,version INT);'+
 'CREATE TABLE IF NOT EXISTS link32(file TEXT,thread TEXT,turn TEXT,ord INTEGER,kind TEXT,at INTEGER,item TEXT,call TEXT,ctx TEXT,begin INTEGER,stop INTEGER,PRIMARY KEY(file,thread,turn,ord)) WITHOUT ROWID;'+
 'CREATE INDEX IF NOT EXISTS context32 ON link32(ctx) WHERE kind=\'usage\';'+
 'CREATE TABLE IF NOT EXISTS queue32(file TEXT,thread TEXT,turn TEXT,PRIMARY KEY(file,thread,turn)) WITHOUT ROWID;'+
 'CREATE TABLE IF NOT EXISTS timing32(file TEXT,id TEXT,thread TEXT,turn TEXT,method TEXT,ns INTEGER,reason TEXT,proof TEXT,version INTEGER,PRIMARY KEY(file,id)) WITHOUT ROWID;'+
 'CREATE INDEX IF NOT EXISTS candidate32 ON timing32(file,thread,turn);'+
 'CREATE TABLE IF NOT EXISTS turn32(file TEXT,thread TEXT,turn TEXT,n INTEGER,ms REAL,output INTEGER,PRIMARY KEY(file,thread,turn)) WITHOUT ROWID;');
}
function writer(db,signature){
 const sql=s=>db.prepare(s),insert=sql('INSERT INTO link32 VALUES (?,?,?,?,?,?,?,?,?,?,?)');
 // Turns entirely covered by the immutable S3/S6 ledger need no work.
 const needed=sql('SELECT 1 FROM clockRequests r JOIN speedRequests s USING(file,id) WHERE r.file=? AND r.thread=? AND r.turn=? AND s.method IS NULL LIMIT 1');
 const previous=sql('SELECT 1 FROM timing32 WHERE file=? AND thread=? AND turn=? LIMIT 1');
 const schedule=sql('INSERT OR IGNORE INTO queue32 VALUES (?,?,?)');
 const cursor=sql('INSERT OR REPLACE INTO cursor32 VALUES(?,?,?,?,?)');
 const old=sql('SELECT * FROM cursor32 WHERE file=?');
 const del=['link32','cursor32','queue32','timing32','turn32'].map(n=>sql('DELETE FROM '+n+' WHERE file=?'));
 const reset=k=>{for(const d of del)d.run(k);};
 const changes=sql('SELECT c.* FROM cursors c LEFT JOIN cursor32 x USING(file) JOIN speedFiles f USING(file) WHERE f.offset=c.offset AND f.signature=c.signature AND (x.offset IS NOT c.offset OR x.signature IS NOT c.signature OR x.version IS NOT ?) ORDER BY c.offset');
 function scan(known,{limit=8,ms=100}={}){
   const list=changes.all(format),gone=sql('SELECT file FROM cursor32 WHERE file NOT IN (SELECT file FROM cursors)').all();
   const start=performance.now();let count=0,bytes=0,errors=0;
   for(const f of gone){db.exec('BEGIN IMMEDIATE');try{reset(f.file);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
   for(const c of list){
    const file=c.file,path=known.get(file),prev=old.get(file);
    if(!path){errors++;continue;}
    db.exec('BEGIN IMMEDIATE');
    try{
     const append=prev&&prev.version===format&&prev.offset<c.offset&&signature(path,prev.offset)===prev.signature;
     if(!append&&prev)reset(file);
     const base=JSON.parse(c.state),thread=base.thread;
     const state=append?JSON.parse(prev.state):{line:0,thread,turn:null,created:base.created,child:base.child,boundary:base.boundary||0};
     const begin=append?prev.offset:0,dirty=new Set();
     if(signature(path,c.offset)!==c.signature)throw Error('Changed source');
     extra(file,path,begin,c.offset,state,insert,dirty);
     if(state.line!==base.line||thread!==state.thread||signature(path,c.offset)!==c.signature)throw Error('Timing mismatch');
     if(base.bad||state.invalid)for(const r of sql('SELECT turn FROM clockTurns WHERE file=?').iterate(file))dirty.add(r.turn);
     for(const id of dirty)if(needed.get(file,thread,id)||previous.get(file,thread,id))schedule.run(file,thread,id);
     cursor.run(file,c.offset,c.signature,JSON.stringify(state),format);
     db.exec('COMMIT');count++;bytes+=c.offset-begin;
    }catch(e){db.exec('ROLLBACK');throw e;}
    if(count>=limit||performance.now()-start>ms)break;
   }
   return {count,bytes,errors,pending:list.length-count,ms:performance.now()-start};
 }
 return {scan,reset};
}
module.exports={writer,init,format};
