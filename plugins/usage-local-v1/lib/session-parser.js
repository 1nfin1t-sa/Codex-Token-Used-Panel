'use strict';
const {isUtf8}=require('node:buffer');
const io=require('./source');
// Derived from codex-monitor 0.6.4 lib/session-parser.js. MIT, see LICENSE.
// Cursor state is serializable and contains no text, locations or raw messages.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const SESSION_PARSER_VERSION = 7;
const MAX_DURATION_MS = 10 * 60 * 1000;

function walkFiles(dir, predicate, out = [], onError) {
  let entries;
  try { entries = fs.readdirSync(dir, {withFileTypes: true}); } catch (error) { onError?.(error,dir);return out; }
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(file, predicate, out, onError);
    else if (entry.isFile() && predicate(file)) out.push(file);
  }
  return out;
}
const fields = ['input_tokens','cached_input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
function optionalFinite(value) { return Number.isSafeInteger(value) ? value : null; }
function normalizeUsage(u = {}) {
  return {
    input_tokens: optionalFinite(u.input_tokens),
    cached_input_tokens: optionalFinite(u.cached_input_tokens ?? u.input_tokens_details?.cached_tokens),
    output_tokens: optionalFinite(u.output_tokens),
    reasoning_output_tokens: optionalFinite(u.reasoning_output_tokens ?? u.output_tokens_details?.reasoning_tokens),
    total_tokens: optionalFinite(u.total_tokens)
  };
}
function usageTuple(u) { return fields.map(k => u?.[k] == null ? '?' : u[k]).join('/'); }
function timestampMs(value) { const ms = typeof value==='string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(value) ? Date.parse(value) : NaN; return Number.isFinite(ms) ? ms : null; }
function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function fileSessionId(file) { file=file.name||file; return path.basename(file).match(/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.jsonl$/i)?.[1] || path.basename(file, '.jsonl'); }
function alias(id) {
  if(typeof id!=='string'||!id) return null;
  return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)
    ? id.slice(0,8)+'…'+hash(id).slice(0,10)+'…'+id.slice(-8) : hash(id).slice(0,24);
}
function modelName(m) { return typeof m==='string' && /^[a-z\d][a-z\d._:/-]{0,74}$/i.test(m) ? m : null; }
function warnings(u,ms) {
  const [i,c,o,r,t] = fields.map(k=>u[k]), issues=[];
  if(ms==null) issues.push('缺時間');
  if([i,c,o,r,t].includes(null)) issues.push('欄位不足');
  if([i,c,o,r,t].some(x=>x<0)) issues.push('負數');
  if(c!=null && i!=null && c>i) issues.push('快取超出輸入');
  if(r!=null && o!=null && r>o) issues.push('推理超出輸出');
  if(i!=null && o!=null && t!=null && i+o!==t) issues.push('總量不符');
  return issues.join('、');
}
function resetTiming(s,ms,basis) {
  s.start=ms; s.basis=basis; s.first=null; s.last=null;
}
function initial(file) {
  return {line:0,thread:alias(fileSessionId(file)),header:false,turn:null,model:null,bad:0,inherited:0,excluded:0};
}
function consume(s,row,emit,finish,observe,guard) {
  const p=row?.payload;
  if(!p || typeof p!=='object'||Array.isArray(p)){guard?.row(s,row,timestampMs(row?.timestamp),null);return;}
  const ms=timestampMs(row.timestamp), event=row.type==='event_msg'?p.type:null;
  guard?.evidence?.(s,row,ms,event);
  if(row.type==='session_meta'){
    guard?.row(s,row,ms,event);
    if(!s.header) {
      s.header=true;
      s.thread=alias(p.id||p.thread_id)||s.thread;
      s.created=ms;
      s.boundary=Number.isSafeInteger(p.subagent_history_start_ordinal)?p.subagent_history_start_ordinal:0;
      s.child=!!(p.forked_from_id||p.parent_thread_id||p.source?.subagent);
    }
    return;
  }
  const ledger=row.type==='token_usage_record', counter=event==='token_count';
  const foreign=typeof p.thread_id==='string'&&p.thread_id&&alias(p.thread_id)!==s.thread;
  if(foreign&&!s.child&&(ledger||counter))guard?.bad(s,'foreign');
  if(s.line<=s.boundary || foreign || (s.child && !s.boundary && ms!=null && s.created!=null && ms<s.created)) {
    if(ledger||counter)s.inherited++;
    return;
  }
  if(guard&&!guard.row(s,row,ms,event)){s.excluded++;return;}
  if(!ledger&&!counter)observe?.(s,row,ms,event);
  if(event==='task_started') {
    const nextTurn=alias(p.turn_id);
    if(!nextTurn||nextTurn!==s.turn)s.model=null;
    s.turn=nextTurn;s.started=true;s.latestLedger=null;
    resetTiming(s,ms,'task_started');
  } else if (row.type==='turn_context') {
    const id=alias(p.turn_id);
    if(id && s.turn!==id){s.turn=id;resetTiming(s,null,null);}
    s.model=modelName(p.model);
  } else if(event==='task_complete'||event==='turn_aborted') {
    const id=alias(p.turn_id)||s.turn;
    if(id)finish(s.thread,id,event);
    if(!id||id===s.turn){s.turn=null;s.model=null;s.started=false;resetTiming(s,null,null);}
  } else if(event==='user_message' && s.first==null) {
    resetTiming(s,ms,'user_message');
  } else if(row.type==='response_item') {
    if(['function_call_output','custom_tool_call_output','local_shell_call_output','tool_result'].includes(p.type)){
      resetTiming(s,ms,'tool_output');
    }else if(['function_call','custom_tool_call','reasoning','local_shell_call'].includes(p.type) ||
             (p.type==='message' && p.role==='assistant')){
      s.first ??= ms; s.last=ms;
    }
  } else if(ledger || counter) {
    const raw=ledger?p.usage:p.info?.last_token_usage;
    if(!raw || typeof raw!=='object'){s.excluded++;return;}
    // Unattributed copies from forks cannot establish their own usage.
    if(s.child && !s.boundary && !p.thread_id && !s.started && (ms==null||s.created==null)) {s.inherited++;return;}
    const u=normalizeUsage(raw), total=ledger?(p.thread_token_usage||p.total_token_usage):p.info?.total_token_usage;
    // A delayed token_count often follows tool completion. Its cumulative
    // counter can be different from the thread snapshot. Preserve the next
    // tool boundary across that mirror, including when task_complete intervenes.
    const mirror=counter && s.latestLedger===usageTuple(u) && s.first==null && !p.response_id;
    if(ledger)s.latestLedger=usageTuple(u);
    const snapshot=total && normalizeUsage(total);
    const cum=snapshot && fields.some(k=>snapshot[k]!=null)?usageTuple(snapshot):null;
    const turn=alias(p.turn_id)||s.turn, match=!turn||turn===s.turn;
    const response=typeof p.response_id==='string'&&p.response_id?hash('response:'+p.response_id):null;
    const key=hash([s.thread,usageTuple(u),cum ?? ('at'+(ms??'line'+s.line))].join('|'));
    const end=ledger?ms:s.last;
    const duration=match && ms!=null && s.first!=null && s.start!=null && s.first>=s.start &&
        end>=s.last && end>s.start && end-s.start<=MAX_DURATION_MS ? end-s.start:null;
    const r={id:response||key,pair:cum?key:null,mirror,thread:s.thread,turn,model:modelName(p.model)||(match?s.model:null),
      ms,source:ledger?'token_usage_record':'token_count',duration,basis:duration?s.basis:null,
      ...u,issues:warnings(u,ms)};
    // Record legacy counters separately so a later ledger can supersede them even across restarts.
    if(guard&&!guard.record(s,p,r)){s.excluded++;return;}
    if(ledger)observe?.(s,row,ms,event,r);
    if(emit(r)&&!mirror) resetTiming(s,null,null);
  }
}

// Ignore nested item bodies. Only decode the type and identifier at the
// start of an item and the enclosing event's timing fields. Escaped quotes
// and braces in content must never become fake timing fields.
function metadataRow(buf){
  const prefix=buf.toString('utf8',0,Math.min(1024,buf.length));
  const found=/"item"\s*:\s*\{/.exec(prefix);
  if(!found)return JSON.parse(buf.toString('utf8'));
  const first=Buffer.byteLength(prefix.slice(0,found.index+found[0].length));
  let depth=1,inString=false,stop=first;
  for(;stop<buf.length&&depth;stop++){
    const byte=buf[stop];
    if(inString&&byte===92){stop++;continue;}
    if(byte===34)inString=!inString;
    else if(!inString){if(byte===123)depth++;if(byte===125)depth--;}
  }
  if(depth)throw Error('item');
  const head=prefix.slice(found.index+found[0].length);
  const props=head.match(/^\s*(?:(?:"(?:type|id)"\s*:\s*"[\w.-]+"\s*,?\s*)){1,2}/)?.[0]||'';
  const meta=props.replace(/,\s*$/,'');
  return JSON.parse(buf.toString('utf8',0,first)+meta+'}'+buf.toString('utf8',stop));
}

// Read only complete JSONL lines. Keep the unfinished suffix on disk, not in the DB.
// Discard oversized base64/tool payloads without building giant strings.
function parseTail(file,from,until,s,emit,finish,observe,clocksOnly=false,guard=null) {
  const fd=io.openSync(file,'r'), buf=Buffer.alloc(256*1024);
  let pos=from,committed=from,pieces=[],bytes=0;
  try {
    while(pos<until){
      const n=io.readSync(fd,buf,0,Math.min(buf.length,until-pos),pos);
      if(!n)throw Error('source changed');
      let a=0;
      while(a<n){
        const i=buf.indexOf(10,a),complete=i!==-1&&i<n,b=complete?i:n;
        bytes+=b-a;
        if(bytes<=4*1024*1024)pieces.push(Buffer.from(buf.subarray(a,b)));
        else if(!pieces.length)pieces.push(Buffer.from(buf.subarray(a,Math.min(a+1024,b))));
        if(complete){
          s.line++;
          guard?.start(committed,pos+b+1);
          function accept(row){consume(s,guard?guard.decode(row):row,emit,finish,observe,guard);}
          const prefix=(pieces[0]?.length>=256?pieces[0]:Buffer.concat(pieces.slice(0,2))).toString('utf8',0,256);
          const skip=/"type"\s*:\s*"(?:response_item|event_msg)".*?"payload"\s*:\s*\{\s*"type"\s*:\s*"(?:function_call_output|custom_tool_call_output|function_call|custom_tool_call|reasoning|user_message|agent_message|exec_command_end|exec_command_begin)"/.test(prefix);
          const envelope=/"type"\s*:\s*"([a-z_]+)"/.exec(prefix)?.[1];
          if(clocksOnly&&envelope==='compacted'){
            if(s.clock&&!s.clock.sealed)s.clock.unsafe=true;
          } else if(clocksOnly&&envelope==='response_item'&&!skip&&/"payload"\s*:\s*\{\s*"type"\s*:\s*"message"/.test(prefix)){
            consume(s,{timestamp:prefix.match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1],type:envelope,payload:{type:'message',role:prefix.match(/"role"\s*:\s*"(\w+)"/)?.[1]}},emit,finish,observe);
          } else if(skip&&(!guard||bytes>4*1024*1024||bytes>16384&&prefix.includes('"timestamp"'))) {
            const [kind,item]=Array.from(prefix.matchAll(/"type"\s*:\s*"([a-z_]+)"/g),x=>x[1]);
            consume(s,{timestamp:prefix.match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1],type:kind,payload:{type:item}},emit,finish,observe,guard);
          } else if(bytes>4*1024*1024){
            if(!prefix.includes('"response_item"') && !prefix.includes('"compacted"')){s.bad++;guard?.bad(s,'oversize');}
            if(s.clock&&!s.clock.sealed)s.clockBad=true;
            resetTiming(s,null,null);
          } else if(bytes) {
            let row;
            try {const buf=Buffer.concat(pieces);if(!isUtf8(buf))throw Error('Invalid UTF-8');row=envelope==='event_msg'&&prefix.includes('"item_completed"')?metadataRow(buf):JSON.parse(buf.toString('utf8'));} catch {s.bad++;guard?.bad(s,'syntax');if(s.clock&&!s.clock.sealed)s.clockBad=true;resetTiming(s,null,null);}
            if(row)accept(row);else if(row!==undefined)guard?.bad(s,'envelope');
          }
          committed=pos+b+1;pieces=[];bytes=0;
        }
        a=b+1;
      }
      pos+=n;
    }
  } finally {io.closeSync(fd);}
  return committed;
}
module.exports={SESSION_PARSER_VERSION,parseTail,walkFiles,normalizeUsage,initial,hash,alias,warnings,fields,metadataRow};
