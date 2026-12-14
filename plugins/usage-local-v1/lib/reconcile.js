'use strict';
const {analyze}=require('./segments');
const {validClock}=require('./metrics');
const {format}=require('./ledger32');
function processor(db){
 const sql=s=>db.prepare(s);
 const getTurn=sql('SELECT * FROM clockTurns WHERE file=? AND thread=? AND turn=?');
 const req=sql("SELECT c.*,e.reasoning_output_tokens reasoning,e.model,e.issues,s.s6,s.proof,s.method old,s.tools,s.excluded FROM clockRequests c JOIN events e ON c.file=e.file AND c.id=e.id AND e.source='token_usage_record' JOIN speedRequests s ON c.id=s.id AND c.file=s.file WHERE c.file=? AND c.thread=? AND c.turn=? ORDER BY c.ord");
 const items=sql('SELECT * FROM clockItems WHERE file=? AND thread=? AND turn=?');
 const events=sql('SELECT * FROM speedFacts WHERE file=? AND thread=? AND turn=? ORDER BY ord');
 const links=sql('SELECT * FROM link32 WHERE file=? AND thread=? AND turn=? ORDER BY ord');
 const logs=sql('SELECT * FROM logFact32 WHERE ctx=?');
 const state=sql("SELECT coalesce(json_extract(f.state,'$.invalid'),0) OR json_extract(c.state,'$.bad') bad FROM cursor32 f JOIN cursors c USING(file) WHERE file=?");
 const save=sql('INSERT INTO timing32 VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(file,id) DO UPDATE SET method=excluded.method,ns=excluded.ns,reason=excluded.reason,proof=excluded.proof,version=excluded.version WHERE method IS NOT excluded.method OR ns IS NOT excluded.ns OR reason IS NOT excluded.reason OR proof IS NOT excluded.proof OR version IS NOT excluded.version');
 const unselect=sql('DELETE FROM timing32 WHERE file=? AND id=?');
 const was=sql("SELECT method FROM timing32 WHERE file=? AND id=?");
 const pin=sql('UPDATE logFact32 SET pinned=1 WHERE fingerprint=? AND pinned=0');
 const pop=sql('DELETE FROM queue32 WHERE file=? AND thread=? AND turn=?');
 const clear=sql('DELETE FROM turn32 WHERE file=? AND thread=? AND turn=?');
 const rate=sql('INSERT OR REPLACE INTO turn32 VALUES(?,?,?,?,?,?)');
 function run(k,apply=false,platform=process.platform){
  const t=getTurn.get(...k);if(!t)return [];
  const l=links.all(...k),e=events.all(...k),ctx=l.find(x=>x.kind==='usage')?.ctx;
  if(state.get(k[0])?.bad)e.push({kind:'ambiguous'});
  const rows=analyze(t,req.all(...k),items.all(...k),e,l,ctx?logs.all(ctx):[],platform);
  if(!apply)return rows;
  let whole=validClock(t)&&rows.length>0&&new Set(rows.map(x=>x.r.model)).size===1;
  let last=t.start,ns=0n,tokens=0,improved=false;
  for(const x of rows){
   const {r,method,reason,proof}=x;
   if(!r.msGen&&!r.s6&&t.status){
     if(!method&&ctx&&was.get(r.file,r.id)?.method==='S7'){
       // A late contradiction cannot age out and resurrect the old result.
       db.prepare("UPDATE logFact32 SET pinned=1 WHERE pinned=0 AND ctx=?").run(ctx);
     }
     save.run(r.file,r.id,r.thread,r.turn,method||null,x.ns??null,reason??null,proof?JSON.stringify(proof):null,format);
     for(const fact of x.pin||[])pin.run(fact.fingerprint);
   }else if(was.get(r.file,r.id))unselect.run(r.file,r.id);
   if(method)improved=true;
   const original=r.s6?JSON.parse(r.proof):null;
   const a=r.msGen?r.endpoint-r.msGen:original?.begin??x.begin;
   const b=r.msGen?r.endpoint:original?.end??x.end;
   const duration=(r.msGen||r.s6)?(r.msGen||r.s6)*1e6:x.ns;
   if(!duration||a==null||b==null||a<last||b<=a||b>t.finish)whole=false;
   last=b;ns+=BigInt(duration||0);tokens+=r.output;
  }
  if(whole&&improved&&Number.isSafeInteger(tokens)&&ns<=BigInt(Number.MAX_SAFE_INTEGER))rate.run(...k,rows.length,Number(ns)/1e6,tokens);
  else clear.run(...k);
  return rows;
 }
 function batch({limit=100,budget=90,platform}={}){
  const start=performance.now();let count=0;
  if(sql('SELECT 1 FROM dirtyLog32 LIMIT 1').get()){
   db.exec('BEGIN IMMEDIATE');
   try{
    db.exec("INSERT OR IGNORE INTO queue32 SELECT DISTINCT l.file,l.thread,l.turn FROM dirtyLog32 d JOIN link32 l ON l.ctx=d.ctx WHERE l.kind='usage';DELETE FROM dirtyLog32;COMMIT");
   }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const list=sql('SELECT * FROM queue32 LIMIT ?').all(limit);
  if(list.length){
   db.exec('BEGIN IMMEDIATE');
   try{
    for(const row of list){
     const k=[row.file,row.thread,row.turn];run(k,true,platform);pop.run(...k);count++;
     if(performance.now()-start>budget)break;
    }
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return {count,pending:sql('SELECT count(*) n FROM queue32').get().n,elapsed:performance.now()-start};
 }
 return {run,batch};
}
module.exports={processor};
