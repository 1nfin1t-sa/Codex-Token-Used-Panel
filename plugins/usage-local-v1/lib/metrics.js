'use strict';

// Local response duration includes time to first output and excludes later tool waits.
function outputTps(outputTokens, durationMs) {
  if (!Number.isFinite(outputTokens) || outputTokens < 0 || !Number.isFinite(durationMs) || durationMs <= 0) return null;
  return outputTokens / (durationMs / 1000);
}


// Clock data is an additive index. Never use legacy elapsed time to anchor TTFT.
const {alias,hash}=require('./session-parser');
const CLOCK_VERSION=1;
const CLOCK_TOLERANCE_MS=50;
const MIN_WINDOW_MS=4*CLOCK_TOLERANCE_MS;
const int=x=>Number.isSafeInteger(x)&&x>=0?x:null;
const value=(tokens,ms)=>Number.isSafeInteger(tokens)&&tokens>0&&int(ms)&&ms>0?outputTps(tokens,ms):null;
function exactInterval(tokens,first,last){
  // For a verified token-edge source only. No such field in the rollout adapter.
  if(int(tokens)<=1||int(first)==null||int(last)==null||last<=first)return null;
  return {tokens:tokens-1,ms:last-first,tps:value(tokens-1,last-first)};
}
function validClock(t){
  if(t.status!=='task_complete'||int(t.start)==null||int(t.finish)==null||!int(t.elapsed))return false;
  const wall=t.finish-t.start;
  return wall>0&&Math.abs(wall-t.elapsed)<=CLOCK_TOLERANCE_MS&&
    (t.startSec==null||Math.abs(t.start-t.startSec*1000)<1050)&&
    (t.endSec==null||Math.abs(t.finish-t.endSec*1000)<1050);
}
function estimate(t,r,count){
  // Only the first identified ledger request in the original unfiltered turn.
  if(!r.identified||!r.turn)return 'Unmatched request';
  if(int(r.at)==null||int(t.start)==null)return 'Missing time';
  if(int(r.output)<=1)return 'Insufficient output';
  if(r.unsafe||t.unsafeTurn)return 'Uncertain request boundary';
  if(t.status==='turn_aborted')return 'Stopped turn';
  if(!t.status)return 'Pending';
  if(!validClock(t))return 'Inconsistent turn clock';
  if(int(t.wait)==null)return 'Missing turn TTFT';
  if(t.wait>=t.elapsed||r.at>t.finish||r.at<=t.start+t.wait)return 'Invalid TTFT or request time';
  if(r.toolAt!=null&&r.toolAt<=r.at)return 'Tool overlap';
  if(r.early!=null&&r.early<t.start+t.wait-20)return 'Output may predate TTFT';
  if(r.endpoint==null||r.endpoint>r.at||r.endpoint<t.start)return 'Missing output boundary';
  // Use the end of the last recorded assistant or tool-call output, not a
  // tool result. Reasoning alone is not a reliable end of the entire request.
  if(r.kind==='reasoning'||r.kind==null)return 'Incomplete output boundary';
  if(r.at-r.endpoint>1000)return 'Uncertain completion gap';
  if(count>1&&!['tool call','assistant event','assistant end'].includes(r.kind))return 'No isolated request end';
  const duration=r.endpoint-t.start-t.wait;
  // Require more than four timing tolerances, independent of the token rate.
  if(duration<=MIN_WINDOW_MS)return 'Short or reversed interval';
  return {tokens:r.output,ms:duration,tps:value(r.output,duration),quality:'estimated',source:r.kind};
}
function initClocks(db){
  db.exec(
    'CREATE TABLE IF NOT EXISTS clockTurns(file TEXT,thread TEXT,turn TEXT,start INT,startSec INT,finish INT,endSec INT,elapsed INT,wait INT,status TEXT,unsafeTurn INT DEFAULT 0,validWait INT,PRIMARY KEY(file,thread,turn));'+
    'CREATE INDEX IF NOT EXISTS clockByTurn ON clockTurns(thread,turn);'+
    'CREATE TABLE IF NOT EXISTS clockRequests(file TEXT,id TEXT,thread TEXT,turn TEXT,ord INT,at INT,identified INT,output INT,early INT,endpoint INT,kind TEXT,toolAt INT,unsafe INT,msGen INT,reason TEXT,PRIMARY KEY(file,id));'+
    'CREATE INDEX IF NOT EXISTS clockById ON clockRequests(id);'+
    'CREATE INDEX IF NOT EXISTS clockByOrder ON clockRequests(file,thread,turn,ord);'+
    'CREATE TABLE IF NOT EXISTS clockItems(file TEXT,thread TEXT,turn TEXT,item TEXT,type TEXT,begin INT,stop INT,tokens INT,PRIMARY KEY(file,thread,turn,item));'+
    'CREATE INDEX IF NOT EXISTS clockByItemTurn ON clockItems(thread,turn,type);');
  // Pre-release databases already have the endpoint. Tightening the minimum
  // only touches short estimates. Never invalidate or replay a source cursor.
  if(!db.prepare("SELECT 1 FROM info WHERE key='minGenerationMs' AND value=?").get(String(MIN_WINDOW_MS))){
    db.exec('BEGIN IMMEDIATE');
    try{
      const affected=db.prepare("UPDATE clockRequests SET msGen=NULL,reason='Short or reversed interval' WHERE msGen<=?").run(MIN_WINDOW_MS);
      db.prepare("INSERT OR REPLACE INTO info VALUES('minGenerationMs',?)").run(String(MIN_WINDOW_MS));
      if(affected.changes)db.prepare("INSERT OR REPLACE INTO info VALUES('revision',?)").run(String(Date.now()));
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
}
function clockWriter(db){
  const sql=s=>db.prepare(s);
  const start=sql('INSERT INTO clockTurns(file,thread,turn,start,startSec) VALUES(?,?,?,?,?) ON CONFLICT(file,thread,turn) DO UPDATE SET unsafeTurn=1');
  const overlap=sql('UPDATE clockRequests SET toolAt=? WHERE file=? AND thread=? AND turn=? AND at>? AND toolAt IS NULL AND kind IS NOT NULL');
  const end=sql('INSERT INTO clockTurns(file,thread,turn,finish,endSec,elapsed,wait,status) VALUES(?,?,?,?,?,?,?,?) '+
    'ON CONFLICT(file,thread,turn) DO UPDATE SET finish=excluded.finish,endSec=excluded.endSec,elapsed=excluded.elapsed,wait=excluded.wait,status=excluded.status '+
    "WHERE clockTurns.status IS NOT 'turn_aborted'");
  const put=sql('INSERT OR IGNORE INTO clockRequests VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?)');
  const getTurn=sql('SELECT * FROM clockTurns WHERE file=? AND thread=? AND turn=?');
  const setWait=sql('UPDATE clockTurns SET validWait=? WHERE file=? AND thread=? AND turn=? AND validWait IS NOT ?');
  const getFirst=sql('SELECT * FROM clockRequests WHERE file=? AND thread=? AND turn=? ORDER BY ord LIMIT 2');
  const setRate=sql('UPDATE clockRequests SET msGen=?,reason=? WHERE file=? AND id=? AND (msGen IS NOT ? OR reason IS NOT ?)');
  const item=sql('INSERT INTO clockItems VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(file,thread,turn,item) DO UPDATE SET '+
    'begin=COALESCE(begin,excluded.begin),stop=COALESCE(stop,excluded.stop),tokens=COALESCE(tokens,excluded.tokens) '+
    'WHERE (begin IS NULL AND excluded.begin IS NOT NULL) OR (stop IS NULL AND excluded.stop IS NOT NULL) OR (tokens IS NULL AND excluded.tokens IS NOT NULL)');
  const revise=sql("UPDATE clockRequests SET endpoint=?,kind=? WHERE file=? AND id=? AND (endpoint IS NOT ? OR kind IS NOT ?)");
  const items=sql('SELECT type,begin,stop FROM clockItems WHERE file=? AND thread=? AND turn=? AND begin<=?');
  const changed=new Map();
  function writer(file){
    changed.clear();
    function update(thread,turn){if(turn)changed.set(thread+'/'+turn,[file,thread,turn]);}
    function observe(s,row,at,event,r){
      const p=row.payload,thread=s.thread,turn=alias(p.turn_id)||s.turn;
      if(!turn)return;
      const k=[file,thread,turn];
      if(event==='task_started'){
        start.run(...k,at,int(p.started_at));
        s.clock={turn};s.clockBad=false;update(thread,turn);return;
      }
      const c=s.clock?.turn===turn?s.clock:null;
      if(event==='task_complete'||event==='turn_aborted'){
        end.run(...k,at,int(p.completed_at),int(p.duration_ms),int(p.time_to_first_token_ms),event);
        update(thread,turn);if(c)delete s.clock;return;
      }
      if(event==='item_completed'){
        const type=p.item?.type,a=int(p.started_at_ms),b=int(p.completed_at_ms);
        if(['AgentMessage','Reasoning'].includes(type)){
          const key=hash(type+'|'+(p.item.id||[a,b].join('/')));
          const tokens=type==='AgentMessage'?int(p.content_token_count):null;
          if(item.run(...k,key,type,a,b,tokens).changes)update(thread,turn);
        }else if(type!=='UserMessage'){
          if(c&&!c.sealed)c.toolAt=a??at??0;
          // An execution can be reported after usage. Detect overlapping starts.
          if(a!=null&&(!c||a<c.until)&&overlap.run(a,...k,a).changes)update(thread,turn);
        }
        return;
      }
      if(r){
        const first=c&&!c.sealed;
        const cumulative=int(p.turn_token_usage?.output_tokens);
        const ambiguous=!c||typeof p.response_id!=='string'||!r.turn||!p.turn_id||!p.thread_id||s.clockBad||
          (first&&(c.unsafe||(cumulative!=null&&cumulative!==r.output_tokens)))||
          r.reasoning_output_tokens<0||r.reasoning_output_tokens>r.output_tokens;
        if(put.run(file,r.id,thread,turn,s.line,at,+!!p.response_id,r.output_tokens,
          first?c.early??null:null,first?c.endpoint??null:null,first?c.kind??null:null,
          first?c.toolAt??null:null,+!!ambiguous,first?'Pending':c?'No request TTFT':'Unmatched request').changes){
          update(thread,turn);
          if(first){c.sealed=true;c.until=at;}
        }
        return;
      }
      if(!c||c.sealed)return;
      if(['error','stream_error','request_failed','retry','exec_command_begin','exec_command_end'].includes(event)||
        row.type==='compacted'||(row.type==='turn_context'&&s.turn&&s.turn!==turn))c.unsafe=true;
      if(row.type!=='response_item')return;
      const type=p.type;
      if(/_output$|^tool_result$/.test(type)){c.toolAt=at??0;return;}
      if(type==='message'&&p.role!=='assistant')return;
      if(['message','function_call','custom_tool_call','reasoning','local_shell_call'].includes(type)){
        if(at==null||(c.endpoint!=null&&at<c.endpoint))c.unsafe=true;
        c.early??=at;c.endpoint=at;
        c.kind=type==='message'?'assistant event':type==='reasoning'?'reasoning':'tool call';
      }else if(!['configuration_update','additional_tools'].includes(type))c.unsafe=true;
    }
    function flush(){
      for(const k of changed.values()){
        const t=getTurn.get(...k);if(!t)continue;
        const wait=validClock(t)&&!t.unsafeTurn&&int(t.wait)!=null&&t.wait<t.elapsed?t.wait:null;
        setWait.run(wait,...k,wait);
        const list=getFirst.all(...k),r=list[0];
        if(!r)continue;
        for(const i of items.iterate(...k,r.at)){
          if(i.stop==null||i.stop<i.begin||i.stop>r.at){r.unsafe=1;continue;}
          r.early=Math.min(r.early??i.begin,i.begin);
          if(i.type==='AgentMessage'&&i.stop>=(r.endpoint??0)){
            r.endpoint=i.stop;r.kind='assistant end';
          }
        }
        const result=estimate(t,r,list.length);
        const ms=result.ms??null,reason=typeof result==='string'?result:null;
        setRate.run(ms,reason,file,r.id,ms,reason);
        if(r.kind==='assistant end'&&ms)revise.run(r.endpoint,r.kind,file,r.id,r.endpoint,r.kind);
      }
      changed.clear();
    }
    return {observe,flush};
  }
  return writer;
}
module.exports={outputTps,exactInterval,estimate,initClocks,clockWriter,CLOCK_VERSION,validClock,MIN_WINDOW_MS};
