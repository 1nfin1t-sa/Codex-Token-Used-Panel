'use strict';
const {fields}=require('./session-parser');
const {outputTps}=require('./metrics');
const {version}=require('./hybrid');
const {progress}=require('./speed-index');
const group="thread||'/'||COALESCE(turn,id)";
const aggregate=['COUNT(*) n','MAX(ms) last','MIN(ms) first','MAX(indexed) AS "indexed"',
  'COUNT(duration) samples','SUM(duration) durationMs','SUM(CASE WHEN duration>0 AND output_tokens>=0 THEN output_tokens END) timedOutput',
  'SUM(CASE WHEN duration>0 AND output_tokens>=0 THEN duration END) timedMs',
  ...fields.map(k=>'CASE WHEN COUNT('+k+')=COUNT(*) AND TOTAL(abs('+k+'))<=9007199254740991 THEN TOTAL('+k+') END '+k),
  "SUM(CASE WHEN issues!='' THEN 1 ELSE 0 END) warnings",
  "GROUP_CONCAT(DISTINCT model) models"].join(',');
function calculate(r) {
  if(!r)return null;
  const [i,c,o,a]=fields.map(k=>r[k]);
  const validIn=i!=null && c!=null && i>=c && c>=0;
  const validOut=o!=null && a!=null && o>=a && a>=0;
  const result={...r,uncached:validIn?i-c:null,nonreason:validOut?o-a:null,
    rate:validIn&&i>0?c/i:null,
    tps:r.n!=null?outputTps(r.timedOutput,r.timedMs):outputTps(o,r.duration)};
  return result;
}
function day(s) {
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s))throw Error('date');
  const [y,m,d]=s.split('-').map(Number),t=new Date(y,m-1,d);
  if(t.getFullYear()!==y||t.getMonth()!==m-1||t.getDate()!==d)throw Error('date');
  return t;
}
function range(p,now=new Date()){
  if(p.range==='all')return null;
  let a,b;
  if(p.range==='custom'){
    a=day(p.from);b=day(p.to);
    if(b<a)throw Error('range');
  }else{
    b=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    a=new Date(b);if(p.range==='week')a.setDate(a.getDate()-6);
  }
  b.setDate(b.getDate()+1);
  return [+a,+b];
}
// Stream projected timing columns on the local side. Never serialize the
// request list to the panel. LIMIT applies to history only, after this step.
const speedJoin=' LEFT JOIN clockRequests c ON c.rowid=(SELECT rowid FROM clockRequests x '+
  'WHERE x.id=r.id AND x.thread=r.thread AND x.turn=r.turn AND x.at IS r.ms AND x.output IS r.output_tokens '+
  "AND r.source='token_usage_record' ORDER BY x.file LIMIT 1)";
const speedOrder=' ORDER BY r.ms DESC,r.thread DESC,c.file DESC,c.ord DESC,r.id DESC';
function speedStats(rows,waits=[]){
  const bucket=()=>({n:0,tokens:0,ms:0,ns:0n,newest:null,oldest:null,skipped:0,reasons:{},sources:{},tps:null});
  const latest=bucket(),ten=bucket(),filtered=bucket();
  const inc=(o,k)=>{o[k]=(o[k]||0)+1;};
  let n=0,totalOutput=0;
  for(const r of rows){
    n++;
    if(totalOutput!=null&&Number.isSafeInteger(r.output_tokens)&&r.output_tokens>=0)totalOutput+=r.output_tokens;
    else totalOutput=null;
    const ok=r.ms!=null&&r.msGen>0&&r.output_tokens>1&&!r.reason&&r.kind;
    function include(b){
      if(!ok){inc(b.reasons,r.reason||'No matching timing');b.skipped++;return;}
      b.newest??=r.ms;b.oldest=r.ms;inc(b.sources,r.kind);
      b.n++;b.tokens+=r.output_tokens;b.ns+=BigInt(r.durationNs??Math.round(r.msGen*1e6));
    }
    if(!latest.n){
      include(latest);
      if(latest.n)latest.model=r.model;
    }
    if(ten.n<10)include(ten);
    include(filtered);
  }
  for(const b of [latest,ten,filtered]){
    b.ms=Number(b.ns/1000000n)+Number(b.ns%1000000n)/1e6;delete b.ns;
    b.quality=b.n?'estimated':b.reasons.Pending?'pending':'unavailable';
    if(b.n&&Number.isSafeInteger(b.tokens)&&Number.isFinite(b.ms)&&b.ms<=Number.MAX_SAFE_INTEGER)b.tps=outputTps(b.tokens,b.ms);
  }
  const sample=waits.slice().sort((a,b)=>a-b),k=sample.length;
  const ttft={n:k,mean:k?sample.reduce((a,b)=>a+b,0)/k:null,median:k?(sample[(k-1)>>1]+sample[k>>1])/2:null};
  return {version,latest,ten,filtered,ttft,n,totalOutput};
}
const clean=alias=>" AND NOT EXISTS(SELECT 1 FROM queue32 q WHERE q.file="+alias+".file AND q.thread="+alias+".thread AND q.turn="+alias+".turn)"+
  " AND EXISTS(SELECT 1 FROM cursor32 f JOIN cursors a USING(file) WHERE f.file="+alias+".file AND f.offset=a.offset AND f.signature=a.signature AND f.version=1)";
