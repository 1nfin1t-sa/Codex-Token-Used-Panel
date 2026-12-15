'use strict';
const {modelKey,adapter}=require('./integrity');
const {SESSION_PARSER_VERSION}=require('./session-parser');
const {version,build}=require('../package.json');
function assess(db,status,p,time,now){
 const one=(sql,...args)=>db.prepare(sql).get(...args);
 if(!one("SELECT 1 FROM sqlite_master WHERE name='integrity33'"))return null;
 const x=status.sources||{},log=one('SELECT status,gen FROM logSource32 WHERE slot=1');
 const diag=JSON.parse(one("SELECT value FROM format33 WHERE name='logs'")?.value||'{}');
 const notices=[],counts={},versions=[new Set(),new Set(),new Set()],selected=modelKey(p.model);
 let unscoped=0,local=0,total=0,timing=0,critical=0,silent=0,files=0,waiting=0,valid=0;
 let earliest=null,latest=null,nextCheck=Infinity,unassigned=0,shadowed=0,corroborated=0,recovered=0,overflow=false;
 const add=(level,code,title,detail)=>notices.push({level,code,title,detail});
 const pending=!!(x.pending||x.catchingUp);
 const srcError=status.errors&&status.errors!==(x.reasons?.replacing||0);
 const inScope=(g,project)=>!(time&&g.ms!=null&&(g.ms<time[0]||g.ms>=time[1])||
      selected&&g.model&&g.model!==selected||p.project&&project&&p.project!==project);
 const rows=db.prepare('SELECT i.detail,s.project FROM integrity33 i LEFT JOIN scopes s USING(file)').iterate();
 for(const row of rows){
  const d=JSON.parse(row.detail);
  files++;unassigned+=d.counts.unassigned||0;valid+=d.valid;shadowed+=d.counts.shadowed||0;corroborated+=d.counts.corroborated||0;
  recovered+=d.recovered||0;
  for(const v of d.versions)v.forEach((x,i)=>{if(x&&versions[i].size<12)versions[i].add(x);});
  function gap(g){
   total+=g.n;
   counts[g.code]=(counts[g.code]||0)+g.n;
   if(g.ms!=null){earliest=Math.min(earliest??g.ms,g.ms);latest=Math.max(latest??g.ms,g.ms);}
   if(inScope(g,row.project)){
    if(time&&g.ms==null||selected&&!g.model||p.project&&!row.project)unscoped+=g.n;
    else local+=g.n;
   }
  }
  if(d.streak>=3)critical++;
  if(d.noItems>=3)timing++;
  for(const g of d.ranges){
   if(g.category==='timing')timing+=g.n;
   else gap(g);
  }
  // A turn is only an activity signal. There is no expected request count.
  // Require three distinct, completed, unanswered boundaries in one file/model.
  const groups=new Map();
  for(const e of d.activity){
   if(e.after>now||pending){waiting++;if(e.after>now)nextCheck=Math.min(nextCheck,e.after);continue;}
   if(!groups.has(e.model))groups.set(e.model,[]);
   groups.get(e.model).push(e);
  }
  for(const group of groups.values()){
   if(group.length<3){waiting+=group.length;continue;}
   silent++;
   for(const e of group)gap({...e,n:1,code:'activity'});
  }
  if(d.overflow)overflow=true;
 }
 const verified=one("SELECT ms,indexed FROM records WHERE issues='' AND ms IS NOT NULL ORDER BY ms DESC LIMIT 1");
 const parsed=one("SELECT max(indexed) at FROM records WHERE issues=''").at;
 const globalIssue=!!(srcError||x.unexpected||overflow);
 const outside=!!(total&&!local&&!unscoped);
 if(critical)add('critical','blocked','New usage format is unsupported','Repeated records failed validation. The affected source needs a parser update. Earlier usage is preserved.');
 if(srcError)add(x.reasons?.conflict?'critical':'warning','source','Showing previously indexed usage',
  x.reasons?.missing?'A source is missing. Recovery depends on the original data returning.':'Some source data is unavailable or has changed. Totals may be out of date.');
 if(counts.unknown||counts.structure||counts.required)add('warning','format','Usage format may have changed','Some usage events could not be recognized. Totals may be incomplete.');
 if(total>(counts.unknown||0)+(counts.structure||0)+(counts.required||0)+(counts.activity||0))
   add('warning','record','Some usage records could not be read','Invalid or incomplete fields can affect totals for this period.');
 if(silent)add('warning','silent','Usage updates may be incomplete','Completed activity could not be matched to usage. Missing token counts are unknown.');
 if(x.unexpected||overflow)add('warning','unknown','Some sources need review',overflow?'Activity exceeded the review window. Coverage is unknown.':'A session file name is unfamiliar. Its contents were not indexed.');
 const incompatible=log?.status?.startsWith('Unsupported')||diag.issues;
 const lost=log?.gen&&log.status==='Unavailable';
 if(timing||incompatible||lost)add('warning','timing','Generation speed data is limited','Some timing evidence is unavailable or incompatible. Token counts are assessed separately.');
 if(pending&&files)add('info','recovering','Checking historical usage','Totals will update as source checks finish.');
 const accounting=JSON.parse(one("SELECT value FROM info WHERE key='account34'")?.value||'null');
 const review=accounting&&(accounting.conflicts||accounting.unresolved||accounting.ambiguous);
 if(accounting?.conflicts)add('critical','identity','Conflicting usage evidence','Across all projects, some request identities have conflicting evidence. Only one source can contribute per request.');
 else if(accounting?.ambiguous)add('warning','accounting','Some usage needs review','Global reconciliation found uncertain requests. Unverified completions are not added to usage.');
 const scope=review?'Global reconciliation':outside?'Outside these filters':unscoped?'Some scope details are unknown':local?'Includes this selection':globalIssue?'Unknown':'No known usage gaps';
 if(outside)for(const n of notices)if(['blocked','format','record','silent'].includes(n.code))n.detail='Other filters are affected. '+n.detail;
 const evidence=log?.status||'Not checked',v=versions.map(set=>[...set].sort().join(', ')||'Unknown');
 const known=counts.required||counts.structure||counts.unknown||counts.partial||counts.inheritance;
 return {accounting,checked:now,notices,counts,scope,total,waiting,unassigned,shadowed,corroborated,files,critical,earliest,latest,recovered,
  nextCheck:Number.isFinite(nextCheck)?nextCheck:undefined,
  usageFormat:critical?'Unsupported in some sources':known?'Partially supported':!valid?'Unknown':'Compatible',
  timingFormat:incompatible?'Unsupported diagnostic source':timing?'Partially supported':evidence==='Ready'?'Compatible':'Unknown',
  integrity:review?'Needs review':accounting?.pending?'Reconciling':local?'Incomplete or uncertain':globalIssue||unscoped?'Unknown':pending?'Analyzing':waiting?'Waiting':!valid?'No data':'No issues detected',
  source:srcError?'Read error':pending?'Catching up':!files?'No data':'Available',
  recovery:pending?'Recovering':srcError?'Retry scheduled':total?'Pending review':'No action needed',
  index:pending?'Catching up':status.checked?'Available':'Waiting',evidence,timing,shape:diag.shape,userVersion:diag.userVersion,
  lastVerified:verified?.ms??null,lastParse:parsed,sessionVersion:v[0],schemaVersion:v[1],formatVersion:v[2],
  parser:SESSION_PARSER_VERSION,adapter:adapter.revision,indexSchema:'3.3 + integrity 1 + accounting 1',plugin:version,build};
}
module.exports={assess};
