'use strict';
const io=require('./source');
// Separate metadata cursor. Never change the ledger, legacy clocks or parser
// state. Decode only usage records and the outside of completed item envelopes.
const fs=require('node:fs');
const {hash,alias,metadataRow}=require('./session-parser');
const num=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const calls=new Set(['function_call','custom_tool_call','local_shell_call','web_search_call','tool_search_call','image_generation_call']);
const retries=new Set(['retry','error','stream_error','request_failed','turn_aborted']);
function scan(file,start,end,state,save,stats,observe){
 const fd=io.openSync(file,'r'),buf=Buffer.allocUnsafe(512*1024);
 let pos=start,parts=[],len=0;
 function row(){
   const ord=++state.line;
   if(ord<=state.boundary||!len)return;
   const head=(parts[0].length>=512?parts[0]:Buffer.concat(parts,Math.min(len,1024))).toString('utf8',0,1024);
   const env=/"type"\s*:\s*"([\w.]+)"/.exec(head)?.[1];
   const type=/"payload"\s*:\s*\{\s*"type"\s*:\s*"([\w.]+)"/.exec(head)?.[1];
   const at=Date.parse(/"timestamp"\s*:\s*"([^"]+)"/.exec(head)?.[1]);
   if(state.child&&state.created!=null&&at<state.created)return;
   const id=()=>alias(/"turn_id"\s*:\s*"([\w.-]+)"/.exec(head)?.[1]);
   function fact(kind,turn=state.turn,item=null,begin=null,stop=null,tokens=null){
     if(turn)save(turn,ord,kind,item,num(begin),num(stop),num(tokens));
   }
   if(stats)stats(env,type);
   if(observe)observe({env,type,at,ord,turn:state.turn,thread:state.thread,head,len,
     read:()=>len<=4*1024*1024?Buffer.concat(parts):null});
   if(env==='session_meta')return;
   if(env==='token_usage_record'){
     if(len>65536){fact('ambiguous');return;}
     const p=JSON.parse(Buffer.concat(parts).toString('utf8')).payload;
     if(alias(p.thread_id)!==state.thread)return;
     const turn=alias(p.turn_id);
     if(stats)stats('ledger',null,p);
     if(!turn||!p.response_id||state.turn!==turn)fact('ambiguous',turn||state.turn);
     // Mark the affected turn without replicating a ledger entry.
     if(turn)save(turn,ord,null);
     return;
   }
   if(env==='compacted'){fact('ambiguous');return;}
   if(env==='response_item'){
     if(calls.has(type))fact('call');
     else if(type==='reasoning')fact('reason');
     else if(type==='agent_message'||(type==='message'&&/"role"\s*:\s*"assistant"/.test(head)))fact('text');
     else if(/_output$|^tool_result$/.test(type))fact('result',state.turn,null,at,at);
     else if(!['configuration_update','additional_tools','message'].includes(type))fact('ambiguous');
     return;
   }
   if(env!=='event_msg')return;
   if(type==='task_started'){
     state.turn=id();if(state.turn)save(state.turn,ord,null);
   }else if(type==='task_complete'||type==='turn_aborted'){
     const turn=id()||state.turn;
     if(turn)save(turn,ord,null);
     if(turn===state.turn)state.turn=null;
   }else if(type==='item_completed'){
     if(len>4*1024*1024){fact('ambiguous',id()||state.turn);return;}
     const p=metadataRow(Buffer.concat(parts)),m=p.payload,i=m.item;
     if(m.thread_id&&alias(m.thread_id)!==state.thread)return;
     const turn=alias(m.turn_id);
     if(stats)stats('item',null,m);
     if(!turn||!i){fact('ambiguous',turn||state.turn);return;}
     if(['Reasoning','AgentMessage'].includes(i.type)){
       const key=typeof i.id==='string'&&i.id?hash(i.type+'|'+i.id):null;
       fact('model',turn,key,m.started_at_ms,m.completed_at_ms,i.type==='AgentMessage'?m.content_token_count:null);
     }else if(!['UserMessage','Plan'].includes(i.type))fact('execution',turn,null,m.started_at_ms,m.completed_at_ms);
     else if(i.type==='Plan')fact('ambiguous',turn);
   }else if(type==='exec_command_begin'||type==='exec_command_end'||retries.has(type))fact('retry',id()||state.turn);
   else if(type==='raw_response_completed'&&stats&&len<=4096)stats('raw',null,JSON.parse(Buffer.concat(parts).toString('utf8')).payload);
 }
 try{
   while(pos<end){
     const n=io.readSync(fd,buf,0,Math.min(buf.length,end-pos),pos);
     if(!n)throw Error('Source changed');
     let a=0;
     while(a<n){
       const idx=buf.indexOf(10,a),complete=idx>=0&&idx<n,b=complete?idx:n;
       // Most rows need only a small header. Item payloads are skipped by
       // metadataRow's string-aware scanner, never materialized as JS text.
       if(len<4*1024*1024)parts.push(Buffer.from(buf.subarray(a,Math.min(b,a+4*1024*1024-len))));
       len+=b-a;
       if(complete){
         try{row();}catch(e){if(e.errcode||e.code)throw e;state.invalid=true;}
         parts=[];len=0;
       }
       a=b+1;
     }
     pos+=n;
   }
   if(len)throw Error('Uncommitted evidence');
 }finally{io.closeSync(fd);}
}
module.exports={scan};
