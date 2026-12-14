'use strict';
// Preserve the 3.1 cursor ABI across rollback and cooperative handoffs.
const version='3.1.0';
const {evaluate,turnRate}=require('./hybrid');
const {scan}=require('./evidence');
const {hash}=require('./session-parser');
const tables=['speedFacts','speedRequests','speedTurns','speedFiles'];
function init(db){
 require('./ledger32').init(db);
 db.exec(
 'CREATE TABLE IF NOT EXISTS speedFiles(file TEXT PRIMARY KEY,offset INT,signature TEXT,state TEXT,version TEXT);'+
 'CREATE TABLE IF NOT EXISTS speedFacts(file TEXT,thread TEXT,turn TEXT,ord INT,kind TEXT,item TEXT,begin INT,stop INT,tokens INT,PRIMARY KEY(file,thread,turn,ord)) WITHOUT ROWID;'+
 'CREATE TABLE IF NOT EXISTS speedRequests(file TEXT,id TEXT,thread TEXT,turn TEXT,s6 INT,excluded TEXT,tools INT,method TEXT,why TEXT,proof TEXT,PRIMARY KEY(file,id)) WITHOUT ROWID;'+
 'CREATE TABLE IF NOT EXISTS speedTurns(file TEXT,thread TEXT,turn TEXT,n INT,output INT,ms INT,finish INT,PRIMARY KEY(file,thread,turn)) WITHOUT ROWID;'+
 'CREATE INDEX IF NOT EXISTS speedGroup ON speedTurns(thread,turn);');
}
const matching=" FROM cursors c LEFT JOIN speedFiles f ON f.file=c.file WHERE (f.offset IS NOT c.offset OR f.signature IS NOT c.signature OR f.version IS NOT ?)";
function progress(db){
 const total=db.prepare('SELECT count(*) n FROM cursors').get().n;
 const pending=db.prepare('SELECT count(*) n'+matching).get(version).n;
 return {total,pending};
}
function backfill(db,signature){
 const sql=q=>db.prepare(q);
 const drop=tables.map(t=>sql('DELETE FROM '+t+' WHERE file=?'));
 const changed=sql('SELECT c.*'+matching+' ORDER BY c.offset');
 const prev=sql('SELECT * FROM speedFiles WHERE file=?');
 const remember=sql('INSERT OR REPLACE INTO speedFiles VALUES(?,?,?,?,?)');
 const add=sql('INSERT INTO speedFacts VALUES(?,?,?,?,?,?,?,?,?)');
 const facts=sql('SELECT ord,kind,item,begin,stop,tokens FROM speedFacts WHERE file=? AND thread=? AND turn=? ORDER BY ord');
 const turn=sql('SELECT * FROM clockTurns WHERE file=? AND thread=? AND turn=?');
 const items=sql('SELECT * FROM clockItems WHERE file=? AND thread=? AND turn=?');
 const requests=sql("SELECT c.*,e.reasoning_output_tokens reasoning,e.issues FROM clockRequests c JOIN events e ON c.file=e.file AND c.id=e.id AND e.source='token_usage_record' WHERE c.file=? AND c.thread=? AND c.turn=? ORDER BY c.ord");
 const insert=sql('INSERT INTO speedRequests VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(file,id) DO UPDATE SET s6=excluded.s6,excluded=excluded.excluded,tools=excluded.tools,method=excluded.method,why=excluded.why,proof=excluded.proof WHERE s6 IS NOT excluded.s6 OR excluded IS NOT excluded.excluded OR method IS NOT excluded.method OR tools IS NOT excluded.tools OR proof IS NOT excluded.proof OR why IS NOT excluded.why');
 const rate=sql('INSERT OR REPLACE INTO speedTurns VALUES(?,?,?,?,?,?,?)');
 function reset(file){for(const q of drop)q.run(file);}
 function update(c,path,stats){
   const file=c.file,base=JSON.parse(c.state),old=prev.get(file),thread=base.thread;
   if(signature(path,c.offset)!==c.signature)throw Error('Signature mismatch');
   const append=old&&old.version===version&&old.offset<c.offset&&signature(path,old.offset)===old.signature;
   if(!append&&old)reset(file);
   const state=append?JSON.parse(old.state):{line:0,thread,turn:null,created:base.created,child:base.child,boundary:base.boundary||0};
   const start=append?old.offset:0,dirty=new Set();
   scan(path,start,c.offset,state,(id,ord,kind,...rest)=>{
     dirty.add(id);
     if(kind)add.run(file,thread,id,ord,kind,...rest);
   },stats);
   if(state.line!==base.line||thread!==state.thread||signature(path,c.offset)!==c.signature)throw Error('Inconsistent cursor');
   if(state.invalid||base.bad)for(const row of sql('SELECT turn FROM clockTurns WHERE file=?').iterate(file))dirty.add(row.turn);
   for(const id of dirty){
     const k=[file,thread,id],t=turn.get(...k);
     if(!t)continue;
     const list=requests.all(...k),events=facts.all(...k);
     if(state.invalid||base.bad)events.push({kind:'ambiguous'});
     const rows=evaluate(t,list,items.all(...k),events);
     for(const {r,s6,pick} of rows){
       const {ms,reason,tools,...evidence}=s6;
       insert.run(file,r.id,thread,id,ms,reason,tools,pick.method,pick.why,ms?JSON.stringify(evidence):null);
     }
     const complete=turnRate(t,rows);
     rate.run(...k,list.length,complete?.output??null,complete?.ms??null,t.status==='task_complete'?t.finish:null);
   }
   remember.run(file,c.offset,c.signature,JSON.stringify(state),version);
   return {bytes:c.offset-start,turns:dirty.size};
 }
 function batch(known,{limit=16,budget=150,stats,strict=false}={}){
   const begin=performance.now();
   let count=0,bytes=0,turns=0,errors=0;
   // No persistent triggers. V3.0 may advance the ledger while downgraded.
   const queue=changed.all(version);
   const gone=sql('SELECT file FROM speedFiles WHERE file NOT IN (SELECT file FROM cursors)').all();
   if(gone.length||queue.length){
     db.exec('BEGIN IMMEDIATE');
     try{
       for(const x of gone)reset(x.file);
       for(const c of queue){
         const path=known.get(c.file);
         if(!path){errors++;continue;}
         db.exec('SAVEPOINT speedFile');
         try{
           const result=update(c,path,stats);
           db.exec('RELEASE speedFile');
           count++;bytes+=result.bytes;turns+=result.turns;
         }catch(e){
           db.exec('ROLLBACK TO speedFile; RELEASE speedFile');
           if(strict)throw e;
           errors++;
         }
         if(count+errors>=limit||performance.now()-begin>budget)break;
       }
       db.exec('COMMIT');
     }catch(e){db.exec('ROLLBACK');throw e;}
   }
   return {count,bytes,turns,errors,pending:queue.length-count};
 }
 return {batch,reset};
}
module.exports={init,progress,backfill};
