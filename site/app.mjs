import {statuses, normalize, strings, groupOf, selectTasks} from './model.mjs';
const $ = id => document.getElementById(id);
const catalog = $('explorer');
const collator = new Intl.Collator(['ko', 'en'], {numeric:true});
const ordered = (a,b) => collator.compare(a.id,b.id);
const cacheKey = 'roadmap-viewer:v1:' + new URL('./roadmap.json', location.href).pathname;
const state = {view:matchMedia('(max-width: 760px)').matches ? 'board' : 'graph', selected:null,
  zoom:1, hidden:new Set(), width:0, height:0};
let model;
function el(name, cls, content) {
  const n = document.createElement(name);
  if (cls) n.className = cls;
  if (content !== undefined) n.textContent = content;
  return n;
}
function button(text, click, cls) {
  const n = el('button', cls, text);
  n.type = 'button';
  n.addEventListener('click', click);
  return n;
}
function httpsLink(label,url,cls) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
  const a = el('a', cls, label);
  a.href = parsed.href;
  a.rel = 'noopener noreferrer';
  return a;
}
function badge(status) { return el('span', 'status ' + status, statuses[status]); }
const spanTitle = t => t.id + ' · ' + t.title;
const readyLabel = {ready:'착수 가능', blocked:'선행 작업 대기', n_a:''};
function note(container, title, contents, cls) {
  const lines = strings(contents);
  if (!lines.length) return;
  container.append(el('h3',null,title));
  if (lines.length === 1) container.append(el('p',cls,lines[0]));
  else {
    const ul = el('ul',cls);
    for (const line of lines) ul.append(el('li',null,line));
    container.append(ul);
  }
}
function taskList(title, ids) {
  if (!ids.length) return;
  const ul = el('ul');
  for (const id of ids) {
    const li = el('li');
    const t = model.byId.get(id);
    if (t) li.append(button(spanTitle(t), () => select(id,true), 'ref'));
    else li.textContent = id + ' · 확인 필요';
    ul.append(li);
  }
  $('detail').append(el('h3',null,title),ul);
}
function detail() {
  const target = $('detail');
  target.replaceChildren();
  const t = model.byId.get(state.selected);
  if (!t) {
    target.append(el('p','muted','작업 노드를 선택하면 근거, 선행·후속 작업과 GitHub 링크를 볼 수 있습니다.'));
    return;
  }
  const tags = el('div','tagline');
  tags.append(el('strong',null,t.id),badge(t.status),el('span',null,t.area));
  if (readyLabel[t.readiness]) tags.append(el('span',null,readyLabel[t.readiness]));
  target.append(tags,el('h2',null,t.title));
  const nav = el('div','detail-actions');
  const issue = httpsLink('Issue' + (t.issue ? ' #' + t.issue : '') + ' ↗',t.url);
  if (issue) nav.append(issue);
  nav.append(button('상세 닫기', () => {
    const old = state.selected;
    select(null);
    [...document.querySelectorAll('[data-task]')].find(n => n.dataset.task === old)?.focus();
  }, 'crosslink'));
  target.append(nav);
  note(target,'목적',t.purpose);
  if (t.completedAt) note(target,'실제 완료 시점',t.completedAt,'muted');
  note(target,'완료 조건',t.acceptance ?? t.acceptanceCriteria);
  note(target,'보류 사유',t.holdReason ?? t.blockedReason,'concern');
  note(target,'판단 근거',t.evidence);
  note(target,'불확실성',t.uncertainty,'concern');
  if (t.readiness === 'blocked') note(target, '아직 완료되지 않은 선행 작업', t.waitingFor.join(', ') || '상세 선행 조건 확인 필요', 'concern');
  if (model.unresolved.has(t.id)) note(target, '정렬 진단', '순환 의존 또는 그 영향을 받는 작업입니다.', 'concern');
  if (t.parent) taskList('상위 목표',[t.parent]);
  taskList('하위 작업',model.tasks.filter(x=>x.parent===t.id).map(x=>x.id));
  taskList('선행 작업',t.dependsOn);
  taskList('후속 작업',model.next.get(t.id).map(x=>x.id));
  const links = t.links.map(x => httpsLink(x.label + ' ↗',x.url)).filter(Boolean);
  if (links.length) {
    const ul = el('ul');
    for (const link of links) {const li=el('li');li.append(link);ul.append(li);}
    target.append(el('h3',null,'관련 PR · 기술 문서'),ul);
  }
}
function select(id, focus = false) {
  state.selected = id;
  const url = new URL(location.href);
  url.hash = id ? 'task=' + encodeURIComponent(id) : '';
  history.replaceState(null,'',url);
  renderSelection();
  if (focus) {
    $('detail').focus({preventScroll:true});
    if (matchMedia('(max-width: 760px)').matches) $('detail').scrollIntoView({block:'start'});
  }
}
function renderSelection() {
  const t=model.byId.get(state.selected);
  const related=new Set(t ? [...t.dependsOn, ...model.next.get(t.id).map(x=>x.id)] : []);
  for (const n of document.querySelectorAll('[data-task]')) {
    n.setAttribute('aria-pressed',String(n.dataset.task===state.selected));
    n.classList.toggle('related',related.has(n.dataset.task));
  }
  for (const arrow of document.querySelectorAll('.arrow')) arrow.classList.toggle('highlight',
    arrow.dataset.from===state.selected || arrow.dataset.to===state.selected);
  detail();
}
function taskButton(t, cls) {
  // Buttons, rather than SVG text, preserve native keyboard and touch activation.
  const n = button(null, () => select(t.id,true), cls + ' ' + t.status);
  n.dataset.task = t.id;
  n.title = spanTitle(t);
  n.append(badge(t.status),el('b',null,spanTitle(t)));
  if (readyLabel[t.readiness]) n.append(el('em',null,readyLabel[t.readiness]));
  return n;
}
function place(n, x, y, width, height) {
  n.style.left=x+'px'; n.style.top=y+'px';
  if (width !== undefined) n.style.width=width+'px';
  if (height !== undefined) n.style.height=height+'px';
  return n;
}
function svg(tag, attrs) {
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,v);
  return n;
}
function scale(value, preserve = true) {
  const view=$('viewport');
  const ratio=preserve ? value/state.zoom : 1;
  const x=view.scrollLeft, y=view.scrollTop;
  state.zoom=value;
  $('canvas').style.transform='scale('+value+')';
  $('canvas-wrap').style.width=(state.width*value)+'px';
  $('canvas-wrap').style.height=(state.height*value)+'px';
  $('zoom-level').textContent=Math.round(value*100)+'%';
  $('zoom-out').disabled=value<=.4;
  $('zoom-in').disabled=value>=1.75;
  view.scrollLeft=x*ratio; view.scrollTop=y*ratio;
}
function graph(tasks, group) {
  const surface=$('canvas');
  const controls=$('graph-groups');
  surface.replaceChildren(); controls.replaceChildren();
  if (!tasks.length) {
    state.width=320; state.height=100;
    surface.append(place(el('p','empty','조건에 맞는 작업이 없습니다.'),18,18));
    scale(state.zoom); return;
  }
  const groups=new Map();
  for (const t of tasks) {
    const name=groupOf(t,model,group);
    if (!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(t);
  }
  const depths=[...new Set(tasks.map(t=>model.depth.get(t.id)))].sort((a,b)=>a-b);
  const xstep=302, nodeW=212;
  const columnX=new Map(depths.map((d,i)=>[d,22+i*xstep]));
  state.width=Math.max(350,depths.length*xstep);
  const layers=el('div');
  for (const d of depths) layers.append(place(el('div','depth',d===0?'선행 조건 없음 · 시작점':'의존 깊이 '+d),columnX.get(d),12));
  const positions=new Map();
  let y=48;
  for (const [name,members] of [...groups].sort(([a],[b])=>collator.compare(a,b))) {
    const folded=group!=='none' && state.hidden.has(name);
    if (group!=='none') {
      const toggle=button((folded?'▸ ':'▾ ')+name+' ('+members.length+')', () => {
        if (folded) state.hidden.delete(name); else state.hidden.add(name);
        render();
        [...controls.children].find(n=>n.dataset.group===name)?.focus();
      });
      toggle.dataset.group=name;
      toggle.setAttribute('aria-expanded',String(!folded));
      controls.append(toggle);
    }
    const rows=new Map();
    if (!folded) for (const t of members.sort(ordered)) {
      const d=model.depth.get(t.id), row=rows.get(d) ?? 0;
      positions.set(t.id,{x:columnX.get(d),y:y+32+row*99});
      rows.set(d,row+1);
    }
    const size=(Math.max(0,...rows.values())*99)+40;
    if (group!=='none') {
      const lane=place(el('div','lane'),12,y,state.width-24,size-11);
      lane.append(el('span',null,(folded?'접힘 · ':'')+name));
      layers.append(lane);
    }
    y+=size;
  }
  state.height=y+12;
  const lines=svg('svg',{width:state.width,height:state.height,'aria-hidden':'true'});
  const defs=svg('defs',{});
  const marker=svg('marker',{id:'arrowhead',viewBox:'0 0 10 10',refX:'9',refY:'5',markerWidth:'6',markerHeight:'6',orient:'auto-start-reverse'});
  marker.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z',class:'arrow-tip'})); defs.append(marker);lines.append(defs);
  for (const t of tasks) {
    const p=positions.get(t.id);
    if (!p || model.unresolved.has(t.id)) continue;
    for (const dep of t.dependsOn) {
      const q=positions.get(dep);
      if (!q || model.unresolved.has(dep)) continue;
      const left=q.x+nodeW, right=p.x-5, cx=(left+right)/2;
      const path=svg('path',{d:'M '+left+' '+(q.y+41)+' C '+cx+' '+(q.y+41)+' '+cx+' '+(p.y+41)+' '+right+' '+(p.y+41),class:'arrow','marker-end':'url(#arrowhead)'});
      path.dataset.from=dep;path.dataset.to=t.id;lines.append(path);
    }
  }
  surface.append(layers,lines);
  for (const t of tasks) {
    const p=positions.get(t.id);
    if (p) surface.append(place(taskButton(t,'node'),p.x,p.y));
  }
  scale(state.zoom);
}
function listing(tasks) {
  const list=$('listing');list.replaceChildren();
  if (!tasks.length) { list.append(el('p','empty','조건에 맞는 작업이 없습니다.'));return; }
  const board=el('div','board');
  const cols=state.view==='board' ? Object.keys(statuses).filter(s=>tasks.some(t=>t.status===s)) : ['queue'];
  for (const status of cols) {
    const group=status==='queue' ? tasks : tasks.filter(t=>t.status===status);
    const col=el('section','column');
    const head=el('h3','column-heading');
    head.append(status==='queue' ? document.createTextNode(state.view==='ready'?'착수 가능':'선행 작업 대기') : badge(status),
      el('b',null,String(group.length)));
    col.append(head);
    for (const t of [...group].sort(ordered)) col.append(taskButton(t,'work-item'));
    board.append(col);
  }
  list.append(board);
}
function render() {
  for (const mode of $('modes').querySelectorAll('button')) mode.setAttribute('aria-pressed',String(mode.dataset.view===state.view));
  const graphVisible=state.view==='graph';
  $('group').disabled=!graphVisible;
  $('graph').hidden=!graphVisible;
  $('listing').hidden=graphVisible;
  const tasks=selectTasks(model,{view:state.view,query:$('search').value,area:$('area').value,status:$('status').value,hideDone:$('hide-done').checked});
  $('results').textContent=tasks.length+' / '+model.tasks.length+'개 작업'+(state.selected&&!tasks.some(t=>t.id===state.selected)?' · 선택한 작업은 현재 필터 밖입니다.':'');
  if (graphVisible) graph(tasks,$('group').value); else listing(tasks);
  renderSelection();
}
function initialize(raw,cached=false) {
  model=normalize(raw);
  const title=model.repository.split('/').at(-1);
  $('heading').textContent=title+' 로드맵';
  document.title=title+' 로드맵 · RoadmapViewer';
  $('repo').href='https://github.com/'+model.repository;
  $('repo').hidden=false;
  const time = new Date(model.generatedAt);
  const fresh=$('fresh');
  const hasTime=typeof model.generatedAt==='string' && Number.isFinite(+time);
  const stale=hasTime&&Date.now()-Number(time)>26*3600*1000;
  const hint=cached?'현재 조회 실패 · 이전 스냅샷 · ':stale?'갱신 지연 가능 · ':'';
  fresh.textContent=hint+'마지막 성공: '+(hasTime?new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZoneName:undefined}).format(time):'시각 미확인');
  if (hasTime) fresh.title=time.toISOString();
  fresh.classList.toggle('warning',cached||stale||!hasTime);
  const work = model.tasks.filter(t=>t.kind!=='goal');
  const goals = model.tasks.length-work.length;
  const counts=[['등록 작업',work.length], ...(goals ? [['상위 목표',goals]] : []),
    ...Object.entries(statuses).map(([s,label])=>[label,work.filter(t=>t.status===s).length]).filter(([label,n])=>label!=='미확인'||n),
    ['착수 가능',work.filter(t=>t.readiness==='ready').length],['선행 작업 대기',work.filter(t=>t.readiness==='blocked').length]];
  for (const [label,n] of counts) {const card=el('div','stat');card.append(el('b',null,String(n)),el('span',null,label));$('counts').append(card);}
  for (const area of [...new Set(model.tasks.map(t=>t.area))].sort(collator.compare)) $('area').add(new Option(area,area));
  for (const [k,label] of Object.entries(statuses)) {$('status').add(new Option(label,k));$('legend').append(badge(k));}
  $('diagnostics').hidden=!model.diagnostics.length;
  for (const issue of model.diagnostics) $('warnings').append(el('li',null,issue));
  const requested=new URLSearchParams(location.hash.slice(1)).get('task');
  if (requested&&model.byId.has(requested)) state.selected=requested;
  catalog.hidden=false;
  render();
}
for (const n of $('modes').querySelectorAll('button')) n.addEventListener('click',()=>{state.view=n.dataset.view;render();});
for (const id of ['area','status','group','hide-done']) $(id).addEventListener('change',()=>{if(id==='group') state.hidden.clear();render();});
$('search').addEventListener('input',()=>render());
$('zoom-out').addEventListener('click',()=>scale(Math.max(.4,Math.round((state.zoom-.15)*100)/100)));
$('zoom-in').addEventListener('click',()=>scale(Math.min(1.75,Math.round((state.zoom+.15)*100)/100)));
$('zoom-reset').addEventListener('click',()=>{scale(1,false);$('viewport').scrollTo(0,0);});
const viewport=$('viewport');
let grab=null;
viewport.addEventListener('pointerdown',e=>{
  if (e.pointerType==='touch' || e.button!==0 || e.target.closest('button')) return;
  grab={id:e.pointerId,x:e.clientX,y:e.clientY,l:viewport.scrollLeft,t:viewport.scrollTop};
  viewport.setPointerCapture(e.pointerId);viewport.classList.add('dragging');
});
viewport.addEventListener('pointermove',e=>{
  if (grab?.id===e.pointerId) {viewport.scrollLeft=grab.l+grab.x-e.clientX;viewport.scrollTop=grab.t+grab.y-e.clientY;}
});
for(const event of ['pointerup','pointercancel','lostpointercapture']) viewport.addEventListener(event,()=>{
  grab=null;viewport.classList.remove('dragging');
});
window.addEventListener('hashchange',()=>{
  if (!model) return;
  const id=new URLSearchParams(location.hash.slice(1)).get('task');
  state.selected=model.byId.has(id)?id:null;
  renderSelection();
});
try {
  const response=await fetch('./roadmap.json',{cache:'no-cache'});
  if (!response.ok) throw new Error('HTTP '+response.status);
  const raw=await response.json();
  initialize(raw);
  try {localStorage.setItem(cacheKey,JSON.stringify(raw));} catch {}
} catch {
  try {
    const cached=localStorage.getItem(cacheKey);
    if (!cached) throw new Error('no cache');
    initialize(JSON.parse(cached),true);
  } catch {
    $('fresh').classList.add('warning');
    $('fresh').textContent='로드맵을 불러오지 못했습니다. 데이터 갱신 상태를 확인하거나 다시 시도해 주세요.';
    $('fresh').append(' ',button('다시 시도',()=>location.reload()));
  }
}
