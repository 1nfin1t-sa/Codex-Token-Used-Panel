'use strict';
function effectiveTheme(choice,hostTheme,systemDark){
  if(['light','dark'].includes(choice))return choice;
  return ['light','dark'].includes(hostTheme)?hostTheme:systemDark?'dark':'light';
}
if(typeof module!=='undefined')module.exports={effectiveTheme};
if(typeof document!=='undefined') (async function(){
const $=id=>document.getElementById(id),root=document.documentElement,embedded=window.parent!==window;
const os=matchMedia('(prefers-color-scheme: dark)');
let host={},serial=0,targetOrigin='',inflight=new Map(),ready=false,monitor=null;
const openedAt=Date.now();
const prefs='local-token-usage-v2';
let stored={},failures=0,frame='';
try{stored=JSON.parse(localStorage.getItem(prefs))||{};}catch{}
function save(){
  // No usage, thread IDs, paths or project selections in the browser profile.
  try{localStorage.setItem(prefs,JSON.stringify({theme:$('theme').value,range:$('range').value,calculation:$('calculation').value}));}catch{}
}
if(stored.calculation==='legacy')$('calculation').value='legacy';
if(['light','dark','auto'].includes(stored.theme))$('theme').value=stored.theme;
if(['today','week','all'].includes(stored.range))$('range').value=stored.range;
const esc=v=>String(v??'N/A').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>v==null?'N/A':v.toLocaleString('en-US');
const pct=v=>v==null?'N/A':(100*v).toFixed(1)+'%';
const tps=v=>!Number.isFinite(v)||v<=0?'N/A':v<.05?'<0.1':v.toFixed(1);
const pad=v=>String(v).padStart(2,'0');
const local=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
function when(ms,clock=false){
  if(ms==null)return 'N/A';
  const t=new Date(ms);return (clock?'':local(t)+' ')+pad(t.getHours())+':'+pad(t.getMinutes())+':'+pad(t.getSeconds());
}
function theme(ctx={}){
  const modeChanged=ctx.theme&&ctx.theme!==host.theme;
  if(modeChanged||ctx.styles?.variables){
    const old=host.styles?.variables||{};
    const variables=ctx.styles?.variables||Object.fromEntries(Object.entries(old).filter(([k])=>!k.startsWith('--color-')));
    for(const k of Object.keys(old))if(/^--(?:color|font|border)-[\w-]+$/.test(k)&&!(k in variables))root.style.removeProperty(k);
    ctx={...ctx,styles:{variables}};
  }
  host={...host,...ctx};
  const choice=$('theme').value,auto=choice==='auto',has=['light','dark'].includes(host.theme);
  root.dataset.theme=effectiveTheme(choice,host.theme,os.matches);
  root.dataset.appearance=choice;
  for(const [k,v] of Object.entries(host.styles?.variables||{})){
    if(!/^--(?:color|font|border)-[\w-]+$/.test(k)||typeof v!=='string'||/url\s*\(|[;{}<>]/i.test(v))continue;
    if(auto || !k.startsWith('--color-'))root.style.setProperty(k,v);
    else root.style.removeProperty(k);
  }
  $('themeNote').textContent=auto?(has?'Using the Codex theme.':embedded?'Using the browser theme until Codex provides a theme.':'Using the browser theme.'):'Using your selected theme.';
}
function rpc(method,params,notify=false){
  const id=++serial;
  const envelope={jsonrpc:'2.0',method,params};
  if(!notify)envelope.id=id;
  window.parent.postMessage(envelope,targetOrigin||'*');
  if(notify)return;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{inflight.delete(id);reject(Error('timeout'));},5000);
    inflight.set(id,m=>{clearTimeout(timer);m.error?reject(Error('host')):resolve(m.result);});
  });
}
if(embedded){
  addEventListener('message',ev=>{
    if(ev.source!==window.parent||ev.data?.jsonrpc!=='2.0'||(targetOrigin&&ev.origin!==targetOrigin))return;
    const m=ev.data;
    if(m.method==='ui/notifications/host-context-changed')theme(m.params);
    if(m.id!=null&&inflight.has(m.id)){
      if(ev.origin!=='null')targetOrigin=ev.origin;
      inflight.get(m.id)(m);inflight.delete(m.id);
    }
  });
  addEventListener('openai:set_globals',e=>{if(e.detail?.globals?.theme)theme({theme:e.detail.globals.theme});});
}
$('revision').textContent=root.dataset.uiVersion+' · Build '+root.dataset.uiBuild;
$('projectNote').textContent=embedded?'Checking the project for this conversation…':'The browser starts with All projects. Select a project to narrow the results.';
if(!embedded)$('theme').options[0].text='Follow browser';
theme(embedded&&window.openai?.theme?{theme:window.openai.theme}:{});
os.addEventListener('change',()=>theme());
$('theme').onchange=()=>{theme();save();};
$('about').onclick=()=>$('settings').showModal();
$('close').onclick=()=>$('settings').close();
$('from').value=$('to').value=local(new Date());
let p={calculation:$('calculation').value,range:$('range').value,model:'',project:'',open:'',page:1,sub:1},epoch=0,busy=false,pending=false,prev='',interval=1700;
// Keep intent per widget. Never save a project (even All projects) globally.
let autoProject=embedded;
function applyInitialProject(view){
  if(!autoProject)return;
  const key=view.initialProject;
  if(key&&view.projects?.some(x=>x.project===key)){
    p.project=key;
    autoProject=false;
    $('projectNote').textContent='This panel opened with the initial working directory of this conversation. Choose All projects at any time to include other projects.';
  }else if(key===''){
    $('projectNote').textContent='No unique directory is indexed for this conversation yet. Showing All projects until a match is available or you choose a project.';
  }else if(key===null){
    $('projectNote').textContent='No conversation context was supplied. This view starts with All projects.';
  }else{
    $('projectNote').textContent='This connection is using an earlier bridge. Reopen Codex after finishing your work to enable automatic project selection.';
  }
}
async function data(params){
  if(embedded){
    if(!ready){
      const reply=await rpc('ui/initialize',{appInfo:{name:'local-usage',version:root.dataset.uiVersion},appCapabilities:{},protocolVersion:'2026-01-26'});
      theme(reply.hostContext);
      rpc('ui/notifications/initialized',{},true);ready=true;
    }
    if(frame)params.frame=frame;
    const r=await rpc('tools/call',{name:'read_usage_view',arguments:params});
    return r?._meta?.view;
  }
  throw Error('Open this panel in Codex.');
}
function bar(label,total,a,b,first,second){
  const valid=total>0&&first!=null&&second!=null;
  const ratio=valid?Math.min(100,Math.max(0,first/total*100)):0;
  return '<div class="breakdown"><b class="item">'+label+'</b><b>'+n(total)+'</b>'+
    '<svg class="meter'+(valid?'':' unavailable')+'" aria-hidden="true" viewBox="0 0 100 5" preserveAspectRatio="none"><rect width="100" height="5"/><rect class="portion" width="'+ratio+'" height="5"/>'+
    (ratio>=1&&ratio<=99?'<line x1="'+ratio+'" x2="'+ratio+'" y1="0" y2="5" vector-effect="non-scaling-stroke"/>':'')+'</svg>'+
    '<span class="eyebrow"><em class="primary"></em>'+a+'</span><span class="num">'+n(first)+'</span>'+
    '<span class="eyebrow"><em></em>'+b+'</span><span class="num">'+n(second)+'</span></div>';
}
const itemsLabel=(count,what)=>n(count)+' '+what+(count===1?'':'s');
const seconds=ms=>ms==null?'N/A':n(ms/1000)+' s';
const describe=counts=>Object.entries(counts).map(([k,v])=>n(v)+' × '+k).join(', ');
const mode=$('speedMode');
mode.value='latest'; // Per document only. Do not persist, even in the date/theme preferences.
let currentSpeed;
function displaySpeed(){
  const s=currentSpeed,b=s?.[mode.value];
  const value=b?.tps!=null?tps(b.tps):b?.quality==='pending'?'Pending':'N/A';
  if($('speedValue').textContent!==value)$('speedValue').textContent=value;
  $('estimate').textContent=b?.tps!=null?'Estimated':'';
  const list=[];
  if(b){
    const recent=mode.value==='latest';
    const title=recent?'Latest eligible request':mode.value==='ten'?'Last 10 eligible requests':'All eligible requests';
    list.push(title+' within the selected filters. '+itemsLabel(b.n,'sample')+'.');
    if(b.n){
      list.push((recent?when(b.newest)+' · '+(b.model||'Unknown model'):when(b.oldest)+' – '+when(b.newest))+'.');
      list.push(n(b.tokens)+' output tokens / '+seconds(b.ms)+' = '+value+' tokens/s. Estimated · '+(s.calculation==='legacy'?'Legacy S3':'Hybrid')+'.');
      const counts=Object.entries(b.sources).reduce((o,[kind,num])=>{
        const method=kind==='Segmented tool timing'?'S7':kind==='Recovered model intervals'?'Recovered S6':kind==='Model item interval union'?'S6':'S3';
        o[method]=(o[method]||0)+num;return o;
      },{});
      list.push('Timing · '+describe(counts)+' ('+describe(b.sources)+').');
    }
    if(b.skipped){
      list.push((recent&&b.n?'Skipped newer requests':'Skipped requests')+' · '+n(b.skipped)+' ('+describe(b.reasons)+').');
      if(b.reasons.Pending)list.push(recent&&b.n?'Timing for a newer request is pending.':'Waiting for turn timing.');
    }
    if(!b.n&&!b.reasons.Pending)list.push('No eligible timing for these filters.');
  }else list.push('No generation timing available.');
  const aged=mode.value==='latest'&&b?.n&&b.skipped;
  $('sampleAge').hidden=!aged;
  $('sampleAge').textContent=aged?'Sample · '+when(b.newest)+' · '+n(b.skipped)+' newer skipped':'';
  const hint=list.join(' ');
  $('speedHint').textContent=$('samples').textContent=hint;
  const brief=b?.skipped?' '+n(b.skipped)+(mode.value==='latest'&&b.n?' newer':'')+' skipped. See Settings and help for reasons.':'';
  $('speedInfo').title=hint.length>340?list.slice(0,b?.n?3:1).join(' ')+brief:hint;
}
mode.onchange=displaySpeed;
function speedSummary(s,a){
  if(currentSpeed&&JSON.stringify(currentSpeed)===JSON.stringify(s))return;
  currentSpeed=s;displaySpeed();
  const coverage=x=>x==null?'N/A':(100*x).toFixed(2)+'%';
  const t=s?.ttft,m=s?.mix,u=s?.turns,last=u?.last;
  $('engineNote').textContent=s?'Speed engine '+s.version+' · '+(s.calculation==='legacy'?'Legacy S3':'Hybrid')+' · Local estimates':'';
  $('methods').textContent=s?.progress?.pending?'Hybrid results will appear when timing analysis finishes.':m?'Eligible by method · S3 only '+n(m.s3Only)+' · S6 only '+n(m.s6Only)+' · Both '+n(m.both)+'. Hybrid selects '+n(m.S3)+' S3, '+n(m.S6)+' S6, '+n(m.recovered)+' recovered S6 and '+n(m.S7)+' S7.':'';
  if(s?.evidence){
    const e=s.evidence;
    $('methods').textContent+=' Timing evidence · '+e.state+ (e.turns||e.files?' · Pending analysis · '+n(e.files)+' files, '+n(e.turns)+' turns.':'.');
  }
  $('reasons').textContent=m?'Skipped · '+n(m.pending)+' pending, '+n(m.unavailable)+' unavailable · '+n(m.excludedOutput)+' output tokens. '+describe(m.primary):'';
  $('turnSpeed').textContent=s?.progress?.pending?'Pending':u?'Hybrid turn coverage · '+n(u.eligible)+' of '+n(u.completed)+' ('+coverage(u.completed?u.eligible/u.completed:null)+'). Last eligible completed turn · '+
    (last?when(last.finish)+' · '+tps(last.tps)+' tokens/s (estimated) · '+n(last.tokens)+' output tokens / '+seconds(last.ms):'N/A')+'. Partial turns are excluded.':'';
  
  $('coverage').textContent=!s?'':'Request coverage · '+n(s.filtered.n)+' of '+itemsLabel(s.n,'request')+' eligible ('+
    coverage(s.n?s.filtered.n/s.n:null)+'). Output token coverage '+coverage(s.totalOutput?s.filtered.tokens/s.totalOutput:null)+
    '. Turn TTFT · '+itemsLabel(t.n,'sample')+', mean '+seconds(t.n?Math.round(t.mean):null)+', median '+seconds(t.median)+
    '. Request throughput including wait · '+tps(a.tps)+' tokens/s ('+itemsLabel(a.samples,'request')+').';
}
function metrics(s){
  const b=s.speed;
  return '<div class="stats"><div class="hero"><span>Total tokens</span><strong>'+n(s.total_tokens)+'</strong></div>'+
    '<div><span>Cache hit rate</span><strong>'+pct(s.rate)+'</strong></div><div><span>Eligible requests · tokens/s</span><strong>'+
    (b?.n?tps(b.tps)+' <span>Estimated</span>':b?.quality==='pending'?'Pending':'N/A')+'</strong></div></div>'+
    '<p class="hint">Turn TTFT · '+seconds(s.turnTTFT)+' · '+n(b?.n??0)+' of '+itemsLabel(s.n,'request')+' eligible · '+seconds(b?.n?b.ms:null)+'</p>'+
    (s.message?'<p class="hint">Latest timed message · '+n(s.message.tokens)+' content tokens / '+seconds(s.message.ms)+' = '+tps(s.message.tps)+' tokens/s (item only)</p>':'')+
    '<p class="hint">Full turn · Hybrid · '+(s.turnRate?tps(s.turnRate.tps)+' tokens/s (estimated) · '+seconds(s.turnRate.ms):'N/A')+'</p>'+
    breakdowns(s);
}
function breakdowns(s){
  return '<div class="split">'+bar('Input tokens',s.input_tokens,'Cached input','Uncached input',s.cached_input_tokens,s.uncached)+
    bar('Output tokens',s.output_tokens,'Reasoning','Non-reasoning',s.reasoning_output_tokens,s.nonreason)+'</div>'+
    (s.warnings?'<p class="warn hint">'+itemsLabel(s.warnings,'request')+' with missing or inconsistent data. Totals use the recorded values.</p>':'');
}
// Translate existing index warnings at display time. Never rewrite stored records.
const warnings={'缺時間':'Missing timestamp','欄位不足':'Missing fields','負數':'Negative count',
  '快取超出輸入':'Cached input exceeds input','推理超出輸出':'Reasoning exceeds output','總量不符':'Total does not match input plus output'};
