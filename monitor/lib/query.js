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
      const items=all('SELECT *'+details+' ORDER BY ms DESC,id LIMIT 30 OFFSET ?',...params,(sub-1)*30).map(r=>{
        const {pair,...item}=r;return calculate({...item,id:item.id.slice(0,12)});
      });
      detail={...entry,key:p.open,items,total,sub};
    }
  }
  return {status,time,page,limit,groups,detail,count,revision:info.revision,sample,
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
module.exports={query,range,calculate};