const speedJoin31=speedJoin+' LEFT JOIN speedRequests s ON s.file=c.file AND s.id=c.id'+
  ' LEFT JOIN timing32 z ON z.file=c.file AND z.id=c.id AND z.version=1'+clean('z');
const timingColumns='c.msGen,c.reason,c.kind,s.s6,s.excluded,s.tools,s.method,z.ns ns32,z.reason evidenceReason,z.method newMethod';
function selected(row,calculation){
  if(calculation==='legacy')return row;
  if(calculation==='s6'||row.method==='S6'&&row.s6>0){
    return {...row,msGen:row.s6,reason:row.excluded,kind:row.s6?'Model item interval union':null};
  }
  if(!row.msGen&&!row.s6&&row.excluded!=='Pending'&&Number.isSafeInteger(row.ns32)&&row.ns32>200000000&&
     ['S7','Recovered S6'].includes(row.newMethod)){
    return {...row,msGen:row.ns32/1e6,durationNs:row.ns32,reason:null,kind:row.newMethod==='S7'?'Segmented tool timing':'Recovered model intervals'};
  }
  if(!row.msGen&&row.excluded==='Pending')return {...row,reason:'Pending'};
  return row;
}
function speeds(db,where,args,calculation,ready){
  const base='SELECT id,thread,turn,ms,source,model,output_tokens'+where;
  const rows=db.prepare('SELECT r.ms,r.model,r.output_tokens,'+timingColumns+' FROM ('+base+') r'+speedJoin31+speedOrder);
  const mix={recovered:0,S7:0,s3Only:0,s6Only:0,both:0,S3:0,S6:0,other:0,pending:0,unavailable:0,excludedOutput:0,primary:{}};
  function *project(){
    for(const r of rows.iterate(...args)){
      const a=!!r.msGen,b=ready&&!!r.s6;
      if(a&&b)mix.both++;else if(a)mix.s3Only++;else if(b)mix.s6Only++;
      if(a)mix.S3++;else if(b)mix.S6++;
      else if(r.newMethod==='S7')mix.S7++;
      else if(r.newMethod==='Recovered S6')mix.recovered++;
      const chosen=selected(r,calculation);
      if(!chosen.msGen){
        const reason=calculation==='legacy'?r.reason:r.excluded==='Pending'||r.reason==='Pending'?'Pending':
          r.tools?(r.evidenceReason||'Incomplete tool-call timing'):r.excluded||r.reason;
        const name=reason||'No matching timing';
        mix.primary[name]=(mix.primary[name]||0)+1;
        if(name==='Pending')mix.pending++;else mix.unavailable++;
        if(!Number.isSafeInteger(r.output_tokens)||r.output_tokens<0||mix.excludedOutput==null)mix.excludedOutput=null;
        else mix.excludedOutput+=r.output_tokens;
      }
      yield chosen;
    }
  }
  // Group before joining. Only a full matched turn contributes a turn rate.
  const waits=[],turns={completed:0,eligible:0,partial:0,ms:0,tokens:0,last:null};
  // An identical archive is a second path, not a second turn. Distinct
  // proofs (or a pre-3.3 database) still use conservative copy handling.
  const copies=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sources33'").get()
    ?'count(DISTINCT coalesce((SELECT proof FROM sources33 b WHERE b.file=t.file),t.file))':'count(*)';
  const groups=db.prepare('WITH m AS (SELECT thread,turn,count(*) n'+where+
    ' AND turn IS NOT NULL GROUP BY thread,turn) SELECT m.n,min(t.validWait) wait,count(distinct t.validWait) nw,'+
    "max(t.status='task_complete') done,max(t.finish) finish,"+copies+" copies,min(coalesce(v.n,y.n)) size,min(coalesce(v.output,y.output)) tokens,min(coalesce(v.ms,y.ms)) ms,"+
    '(SELECT count(*) FROM records x WHERE x.thread=m.thread AND x.turn=m.turn'+
     (where.includes('usage34')?" AND NOT EXISTS(SELECT 1 FROM verdict34 d WHERE d.id=x.id AND d.state='excluded') AND NOT EXISTS(SELECT 1 FROM recovered34 f WHERE f.id=x.id)":"")+
     ') whole '+
    'FROM m JOIN clockTurns t USING(thread,turn) LEFT JOIN speedTurns v USING(file,thread,turn) '+
    'LEFT JOIN turn32 y ON y.file=t.file AND y.thread=t.thread AND y.turn=t.turn'+clean('y')+
    ' GROUP BY m.thread,m.turn ORDER BY finish DESC,m.thread,m.turn');
  for(const r of groups.iterate(...args)){
    if(r.nw===1)waits.push(r.wait);
    if(!r.done)continue;
    turns.completed++;
    if(r.n!==r.whole){turns.partial++;continue;}
    if(!ready||r.copies!==1||!r.ms||r.n!==r.size)continue;
    turns.eligible++;turns.ms+=r.ms;turns.tokens+=r.tokens;
    turns.last??={finish:r.finish,tokens:r.tokens,ms:r.ms,n:r.n,tps:outputTps(r.tokens,r.ms)};
  }
  const result=speedStats(project(),waits);
  return {...result,version,calculation,mix,turns};
}
function explain(r,calc,ready){
  const choice=selected(r,calc),result=requestSpeed(choice),added=choice.durationNs?choice.newMethod:null;
  const proof=ready&&r.proof?JSON.parse(r.proof):null;
  return {...result,method:result.ms?added||(calc==='s6'||calc==='hybrid'&&r.method==='S6'?'S6':'S3'):null,
    s3:r.msGen||r.reason||'No matching timing',s6:ready?r.s6||r.excluded||'No matching timing':'Pending',
    why:added==='S7'?'Verified local item and tool intervals':added?'Verified compaction boundaries':ready?calc==='hybrid'&&!result.ms&&r.tools&&r.evidenceReason||r.why:null,tools:ready?r.tools:null,short:proof?.short??false,
    difference:proof&&r.msGen?Math.abs(r.msGen/r.s6-1):null};
}
function requestSpeed(r){
  const ok=r.msGen>0&&r.output_tokens>1&&r.kind&&!r.reason;
  return {tps:ok?outputTps(r.output_tokens,r.msGen):null,ms:ok?r.msGen:null,
    source:ok?r.kind:null,quality:ok?'estimated':r.reason==='Pending'?'pending':'unavailable',
    reason:ok?null:r.reason||'No matching timing'};
}
function query(db,p={},now=new Date(),{listThreads=true}={}){
  const time=range(p,now),args=[],conditions=['1'];
  if(time){conditions.push('ms>=? AND ms<?');args.push(...time);}
  for(const k of ['thread','model'])if(p[k]){
    if(typeof p[k]!=='string'||p[k].length>90)throw Error('filter');
    conditions.push(k+'=?');args.push(p[k]);
  }
  if(p.project){
    if(!/^[0-9a-f]{24}$/.test(p.project))throw Error('project');
    conditions.push('thread IN (SELECT thread FROM directories WHERE project=?)');args.push(p.project);
  }
  const modern=db.prepare("SELECT 1 FROM sqlite_master WHERE name='usage34'").get();
  const where=' FROM '+(modern?'usage34':'records')+' WHERE '+conditions.join(' AND ');
  const sql=s=>db.prepare(modern?s:s.replaceAll('usage34','records'));
  const one=(s,...a)=>sql(s).get(...a);
  const all=(s,...a)=>sql(s).all(...a);
  const info=Object.fromEntries(all('SELECT key,value FROM info').map(r=>[r.key,r.value]));
  const status=JSON.parse(info.status||'{}');
  const sample=JSON.parse(info.sample||'null');
  const migration=progress(db),ready=migration.pending===0;
  const calculation=!ready||p.calculation==='legacy'?'legacy':p.calculation==='s6'?'s6':'hybrid';
  const speed=speeds(db,where,args,calculation,ready);
  speed.progress=migration;
  speed.evidence={state:one('SELECT status FROM logSource32 WHERE slot=1')?.status||'Not checked',
    turns:one('SELECT count(*) n FROM queue32').n,
    files:one('SELECT count(*) n FROM cursors c LEFT JOIN cursor32 f USING(file) WHERE f.signature IS NOT c.signature OR f.offset IS NOT c.offset').n};
  speed.analyzing=!!speed.evidence.files||!!speed.evidence.turns||!ready||!info.clockVersion||!!status.clockPending;
  // Page zero is the compact view (number for MCP, string for HTTP).
  // Skip grouping, request lookups and the list of IDs while history is closed.
  const compact=p.page===0||p.page==='0';
  const count=compact?null:one('SELECT COUNT(DISTINCT '+group+') n, COUNT(DISTINCT thread) threads,COUNT(DISTINCT CASE WHEN turn IS NOT NULL THEN '+group+' END) turns, SUM(turn IS NULL) unbound'+where,...args);
  const limit=12,page=compact?0:Math.min(Math.max(1,Math.trunc(+p.page)||1),Math.ceil(count.n/limit)||1);
  const groups=compact?[]:all('SELECT '+group+' key, thread, turn, '+aggregate+where+' GROUP BY '+group+
    ' ORDER BY last DESC,key LIMIT ? OFFSET ?',...args,limit,(page-1)*limit).map(r=>{
      const status=r.turn?one('SELECT status FROM ends WHERE thread=? AND turn=? LIMIT 1',r.thread,r.turn)?.status:null;
      return {...calculate(r),status,whole:r.turn?one('SELECT COUNT(*) n FROM usage34 WHERE thread=? AND turn=?',r.thread,r.turn).n:1};
    });
  let detail=null;
  if(!compact && p.open && typeof p.open==='string' && p.open.length<=128){
    const part=where+' AND '+group+'=?', values=[...args,p.open];
    const entry=one('SELECT thread,turn'+part+' LIMIT 1',...values);
    if(entry){
      const details=entry.turn?' FROM usage34 WHERE thread=? AND turn=?':part;
      const params=entry.turn?[entry.thread,entry.turn]:values;
      const total=calculate(one('SELECT '+aggregate+details,...params));
      const sub=Math.min(Math.max(1,+p.sub|0),Math.ceil(total.n/30)||1);
      const items=all('SELECT r.*,'+timingColumns+',s.why,s.proof FROM (SELECT *'+details+') r'+speedJoin31+speedOrder+
        ' LIMIT 30 OFFSET ?',...params,(sub-1)*30).map(r=>{
        const {pair,msGen,kind,reason,s6,excluded,tools,method,why,proof,newMethod,evidenceReason,ns32,...item}=r;
        return calculate({...item,id:item.id.slice(0,12),speed:explain(r,calculation,ready)});
      });
      const timing=speeds(db,details,params,calculation,ready);
      total.turnRate=one('SELECT count(*) n'+part,...values).n===total.n?timing.turns.last:null;
      total.speed=timing.filtered;
      total.turnTTFT=timing.ttft.median;
      const message=entry.turn?one("SELECT tokens,stop-begin ms FROM clockItems WHERE thread=? AND turn=? AND type='AgentMessage' "+
        'AND tokens>1 AND stop-begin>100 ORDER BY stop DESC,item LIMIT 1',entry.thread,entry.turn):null;
      if(message)total.message={...message,tps:outputTps(message.tokens,message.ms)};
      detail={...entry,key:p.open,items,total,sub};
    }
  }
  return {compatibility:require('./compatibility').assess(db,status,p,time,+now),status,speed,time,page,limit,groups,detail,count,revision:info.revision,sample,
    timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    summary:calculate(one('SELECT '+aggregate+where,...args)),
    undated:one('SELECT COUNT(*) n FROM usage34 WHERE ms IS NULL').n,
    projects:all('SELECT project,MIN(label) label FROM directories GROUP BY project ORDER BY label COLLATE NOCASE,project'),
    threads:compact||!listThreads?[]:all('WITH activity AS (SELECT thread, MAX(ms) latest FROM usage34 GROUP BY thread) '+
      'SELECT a.thread,a.latest FROM activity a LEFT JOIN directories d ON a.thread=d.thread WHERE (? IS NULL OR d.project=?) '+
      'UNION ALL SELECT d.thread,NULL FROM directories d WHERE (? IS NULL OR d.project=?) AND NOT EXISTS '+
      '(SELECT 1 FROM usage34 r WHERE d.thread=r.thread) ORDER BY latest DESC,thread',...Array(4).fill(p.project||null)),
    models:all('SELECT DISTINCT model FROM usage34 WHERE model IS NOT NULL ORDER BY model').map(r=>r.model)};
}
module.exports={query,range,calculate,speedStats};
