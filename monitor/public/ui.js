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
  try{localStorage.setItem(prefs,JSON.stringify({theme:$('theme').value,range:$('range').value}));}catch{}
}
if(['light','dark','auto'].includes(stored.theme))$('theme').value=stored.theme;
if(['today','week','all'].includes(stored.range))$('range').value=stored.range;
const esc=v=>String(v??'N/A').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>v==null?'N/A':v.toLocaleString('zh-TW');
const pct=v=>v==null?'N/A':(100*v).toFixed(1)+'%';
const tps=v=>v==null?'N/A':v.toFixed(1);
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
  for(const [k,v] of Object.entries(host.styles?.variables||{})){
    if(!/^--(?:color|font|border)-[\w-]+$/.test(k)||typeof v!=='string'||/url\s*\(|[;{}<>]/i.test(v))continue;
    if(auto || !k.startsWith('--color-'))root.style.setProperty(k,v);
    else root.style.removeProperty(k);
  }
  $('themeNote').textContent=auto?(has?'正在跟隨 Codex 的外觀設定。':'未收到 Codex 主題，暫時跟隨瀏覽器。'):'目前採用手動外觀。';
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
$('surface').textContent=embedded?'本機面板':'診斷頁';
if(!embedded)$('theme').options[0].text='跟隨瀏覽器';
theme(embedded&&window.openai?.theme?{theme:window.openai.theme}:{});
os.addEventListener('change',()=>theme());
$('theme').onchange=()=>{theme();save();};
$('about').onclick=()=>$('settings').showModal();
$('close').onclick=()=>$('settings').close();
$('from').value=$('to').value=local(new Date());
let p={range:$('range').value,model:'',project:'',thread:'',open:'',page:1,sub:1},epoch=0,busy=false,pending=false,prev='',interval=1700;
async function data(params){
  if(embedded){
    if(!ready){
      const reply=await rpc('ui/initialize',{appInfo:{name:'local-usage',version:'2.0.0'},appCapabilities:{},protocolVersion:'2026-01-26'});
      theme(reply.hostContext);
      rpc('ui/notifications/initialized',{},true);ready=true;
    }
    if(frame)params.frame=frame;
    const r=await rpc('tools/call',{name:'read_usage_view',arguments:params});
    return r?._meta?.view;
  }
  const r=await fetch('/api/data?'+new URLSearchParams(params),{method:'GET',headers:{'X-Usage-Client':'local'},cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('data');return r.json();
}
function bar(label,total,a,b,first,second,out=''){
  const ratio=total>0&&first!=null&&second!=null?Math.min(100,Math.max(0,first/total*100)):0;
  return '<div class="breakdown"><b class="item">'+label+'</b><b>'+n(total)+'</b>'+
   '<svg class="meter '+out+'" aria-hidden="true" viewBox="0 0 100 5" preserveAspectRatio="none"><rect width="100" height="5"/><rect class="portion" width="'+ratio+'" height="5"/></svg>'+
   '<span class="eyebrow"><em class="primary '+out+'"></em>'+a+'</span><span class="num">'+n(first)+'</span>'+
   '<span class="eyebrow"><em></em>'+b+'</span><span class="num">'+n(second)+'</span></div>';
}
function metrics(s){
  return '<div class="stats"><div class="hero"><span>總用量 · tokens</span><strong>'+n(s.total_tokens)+'</strong></div>'+
    '<div><span>快取命中率</span><strong>'+pct(s.rate)+'</strong></div><div><span title="輸出合計 ÷ 有效請求秒數">輸出 tokens/s</span><strong>'+tps(s.tps)+
    '</strong><small>本機日誌推估 · '+n(s.samples??0)+' / '+n(s.n)+' 筆</small></div></div>'+
    '<div class="split">'+bar('輸入',s.input_tokens,'快取輸入','未命中',s.cached_input_tokens,s.uncached)+
    bar('輸出',s.output_tokens,'推理輸出','非推理',s.reasoning_output_tokens,s.nonreason,'out')+'</div>'+
    (s.warnings?'<p class="warn hint">'+n(s.warnings)+' 筆資料缺漏或異常，請展開檢查。總量採日誌原值。</p>':'');
}
function request(r){
  const map=[['事件時間',when(r.ms)],['模型',r.model],['對話',r.thread],['回合',r.turn],['請求代碼',r.id],['來源',r.source],
    ['輸入',n(r.input_tokens)],['快取輸入',n(r.cached_input_tokens)],['未命中',n(r.uncached)],['快取命中率',pct(r.rate)],['輸出',n(r.output_tokens)],
    ['推理輸出',n(r.reasoning_output_tokens)],['非推理',n(r.nonreason)],['原始總量',n(r.total_tokens)],['本機時間區間',r.duration?({task_started:'回合開始',user_message:'使用者訊息',tool_output:'工具結果'}[r.basis]||'N/A')+' → '+(r.source==='token_count'?'最後輸出':'用量事件'):'N/A'],
    ['耗時',r.duration?n(r.duration)+' ms':'N/A'],['輸出 tokens/s',tps(r.tps)]];
  return '<details data-id="'+r.id+'"><summary><span class="end">'+n(r.total_tokens)+' tokens</span>'+when(r.ms,true)+' · '+esc(r.model)+(r.issues?' ⚠':'')+
    '</summary>'+(r.issues?'<p class="warn">'+esc(r.issues)+'</p>':'')+'<dl>'+map.map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></details>';
}
function pager(field,page,pages){
  if(pages<=1)return '';
  return '<button data-'+field+'="'+(page-1)+'" '+(page<=1?'disabled':'')+'>上一頁</button><span>'+page+' / '+pages+
  '</span><button data-'+field+'="'+(page+1)+'" '+(page>=pages?'disabled':'')+'>下一頁</button>';
}
function detail(d){
  return '<div class="detail"><div class="eyebrow">'+(d.turn?'完整回合 · 不受日期或模型篩選限制':'單次請求 · 缺少可靠回合識別')+'</div>'+
    metrics(d.total)+'<h3>模型請求 · '+n(d.total.n)+'</h3>'+d.items.map(request).join('')+
    '<nav aria-label="請求分頁">'+pager('sub',d.sub,Math.ceil(d.total.n/30))+'</nav></div>';
}
function row(g,d){
  const show=d?.key===g.key;
  const state=!g.turn?'未分組':g.status==='turn_aborted'?'已中止':g.status==='task_complete'?'已完成':'尚無結束事件';
  return '<article class="group"><button class="row" data-key="'+esc(g.key)+'" aria-expanded="'+show+'"><span>'+when(g.last)+' · '+esc(g.models)+
    '<span class="meta">對話 '+esc(g.thread)+' · 回合 '+esc(g.turn)+' · '+state+(g.warnings?' · 請檢查':'')+'</span></span><b>'+
    n(g.total_tokens)+'<span class="meta">'+n(g.n)+(g.n!==g.whole?' / '+n(g.whole):'')+' 次請求</span></b>'+
    '<svg class="chev" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>'+(show?detail(d):'')+'</article>';
}
function options(id,items){
  const el=$(id),key=items.map(v=>v[1]).join('|');
  if(el.dataset.options===key||document.activeElement===el)return;
  el.dataset.options=key;el.length=1;
  for(const [v,label] of items)el.add(new Option(label,v));
  if(p[id]&&!items.some(([v])=>v===p[id]))el.add(new Option(p[id]+' · 無資料',p[id]));
  el.value=p[id];
}
function render(v){
  const {status:s,summary:a}=v;
  const stale=!v.ready||!s.checked||Date.now()-s.checked>8500;
  $('state').className=stale||s.bad?'warn':'';
  $('state').textContent=!s.checked?'首次建立索引中…':stale?'索引延遲或掃描不完整，以下為上次可讀資料。':s.bad?'部分事件無法解析，統計可能不完整。':'';
  $('body').hidden=!s.checked;
  $('tz').textContent=v.timezone;
  $('last').textContent='最後檢查 '+when(s.checked,true);
  $('diagnostics').textContent='檔案 '+n(s.files)+' · 解析異常 '+n(s.bad)+' · 讀取錯誤 '+n(s.errors)+' · 已略過繼承事件 '+n(s.inherited)+' · 無單次用量 '+n(s.excluded)+' · 缺時間 '+n(v.undated);
  const projects=v.projects||[];
  const selected=projects.find(x=>x.project===p.project);
  $('source').textContent=(v.time?local(new Date(v.time[0]))+(v.time[1]-v.time[0]>90000000?' – '+local(new Date(v.time[1]-1)):''):'全部日期')+
    ' · '+(p.project?(selected?.label||'未識別目錄'):'所有專案')+' · '+(p.thread?'手選對話 '+p.thread:'所有本機對話')+' · '+(p.model||'所有模型')+(v.undated?' · '+v.undated+' 筆缺時間，僅列於全部日期':'');
  if(!s.checked)return;
  options('project',projects.map(x=>[x.project,x.label+' · '+x.project.slice(0,6)]));
  options('thread',v.threads.map(t=>[t.thread,(t.latest?when(t.latest).slice(5,16):'尚無用量')+' · '+t.thread]));
  options('model',v.models.map(m=>[m,m]));
  const sign=JSON.stringify([epoch,v.time,a,v.groups,v.detail?.key,v.detail?.sub,v.detail?.total,v.count]);
  if(prev===sign)return;prev=sign;
  $('summary').innerHTML=a.n?metrics(a):'';
  $('counts').textContent=n(v.count.threads)+' 個對話 · '+n(v.count.turns)+' 回合 · '+n(a.n)+' 次請求'+(v.count.unbound?' · '+v.count.unbound+' 筆未分組':'');
  const openIds=new Set([...document.querySelectorAll('details[open]')].map(x=>x.dataset.id));
  const focus=document.activeElement?.closest('[data-key],[data-id],[data-page],[data-sub]')?.dataset;
  $('list').innerHTML=v.groups.map(g=>row(g,v.detail)).join('')||'<p class="empty">這個範圍沒有用量紀錄。可改選其他日期或對話。</p>';
  $('pager').innerHTML=pager('page',v.page,Math.ceil(v.count.n/v.limit));
  for(const el of document.querySelectorAll('details'))if(openIds.has(el.dataset.id))el.open=true;
  if(focus)for(const k of ['key','id','page','sub'])if(focus[k]){
    const el=document.querySelector('[data-'+k+'="'+CSS.escape(focus[k])+'"]'+(k==='id'?' summary':''));
    el?.focus({preventScroll:true});
  }
  if(v.sample&&v.sample.after>=openedAt&&a.indexed>=v.sample.after&&a.indexed<=v.sample.through&&
      v.groups.some(g=>g.indexed===a.indexed)&&!document.hidden&&!stale&&monitor?.stamp!==v.sample.through){
    const stamp=v.sample.through;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(document.hidden||sign!==prev)return;
      const upper=Date.now()-v.sample.after,lower=Date.now()-stamp;
      if(lower<0||upper<lower)return;
      monitor={stamp,n:(monitor?.n||0)+1,max:Math.max(upper,monitor?.max||0)};
      $('lag').textContent='本頁新資料 '+monitor.n+' 次 · 最近寫入至繪製約 '+lower+'–'+upper+' ms，最大上界 '+monitor.max+' ms（相鄰檢查與兩幀之間估算）。';
    }));
  }
}
async function refresh(){
  if(busy){pending=true;return;}
  if(p.range==='custom'&&(!p.from||!p.to||p.from>p.to)){
    $('state').textContent='請選擇有效日期，結束日不可早於開始日。';$('state').className='warn';return;
  }
  const seq=epoch;busy=true;$('sync').disabled=true;
  try{
    const v=await data({...p});
    if(seq!==epoch)return;
    if(!v)throw Error('offline');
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
      $('state').textContent=failures<8?'正在連接本機服務，稍後自動重試（'+failures+'/8）。':'連線已暫停。請按「重新連線」，或從開始功能表再次開啟 Local Token Usage。';
      $('state').className='warn';$('body').hidden=true;$('retry').hidden=false;prev='';
    }
  }finally{
    busy=false;$('sync').disabled=false;
    if(pending){pending=false;refresh();}
  }
}
function change(q,clear=false){
  p={...p,...q};epoch++;
  if(clear){$('body').hidden=true;$('state').textContent='讀取中…';$('source').textContent='';}
  refresh();
}
for(const k of ['range','thread','project','model','from','to'])$(k).onchange=()=>{
  if(k==='project')$('thread').value='';
  if(k==='range')save();
  const custom=$('range').value==='custom';$('dates').hidden=!custom;
  change({range:$('range').value,project:$('project').value,thread:$('thread').value,model:$('model').value,from:$('from').value,to:$('to').value,page:1,open:'',sub:1},true);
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
function reconnect(){failures=0;prev='';refresh();}
$('sync').onclick=$('retry').onclick=reconnect;
for(const event of ['pageshow','focus','online'])addEventListener(event,()=>{if(!document.hidden&&!busy)reconnect();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)reconnect();});
let prior=Date.now();
async function loop(){
  const now=Date.now();if(now-prior>60000)failures=0;prior=now;
  if(!document.hidden&&!busy&&failures<8)await refresh();
  setTimeout(loop,interval);
}
loop();
})();
