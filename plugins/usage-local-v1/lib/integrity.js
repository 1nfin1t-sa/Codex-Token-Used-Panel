'use strict';
// 7 is the cursor/dedupe ABI, not an official Codex schema. Change revision
// when a fixture proves a new adapter. Adapters are local code, never data.
const {hash,alias,normalizeUsage,fields,parseTail,initial}=require('./session-parser');
const {proof,fault}=require('./source');
const adapter=Object.freeze({revision:1,decode:row=>row});
const limit=64,grace=90000;
const obj=x=>x!=null&&typeof x==='object'&&!Array.isArray(x);
const version=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0?String(x):
 typeof x==='string'&&/^\d{1,9}(?:\.\d{1,9}){0,4}(?:-(?:alpha|beta|rc|dev)(?:\.\d{1,9})?)?$/.test(x)?x:null;
const modelKey=m=>typeof m==='string'&&m.length<=75?hash(m).slice(0,24):null;
const classify=Object.freeze(['session_meta','turn_context','compacted','token_usage_record','token_count',
 'task_started','task_complete','turn_aborted','item_started','item_completed','reasoning','assistant',
 'function_call','custom_tool_call','function_call_output','custom_tool_call_output','tool_result','child']);
function suspect(row){
 const p=row?.payload;
 // Never search inside output, text, arguments, tools or strings.
 const known=/^(?:token_(?:count|usage)(?:_\w+)?|usage(?:_\w+)?|(?:model|response|request)_usage|tokens_used|tokens_billed)$/;
 return [row?.type,p?.type].some(k=>typeof k==='string'&&known.test(k))||
 [row,p,p?.info,row?.data,p?.data].some(x=>obj(x)&&
   ['usage','last_token_usage','thread_token_usage','total_token_usage','token_usage',...fields].some(k=>Object.hasOwn(x,k)));
}
function init(db){
 db.exec('CREATE TABLE IF NOT EXISTS integrity33(file TEXT PRIMARY KEY,scanned INTEGER,safe INTEGER,revision INTEGER,gaps INTEGER,detail TEXT);'+
 'CREATE TABLE IF NOT EXISTS format33(name TEXT PRIMARY KEY,value TEXT)');
}
function monitor(db,a=adapter){
 init(db);
 const q=s=>db.prepare(s),get=q('SELECT * FROM integrity33 WHERE file=?');
 const need=q('SELECT c.file FROM cursors c LEFT JOIN integrity33 i USING(file) WHERE c.offset IS NOT i.scanned OR (i.gaps>0 AND i.revision<?)');
 const save=q('INSERT OR REPLACE INTO integrity33 VALUES(?,?,?,?,?,?)');
 const old=q('SELECT thread,turn,ms,model,'+fields.join(',')+' FROM events WHERE id=? AND source=? LIMIT 1');
 const ledgerTurn=q("SELECT 1 FROM events WHERE thread=? AND turn=? AND source='token_usage_record' LIMIT 1");
 const stats={auditBytes:0,replayBytes:0,recovered:0};
 function begin(file,f,start,emit,prev){
  const saved=get.get(file),prior=saved&&JSON.parse(saved.detail);
  const d=prior||{ranges:[],activity:[],seen:0,valid:0,streak:0,counts:{},versions:[],recovered:0};
  let lo=0,hi=0,auditOnly=false,replaying=false,current,original;
  const witnesses=[];
  const count=k=>{d.counts[k]=(d.counts[k]||0)+1;};
  function note(code,s,p,ms,category='usage'){
   const m=modelKey(p?.model||s.model);
   if(category==='usage')d.streak=code==='structure'||code==='required'?d.streak+1:0;
   const last=d.ranges.at(-1);
   // Cap isolated intervals. The final slot coalesces the suffix and is
   // replayed with the same context rules, never by trusting a line number.
   if(d.ranges.length>=limit){
    last.hi=Math.max(last.hi,hi);last.group=true;last.ms=last.model=null;
    last.n++;if(category==='usage')last.category=category;
    return;
   }
   const g={lo,hi,code,category,model:m,ms:ms??null,n:1};
   d.ranges.push(g);
  }
  function activity(s,row,p,ms,event){
   const t=alias(p.turn_id)||s.turn;
   if(!t)return;
   const k=hash(t).slice(0,24);
   if(event==='turn_aborted'){d.activity=d.activity.filter(x=>x.k!==k);return;}
   if(event==='task_started'){
    if(d.open?.k!==k)d.open={k,start:ms};
   }
   const open=d.open;
   if(open?.k!==k)return;
   if(row.type==='response_item'&&p.type==='message'&&p.role==='assistant'&&ms!=null)open.answer=ms;
   if(event==='item_completed'&&['Reasoning','AgentMessage'].includes(p.item?.type)&&
      Number.isSafeInteger(p.started_at_ms)&&Number.isSafeInteger(p.completed_at_ms)&&
      p.completed_at_ms>p.started_at_ms&&Math.abs(p.completed_at_ms-ms)<=86400000)open.item=true;
   if(event==='task_complete'){
    if(open.used&&open.answer!=null){
     if(open.item){
      d.clockBaseline=Math.min(4,(d.clockBaseline||0)+1);
      d.noItems=0;
     }else if(!auditOnly&&d.clockBaseline>=4)d.noItems=Math.min(3,(d.noItems||0)+1);
    }
    if(!open.used&&open.start!=null&&open.answer>=open.start&&open.answer!=null&&ms!=null&&ms>=open.answer&&
       !d.activity.some(x=>x.k===k)){
     if(d.activity.length>=limit){d.activity.shift();d.overflow=true;}
     d.activity.push({k,model:modelKey(s.model),ms,after:Date.now()+grace});
    }
    delete d.open;
   }
  }
  function row(s,r,ms,event){
   const p=r?.payload,type=r?.type;
   const kind=type==='response_item'?(p?.type==='message'&&p.role==='assistant'?'assistant':p?.type):event||type;
   const bit=classify.indexOf(kind);
   if(bit>=0)d.seen|=1<<bit;
   if(type==='session_meta'){
    if(p?.parent_thread_id||p?.forked_from_id||p?.source?.subagent)d.seen|=1<<classify.indexOf('child');
    const v=[version(p?.cli_version),version(p?.schema_version??r.schema_version),version(p?.format_version??r.format_version)];
    if(v.some(Boolean)&&d.versions.length<8&&!d.versions.some(x=>x.join('/')===v.join('/')))d.versions.push(v);
    if(p?.subagent_history_start_ordinal!=null&&(!Number.isSafeInteger(p.subagent_history_start_ordinal)||p.subagent_history_start_ordinal<0))
      note('inheritance',s,p,ms);
    return true;
   }
   const ledger=type==='token_usage_record',counter=event==='token_count';
   if(!ledger&&!counter){
    if(suspect(r)){
     const u=p?.token_usage;
     if(event==='raw_response_completed'&&obj(u)&&typeof p.response_id==='string'&&p.response_id&&fields.every(k=>Number.isSafeInteger(u[k]))&&witnesses.length<4096){
      const g={lo,hi,code:'unknown',category:'usage',model:modelKey(p.model||s.model),ms,n:1};
      witnesses.push({id:hash('response:'+p.response_id),linked:!!(p.turn_id&&p.thread_id),u:normalizeUsage(u),g});
     }else note('unknown',s,p,ms);
    }
    if(!replaying&&obj(p))activity(s,r,p,ms,event);
    if(event==='item_completed'||event==='item_started'){
     const x=p.started_at_ms,y=p.completed_at_ms;
     if(x!=null&&(!Number.isSafeInteger(x)||Math.abs(ms-x)>86400000)||y!=null&&(!Number.isSafeInteger(y)||Math.abs(ms-y)>86400000)||
       x!=null&&y!=null&&y<x||['started_at_us','completed_at_us','completed_at_ns','started_at_ns'].some(k=>Object.hasOwn(p,k)))
        note('clock',s,p,ms,'timing');
    }
    return true;
   }
   // TokenCount(info:null,rate_limits:...) can be a quota-only signal.
   if(counter&&p.info===null&&Object.hasOwn(p,'rate_limits')){count('quota');return true;}
   const u=ledger?p?.usage:p?.info?.last_token_usage;
   if(!obj(u)){note('required',s,p,ms);return !Array.isArray(u);}
   const v=normalizeUsage(u);
   const mixed=(direct,nested)=>direct!=null&&nested!=null&&direct!==nested;
   if(fields.every(k=>v[k]==null)||mixed(u.cached_input_tokens,u.input_tokens_details?.cached_tokens)||
      mixed(u.reasoning_output_tokens,u.output_tokens_details?.reasoning_tokens)||
      ['response_id','turn_id','thread_id'].some(k=>p[k]!=null&&(typeof p[k]!=='string'||!p[k]||p[k].length>512))){
    note('structure',s,p,ms);return false;
   }
   const total=ledger?(p.thread_token_usage||p.total_token_usage):p.info?.total_token_usage;
   if(total&&Number.isSafeInteger(total.total_tokens)){
    const slot=ledger?'threadTotal':'contextTotal';
    if(!replaying&&d[slot]>total.total_tokens)count('reset');
    if(!replaying)d[slot]=total.total_tokens;
   }
   return true;
  }
  function record(s,p,r){
   const was=r.source==='token_usage_record'&&old.get(r.id,r.source);
   if(was&&['thread','turn',...fields].some(k=>was[k]!==r[k])){
    note('conflict',s,p,r.ms);return false;
   }
   if(r.issues&&r.source==='token_count'&&r.turn&&ledgerTurn.get(r.thread,r.turn)){
    count('shadowed');return true;
   }
   if(r.issues){
    note(fields.some(k=>r[k]==null)?'partial':r.ms==null?'timestamp':'semantic',s,p,r.ms);
   }else{
    d.streak=0;d.valid++;
    if(!p.response_id&&r.source==='token_usage_record')count('fallbackId');
    if(r.turn){
     const k=hash(r.turn).slice(0,24);
     if(d.open?.k===k)d.open.used=true;
     if(d.activity.length)d.activity=d.activity.filter(x=>x.k!==k);
    }
   }
   return true;
  }
  const hook={
   start(l,h){lo=l;hi=h;current=!replaying||original.some(g=>l>=g.lo&&l<g.hi);},
   bad(s,code){if(current)note(code,s,null,null);},
   decode(r){return current?a.decode(r):r;},
   row(...args){return !current||row(...args);},
   record(...args){return !current||record(...args);}
  };
  if(saved&&saved.scanned>start)throw fault('conflict');
  const upgrade=saved&&saved.revision<a.revision&&saved.gaps>0;
  if(upgrade){
   if(!prev||proof(f,saved.scanned).digest!==JSON.parse(prev.proof).digest)throw fault('conflict');
   original=d.ranges;d.ranges=[];d.streak=0;replaying=true;
   const stop=Math.max(...original.map(x=>x.hi));
   // Reconstruct header, fork and turn context up to the last affected
   // boundary. Only former quarantine ranges can reach the ledger.
   const end=parseTail(f,0,stop,initial(f),r=>{
    if(!current)return false;
    if(emit(r)){stats.recovered++;d.recovered++;return true;}return false;
   },()=>{},null,false,hook);
   if(end!==stop)throw fault('changing');
   stats.replayBytes+=stop;replaying=false;
  }
  if(start>(saved?.scanned||0)){
   // Metadata audit of Build 1 or rollback appends, never reinsert old rows.
   auditOnly=true;
   const from=saved?.scanned||0;
   const audit={...hook,start(l,h){hook.start(l,h);current=l>=from;}};
   if(parseTail(f,0,start,initial(f),()=>true,()=>{},null,false,audit)!==start)throw fault('changing');
   stats.auditBytes+=start;auditOnly=false;
  }
  function finish(offset){
   for(const {id,linked,u,g} of witnesses){
    const was=old.get(id,'token_usage_record');
    if(was&&fields.every(k=>was[k]===u[k])){count('corroborated');continue;}
    // An unscoped raw completion may belong to a different thread. It
    // cannot establish an expected request for the enclosing conversation.
    if(!was&&!linked){count('unassigned');continue;}
    if(was)g.code='conflict';
    if(d.ranges.length<limit)d.ranges.push(g);
    else{
     const last=d.ranges.at(-1);last.lo=Math.min(last.lo,g.lo);last.hi=Math.max(last.hi,g.hi);
     last.group=true;last.ms=last.model=null;last.category='usage';last.n++;
    }
   }
   d.ranges.sort((l,r)=>l.lo-r.lo);
   const safe=Math.min(offset,...d.ranges.map(g=>g.lo));
   save.run(file,offset,safe,a.revision,d.ranges.length,JSON.stringify(d));
  }
  return {hook,finish};
 }
 return {stats,begin,needs:()=>need.all(a.revision).map(x=>x.file)};
}
module.exports={monitor,init,adapter,version,modelKey,grace,limit,classify};