const issueText=issues=>issues.split('、').map(k=>warnings[k]||'Inconsistent usage record').join(' · ');
function request(r){
  const map=[['Event time',when(r.ms)],['Model',r.model],[r.source==='verified_raw'?'Requesting conversation':'Conversation ID',r.thread],['Turn ID',r.source==='verified_raw'?'Execution turn unknown':r.turn],['Request ID',r.id],['Source',r.source==='verified_raw'?'Verified Guardian completion · project of parent':r.source],
    ['Input tokens',n(r.input_tokens)],['Cached input',n(r.cached_input_tokens)],['Uncached input',n(r.uncached)],['Cache hit rate',pct(r.rate)],['Output tokens',n(r.output_tokens)],
    ['Reasoning',n(r.reasoning_output_tokens)],['Non-reasoning',n(r.nonreason)],['Recorded total',n(r.total_tokens)],
    ['Timing window',r.duration?({task_started:'Turn start',user_message:'User message',tool_output:'Tool result'}[r.basis]||'N/A')+' → '+(r.source==='token_count'?'Last output':'Usage event'):'N/A'],
    ['Request duration (legacy)',seconds(r.duration)],['Request throughput (incl. wait)',tps(r.tps)+' tokens/s'],
    ['Generation duration',seconds(r.speed?.ms)],['Generation tokens/s',tps(r.speed?.tps)],
    ['Timing quality',r.speed?.quality],['Timing source',r.speed?.method&&r.speed.method!=='S3'?r.speed.method+' · '+r.speed.source:r.speed?.source?'Turn TTFT to '+r.speed.source:r.speed?.reason],
    ['S3 · Turn TTFT',typeof r.speed?.s3==='number'?seconds(r.speed.s3):r.speed?.s3],
    ['S6 · Model intervals',typeof r.speed?.s6==='number'?seconds(r.speed.s6)+(r.speed.short?' · Short interval':''):r.speed?.s6],
    ['Tool calls',n(r.speed?.tools)],['Hybrid decision',r.speed?.why],['Relative rate difference',pct(r.speed?.difference)]];
  return '<details data-id="'+esc(r.id)+'"><summary><span class="end">'+n(r.total_tokens)+' tokens</span>'+when(r.ms,true)+' · '+esc(r.model)+(r.issues?' ⚠':'')+
    '</summary>'+(r.issues?'<p class="warn">'+esc(issueText(r.issues))+'</p>':'')+'<dl>'+map.map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></details>';
}
function pager(field,page,pages){
  if(pages<=1)return '';
  return '<button data-'+field+'="'+(page-1)+'" '+(page<=1?'disabled':'')+'>Previous</button><span>'+page+' / '+pages+
    '</span><button data-'+field+'="'+(page+1)+'" '+(page>=pages?'disabled':'')+'>Next</button>';
}
function detail(d){
  return '<div class="detail"><div class="eyebrow">'+(d.turn?'Full turn, including requests outside the date and model filters':'Single request without a reliable turn ID')+'</div>'+
    metrics(d.total)+'<h3>Model requests · '+n(d.total.n)+'</h3>'+d.items.map(request).join('')+
    '<nav aria-label="Request pages">'+pager('sub',d.sub,Math.ceil(d.total.n/30))+'</nav></div>';
}
function row(g,d){
  const show=d?.key===g.key;
  const state=!g.turn?'Ungrouped':g.status==='turn_aborted'?'Stopped':g.status==='task_complete'?'Completed':'No end event';
  return '<article class="group"><button class="row" data-key="'+esc(g.key)+'" aria-expanded="'+show+'"><span>'+when(g.last)+
    '<span class="meta">'+esc(g.models)+' · '+state+(g.warnings?' · Check data':'')+'</span></span><b>'+
    n(g.total_tokens)+'<span class="meta">'+(g.n===g.whole?itemsLabel(g.n,'request'):n(g.n)+' of '+itemsLabel(g.whole,'request'))+'</span></b>'+
    '<svg class="chev" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>'+(show?detail(d):'')+'</article>';
}
function options(id,items){
  const el=$(id),key=JSON.stringify([p[id],items]);
  if(el.dataset.options===key||(document.activeElement===el&&el.value===p[id]))return;
  el.dataset.options=key;el.length=1;
  for(const [v,label] of items)el.add(new Option(label,v));
  if(p[id]&&!items.some(([v])=>v===p[id]))el.add(new Option('No data',p[id]));
  el.value=p[id];
}
function projectOptions(projects){
  const names=projects.map(x=>x.label==='根目錄'?'Root directory':x.label);
  const counts=new Map();
  for(const name of names)counts.set(name,(counts.get(name)||0)+1);
  return projects.map(({project},i)=>[project,names[i]+(counts.get(names[i])>1?' · '+project.slice(0,6):'')]);
}
let requestedCheck=false;
$('inspect').onclick=()=>{
  $('compatibility').open=true;
  $('settings').showModal();
  $('compatibility').querySelector('summary').focus();
};
$('recheck').onclick=()=>{
  requestedCheck=true;
  $('recheck').disabled=true;
  setTimeout(()=>{$('recheck').disabled=false;},5000);
  reconnect();
};
function showCompatibility(v){
  const c=v.compatibility,s=v.status;
  const match=c&&v.bridgeBuild===Number(root.dataset.uiBuild)&&v.workerBuild===v.bridgeBuild&&v.bridgeVersion===root.dataset.uiVersion;
  const notices=c?[...c.notices]:[];
  if(!match)notices.push({level:'warning',code:'build',title:'An earlier connection is active',detail:'Reopen Codex after your work to load matching components.'});
  if(s.checked&&Date.now()-s.checked>8500)notices.push({level:'warning',code:'stale',title:'Showing previously indexed usage',detail:'The last index check is out of date.'});
  notices.sort((a,b)=>['critical','warning','info'].indexOf(a.level)-['critical','warning','info'].indexOf(b.level));
  const label=x=>x.code?'['+x.code+'] '+x.title:x.title;
  const lead=notices[0],banner=$('warning');
  const write=(id,t)=>{if($(id).textContent!==t)$(id).textContent=t;};
  if(lead){
    const critical=lead.level==='critical';
    banner.dataset.level=lead.level;
    $('notice').setAttribute('role',critical?'alert':'status');
    write('headline',(critical?'!  ':lead.level==='info'?'ⓘ  ':'⚠  ')+label(lead));
    write('explanation',lead.detail+(notices.length>1?' · '+(notices.length-1)+' more in details':''));
    $('recheck').hidden=!match||lead.level==='info';
  }
  banner.hidden=!lead;
  const stamp=t=>t?when(t):'Not available';
  const fields=[
    ['Host connection',match?'Matching builds':'Check versions'],
    ['Codex App','Unknown'],['Codex CLI','Unknown'],['App Server','Unknown'],['MCP client',v.hostVersion||'Unknown'],
    ['Bridge',v.bridgeVersion?v.bridgeVersion+' · Build '+v.bridgeBuild:'Unknown'],
    ['Panel',root.dataset.uiVersion+' · Build '+root.dataset.uiBuild],
    ['Worker build',v.workerBuild||'Unknown'],['Speed engine',v.speed?.version||'Unknown']
  ];
  if(c)fields.push(
    ['Plugin',c.plugin+' · Build '+c.build],['Parser version',c.parser],['Format adapter',c.adapter],
    ['Index schema',c.indexSchema],['Session CLI versions',c.sessionVersion],['Session schema',c.schemaVersion],
    ['Session format',c.formatVersion],['Source availability',c.source],['Usage format',c.usageFormat],
    ['Timing format',c.timingFormat],['Timing evidence',c.evidence],['Diagnostic schema',c.shape||'Unknown'],
    ['SQLite user version',c.userVersion??'Unknown'],['Index',v.ready?c.index:'Delayed'],['Data integrity',c.integrity],
    ['Affected scope',c.scope],['Recovery',c.recovery],['Files checked',n(c.files)],
    ['Unrecognized events',n(c.counts.unknown||0)],['Missing or changed fields',n((c.counts.required||0)+(c.counts.structure||0)+(c.counts.partial||0))],
    ['Invalid lines',n((c.counts.syntax||0)+(c.counts.oversize||0))],['Timing flags',n(c.timing)],
    ['Unmatched activity',n(c.counts.activity||0)],['Excluded counter anomalies',n(c.shadowed)],
    ['Parser recoveries',n(c.recovered)],
    ...(c.total?[['First affected event',stamp(c.earliest)],['Last affected event',stamp(c.latest)]]:[]),
    ['Last source check',stamp(s.checked)],['Last successful usage insert',stamp(c.lastParse)],
    ['Last verified usage',stamp(c.lastVerified)],['Last compatibility check',stamp(c.checked)]);
  const u=c?.accounting;
  if(u)fields.push(
    ['Usage reconciliation','Global · all dates, projects and models'],
    ['Accounting status',u.conflicts?'Conflict':u.unresolved||u.ambiguous?'Review needed':u.complete?'Reconciled':'Checks pending'],
    ['Raw completions observed',n(u.observed)],['Matched to primary usage',n(u.matched)],
    ['Verified recovered requests',n(u.recovered)],['Recovered tokens',n(u.tokens)],
    ['Pending reconciliation',n(u.pending)],['Unresolved completions',n(u.unresolved)],
    ['Raw copies ignored',n(u.replayed)],['Duplicate requests excluded',n(u.duplicates)],
    ['Excluded tokens',n(u.excludedTokens)],['Inherited snapshots excluded',n(u.inherited)],
    ['Uncertain counters',n(u.ambiguous)],['Superseded sources',n(u.superseded)],
    ['Conflicting identities',n(u.conflicts)],['Last reconciliation',stamp(u.checked)],
    ['Unmatched at scan · historical',n(c.unassigned)+' · before reconciliation']);
  const markup=fields.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('');
  if($('facts').dataset.previous!==markup){$('facts').innerHTML=markup;$('facts').dataset.previous=markup;}
  write('otherIssues',notices.map(x=>label(x)+' — '+x.detail).join('\n'));
}
function health(v){
  const s=v.status,x=s.sources,old=!s.checked||Date.now()-s.checked>8500;
  const issues={missing:'missing',conflict:'conflicting copies',changing:'changing',replacing:'being replaced',
    dictionary:'dictionary required',partial:'incomplete JSON line',invalid:'invalid event',truncated:'truncated',
    damaged:'damaged',unreadable:'unreadable',trailing:'unexpected trailing data',unsupported:'Zstandard unavailable',
    limit:'safety limit reached',storage:'temporary storage unavailable'};
  const details=x?Object.entries(x.reasons).map(([k,count])=>n(count)+' '+(issues[k]||'unavailable')):[];
  if(x?.discoveryErrors)details.push(n(x.discoveryErrors)+' discovery errors');
  $('sources').textContent=x?[
    n(x.plain)+' plain · '+n(x.compressed)+' compressed · '+n(x.archived)+' archived (included)',
    n(x.done)+' compressed checked · '+n(x.pending)+' pending · '+n(x.restored)+' requests recovered',
    n(x.duplicates)+' paired copies · '+n(x.converted)+' converted to compressed · '+n(x.materialized)+' returned to plain',
    x.unsupported?'This Node runtime lacks Zstandard support. Update Node and reopen Codex.':'',
    ...details,s.synced?'Last successful source scan '+when(s.synced):''
  ].filter(Boolean).join(' · '):'';
  const replacing=x?.reasons.replacing&&s.errors===x.reasons.replacing;
  if(!s.checked)return ['Building the local index…'];
  if(old)return ['The index writer has stopped updating. Showing the last available data.',true];
  if(s.errors&&!replacing)return ['Usage may be incomplete for these filters. '+(details.join(' · ')||'A source could not be read.')+' See Settings and help.',true];
  if(s.bad)return ['Some events could not be read. Totals may be incomplete.',true];
  if(replacing)return ['Checking a session being replaced…'];
  if(!v.ready)return ['The index is delayed or incomplete. Showing the last available data.',true];
  if(x?.pending)return ['Restoring historical usage · '+n(x.done)+' of '+n(x.compressed)+' files'];
  if(x?.catchingUp)return ['Updating local usage…'];
  return [''];
}
function render(v){
  const {status:s,summary:a}=v;
  const stale=!v.ready||!s.checked||Date.now()-s.checked>8500;
  showCompatibility(v);
  const [notice,warn]=health(v);
  $('state').className=warn?'warn':'';
  $('state').textContent=notice;
  $('body').hidden=!s.checked;
  $('last').textContent=s.checked?'Last checked '+when(s.checked):'';
  if(s.checked)$('last').dateTime=new Date(s.checked).toISOString();
  $('diagnostics').textContent=itemsLabel(s.files,'file')+' · '+itemsLabel(s.bad,'invalid event')+' · '+itemsLabel(s.errors,'read error')+' · '+n(s.inherited)+' inherited events skipped · '+n(s.excluded)+' without individual usage · '+n(v.undated)+' undated';
  if(v.speed?.analyzing&&!stale&&!notice){
    const x=v.speed.progress;
    $('state').textContent=x?.pending?'Analyzing timing · '+n(x.total-x.pending)+' of '+n(x.total)+' files. Showing Legacy S3.':'Analyzing historical timing…';
  }
  if(s.checked&&!v.speed)$('state').textContent='An earlier bridge is still connected. Reopen Codex after your work to enable speed estimates.';
  if(!s.checked)return;
  applyInitialProject(v);
  options('project',projectOptions(v.projects||[]));
  options('model',v.models.map(m=>[m,m]));
  speedSummary(v.speed,a);
  // A healthy, empty selection can report zero. A missing or delayed source cannot.
  const integrity=v.compatibility?.integrity;
  const uncertain=!a.n&&(stale||s.errors||s.bad||s.sources?.pending||s.sources?.catchingUp||
    !['No issues detected','No data'].includes(integrity)||!v.compatibility?.files);
  const sign=JSON.stringify([epoch,v.time,a,v.groups,v.detail,v.count,integrity,uncertain]);
  if(prev===sign)return;prev=sign;
  $('total').textContent=a.n?n(a.total_tokens):uncertain?'N/A':'0';
  $('hit').textContent=pct(a.rate);
  $('summary').innerHTML=a.n?breakdowns(a):uncertain?'<p class="empty">No confirmed usage for these filters.</p>':'<p class="empty">No usage for these filters.</p>';
  if($('history').open&&v.count)renderHistory(v);
  if(v.sample&&v.sample.after>=openedAt&&a.indexed>=v.sample.after&&a.indexed<=v.sample.through&&
      a.n&&!document.hidden&&!stale&&monitor?.stamp!==v.sample.through){
    const stamp=v.sample.through;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(document.hidden||sign!==prev)return;
      const upper=Date.now()-v.sample.after,lower=Date.now()-stamp;
      if(lower<0||upper<lower)return;
      monitor={stamp,n:(monitor?.n||0)+1,max:Math.max(upper,monitor?.max||0)};
      $('lag').textContent=itemsLabel(monitor.n,'update')+' · Last write to render, estimated '+lower+'–'+upper+' ms. Maximum upper bound '+monitor.max+' ms across adjacent checks and two animation frames.';
    }));
  }
}
function renderHistory(v){
  $('counts').textContent=itemsLabel(v.count.turns,'turn')+' · '+itemsLabel(v.summary.n,'request')+(v.count.unbound?' · '+n(v.count.unbound)+' ungrouped':'');
  const openIds=new Set([...document.querySelectorAll('#list details[open]')].map(x=>x.dataset.id));
  const focus=document.activeElement?.closest('[data-key],[data-id],[data-page],[data-sub]')?.dataset;
  $('list').innerHTML=v.groups.map(g=>row(g,v.detail)).join('');
  $('pager').innerHTML=pager('page',v.page,Math.ceil(v.count.n/v.limit));
  for(const el of document.querySelectorAll('#list details'))if(openIds.has(el.dataset.id))el.open=true;
  if(focus)for(const k of ['key','id','page','sub'])if(focus[k]){
    const el=document.querySelector('[data-'+k+'="'+CSS.escape(focus[k])+'"]'+(k==='id'?' summary':''));
    el?.focus({preventScroll:true});
  }
}
async function refresh(){
  if(document.hidden)return;
  if(busy){pending=true;return;}
  if(p.range==='custom'&&(!p.from||!p.to||p.from>p.to)){
    $('state').textContent='Choose a valid date range. The end date must be on or after the start date.';$('state').className='warn';return;
  }
  const seq=epoch;busy=true;$('sync').disabled=true;
  try{
    // Page zero requests only the summary. Older Bridges may also send rows.
    const args=$('history').open?{...p}:{...p,page:0,open:'',sub:1};
    if(autoProject)delete args.project;
    if(requestedCheck){args.recheck=1;requestedCheck=false;}
    const v=await data(args);
    if(seq!==epoch)return;
    if(v?.phase==='prior-writer'){
      $('state').textContent='An older index writer is still connected. Close older usage panels or restart Codex after your work.';
      $('state').className='warn';interval=4500;return;
    }
    if(v?.phase==='indexing'||v?.phase==='busy'){
      $('state').textContent=v.phase==='busy'?'The local index is busy. Retrying…':'Updating the local index…';
      $('state').className='';interval=1400;return;
    }
    if(!v||v.phase)throw Error('offline');
    interval=Math.max(1200,v.uiMs||1700);
    render(v);
    if(embedded&&v.ready&&v.frameSupport)requestAnimationFrame(()=>requestAnimationFrame(()=>{
      // Inspect only our own rendered document. No screen capture or host access.
      if(document.hidden||$('body').hidden||!$('body').getClientRects().length)return;
      const mode=$('theme').value!=='auto'?'manual':['dark','light'].includes(host.theme)?host.theme:'fallback';
      frame='visible-'+mode+'-'+(root.scrollWidth<=innerWidth?'fit':'wide');
    }));
    failures=0;$('retry').hidden=true;
  }catch{
    if(seq===epoch){
      failures++;interval=Math.min(12000,900*2**Math.min(4,failures-1));
      $('state').textContent=failures<8?'Connecting to the local index. Retrying automatically ('+failures+'/8)…':'Connection paused. Select Reconnect or reopen the plugin. Check that Node.js 24+ and the plugin are enabled.';
      if(!$('body').hidden)$('state').textContent+=' Showing previously indexed usage.';
      $('state').className='warn';$('retry').hidden=false;prev='';
    }
  }finally{
    busy=false;$('sync').disabled=false;
    if(pending){pending=false;refresh();}
  }
}
function change(q,clear=false){
  p={...p,...q};epoch++;
  if(clear){$('warning').hidden=true;$('otherIssues').textContent='';currentSpeed=null;displaySpeed();$('coverage').textContent='';$('body').hidden=true;$('state').textContent='Loading…';}
  refresh();
}
// The disclosure belongs to this panel only. Polls never change its open state.
$('history').ontoggle=()=>{
  $('list').replaceChildren();
  $('pager').replaceChildren();
  $('counts').textContent=$('history').open?'Loading turns…':'';
  change({open:'',sub:1,page:1});
};
$('calculation').onchange=()=>{
  save();change({calculation:$('calculation').value},true);
};
for(const k of ['range','project','model','from','to'])$(k).onchange=()=>{
  if(k==='project'){
    autoProject=false;
    $('projectNote').textContent='Your selection stays in this panel. A new conversation panel will try to select its own project.';
  }
  if(k==='range')save();
  const custom=$('range').value==='custom';$('dates').hidden=!custom;
  change({range:$('range').value,project:$('project').value,model:$('model').value,from:$('from').value,to:$('to').value,page:1,open:'',sub:1},true);
};
$('body').onclick=e=>{
  const b=e.target.closest('button');
  if(!b)return;
  const x=b.dataset;
  if(x.key)change({open:p.open===x.key?'':x.key,sub:1});
  if(x.page)change({page:+x.page,open:'',sub:1});
  if(x.sub)change({sub:+x.sub});
};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('settings').open&&p.open&&e.target.tagName!=='SELECT'&&e.target.tagName!=='INPUT'){
    document.querySelector('.row[aria-expanded=true]')?.focus({preventScroll:true});change({open:'',sub:1});
  }
});
function reconnect(){failures=0;prev='';refresh();schedule();}
$('sync').onclick=$('retry').onclick=reconnect;
for(const event of ['pageshow','focus','online'])addEventListener(event,()=>{if(!document.hidden&&!busy)reconnect();});
let timer,prior=Date.now();
function schedule(){
  clearTimeout(timer);
  if(!document.hidden&&failures<8)timer=setTimeout(loop,interval);
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(timer);
  else{reconnect();schedule();}
});
async function loop(){
  const now=Date.now();if(now-prior>60000)failures=0;prior=now;
  if(!document.hidden&&!busy&&failures<8)await refresh();
  schedule();
}
loop();
})();
