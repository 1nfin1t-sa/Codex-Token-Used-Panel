'use strict';
const {hash,alias,metadataRow}=require('./session-parser');
const {key}=require('./diagnostic');
const {scan}=require('./evidence');
// Flat payload keys only. Skip quoted strings and nested output without
// interpreting arguments, text, or anything inside a result as metadata.
function envelope(buf){
 if(!buf)return null;
 const pos=buf.indexOf('"payload"'),start=buf.indexOf(123,pos);
 if(pos<0||start<0)return null;
 const fields=Object.create(null);let depth=1,prop=null;
 for(let i=start+1;i<buf.length;i++){
   const c=buf[i];
   if(c===34){
     const a=++i;
     for(;i<buf.length&&buf[i]!==34;i++)if(buf[i]===92)i++;
     if(i>=buf.length)return null;
     if(depth!==1)continue;
     let j=i+1;while(j<buf.length&&buf[j]<=32)j++;
     if(buf[j]===58){prop=i-a<=20?buf.toString('utf8',a,i):null;continue;}
     if(['id','call_id','role','type'].includes(prop)){
       if(prop in fields||i-a>256)return null;
       fields[prop]=buf.toString('utf8',a,i);
     }
     prop=null;
   }else if(c===123||c===91)depth++;
   else if(c===125||c===93){if(--depth===0)return fields;}
   else if(c===44&&depth===1)prop=null;
 }
 return null;
}
function extra(file,path,start,end,state,insert,dirty){
 const observe=({env,type,at,ord,turn,thread,read})=>{
   const add=(kind,item=null,call=null,ctx=null,begin=null,stop=null)=>{
     if(!turn)return;
     dirty.add(turn);
     insert.run(file,thread,turn,ord,kind,Number.isSafeInteger(at)?at:null,item,call,ctx,begin,stop);
   };
   if(env==='token_usage_record'){
     const u=JSON.parse(read().toString('utf8')).payload;
     if(alias(u.thread_id)!==thread)return;
     const old=turn;turn=alias(u.turn_id);
     if(!turn||old!==turn||typeof u.response_id!=='string'){add('invalid');return;}
     add('usage',hash('response:'+u.response_id),null,key('scope',u.thread_id,u.turn_id));return;
   }
   if(env==='compacted'){add('marker');return;}
   if(env==='response_item'){
     if(!['message','reasoning','function_call','custom_tool_call','function_call_output','custom_tool_call_output'].includes(type)){
       if(!['additional_tools','configuration_update'].includes(type))add('unknown');return;
     }
     const p=envelope(read());
     if(!p||p.type!==type){add('invalid');return;}
     if(type==='message'&&p.role!=='assistant')return;
     add(type,key('item',type,p.id),key('call',p.call_id));return;
   }
   if(env!=='event_msg'||type!=='item_completed')return;
   const buf=read();
   if(!buf){add('invalid');return;}
   const m=metadataRow(buf).payload,i=m.item;
   if(m.thread_id&&alias(m.thread_id)!==thread)return;
   turn=alias(m.turn_id);if(!turn||!i)return;
   const ctx=key('scope',m.thread_id,m.turn_id);
   const a=m.started_at_ms,b=m.completed_at_ms;
   const kind=i.type==='ContextCompaction'?'compact':i.type==='Reasoning'?'reasoning':i.type==='AgentMessage'?'message':null;
   if(!kind)return;
   add(kind==='compact'?kind:'clock',key('item',kind,i.id),i.id?hash(i.type+'|'+i.id):null,ctx,
     Number.isSafeInteger(a)?a:null,Number.isSafeInteger(b)?b:null);
 };
 scan(path,start,end,state,(turn)=>dirty.add(turn),null,observe);
}
// Match the committed marker to its explicit completed compaction interval.
// Its associated usage belongs to compression and is never a recovered sample.
function segments(t,rs,links,events){
 const markers=links.filter(x=>x.kind==='marker'),parts=links.filter(x=>x.kind==='compact');
 const bad={bad:true,parts:[],blocked:new Set(),events};
 if(!markers.length&&!parts.length)return {...bad,bad:false};
 if(markers.length!==parts.length||!markers.length)return bad;
 const remove=new Set(),blocked=new Set(),ids=new Set();let edge=t.start;
 for(let j=0;j<parts.length;j++){
   const c=parts[j],m=markers[j];
   if(!c.item||ids.has(c.item)||![c.begin,c.stop,c.at,m.at].every(Number.isSafeInteger)||
      c.begin<edge||c.stop<=c.begin||c.stop>t.finish||m.ord>=c.ord||m.at<c.begin||m.at>c.stop||
      c.at<c.stop||c.at-c.stop>1000||!events.some(e=>e.ord===m.ord&&e.kind==='ambiguous')||
      !events.some(e=>e.ord===c.ord&&e.kind==='execution'&&e.begin===c.begin&&e.stop===c.stop))return bad;
   ids.add(c.item);edge=c.stop;remove.add(m.ord);
   for(const r of rs){
     if(r.at>=c.begin&&r.at<=c.stop)blocked.add(r.id);
     if(r.ord>m.ord&&r.ord<c.ord||r.at<c.begin&&r.ord>m.ord||r.at>c.stop&&r.ord<c.ord)return bad;
   }
 }
 return {bad:false,parts,blocked,events:events.filter(e=>!remove.has(e.ord))};
}
module.exports={extra,envelope,segments};
