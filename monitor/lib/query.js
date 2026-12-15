'use strict';
const {fields}=require('./session-parser');
const {outputTps}=require('./metrics');
const group="thread||'/'||COALESCE(turn,id)";
const aggregate=['COUNT(*) n','MAX(ms) last','MIN(ms) first','MAX(indexed) AS "indexed"',
  'COUNT(duration) samples','SUM(duration) durationMs','SUM(CASE WHEN duration>0 AND output_tokens>=0 THEN output_tokens END) timedOutput',
  'SUM(CASE WHEN duration>0 AND output_tokens>=0 THEN duration END) timedMs',
  ...fields.map(k=>'CASE WHEN COUNT('+k+')=COUNT(*) THEN SUM('+k+') END '+k),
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
  const bucket=()=>({n:0,tokens:0,ms:0,newest:null,oldest:null,skipped:0,reasons:{},sources:{},tps:null});
  const latest=bucket(),ten=bucket(),filtered=bucket();
  const inc=(o,k)=>{o[k]=(o[k]||0)+1;};
  let n=0,totalOutput=0;
  for(const r of rows){
    n++;
    if(r.output_tokens>=0)totalOutput+=r.output_tokens;
    const ok=r.ms!=null&&r.msGen>0&&r.output_tokens>1&&!r.reason&&r.kind;
    function include(b){
      if(!ok){inc(b.reasons,r.reason||'No matching timing');b.skipped++;return;}
      b.newest??=r.ms;b.oldest=r.ms;inc(b.sources,r.kind);
      b.n++;b.tokens+=r.output_tokens;b.ms+=r.msGen;
    }
    if(!latest.n){
      include(latest);
      if(latest.n)latest.model=r.model;
    }
    if(ten.n<10)include(ten);
    include(filtered);
  }
  for(const b of [latest,ten,filtered]){
    b.quality=b.n?'estimated':b.reasons.Pending?'pending':'unavailable';
    if(b.n&&Number.isSafeInteger(b.tokens)&&Number.isSafeInteger(b.ms))b.tps=outputTps(b.tokens,b.ms);
  }
  const sample=waits.slice().sort((a,b)=>a-b),k=sample.length;
  const ttft={n:k,mean:k?sample.reduce((a,b)=>a+b,0)/k:null,median:k?(sample[(k-1)>>1]+sample[k>>1])/2:null};
  return {version:'2.1.0',latest,ten,filtered,ttft,n,totalOutput};
}
function speeds(db,where,args){
  const base='SELECT id,thread,turn,ms,source,model,output_tokens'+where;
  const rows=db.prepare('SELECT r.ms,r.model,r.output_tokens,c.msGen,c.reason,c.kind FROM ('+base+') r'+speedJoin+speedOrder);
  // A turn contributes once, independently of how many requests matched.
  const waits=db.prepare('SELECT MIN(t.validWait) wait FROM (SELECT DISTINCT thread,turn'+where+
    ' AND turn IS NOT NULL) r JOIN clockTurns t USING(thread,turn) WHERE t.validWait IS NOT NULL '+
    'GROUP BY r.thread,r.turn HAVING COUNT(DISTINCT t.validWait)=1').all(...args).map(r=>r.wait);
  return speedStats(rows.iterate(...args),waits);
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
  const where=' FROM records WHERE '+conditions.join(' AND ');
  const sql=s=>db.prepare(s);
  const one=(s,...a)=>sql(s).get(...a);
  const all=(s,...a)=>sql(s).all(...a);
  const info=Object.fromEntries(all('SELECT key,value FROM info').map(r=>[r.key,r.value]));
  const status=JSON.parse(info.status||'{}');
  const sample=JSON.parse(info.sample||'null');
  const speed=speeds(db,where,args);
  speed.analyzing=!info.clockVersion||!!status.clockPending;
  // Page zero is the compact view (number for MCP, string for HTTP).
  // Skip grouping, request lookups and the list of IDs while history is closed.
  const compact=p.page===0||p.page==='0';
  const count=compact?null:one('SELECT COUNT(DISTINCT '+group+') n, COUNT(DISTINCT thread) threads,COUNT(DISTINCT CASE WHEN turn IS NOT NULL THEN '+group+' END) turns, SUM(turn IS NULL) unbound'+where,...args);
  const limit=12,page=compact?0:Math.min(Math.max(1,Math.trunc(+p.page)||1),Math.ceil(count.n/limit)||1);
  const groups=compact?[]:all('SELECT '+group+' key, thread, turn, '+aggregate+where+' GROUP BY '+group+
    ' ORDER BY last DESC,key LIMIT ? OFFSET ?',...args,limit,(page-1)*limit).map(r=>{
      const status=r.turn?one('SELECT status FROM ends WHERE thread=? AND turn=? LIMIT 1',r.thread,r.turn)?.status:null;
      return {...calculate(r),status,whole:r.turn?one('SELECT COUNT(*) n FROM records WHERE thread=? AND turn=?',r.thread,r.turn).n:1};
    });
  let detail=null;
  if(!compact && p.open && typeof p.open==='string' && p.open.length<=128){
    const part=where+' AND '+group+'=?', values=[...args,p.open];
    const entry=one('SELECT thread,turn'+part+' LIMIT 1',...values);
    if(entry){
      const details=entry.turn?' FROM records WHERE thread=? AND turn=?':part;
      const params=entry.turn?[entry.thread,entry.turn]:values;
      const total=calculate(one('SELECT '+aggregate+details,...params));
      const sub=Math.min(Math.max(1,+p.sub|0),Math.ceil(total.n/30)||1);
      const items=all('SELECT r.*,c.msGen,c.kind,c.reason FROM (SELECT *'+details+') r'+speedJoin+speedOrder+
        ' LIMIT 30 OFFSET ?',...params,(sub-1)*30).map(r=>{
        const {pair,msGen,kind,reason,...item}=r;
        return calculate({...item,id:item.id.slice(0,12),speed:requestSpeed(r)});
      });
      const timing=speeds(db,details,params);
      total.speed=timing.filtered;
      total.turnTTFT=timing.ttft.median;
      const message=entry.turn?one("SELECT tokens,stop-begin ms FROM clockItems WHERE thread=? AND turn=? AND type='AgentMessage' "+
        'AND tokens>1 AND stop-begin>100 ORDER BY stop DESC,item LIMIT 1',entry.thread,entry.turn):null;
      if(message)total.message={...message,tps:outputTps(message.tokens,message.ms)};
      detail={...entry,key:p.open,items,total,sub};
    }
  }
  return {status,speed,time,page,limit,groups,detail,count,revision:info.revision,sample,
    timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    summary:calculate(one('SELECT '+aggregate+where,...args)),
    undated:one('SELECT COUNT(*) n FROM records WHERE ms IS NULL').n,
    projects:all('SELECT project,MIN(label) label FROM directories GROUP BY project ORDER BY label COLLATE NOCASE,project'),
    threads:compact||!listThreads?[]:all('WITH activity AS (SELECT thread, MAX(ms) latest FROM records GROUP BY thread) '+
      'SELECT a.thread,a.latest FROM activity a LEFT JOIN directories d ON a.thread=d.thread WHERE (? IS NULL OR d.project=?) '+
      'UNION ALL SELECT d.thread,NULL FROM directories d WHERE (? IS NULL OR d.project=?) AND NOT EXISTS '+
      '(SELECT 1 FROM records r WHERE d.thread=r.thread) ORDER BY latest DESC,thread',...Array(4).fill(p.project||null)),
    models:all('SELECT DISTINCT model FROM records WHERE model IS NOT NULL ORDER BY model').map(r=>r.model)};
}
module.exports={query,range,calculate,speedStats};
