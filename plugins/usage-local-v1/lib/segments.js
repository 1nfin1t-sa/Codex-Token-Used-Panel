'use strict';
const {validClock}=require('./metrics');
const {evaluate}=require('./hybrid');
const {segments}=require('./timeline');
const MS=1000000n,ms=x=>BigInt(x)*MS,abs=x=>x<0n?-x:x;
const instant=f=>BigInt(f.sec)*1000000000n+BigInt(f.nano);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const tools=new Set(['custom_tool_call','function_call']);
function unionNs(ranges){
 const ordered=ranges.slice().sort(([a],[b])=>a===b?0:a<b?-1:1);
 let start,end,total=0n;
 for(const [a,b] of ordered){
  if(typeof a!=='bigint'||typeof b!=='bigint'||a<0n||a>=b)throw RangeError('Invalid clock');
  start??=a;
  if(end==null||a>end)total+=b-a;
  else if(b>end)total+=b-end;
  if(end==null||b>end)end=b;
 }
 if(end==null||total>BigInt(Number.MAX_SAFE_INTEGER))throw RangeError('Unsafe interval');
 return {ns:Number(total),start,end,gap:Number(end-start-total)};
}
function index(rows,key){
 const map=new Map();
 for(const x of rows){const k=key(x);if(k==null)continue;if(!map.has(k))map.set(k,[]);map.get(k).push(x);}
 return k=>map.get(k)||[];
}
function safeOutput(r,models){
 if(!int(r.output)||r.output<=1||!int(r.reasoning)||r.reasoning>=r.output||r.issues||!models.length)return false;
 let text=0,reason=0,messages=0;
 for(const i of models){
   if(i.type==='Reasoning')reason++;
   else if(i.type==='AgentMessage'&&int(i.tokens)&&i.tokens){text+=i.tokens;messages++;}
   else return false;
 }
 // A single matched tool is required elsewhere. Reserve the full S6 framing
 // allowance for text. Never manufacture an individual tool token count.
 return (reason>0)===(r.reasoning>0)&&int(text)&&r.output-r.reasoning>text+11*messages;
}
function modelPairs(models,byItem){
 const pairs=[];
 for(const i of models){
   const list=byItem(i.key),o=list.filter(x=>x.kind==='open'),e=list.filter(x=>x.kind==='end');
   if(o.length!==1||e.length!==1||list.length!==2)return {error:o.length>1||e.length>1?'Conflicting item clocks':'Missing item clocks'};
   const a=o[0],b=e[0],type=i.type==='Reasoning'?'reasoning':'message';
   if(a.type!==type||b.type!==type||a.proc!==b.proc||a.gen!==b.gen||instant(a)>=instant(b))return {error:'Conflicting item clocks'};
   pairs.push([a,b]);
 }
 return {pairs};
}
function control(models,byItem){
 if(models.length<2||models[0].type!=='Reasoning'||models.at(-1).type!=='AgentMessage')return null;
 const {pairs}=modelPairs(models,byItem);if(!pairs)return null;
 if(pairs.some(([a])=>a.gen!==pairs[0][0].gen||a.proc!==pairs[0][0].proc))return null;
 const spans=pairs.map(([a,b])=>[instant(a),instant(b)]);
 const base=models.map(i=>[ms(i.begin),ms(i.stop)]);
 const all=unionNs(spans),tail=unionNs([...base.slice(0,-1),spans.at(-1)]);
 return {wall:Number(all.end-all.start),all:all.ns,tail:tail.ns,base:unionNs(base).ns};
}
function logsOverlap(diag,start,stop,e){
 return diag.runs.some(r=>r!==e&&instant(r)>=start&&(!int(r.total)||instant(r)-ms(r.total+1)<stop))||
  diag.receipts.some(r=>instant(r)>=start&&instant(r)<stop);
}
function paired(r,models,call,result,lower,prior,diag,exec,platform,detail){
 const {byItem,byCall,receipts,runs,opens}=diag;
 const reject=reason=>({reason});
 if(!call.item||!call.call||!result||result.kind!==call.kind+'_output'||result.call!==call.call||
    !int(result.at)||result.at<call.at||result.ord<=call.ord)return reject('Missing unique tool result');
 if(!safeOutput(r,models))return reject('Unproven output coverage');
 const first=models[0].begin,last=models.at(-1).stop;
 if(models.some(i=>i.responseAt>call.at)||!int(call.at)||call.at<=last||call.at>r.at||r.at-call.at>1000||first<lower||first<prior)return reject('Uncertain tool boundary');
 const raw=(call.at-first)*1e6;
 detail.raw=raw;
 const modelRanges=models.map(i=>[ms(i.begin),ms(i.stop)]);
 const pivot=models.at(-1).responseAt;
 if(int(pivot)&&pivot>=last&&pivot<call.at)detail.proxy=unionNs([...modelRanges,[ms(pivot),ms(call.at)]]).ns;
 const starts=byItem(call.item),ends=byCall(call.call);
 if(starts.length>1||ends.length>1)return reject('Conflicting tool evidence');
 if(!starts.length||!ends.length)return reject('Missing tool clocks');
 const a=starts[0],e=ends[0];
 if(a.kind!=='open'||e.kind!=='run'||a.type!==call.kind||e.type!==call.kind||a.proc!==e.proc||a.gen!==e.gen||!e.wait||Number(e.wait)<=0)return reject('Conflicting tool evidence');
 const composite=x=>x.gen===e.gen&&x.proc===e.proc&&x.wait===e.wait;
 const candidates=receipts.filter(composite);
 if(candidates.length>1||runs.filter(composite).length!==1)return reject('Receive key collision');
 if(!candidates.length)return reject('Missing completion evidence');
 const b=candidates[0];
 if(b.type!==call.kind||b.ctx!==e.ctx||a.ctx!==e.ctx)return reject('Conflicting tool identity');
 const {pairs,error}=modelPairs(models,byItem);
 if(error)return reject(error);
 if(pairs.some(([x])=>x.gen!==e.gen||x.proc!==e.proc||x.ctx!==e.ctx))return reject('Conflicting source generation');
 const start=instant(a),stop=instant(b),runEnd=instant(e);
 if(start>=stop||stop>=runEnd||start<ms(last)||stop>ms(r.at+1))return reject('Reversed tool timing');
 const alt=pairs.map(([x,y])=>[instant(x),instant(y)]);
 if(logsOverlap(diag,start,stop,e)||alt.some(([x,y],i)=>y>start||x<ms(lower)||i>0&&x<alt[i-1][1]))return reject('Interleaved stream');
 if(!e.ran||![e.total,e.dispatch,e.handler].every(int)||e.total-e.dispatch-e.handler<0||
   e.total-e.dispatch-e.handler>1||e.handler<=0)return reject('Missing execution evidence');
 // The completed log follows dispatch. Its truncated duration is only a
 // cross-check. The receipt precedes scheduling in the host itself.
 if(runEnd-ms(e.total+1)<stop||runEnd>=ms(result.at+1)||result.at<r.at)return reject('Execution order conflict');
 if(exec.some(x=>!int(x.begin)||!int(x.stop)||x.stop<x.begin||x.stop>first&&ms(x.begin)<stop&&x.stop>x.begin))return reject('Execution overlap');
 const expected=new Set([...models.map(x=>x.key),call.item]);
 if(opens.some(x=>instant(x)>=ms(first)&&instant(x)<stop&&!expected.has(x.item)))return reject('Unmatched stream item');
 const both=unionNs([...modelRanges,[start,stop]]),independent=unionNs([...alt,[start,stop]]);
 const ds=Number(abs(alt[0][0]-ms(first))),de=Number(abs(stop-ms(call.at)));
 const drift=Math.max(ds,de,...alt.flatMap(([x,y],i)=>[Number(abs(x-ms(models[i].begin))),Number(abs(y-ms(models[i].stop)))]));
 const diff=Math.abs(both.ns/independent.ns-1);
 Object.assign(detail,{matched:true,ns:both.ns,other:independent.ns,ds,de,drift,diff,tool:Number(stop-start),
   gap:both.gap,tailGap:Number(start-ms(last)),wait:Number(e.wait),wallOther:Number(stop-alt[0][0]),handler:e.handler,dispatch:e.dispatch});
 if(call.kind!=='custom_tool_call')return reject('Function stream not verified');
 if(platform!=='win32')return reject('Unverified platform clocks');
 if(stop-start<200n*MS||both.ns<=200000000)return reject('Short tool interval');
 if(drift>2000000||diff>0.01)return reject('Clock agreement failed');
 return {method:'S7',ns:both.ns,reason:null,begin:first,end:call.at+1,proof:{gap:both.gap,tool:Number(stop-start),
   alternate:independent.ns,drift,dispatch:e.dispatch,handler:e.handler,verified:true},pin:[a,b,e,...pairs.flat()]};
}
function analyze(t,rs,items,events,links,logs,platform=process.platform){
 const seg=segments(t,rs,links,events),byItem=index(logs,x=>x.item),byCall=index(logs,x=>x.call);
 const diag={byItem,byCall,receipts:logs.filter(x=>x.kind==='receipt'),runs:logs.filter(x=>x.kind==='run'),opens:logs.filter(x=>x.kind==='open')};
 const usage=links.filter(x=>x.kind==='usage'),ctx=usage[0]?.ctx;
 const calls=links.filter(x=>tools.has(x.kind)),results=links.filter(x=>x.kind.endsWith('_output'));
 const called=index(calls,x=>x.call),returned=index(results,x=>x.call),seen=index(links.filter(x=>x.kind!=='clock'),x=>x.item);
 const executions=events.filter(x=>x.kind==='execution'),clocks=index(links.filter(x=>x.kind==='clock'),x=>x.call);
 const valid=validClock(t)&&!t.unsafeTurn&&!seg.bad&&!!ctx&&usage.length===rs.length&&
   !links.some(x=>x.ctx&&x.ctx!==ctx)&&!seg.events.some(x=>x.kind==='ambiguous'||x.kind==='retry')&&
   rs.every((r,i)=>r.identified&&r.id&&r.thread===t.thread&&r.turn===t.turn&&r.file===t.file&&int(r.at)&&
    r.at>(i?rs[i-1].at:t.start)&&r.at<=t.finish&&usage[i]?.ord===r.ord&&usage[i].item===r.id&&usage[i].ctx===ctx&&usage[i].at===r.at);
 const recovered=valid&&seg.parts.length?evaluate(t,rs,items,seg.events):null;
 let pos=0,prior=t.start;
 const allItems=items.slice().sort((a,b)=>a.begin-b.begin);
 let itemPos=0;
 return rs.map((r,k)=>{
   const lower=k?rs[k-1].at:t.start,before=k?rs[k-1].ord:0;
   const batch=[];while(pos<links.length&&links[pos].ord<=r.ord)batch.push(links[pos++]);
   const own=batch.filter(x=>tools.has(x.kind)),written=batch.filter(x=>x.kind==='message'||x.kind==='reasoning');
   while(itemPos<allItems.length&&allItems[itemPos].stop<=lower)itemPos++;
   let end=itemPos;
   while(end<allItems.length&&allItems[end].begin<=r.at)end++;
   const models=allItems.slice(itemPos,end).filter(x=>x.stop>lower&&x.stop<=r.at).map(i=>{
     const c=clocks(i.item),z=c[0],source=written.find(x=>x.item===z?.item);
     const ok=c.length===1&&z.item&&z.ctx===ctx&&z.ord>before&&z.ord<r.ord&&z.begin===i.begin&&z.stop===i.stop&&
       source&&seen(z.item).length===1&&source.kind===(i.type==='Reasoning'?'reasoning':'message');
     return {...i,key:ok?z.item:null,responseAt:source?.at};
   });
   const detail={compacted:seg.parts.length>0,first:models[0]?.type||'none',reasons:models.filter(i=>i.type==='Reasoning').length,
      kind:own.length===1?own[0].kind:own.length?'multiple':'none',covered:models.some(i=>byItem(i.key).length)||own.some(c=>byItem(c.item).length)};
   const fail=reason=>({r,reason,detail});
   const priorEnd=prior;
   for(const c of own){
    const a=returned(c.call);
    prior=Math.max(prior,a.length===1&&a[0].ord>c.ord&&int(a[0].at)?a[0].at:Infinity);
   }
   if(!valid||r.unsafe||r.issues||seg.blocked.has(r.id)||batch.some(x=>['invalid','unknown'].includes(x.kind)))return fail(t.status?'Ambiguous boundary':'Pending');
   if(!models.length||models.some((i,j)=>!i.key||!int(i.begin)||!int(i.stop)||i.stop<=i.begin||i.begin<lower||
     j&&i.begin<models[j-1].stop||!int(i.responseAt)||i.responseAt<i.stop-2||i.responseAt>r.at)||models.length!==written.length||
     batch.filter(x=>x.kind==='clock').length!==models.length)return fail('Incomplete model clocks');
   const first=models[0].begin,last=own.at(-1)?.at??models.at(-1).stop;
   if(seg.parts.some(x=>x.stop>first&&x.begin<r.at)||results.some(x=>x.at>first&&x.at<last))return fail('Boundary overlap');
   if(r.s6)detail.control=control(models,byItem);
   if(r.msGen||r.s6)return fail('Already selected');
   if(own.length===0){
     const cand=recovered?.[k]?.s6;
     if(!cand?.ms||priorEnd>first)return fail(cand?.reason||'No recovery');
     return {r,method:'Recovered S6',ns:cand.ms*1e6,begin:cand.begin,end:cand.end,proof:cand,detail};
   }
   if(own.length!==1||own[0].ord<=written.at(-1).ord||priorEnd>first||called(own[0].call).length!==1||
      seen(own[0].item).length!==1||returned(own[0].call).length!==1)return fail('Unmatched or parallel tool');
   const c=own[0],result=returned(c.call)[0];
   if(result.ord<=r.ord||result.ord>=(rs[k+1]?.ord??Infinity)||result.at>t.finish||
      allItems.slice(itemPos,end).some(x=>x.begin<r.at&&x.stop>r.at)||batch.some(x=>x.kind==='clock'&&x.ord>=c.ord))return fail('Tool sequence conflict');
   return {r,detail,...paired(r,models,c,result,lower,priorEnd,diag,executions,platform,detail)};
 });
}
module.exports={analyze,paired,unionNs,safeOutput,control,index,instant,ms};
