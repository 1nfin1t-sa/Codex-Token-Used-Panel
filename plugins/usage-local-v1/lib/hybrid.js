'use strict';
// Pure request-level timing. Raw clocks and the legacy numerator are immutable.
const {validClock,MIN_WINDOW_MS}=require('./metrics');
const version='3.1.0';
const valid=x=>Number.isSafeInteger(x)&&x>=0;
function union(intervals){
 const list=intervals.map(([a,b])=>{
   if(!valid(a)||!valid(b)||b<a)throw RangeError('Invalid interval');
   return [a,b];
 }).filter(([a,b])=>a<b).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const ranges=[];
 let raw=0;
 for(const [a,b] of list){
   raw+=b-a;
   if(!valid(raw))throw RangeError('Unsafe duration');
   const last=ranges.at(-1);
   if(last&&a<=last[1])last[1]=Math.max(b,last[1]);
   else ranges.push([a,b]);
 }
 const ms=ranges.reduce((n,[a,b])=>n+(b-a),0);
 return {ms,ranges,raw,overlap:raw-ms,gap:ranges.length?ranges.at(-1)[1]-ranges[0][0]-ms:0};
}
const same=(a,b)=>['file','thread','turn'].every(k=>a[k]&&a[k]===b[k]);
const intersects=(a,b,c,d)=>a<d&&c<b;
function choose(s3,s6,official=null){
 // No production adapter supplies verified official intervals in this version.
 if(official?.verified===true&&['S1','S2'].includes(official.method)&&valid(official.ms)&&official.ms&&
   valid(official.output)&&official.output>1&&official.output===s3.output&&official.request===s3.id&&!!s3.id){
   return {method:official.method,ms:official.ms,tokens:official.output-(official.method==='S1'?1:0),why:'Verified request timing'};
 }
 const a=valid(s3.msGen)&&s3.msGen>MIN_WINDOW_MS&&s3.kind&&!s3.reason&&valid(s3.output)&&s3.output>1;
 const b=valid(s6.ms)&&s6.ms>MIN_WINDOW_MS&&!s6.reason&&valid(s3.output)&&s3.output>1;
 if(a)return {method:'S3',ms:s3.msGen,tokens:s3.output,why:s6.tools?'First output through tool call':b?'Both available · retain TTFT boundary':'Only TTFT boundary qualified'};
 if(b)return {method:'S6',ms:s6.ms,tokens:s3.output,why:'Complete model intervals without a usable TTFT boundary'};
 return {method:null,ms:null,tokens:null,why:s6.reason||s3.reason||'No matching timing'};
}
// Independent guard for a single usage window. A verified tool interval is
// only a test seam. No interval is synthesized between two observed events.
function candidate(t,r,items,{lower=t.start,tools=0,calls=[],executions=[],error=null,observedText=0,observedReason=0}={}){
 const fail=reason=>({ms:null,reason,tools});
 if(!t.status)return fail('Pending');
 if(t.status!=='task_complete')return fail('Stopped turn');
 if(!validClock(t))return fail('Inconsistent turn clock');
 if(!same(t,r)||!r.id||!r.identified||t.unsafeTurn||r.unsafe||!valid(lower)||!valid(r.at)||r.at<=lower||r.at>t.finish)
   return fail('Ambiguous request boundary');
 if(!valid(r.output)||r.output<=1||!valid(r.reasoning)||r.reasoning>r.output||r.issues)return fail('Invalid usage');
 if(error)return fail(error);
 if(r.toolAt!=null&&r.toolAt<=r.at&&!tools)return fail('Tool execution overlap');
 if(tools!==calls.length||calls.some(c=>!c.verified||!same(c,r)||c.request!==r.id))return fail('Incomplete tool-call timing');
 const seen=new Map(),windows=[];
 let text=0,reason=0,tokens=0;
 for(const i of [...items,...calls]){
   if(!same(i,r)||!i.item||i.request&&i.request!==r.id)return fail('Unmatched output interval');
   const old=seen.get(i.item);
   if(old){
     if(['type','begin','stop','tokens'].some(k=>i[k]!==old[k]))return fail('Conflicting item timing');
     continue;
   }
   seen.set(i.item,i);
   if(!valid(i.begin)||!valid(i.stop)||i.stop<=i.begin)return fail('Missing or invalid interval');
   if(i.begin<lower||i.stop>r.at)return fail('Interval crosses request');
   if(i.type==='AgentMessage'){
     if(!valid(i.tokens)||!i.tokens)return fail('Missing message token count');
     text++;tokens+=i.tokens;
   }else if(i.type==='Reasoning')reason++;
   else if(i.type!=='ToolGeneration'||!calls.includes(i)||!valid(i.tokens))return fail('Unmatched output interval');
   else tokens+=i.tokens;
   windows.push([i.begin,i.stop]);
 }
 if(!windows.length)return fail('Missing model output interval');
 if((r.reasoning>0)!==(reason>0)||observedText>text||observedReason>reason)return fail('Incomplete generation coverage');
 // Content and ledger counts include different framing. Bound the *residual*,
 // never invent tokens. A reasoning-only sample must account for all output.
 const residual=r.output-r.reasoning-tokens;
 if(!valid(tokens)||!valid(residual)||residual>11*text)return fail('Unmatched output interval');
 let u;
 try{u=union(windows);}catch{return fail('Unsafe duration');}
 const begin=u.ranges[0][0],end=u.ranges.at(-1)[1];
 if(r.at-end>1000)return fail('Uncertain completion gap');
 if(u.ms<=MIN_WINDOW_MS)return fail('Short or reversed interval');
 if(executions.some(x=>!x.independent&&(!valid(x.begin)||!valid(x.stop)||x.begin>x.stop||
     x.stop>x.begin&&u.ranges.some(([a,b])=>intersects(a,b,x.begin,x.stop)))))return fail('Tool execution overlap');
 return {ms:u.ms,reason:null,tools,begin,end,count:seen.size,raw:u.raw,gap:u.gap,overlap:u.overlap,residual,
   early:valid(t.wait)?Math.max(0,t.start+t.wait-begin):null,short:u.ms<=500};
}
function evaluate(t,requests,items,events){
 const ctx=requests.map(()=>({items:[],tools:0,observedText:0,observedReason:0,executions:[]}));
 const locate=(field,x,inclusive)=>{
   let a=0,b=requests.length;
   while(a<b){
     const mid=Math.floor((a+b)/2),v=requests[mid][field];
     if(v>x||inclusive&&v===x)b=mid;else a=mid+1;
   }
   return a<requests.length?a:-1;
 };
 const proof=new Map(),executions=[];
 let fatal=null;
 const reject=why=>{fatal??=why;};
 for(const event of events){
   const {kind,ord,item,begin,stop,tokens}=event;
   if(kind==='model'){
     if(!item)reject('Missing item identity');
     const previous=proof.get(item);
     if(previous&&(previous.begin!==begin||previous.stop!==stop||previous.tokens!==tokens))reject('Conflicting item timing');
     proof.set(item,event);
   }else if(kind==='execution')executions.push(event);
   else if(kind==='result')continue;
   else if(kind==='retry'||kind==='ambiguous')reject('Ambiguous request boundary');
   else{
     const k=locate('ord',ord,false);
     if(k<0){reject('Unmatched output interval');continue;}
     if(kind==='call')ctx[k].tools++;
     if(kind==='text')ctx[k].observedText++;
     if(kind==='reason')ctx[k].observedReason++;
   }
 }
 for(const i of items){
   const ev=proof.get(i.item);
   if(!ev||ev.begin!==i.begin||ev.stop!==i.stop||ev.tokens!==i.tokens)reject('Missing or conflicting item evidence');
   proof.delete(i.item);
   const k=locate('at',i.stop,true);
   if(k<0){reject('Unmatched output interval');continue;}
   ctx[k].items.push(i);
 }
 if(proof.size)reject('Unmatched output interval');
 if(requests.some((r,k)=>k&&(!valid(r.at)||r.at<=requests[k-1].at)))reject('Ambiguous request boundary');
 return requests.map((r,k)=>{
   const lower=k?requests[k-1].at:t.start;
   const c=ctx[k];
   if(!c.tools&&r.kind==='tool call')c.tools=1;
   c.executions=executions;
   // An unresolved parallel execution is never subtracted from the union.
   const s6=candidate(t,r,c.items,{...c,lower,error:fatal||c.error});
   if(s6.ms&&events.some(e=>e.kind==='result'&&e.begin>s6.begin&&e.begin<s6.end)){
     s6.reason='Tool execution overlap';s6.ms=null;
   }
   const pick=choose(r,s6);
   return {r,s6,pick};
 });
}
function turnRate(t,rows){
 if(!rows.length||!validClock(t)||!rows.every(x=>x.pick.ms))return null;
 const intervals=rows.map(({r,s6,pick})=>pick.method==='S3'?[r.endpoint-pick.ms,r.endpoint]:[s6.begin,s6.end]);
 if(intervals.some(([a,b],i)=>!valid(a)||!valid(b)||a>=b||i&&a<intervals[i-1][1]))return null;
 const output=rows.reduce((n,x)=>n+x.r.output,0),ms=rows.reduce((n,x)=>n+x.pick.ms,0);
 return valid(ms)&&valid(output)?{output,ms}:null;
}
module.exports={version,union,candidate,choose,evaluate,turnRate};
