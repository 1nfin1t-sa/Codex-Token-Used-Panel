'use strict';
// Additive, reversible accounting layer. records stays readable by Build 2.
// All mutations share the indexer's transaction and per-file savepoints.
const {hash,alias,parseTail,initial,normalizeUsage,fields,warnings}=require('./session-parser');
const rules=1;
function init(db){
 db.exec(`
 CREATE INDEX IF NOT EXISTS counters34 ON records(id) WHERE source='token_count';
 CREATE TABLE IF NOT EXISTS accountCursor34(file TEXT PRIMARY KEY,offset INT,rules INT,thread TEXT,parent TEXT,fork INT,created INT,boundary INT,state TEXT);
 CREATE INDEX IF NOT EXISTS family34 ON accountCursor34(thread,parent);
 CREATE TABLE IF NOT EXISTS fact34(file TEXT,n INT,kind TEXT,id TEXT,explicit INT,thread TEXT,turn TEXT,ms INT,signature TEXT,snapshot TEXT,epoch INT,prior INT,replay TEXT,PRIMARY KEY(file,n)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS origin34 ON fact34(id,kind);
 CREATE INDEX IF NOT EXISTS last34 ON fact34(thread,kind,ms);
 CREATE INDEX IF NOT EXISTS snap34 ON fact34(snapshot,kind);
 CREATE INDEX IF NOT EXISTS equal34 ON fact34(signature,kind);
 CREATE INDEX IF NOT EXISTS mixed34 ON fact34(kind,explicit,snapshot);
 CREATE INDEX IF NOT EXISTS replay34 ON fact34(replay) WHERE replay IS NOT NULL;
 CREATE TABLE IF NOT EXISTS raw34(file TEXT,n INT,id TEXT,thread TEXT,parentTurn TEXT,model TEXT,ms INT,signature TEXT,reason TEXT,PRIMARY KEY(file,n)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS rawIdentity34 ON raw34(id);
 CREATE TABLE IF NOT EXISTS verdict34(id TEXT PRIMARY KEY,state TEXT,reason TEXT,authority TEXT,tokens INT,changed INT,rules INT);
 CREATE TABLE IF NOT EXISTS recovered34 AS SELECT * FROM records WHERE 0;
 CREATE UNIQUE INDEX IF NOT EXISTS verified34 ON recovered34(id);
 CREATE INDEX IF NOT EXISTS date34 ON recovered34(ms);
 CREATE VIEW IF NOT EXISTS usage34 AS
 SELECT r.* FROM records r WHERE NOT EXISTS(SELECT 1 FROM verdict34 d WHERE d.id=r.id AND d.state='excluded')
 AND NOT EXISTS(SELECT 1 FROM recovered34 a WHERE a.id=r.id AND r.source='token_count')
 UNION ALL SELECT a.* FROM recovered34 a WHERE NOT EXISTS(SELECT 1 FROM records r WHERE r.id=a.id AND r.source='token_usage_record');`);
}
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9][\w.:-]{2,255}$/.test(x);
const tuple=u=>fields.map(k=>u[k]??'?').join('/');
const normalized=u=>u&&typeof u==='object'&&!Array.isArray(u)?normalizeUsage(u):null;
const well=u=>u&&!warnings(u,0);
const safeModel=x=>typeof x==='string'&&/^[\w][\w.:/-]{0,74}$/.test(x)?x:null;
function account(db){
 init(db);
 const q=s=>db.prepare(s),previous=q('SELECT * FROM accountCursor34 WHERE file=?'),
   cursor=q('INSERT OR REPLACE INTO accountCursor34 VALUES(?,?,?,?,?,?,?,?,?)'),
   save=q('INSERT OR REPLACE INTO fact34 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)'),
   raw=q('INSERT OR REPLACE INTO raw34 VALUES(?,?,?,?,?,?,?,?,?)');
 const need=q('SELECT c.file FROM cursors c LEFT JOIN accountCursor34 a USING(file) WHERE a.offset IS NOT c.offset OR a.rules IS NOT ?');
 const stats={accountBytes:0,reconciliations:0,accountMs:0};
 let dirty=false;
 function begin(file,f,start,hook){
  const old=previous.get(file),rebuild=start>0&&(!old||old.offset!==start||old.rules!==rules);
  const ctx=old&&!rebuild?JSON.parse(old.state):{epoch:0};
  function evidence(s,row,ms,event){
   const p=row.payload;
   if(row.type==='session_meta'){
    if(s.header)return;
    ctx.version=/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(p.cli_version)?p.cli_version:null;
    ctx.owner=!!alias(p.id||p.thread_id);
    ctx.parent=alias(p.forked_from_id||p.parent_thread_id||p.source?.subagent?.thread_spawn?.parent_thread_id);
    ctx.fork=!!p.forked_from_id;
    dirty=true;return;
   }
   const inherited=s.line<=s.boundary||!!(p.thread_id&&alias(p.thread_id)!==s.thread)||!!(s.child&&!s.boundary&&ms!=null&&s.created!=null&&ms<s.created);
   const ledger=row.type==='token_usage_record',counter=event==='token_count',completion=event==='raw_response_completed';
   if(!inherited&&(event==='task_started'||row.type==='compacted'||event==='context_compacted')){
    ctx.activity=false;ctx.epoch++;ctx.last=null;
   }
   if(!inherited&&(event==='task_complete'||event==='turn_aborted')){dirty=true;ctx.closed=s.turn;}
   if(!inherited&&row.type==='response_item'&&(['function_call','reasoning','custom_tool_call'].includes(p.type)||p.role==='assistant'))ctx.activity=true;
   if(!ledger&&!counter&&!completion)return;
   dirty=true;
   const turn=alias(p.turn_id)||s.turn,id=typeof p.response_id==='string'&&p.response_id?hash('response:'+p.response_id):null;
   if(completion){
    const g=p.guardian,u=normalized(p.token_usage),t=alias(g?.parent_turn_id),model=safeModel(g?.model);
    // Accept the versioned Guardian envelope only. A forwarded parent is not an executor.
    const reason=inherited?'inherited':!validId(p.response_id)?'identity':
     !well(u)||u.total_tokens===0?'usage':ms==null||ms<s.created?'time':
     !ctx.version||!/^0\.17[4-8]\./.test(ctx.version)||!g||g.incomplete_error!==false||
      Object.keys(g).some(k=>!['model','incomplete_error','parent_turn_id'].includes(k))?'format':
     !ctx.owner||!s.started||!model||!t||s.turn!==t||turn!==t||!s.created?'parent':
     p.model&&p.model!==model?'model':'';
    raw.run(file,s.line,id||hash(file+'/'+s.line),s.thread,t,model,ms,u?tuple(u):null,reason);
    if(!inherited)ctx.activity=true;
    return;
   }
   const u=normalized(ledger?p.usage:p.info?.last_token_usage);if(!u)return;
   const c=normalized(ledger?p.thread_token_usage||p.total_token_usage:p.info?.total_token_usage);
   const signature=tuple(u),cum=c&&fields.some(k=>c[k]!=null)?tuple(c):null;
   const snap=well(c)&&well(u)?hash(signature+'|'+cum):null;
   const key=id||hash([s.thread,signature,cum??('at'+(ms??'line'+s.line))].join('|'));
   let replay=null;
   if(!ledger&&!id&&!cum&&well(u)&&!inherited){
    if(validId(p.event_id))replay=hash(s.thread+'|event|'+p.event_id);
    else if(!turn&&ctx.closed&&ctx.last?.turn===ctx.closed&&ctx.last.signature===signature&&!ctx.activity)replay=ctx.last.id;
    if(turn)ctx.last={id:key,turn,signature};
   }
   save.run(file,s.line,inherited?'H':ledger?'L':'C',key,+!!id,s.thread,turn,ms,signature,snap,ctx.epoch,+!!ctx.activity,replay);
   if(!inherited&&ledger)ctx.activity=true;
  }
  if(rebuild){
   const state=initial(f),backfill={evidence,start(){},row(){return true;},bad(){},decode:r=>r,record(){return true;}};
   if(parseTail(f,0,start,state,()=>true,()=>{},null,false,backfill)!==start)throw Error('Accounting cursor');
   stats.accountBytes+=start;dirty=true;
  }
  hook.evidence=evidence;
  return (s,end)=>cursor.run(file,end,rules,s.thread,ctx.parent??null,+!!ctx.fork,s.created??null,s.boundary??0,JSON.stringify(ctx));
 }
 function reconcile(complete,force=false,backlog=false){
  // Wait for the last batch of a cold pass. usage34 already gives any
  // matching ledger precedence while inputs are being decoded.
  if(backlog){dirty=true;return;}
  const checked=Date.now(),prev=JSON.parse(q("SELECT value FROM info WHERE key='account34'").get()?.value||'{}');
  if(!dirty&&!force&&prev.rules===rules&&prev.complete===complete)return;
  const now=performance.now();
  const summary=resolve(db,complete,checked);
  q("INSERT OR REPLACE INTO info VALUES('account34',?)").run(JSON.stringify({...summary,checked,rules,complete}));
  dirty=false;stats.reconciliations++;stats.accountMs+=performance.now()-now;
 }
 return {stats,begin,needs:()=>need.all(rules).map(x=>x.file),reconcile};
}

function resolve(db,complete,checked){
 const q=s=>db.prepare(s),byId=q('SELECT * FROM records WHERE id=?'),
  marks=new Map(),add=new Map(),old=new Map(q('SELECT * FROM verdict34').all().map(x=>[x.id,x]));
 const result={observed:0,matched:0,recovered:0,tokens:0,pending:0,unresolved:0,conflicts:0,replayed:0,
  duplicates:0,excludedTokens:0,inherited:0,forks:0,mixed:0,ambiguous:0,superseded:0};
 const set=(id,state,reason,authority,tokens)=>marks.set(id,{id,state,reason,authority,tokens});
 function exclude(r,reason,authority){
  if(marks.has(r.id)||r.id===authority)return;
  result.duplicates++;result.excludedTokens+=r.total_tokens;
  if(reason==='branch')result.forks++;
  if(['branch','inherited'].includes(reason))result.inherited++;
  if(reason==='mixed')result.mixed++;
  set(r.id,'excluded',reason,authority,r.total_tokens);
 }
 // A cumulative vector is evidence only inside one turn and counter epoch.
 // Different explicit request IDs are never merged by usage.
 for(const f of q(`SELECT a.id,b.id winner FROM fact34 a CROSS JOIN fact34 b INDEXED BY mixed34 ON
  b.kind=a.kind AND b.explicit=1 AND b.snapshot=a.snapshot AND b.turn=a.turn
  AND b.thread=a.thread AND (a.file!=b.file OR a.epoch=b.epoch)
  JOIN records r ON r.id=b.id WHERE a.kind IN ('L','C') AND a.explicit=0 AND a.snapshot IS NOT NULL
  AND (a.kind='L' OR EXISTS(SELECT 1 FROM fact34 WHERE kind='C' AND explicit=1))
  GROUP BY a.id HAVING count(distinct b.id)=1`).all()){
  const r=byId.get(f.id);if(r&&r.source===byId.get(f.winner).source)exclude(r,'mixed',f.winner);
 }
 const prior=q("SELECT * FROM fact34 WHERE thread=? AND kind='C' AND ms<=? ORDER BY ms DESC,n DESC LIMIT 1");
 const original=q("SELECT * FROM records WHERE thread=? AND source='token_usage_record' AND ms<=? ORDER BY ms DESC LIMIT 1");
 const family=q('SELECT DISTINCT parent FROM accountCursor34 WHERE thread=?');
 function related(thread,parent){
  const visited=new Set();
  while(thread&&visited.size<64&&!visited.has(thread)){
   if(thread===parent)return true;
   visited.add(thread);const p=family.all(thread);thread=p.length===1?p[0].parent:null;
  }
  return false;
 }
 const candidates=q("SELECT * FROM fact34 WHERE snapshot=? AND kind='C' AND thread!=? AND ms<=? ORDER BY ms DESC");
 const boundary=q("SELECT 1 FROM fact34 WHERE file=? AND kind='H' AND snapshot=? AND n<=?");
 const other=q("SELECT 1 FROM raw34 WHERE file=? AND parentTurn=? AND reason!='inherited' UNION ALL SELECT 1 FROM fact34 WHERE file=? AND turn=? AND kind='L' LIMIT 1");
 const weak=q("SELECT * FROM fact34 WHERE thread=? AND kind='C' AND explicit=0 AND snapshot IS NULL AND signature=? AND ms<? ORDER BY ms DESC LIMIT 1");
 const echoed=q("SELECT id FROM fact34 WHERE replay=? AND thread=? AND turn IS ? AND kind='C' AND signature=? ORDER BY ms,id LIMIT 1");
 const replayKey=q("SELECT 1 FROM fact34 WHERE id=? AND thread=? AND signature=? AND kind='C'");
 const repeated=q("SELECT count(distinct thread) n FROM fact34 WHERE id=? AND kind='C'");
 for(const row of q(`SELECT c.*,a.parent,a.created,a.fork,a.boundary FROM records r INDEXED BY counters34
  CROSS JOIN fact34 c INDEXED BY origin34 ON c.id=r.id AND c.kind='C' JOIN accountCursor34 a USING(file)
  WHERE r.source='token_count' AND r.issues='' ORDER BY c.ms,c.id`).iterate()){
  const r=byId.get(row.id);
  if(marks.has(r.id)||repeated.get(r.id).n>1)continue;
  if(!row.snapshot&&!row.explicit){
   const winner=row.replay&&(replayKey.get(row.replay,row.thread,row.signature)?row.replay:
     echoed.get(row.replay,row.thread,row.turn,row.signature)?.id);
   if(winner&&winner!==r.id&&byId.get(winner))exclude(r,'replay',winner);
   else if(!winner&&weak.get(row.thread,row.signature,row.ms)){
    result.ambiguous++;set(r.id,'uncertain','no-stable-identity',null,r.total_tokens);
   }
   continue;
  }
  if(!row.snapshot||!row.parent||row.explicit||!row.created||row.ms<row.created||
     other.get(row.file,row.turn,row.file,row.turn))continue;
  const inherited=row.boundary&&boundary.get(row.file,row.snapshot,row.boundary);
  if(!inherited&&!row.fork)continue;
  if(row.prior&&(!inherited||!q("SELECT 1 FROM ends WHERE file=? AND turn=? AND status='turn_aborted'").get(row.file,row.turn)))continue;
  let winner;
  for(const x of candidates.all(row.snapshot,row.thread,row.created)){
   if(row.fork?x.thread!==row.parent:!related(x.thread,row.parent)&&!related(row.parent,x.thread))continue;
   // For forks the witness must have been current AT creation. Never use
   // today's last request as a substitute for the historical checkpoint.
   if(row.fork&&prior.get(x.thread,row.created)?.snapshot!==row.snapshot)continue;
   const l=original.get(x.thread,row.fork?row.created:x.ms);
   if(l&&!l.issues&&tuple(l)===row.signature&&l.ms<=x.ms){winner=l.id;break;}
  }
  if(winner)exclude(r,row.fork?'branch':'inherited',winner);
  else {result.ambiguous++;set(r.id,'uncertain','awaiting-ancestor',null,r.total_tokens);}
 }
 const parents=q("SELECT 1 FROM records WHERE thread=? AND turn=? AND source='token_usage_record' AND issues='' LIMIT 1");
 const scope=q('SELECT project FROM directories WHERE thread=?');
 const equal=q("SELECT 1 FROM fact34 WHERE signature=? AND kind IN ('L','C') AND id<>? LIMIT 1");
 const primary=q("SELECT * FROM records WHERE source='token_usage_record' AND id=?");
 const seen=q("SELECT 1 FROM fact34 WHERE id=? AND kind='L'");
 const priorRaw=q('SELECT * FROM recovered34 WHERE id=?');
 const grouped=new Map();
 for(const x of q('SELECT * FROM raw34 ORDER BY id,ms,file,n').iterate()){
  result.observed++;
  if(x.reason==='inherited'){result.replayed++;continue;}
  if(!grouped.has(x.id))grouped.set(x.id,x);
  else{
   const was=grouped.get(x.id);
   if(['thread','parentTurn','signature','model'].some(k=>x[k]!==was[k])||x.reason!==was.reason)was.conflict=true;
   result.replayed++;
  }
 }
 const relatedPrimary=q("SELECT parent FROM accountCursor34 WHERE thread=? AND parent IS NOT NULL");
 const previousFallback=q("SELECT 1 FROM events WHERE id=? AND source='token_count' LIMIT 1");
 const parentProjects=new Map();
 for(const [id,x] of grouped){
  const p=primary.get(id),prior=old.get(id),r=p||byId.get(id),u=x.signature?.split('/').map(Number);
  const total=Number.isSafeInteger(u?.[4])?u[4]:null;
  const owner=p&&relatedPrimary.get(p.thread);
  const conflict=x.conflict||owner&&owner.parent!==x.thread||r&&(tuple(r)!==x.signature||r.model&&x.model&&p&&r.model!==x.model||
   r.thread===x.thread&&r.turn&&x.parentTurn&&r.turn!==x.parentTurn);
  if(conflict||x.reason==='model'){
   result.conflicts++;set(id,'conflict','identity-or-usage',r?.id||null,total);continue;
  }
  if(p){
   result.matched++;
   const replaced=['verified','superseded'].includes(prior?.state)||previousFallback.get(id);
   if(replaced)result.superseded++;
   set(id,replaced?'superseded':'matched','primary',p.id,total);continue;
  }
  if(!parentProjects.has(x.thread))parentProjects.set(x.thread,scope.get(x.thread)?.project);
  const reason=x.reason||(!parentProjects.get(x.thread)?'scope':!parents.get(x.thread,x.parentTurn)?'parent':
    seen.get(id)?'primary-review':equal.get(x.signature,id)?'possible-overlap':'');
  if(reason){result.unresolved++;set(id,'unresolved',reason,null,total);continue;}
  if(!complete&&!priorRaw.get(id)){
   result.pending++;set(id,'pending','sources',null,total);continue;
  }
  if(r)result.superseded++;
  // The requesting thread provides a project dimension only. Executor
  // and execution turn are unknown. No synthetic clock or turn is created.
  add.set(id,[id,null,x.thread,null,x.model,x.ms,'verified_raw',null,null,...u,'',checked]);
  result.recovered++;result.tokens+=total;set(id,'verified',r?'counter-replaced':'guardian',null,total);
 }
 const replace=q('INSERT OR REPLACE INTO verdict34 VALUES(?,?,?,?,?,?,?)'),drop=q('DELETE FROM verdict34 WHERE id=?');
 for(const [id,x] of old)if(!marks.has(id))drop.run(id);
 for(const [id,x] of marks){
  const y=old.get(id);
  if(!y||y.rules!==rules||Object.keys(x).some(k=>x[k]!==y[k]))replace.run(...Object.values(x),checked,rules);
 }
 const store=q('INSERT OR IGNORE INTO recovered34 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'),remove=q('DELETE FROM recovered34 WHERE id=?');
 for(const x of q('SELECT id,ms FROM recovered34').all())if(add.get(x.id)?.[5]!==x.ms)remove.run(x.id);
 for(const r of add.values())if(old.get(r[0])?.state!=='verified'||!priorRaw.get(r[0]))store.run(...r);
 return result;
}
module.exports={init,account,rules};
