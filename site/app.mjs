import {makeHierarchy, newMapState, trail} from './roadmap.mjs';
import {highlightMap, renderMap} from './roadmap-view.mjs';
import {statuses, achievements, conditionStates, conditionKinds, normalize, normalizeIndex, strings, groupOf, selectTasks, scopeTypes, goalWork, ancestors} from './model.mjs';
import {contextSections, formatGoalContext} from './goal-context.mjs';
const $ = id => document.getElementById(id);
const catalog = $('explorer');
const collator = new Intl.Collator(['ko', 'en'], {numeric:true});
const ordered = (a,b) => collator.compare(a.id,b.id);
const legacyCacheKey = 'roadmap-viewer:v1:' + new URL('./roadmap.json', location.href).pathname;
const projectParam = () => new URL(location.href).searchParams.get('project');
const selectedParam = () => new URLSearchParams(location.hash.slice(1)).get('task');
const initialView = () => matchMedia('(max-width: 760px)').matches ? 'board' : 'graph';
const scopeParam = () => new URLSearchParams(location.hash.slice(1)).get('scope');
const state = {roadmap:newMapState(), view:initialView(), selected:null, zoom:1, hidden:new Set(), expanded:new Set(), collapsed:new Set(), width:0, height:0};
const savedViews = new Map();
let model, hierarchy, index, activeProject, lastAttempt=0, inflight, controller, generation=0;
let projectStatus = null;
const period = 5*60*1000, minFocusGap = 60*1000;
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
const scopeBadge = type => el('span','scope-tag scope-'+type,scopeTypes[type]);
const readyLabel = {ready:'착수 가능', conditional:'조건부 착수 가능', blocked:'선행 작업 대기', n_a:''};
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
    if (t) li.append(button(spanTitle(t), () => t.kind==='goal' ? openGoal(t.id) : select(id,true), 'ref'));
    else li.textContent = id + ' · 확인 필요';
    ul.append(li);
  }
  $('detail').append(el('h3',null,title),ul);
}
function goalContextControls(target,t,node,scope) {
  const related=[...new Set(t.relatedGoals)].map(id=>model.byId.get(id)).filter(Boolean);
  const children=(model.children.get(t.id)??[]).filter(x=>x.kind==='goal').sort(ordered);
  const url=new URL(location.pathname,location.origin);
  if (activeProject) url.searchParams.set('project',activeProject);
  url.hash=new URLSearchParams({task:t.id,...(scope?{scope:node.key}:{})}).toString();
  const value=()=>formatGoalContext({repository:model.repository,record:t,scope,related,children,
    path:trail(hierarchy.find(t.id)).filter(x=>x.kind==='goal'),work:goalWork(model,t.id).sort(ordered),pageUrl:url.href});
  const controls=el('div','detail-actions context-actions');
  const status=el('small','muted');
  status.setAttribute('role','status');
  function manual() {
    status.textContent='자동으로 복사할 수 없습니다. 아래에서 복사하세요.';
    let area=controls.querySelector('textarea');
    if(!area) {
      area=el('textarea','context-copy-text');
      area.setAttribute('aria-label','복사용 목표 컨텍스트');
      area.readOnly=true;area.rows=8;controls.append(area);
    }
    area.value=value();area.focus();area.select();
  }
  controls.append(button('목표 컨텍스트 복사',async()=>{
    try {
      await navigator.clipboard.writeText(value());
      status.textContent='목표 컨텍스트를 복사했습니다.';
    } catch {manual();}
  },'crosslink'),status);
  target.append(controls);
}
function closeDetail() {
  const node=hierarchy?.nodes.get(state.roadmap.scope)??hierarchy?.find(state.selected);
  const id=state.selected;
  select(null);
  const control=state.view==='goals'&&!state.roadmap.text ? mapNode(node)?.firstElementChild :
    [...document.querySelectorAll('[data-task]')].find(n=>n.dataset.task===id);
  control?.focus({preventScroll:true});
}
function describeContext(target,context) {
  for(const {label,lines} of contextSections(context))note(target,label,lines);
}
function detail() {
  const target = $('detail');
  target.replaceChildren();
  const t = model.byId.get(state.selected);
  const virtual=hierarchy?.nodes.get(state.roadmap.scope);
  if (state.view==='goals' && !state.roadmap.text && virtual?.kind==='scope' && virtual.id===state.selected) {
    const tags=el('div','tagline');
    tags.append(scopeBadge(virtual.type),el('span','achievement '+virtual.status,achievements[virtual.status]));
    target.append(tags,el('h2',null,virtual.title),button('상세 닫기',closeDetail,'crosslink'));
    goalContextControls(target,t,virtual,virtual.item);
    note(target,'세부 범위 · 근거',virtual.item.note);
    describeContext(target,virtual.item.context);
    note(target,'상위 목표의 판단 근거',t.achievement?.evidence,'muted');
    note(target,'상위 목표의 미충족 조건',t.achievement?.unmet,'concern');
    taskList('관련 목표',t.relatedGoals.filter(x=>x!==t.parent));
    target.append(button('상위 목표의 근거 보기',()=>openGoal(virtual.parent.id),'crosslink'));
    const issue=httpsLink('상위 목표 Issue ↗',t.url);
    if(issue)target.append(' ',issue);
    referenceLinks(target,t.links);
    return;
  }
  if (!t) {
    target.append(el('p','muted','노드를 선택하면 근거와 관련 링크를 볼 수 있습니다.'));
    return;
  }
  const tags = el('div','tagline');
  tags.append(el('strong',null,t.id),t.kind==='goal' ? el('span','achievement',achievements[t.achievement?.state] ?? '검증 필요') : badge(t.status),el('span',null,t.area));
  tags.append(scopeBadge(t.scopeType));
  if (readyLabel[t.readiness]) tags.append(el('span',null,readyLabel[t.readiness]));
  target.append(tags,el('h2',null,t.title));
  const nav = el('div','detail-actions');
  const issue = httpsLink('Issue' + (t.issue ? ' #' + t.issue : '') + ' ↗',t.url);
  if (issue) nav.append(issue);
  if(t.kind==='goal' && (state.view!=='goals'||state.roadmap.text))nav.append(button('목표 계층에서 보기',()=>openGoal(t.id),'crosslink'));
  if(t.kind!=='goal' && state.view!=='graph')nav.append(button('의존 관계에서 보기',()=>openGraph(t.id),'crosslink'));
  if(t.kind!=='goal' && t.parent)nav.append(button('상위 목표에서 보기',()=>openGoal(t.parent),'crosslink'));
  nav.append(button('상세 닫기',closeDetail,'crosslink'));
  target.append(nav);
  if(t.kind==='goal') goalContextControls(target,t,hierarchy.find(t.id));
  note(target,'목적',t.purpose);
  if(t.kind==='goal') describeContext(target,t.context);
  if (t.completedAt) note(target,'실제 완료 시점',t.completedAt,'muted');
  note(target,t.kind==='goal'?'달성 조건':'완료 조건',t.acceptance ?? t.acceptanceCriteria);
  if (t.kind==='goal') {
    note(target,'달성 판단 근거',t.achievement?.evidence ?? '확인된 달성 판단이 없습니다. 작업 개수로 판정하지 않습니다.','muted');
    note(target,'미충족 조건',t.achievement?.unmet,'concern');
    if(t.scopeItems.length)target.append(scopePanel(t.scopeItems,t.id));
  }
  if (t.externalConditions.length) {
    const ul=el('ul','external');
    for(const c of t.externalConditions) ul.append(el('li',c.state,
      [conditionStates[c.state], conditionKinds[c.kind]??'착수 조건',c.description,c.evidence].filter(Boolean).join(' · ')));
    target.append(el('h3',null,'외부 착수 조건'),ul);
  }
  note(target,'보류 사유',t.holdReason ?? t.blockedReason,'concern');
  note(target,'판단 근거',t.evidence);
  note(target,'불확실성',t.uncertainty,'concern');
  if (t.readiness === 'blocked') note(target, '아직 완료되지 않은 선행 작업', t.waitingFor.join(', ') || '상세 선행 조건 확인 필요', 'concern');
  if (model.unresolved.has(t.id)) note(target, '정렬 진단', '순환 의존 또는 그 영향을 받는 작업입니다.', 'concern');
  if (t.parent) taskList(model.byId.get(t.parent)?.kind==='goal'?'상위 목표':'상위 작업',[t.parent]);
  taskList('하위 목표',model.tasks.filter(x=>x.kind==='goal'&&x.parent===t.id).map(x=>x.id));
  taskList('관련 목표',t.relatedGoals.filter(x=>x!==t.parent));
  if(t.kind==='goal')goalPanels(target,t);
  else taskList('하위 작업',(model.children.get(t.id)??[]).filter(x=>x.kind!=='goal').map(x=>x.id));
  taskList('선행 작업',t.dependsOn);
  taskList('후속 작업',model.next.get(t.id).map(x=>x.id));
  referenceLinks(target,t.links);
}
function referenceLinks(target,references) {
  const links = references.map(x => httpsLink(x.label + ' ↗',x.url)).filter(Boolean);
  if (links.length) {
    const ul = el('ul');
    for (const link of links) {const li=el('li');li.append(link);ul.append(li);}
    target.append(el('h3',null,'관련 PR · 기술 문서'),ul);
  }
}
function clearCrossFilters() {
  for(const id of ['search','area','status','scope'])$(id).value='';
  $('hide-done').checked=false;
}
function openGoal(id) {
  const target=model.byId.get(id);
  const goal=target?.kind==='goal'?target:ancestors(model,id).find(x=>x.kind==='goal');
  if(!goal)return;
  clearCrossFilters();state.view='goals';state.roadmap.text=false;
  for(const a of ancestors(model,goal.id)) {
    state.collapsed.delete(a.id);state.expanded.add(a.id);
  }
  mapActions.focus(hierarchy.find(goal.id));
  select(goal.id,true);
}
function openGraph(id) {
  clearCrossFilters();state.view='graph';state.hidden.clear();
  $('only-path').checked=true;select(id);
  const node=[...$('graph').querySelectorAll('[data-task]')].find(n=>n.dataset.task===id);
  node?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function select(id, focus = false, virtual=null) {
  state.selected = id;
  state.roadmap.scope=virtual;
  if(id && state.view==='goals' && !state.roadmap.text) {
    const selected=hierarchy.nodes.get(virtual)??hierarchy.find(id);
    if(!mapNode(selected)) {
      revealMap(selected);
      render();
    }
  }
  const url = new URL(location.href);
  url.hash = id ? new URLSearchParams({task:id,...(virtual?{scope:virtual}:{})}).toString() : '';
  if(activeProject && index?.items.size>1) url.searchParams.set('project',activeProject);
  history.replaceState(null,'',url);
  if (state.view==='graph' && $('only-path').checked) render(); else renderSelection();
  if (focus) {
    $('detail').focus({preventScroll:true});
    if (matchMedia('(max-width: 760px)').matches && !(state.view==='goals'&&!state.roadmap.text)) $('detail').scrollIntoView({block:'start'});
  }
}
function chain(id) {
  const before=new Set(), after=new Set();
  if(!model.byId.has(id)) return {before,after,all:new Set()};
  function walk(next, keys) {
    const queue=[id];
    for(let at=0;at<queue.length;at++) {
      for(const key of keys(queue[at])) if(key!==id && model.byId.has(key) && !next.has(key)) {next.add(key);queue.push(key);}
    }
  }
  walk(before,x=>model.byId.get(x).dependsOn);
  walk(after,x=>model.next.get(x).map(t=>t.id));
  return {before,after,all:new Set([id,...before,...after])};
}
function renderSelection() {
  const paths=chain(state.selected);
  for (const n of document.querySelectorAll('[data-task]')) {
    n.setAttribute('aria-pressed',String(n.dataset.task===state.selected));
    n.classList.toggle('related',paths.before.has(n.dataset.task)||paths.after.has(n.dataset.task));
    n.classList.toggle('predecessor',paths.before.has(n.dataset.task));
    n.classList.toggle('successor',paths.after.has(n.dataset.task));
  }
  catalogueArrows(paths);
  if(state.view==='goals'&&!state.roadmap.text) {
    const n=hierarchy.nodes.get(state.roadmap.scope)??hierarchy.find(state.selected)??hierarchy.nodes.get(state.roadmap.focus);
    highlightMap(n,model.repository.split('/').at(-1),mapActions,hierarchy);
  }
  $('detail').hidden=state.view==='goals'&&!state.selected;
  catalog.classList.toggle('rm-has-detail',state.view==='goals'&&!!state.selected);
  detail();
}
function catalogueArrows({before,after}) {
  const selected=state.selected;
  const hasPath=before.size>0||after.size>0;
  for (const arrow of document.querySelectorAll('.arrow')) {
    const {from,to}=arrow.dataset;
    const upstream=(before.has(from) && (before.has(to) || to===selected));
    const downstream=(after.has(to) && (after.has(from) || from===selected));
    arrow.classList.toggle('highlight',upstream||downstream);
    arrow.classList.toggle('downstream',downstream);
    arrow.classList.toggle('muted-arrow',hasPath&&!upstream&&!downstream);
  }
}
function taskButton(t, cls) {
  // Buttons, rather than SVG text, preserve native keyboard and touch activation.
  const n = button(null, () => select(t.id,true), cls + ' ' + t.status);
  n.dataset.task = t.id;
  n.title = spanTitle(t);
  n.append(badge(t.status),el('b',null,spanTitle(t)));
  if (readyLabel[t.readiness]) n.append(el('em',null,readyLabel[t.readiness]));
  if (cls==='work-item' && ['conditional','blocked'].includes(t.readiness)) {
    const reason = [...(t.waitingFor.length ? ['선행: '+t.waitingFor.join(', ')] : []),
      ...t.externalWaiting.map(c=>c.description)].join(' · ');
    if (reason) n.append(el('small','queue-reason',reason));
  }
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
  const view=$('viewport'), scrollX=view.scrollLeft,scrollY=view.scrollTop;
  surface.replaceChildren(); controls.replaceChildren();
  $('graph-omitted').textContent='';
  const shownEdges=tasks.reduce((n,t)=>n+t.dependsOn.length,0);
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
  const xstep=273, nodeW=212;
  const columnX=new Map(depths.map((d,i)=>[d,22+i*xstep]));
  state.width=Math.max(350,depths.length*xstep);
  const layers=el('div');
  for (const d of depths) layers.append(place(el('div','depth',d===0?'선행 조건 없음 · 시작점':'의존 깊이 '+d),columnX.get(d),6));
  const positions=new Map();
  let y=66;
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
  let drawn=0;
  for (const t of tasks) {
    const p=positions.get(t.id);
    if (!p || model.unresolved.has(t.id)) continue;
    for (const dep of t.dependsOn) {
      const q=positions.get(dep);
      if (!q || model.unresolved.has(dep)) continue;
      const left=q.x+nodeW, right=p.x-5, sy=q.y+41, ty=p.y+41;
      const laneOffset=(drawn%6)*3, out=left+11+laneOffset, into=right-11-laneOffset;
      // Long edges use the empty header corridor to avoid cutting through intervening task nodes.
      const corridor=34+(drawn%7)*3;
      const d=p.x-q.x>xstep
        ? `M ${left} ${sy} H ${out} V ${corridor} H ${into} V ${ty} H ${right}`
        : `M ${left} ${sy} C ${(left+right)/2} ${sy} ${(left+right)/2} ${ty} ${right} ${ty}`;
      const path=svg('path',{d,class:'arrow','marker-end':'url(#arrowhead)'});
      drawn++;
      path.dataset.from=dep;path.dataset.to=t.id;lines.append(path);
    }
  }
  const hidden=shownEdges-drawn;
  $('graph-omitted').textContent=hidden ? '접힘·필터·진단으로 보이지 않는 선행선 '+hidden+'개' : '';
  surface.append(layers,lines);
  for (const t of tasks) {
    const p=positions.get(t.id);
    if (p) surface.append(place(taskButton(t,'node'),p.x,p.y));
  }
  scale(state.zoom);
  view.scrollLeft=scrollX;view.scrollTop=scrollY;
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
    head.append(status==='queue' ? document.createTextNode(readyLabel[state.view]) : badge(status),
      el('b',null,String(group.length)));
    col.append(head);
    for (const t of [...group].sort(ordered)) col.append(taskButton(t,'work-item'));
    board.append(col);
  }
  list.append(board);
}
function revealBox(label,cls,content) {
  const box=el('details',cls);
  box.append(el('summary',null,label));
  box.addEventListener('toggle',()=>{if(box.open&&box.childElementCount===1)box.append(content());});
  return box;
}
function scopePanel(items,goalId) {
  const box=el('section','scope-panel'), ul=el('ul','scope-list');
  box.append(el('h3',null,'요구사항 · 연구 범위'));
  for(const item of items) {
    const row=el('li');
    const node=hierarchy.find(goalId)?.children.find(x=>x.kind==='scope'&&x.item===item);
    const open=()=>{
      state.view='goals';state.roadmap.text=false;
      clearCrossFilters();$('hide-research').checked=false;
      revealMap(node);render();mapActions.choose(node);
    };
    row.append(node?button(item.title,open,'ref'):el('strong',null,item.title),scopeBadge(item.type),
      el('span','achievement '+(item.state??'needs_verification'),achievements[item.state]??'검증 필요'));
    if(item.note)row.append(el('p','muted',item.note));
    ul.append(row);
  }
  box.append(ul);return box;
}
function relatedList(tasks) {
  const links=el('ul','goal-work-list'), arranged=[...tasks].sort(ordered);
  for(const t of arranged) {
    const row=el('li');
    row.append(button(spanTitle(t),()=>select(t.id,true),'ref'),badge(t.status));
    if(readyLabel[t.readiness])row.append(el('span','muted',readyLabel[t.readiness]));
    links.append(row);
  }
  return links;
}
function goalPanels(container,t,{compact=false}={}) {
  const directly=goalWork(model,t.id), all=goalWork(model,t.id,true);
  const directSet=new Set(directly.map(x=>x.id));
  const downstream=all.filter(x=>!directSet.has(x.id));
  const remaining=all.filter(x=>!['done','canceled'].includes(x.status));
  if(directly.length)container.append(revealBox('기여 작업 '+directly.length+'개','contributions',()=>relatedList(directly)));
  if(downstream.length&&!compact)container.append(revealBox('하위 목표의 기여 작업 '+downstream.length+'개','contributions',()=>relatedList(downstream)));
  if(remaining.length)container.append(revealBox('남은 작업 '+remaining.length+'개','contributions remaining',()=>relatedList(remaining)));
}
function goals(tasks) {
  const tree=$('goal-tree');
  const focusID=tree.contains(document.activeElement)?document.activeElement.dataset.branch:null;
  tree.replaceChildren(el('p','goal-notice','목표는 자체 달성 조건과 근거로 판정합니다. 하위 작업의 완료율은 달성도를 나타내지 않습니다.'));
  const filtering=['search','scope','area','status'].some(id=>Boolean($(id).value)) || $('hide-done').checked;
  const all=new Map(tasks.map(t=>[t.id,t]));
  for(const t of tasks)for(const p of ancestors(model,t.id))if(p.kind==='goal')all.set(p.id,p);
  const drawn=new Set(), visible=[...all.values()];
  const orderGoals=(a,b)=> {
    const priority=['GOAL-PLAY','GOAL-RULES','GOAL-TECH'];
    const rank=x=>priority.includes(x.id)?priority.indexOf(x.id):priority.length;
    return rank(a)-rank(b)||ordered(a,b);
  };
  function branch(t,level=0) {
    if(drawn.has(t.id))return null;
    drawn.add(t.id);
    const li=el('li','goal-card'), header=el('div','goal-card-head');
    const kids=(model.children.get(t.id)??[]).filter(x=>x.kind==='goal'&&all.has(x.id)).sort(orderGoals);
    const head=button(spanTitle(t),()=>select(t.id,true),'goal-title');
    head.dataset.task=t.id;
    const tags=el('div','goal-card-tags');
    tags.append(scopeBadge(t.scopeType),el('span','achievement '+(t.achievement?.state??'needs_verification'),
      achievements[t.achievement?.state]??'검증 필요'));
    if(kids.length) {
      const expanded=state.expanded.has(t.id)||(filtering&&!state.collapsed.has(t.id));
      const toggle=button(expanded?'−':'+',()=>{
        if(expanded){state.expanded.delete(t.id);state.collapsed.add(t.id);}
        else{state.collapsed.delete(t.id);state.expanded.add(t.id);}
        render();
      },'branch-toggle');
      toggle.setAttribute('aria-expanded',String(expanded));
      toggle.setAttribute('aria-label',t.title+' 하위 목표');
      toggle.dataset.branch=t.id;
      header.append(toggle);
      tags.append(el('small','muted','하위 목표 '+kids.length+'개'));
      if(expanded) {
        const ul=el('ul','goal-branches'+(level>=2?' compact-depth':''));
        for(const child of kids){const card=branch(child,level+1);if(card)ul.append(card);}
        if(ul.childElementCount)li.append(ul);
      }
    }
    header.append(head,tags);li.prepend(header);
    const unmet=strings(t.achievement?.unmet);
    const teaser=unmet.length?el('p','goal-teaser',unmet[0]+(unmet.length>1?' 외 '+(unmet.length-1)+'개':'')):null;
    if(teaser)header.after(teaser);
    if(t.purpose)header.after(el('p','goal-purpose',t.purpose));
    if(t.scopeItems.length) {
      const listed=t.scopeItems.filter(x=>!$('scope').value||x.type===$('scope').value);
      if(listed.length)li.insertBefore(revealBox('요구사항 · 연구 범위 '+listed.length+'개','contributions',()=>scopePanel(listed,t.id)),li.querySelector(':scope > .goal-branches'));
    }
    const panel=el('div','goal-work-panel');goalPanels(panel,t,{compact:true});
    if(panel.childElementCount)li.insertBefore(panel,li.querySelector(':scope > .goal-branches'));
    return li;
  }
  const list=el('ul','goal-branches');
  const roots=visible.filter(t=>!all.has(t.parent)).sort(orderGoals);
  // Unattached cycles have no root; render one safe entry for each such component.
  const reachable=new Set(), stack=roots.map(x=>x.id);
  while(stack.length){const id=stack.pop();if(reachable.has(id))continue;reachable.add(id);
    for(const c of model.children.get(id)??[])if(c.kind==='goal'&&all.has(c.id))stack.push(c.id);}
  for(const t of roots.concat(visible.filter(t=>!reachable.has(t.id)).sort(orderGoals))) {
    const li=branch(t);if(li)list.append(li);
  }
  tree.append(list);
  if(!tasks.length)tree.append(el('p','empty','조건에 맞는 목표가 없습니다.'));
  if(focusID)[...tree.querySelectorAll('[data-branch]')].find(n=>n.dataset.branch===focusID)?.focus({preventScroll:true});
}
function mapNode(n) {
  return n && [...$('roadmap-chart').querySelectorAll('.rm-card')].find(x=>x.dataset.key===n.key);
}
function revealMap(n) {
  const focused=hierarchy.nodes.get(state.roadmap.focus);
  if(focused && !trail(n).includes(focused) && !trail(focused).includes(n)) state.roadmap.focus=null;
  for(const node of trail(n).slice(0,-1))state.roadmap.overrides.set(node.key,true);
}
const mapActions={
  render:()=>render(),
  overview:()=>{
    Object.assign(state.roadmap,newMapState());
    clearCrossFilters();$('hide-research').checked=false;
    select(null);render();
    $('roadmap-viewport').scrollTo(0,0);
  },
  focus:n=>{
    if(!n || n.kind!=='goal')return;
    state.roadmap.focus=n.key;state.roadmap.zoom=1;
    state.roadmap.overrides.set(n.key,true);
    select(null);
    render();
    mapNode(n)?.scrollIntoView({block:'nearest',inline:'nearest'});
    mapNode(n)?.firstElementChild.focus({preventScroll:true});
  },
  choose:n=>select(n.id,true,n.kind==='scope'?n.key:null),
};
function render() {
  if(!model) return;
  for (const mode of $('modes').querySelectorAll('[data-view]')) mode.setAttribute('aria-pressed',String(mode.dataset.view===state.view));
  const graphVisible=state.view==='graph', goalsVisible=state.view==='goals';
  $('group').disabled=!graphVisible;
  $('graph').hidden=!graphVisible;
  $('listing').hidden=graphVisible||goalsVisible;
  const mapVisible=goalsVisible&&!state.roadmap.text;
  catalog.classList.toggle('rm-mode',goalsVisible);
  catalog.classList.toggle('rm-map-mode',mapVisible);
  $('goal-tree').hidden=!goalsVisible||mapVisible;
  $('roadmap-map').hidden=!mapVisible;
  $('roadmap-text').hidden=!goalsVisible;
  $('roadmap-text').setAttribute('aria-pressed',String(state.roadmap.text));
  $('roadmap-text').textContent=state.roadmap.text?'목표 지도로':'텍스트 트리';
  $('legend').hidden=mapVisible;
  $('results').hidden=mapVisible;
  $('status').closest('label').firstChild.textContent=mapVisible?'목표·작업 상태':'상태';
  fillOptions('status','모든 상태',mapVisible?[...Object.entries(achievements),...Object.entries(statuses)]:Object.entries(statuses));
  const path=chain(state.selected);
  let tasks=selectTasks(model,{view:state.view,query:$('search').value,area:$('area').value,status:$('status').value,scope:$('scope').value,hideDone:$('hide-done').checked});
  if(graphVisible && $('only-path').checked && path.all.size) tasks=tasks.filter(t=>path.all.has(t.id));
  const kind=goalsVisible?'목표':'작업';
  const total=model.tasks.filter(t=>goalsVisible?(t.kind==='goal'):(t.kind!=='goal')).length;
  $('results').textContent=tasks.length+' / '+total+'개 '+kind+(state.selected&&!tasks.some(t=>t.id===state.selected)?' · 선택한 작업은 현재 보기 밖입니다.':'');
  if (graphVisible) graph(tasks,$('group').value); else if(mapVisible) renderMap(hierarchy,state.roadmap,{
    query:$('search').value,area:$('area').value,status:$('status').value,scope:$('scope').value,
    hideDone:$('hide-done').checked,hideResearch:$('hide-research').checked,
  },model.repository.split('/').at(-1),mapActions,hierarchy.nodes.get(state.roadmap.scope)??hierarchy.find(state.selected));
  else if(goalsVisible) goals(tasks); else listing(tasks);
  renderSelection();
}
function freshness(error=false) {
  const time = new Date(model?.generatedAt);
  const hasTime=typeof model?.generatedAt==='string' && Number.isFinite(+time);
  const stale=projectStatus?.status==='stale' || (hasTime&&Date.now()-Number(time)>13*3600*1000);
  const failed=error || projectStatus?.status==='error';
  const fresh=$('fresh');
  const hint=failed?'현재 조회 실패 · 이전 스냅샷 · ':stale?'갱신 지연 가능 · ':'';
  fresh.textContent=hint+'마지막 성공: '+(hasTime?new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short'}).format(time):'시각 미확인');
  fresh.title=hasTime?time.toISOString():'';
  fresh.classList.toggle('warning',failed||stale||!hasTime);
}
function fillOptions(id,placeholder,options) {
  const select=$ (id), value=select.value;
  select.replaceChildren(new Option(placeholder,''));
  for (const [k,text] of options) select.add(new Option(text,k));
  if(value && ![...select.options].some(o=>o.value===value)) select.add(new Option(value+' · 현재 없음',value));
  select.value=value;
}
function initialize(raw,cached=false,first=false) {
  model=normalize(raw);
  hierarchy=makeHierarchy(model);
  if(first && model.tasks.some(t=>t.kind==='goal')) state.view='goals';
  const title=model.repository.split('/').at(-1);
  $('heading').textContent=title+' 로드맵';
  document.title=title+' 로드맵 · RoadmapViewer';
  $('repo').href='https://github.com/'+model.repository;
  $('repo').hidden=false;
  freshness(cached);
  const work = model.tasks.filter(t=>t.kind!=='goal');
  const goalsCount = model.tasks.length-work.length;
  const counts=[['등록 작업',work.length], ...(goalsCount ? [['프로젝트 목표',goalsCount]] : []),
    ...Object.entries(statuses).map(([s,label])=>[label,work.filter(t=>t.status===s).length]),
    ['착수 가능',work.filter(t=>t.readiness==='ready').length],['조건부 착수',work.filter(t=>t.readiness==='conditional').length],
    ['선행 작업 대기',work.filter(t=>t.readiness==='blocked').length]];
  $('counts').replaceChildren();
  for (const [label,n] of counts) {const card=el('div','stat');card.append(el('b',null,String(n)),el('span',null,label));$('counts').append(card);}
  fillOptions('area','모든 영역',[...new Set(model.tasks.map(t=>t.area))].sort(collator.compare).map(area=>[area,area]));
  fillOptions('scope','모든 범위',Object.entries(scopeTypes));
  $('legend').replaceChildren(...Object.keys(statuses).map(badge));
  $('diagnostics').hidden=!model.diagnostics.length;
  $('warnings').replaceChildren(...model.diagnostics.map(issue=>el('li',null,issue)));
  if (first && selectedParam() && model.byId.has(selectedParam())) {state.selected=selectedParam();state.roadmap.scope=scopeParam();}
  if(state.selected && !model.byId.has(state.selected)) state.selected=null;
  if(hierarchy.nodes.get(state.roadmap.scope)?.id!==state.selected)state.roadmap.scope=null;
  if(!hierarchy.nodes.has(state.roadmap.focus))state.roadmap.focus=null;
  if(first&&state.selected) revealMap(hierarchy.nodes.get(state.roadmap.scope)??hierarchy.find(state.selected));
  if(first&&state.selected&&state.view==='goals')for(const a of ancestors(model,state.selected))state.expanded.add(a.id);
  catalog.hidden=false;
  render();
}
for (const n of $('modes').querySelectorAll('[data-view]')) n.addEventListener('click',()=>{state.view=n.dataset.view;render();});
$('roadmap-text').addEventListener('click',()=>{state.roadmap.text=!state.roadmap.text;render();});
for (const id of ['area','status','scope','group','hide-done','only-path','hide-research']) $(id).addEventListener('change',()=>{if(id==='group') state.hidden.clear();render();});
$('search').addEventListener('input',()=>{if(state.view==='goals'&&!state.roadmap.text&&$('search').value.trim())state.roadmap.focus=null;render();});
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
$('detail').addEventListener('keydown',event=>{
  if(event.key==='Escape'&&state.selected) {event.preventDefault();closeDetail();}
});
window.addEventListener('hashchange',()=>{
  if (!model) return;
  const id=selectedParam();
  const virtual=hierarchy.nodes.get(scopeParam());
  select(model.byId.has(id)?id:null,false,virtual?.kind==='scope'&&virtual.id===id?virtual.key:null);
});
const controls=['area','status','scope','group','search','hide-done','only-path','hide-research'];
const cacheKey = project => project ? legacyCacheKey+':'+project.id+':'+project.repository.toLowerCase() : legacyCacheKey;
const getStored = key => {try{return JSON.parse(localStorage.getItem(key));}catch{return null;}};
const setStored = (key,value) => {try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
function remember() {
  if(!activeProject||!model)return;
  savedViews.set(activeProject,{...state,roadmap:{...state.roadmap,overrides:new Map(state.roadmap.overrides)},
    mapScroll:[$('roadmap-viewport').scrollLeft,$('roadmap-viewport').scrollTop],hidden:new Set(state.hidden),expanded:new Set(state.expanded),collapsed:new Set(state.collapsed),scroll:[viewport.scrollLeft,viewport.scrollTop],
    inputs:controls.map(id=>($(id).type==='checkbox'?$(id).checked:$(id).value))});
}
function restoreView(id) {
  const saved=savedViews.get(id);
  Object.assign(state,{roadmap:newMapState(),view:initialView(),selected:null,zoom:1,hidden:new Set(),expanded:new Set(),collapsed:new Set(),width:0,height:0}, saved??{});
  for(const [i,input] of controls.entries()){
    const node=$(input), value=saved?.inputs[i];
    if(node.type==='checkbox')node.checked=value??false;
    else if(node.tagName==='SELECT') {
      const selected=value??(input==='group'?'area':'');
      if(selected && ![...node.options].some(o=>o.value===selected))node.add(new Option(selected,selected));
      node.value=selected;
    } else node.value=value??'';
  }
  return saved;
}
async function json(url,signal) {
  const response=await fetch(url,{cache:'no-cache',signal});
  if(!response.ok) throw Object.assign(new Error('HTTP '+response.status),{status:response.status});
  return response.json();
}
function projectOptions(value) {
  const node=$('project');
  const active=node===document.activeElement;
  node.replaceChildren(...[...index.items.values()].map(p=>new Option(
    (p.title??p.repository.split('/').at(-1))+(p.status==='error'?' · 수집 오류':p.status==='stale'?' · 이전 데이터':''),p.id)));
  node.value=value;
  $('project-control').hidden=index.items.size<2;
  if(active)node.focus({preventScroll:true});
}
function showUnavailable(){
  $('fresh').classList.add('warning');
  $('fresh').textContent='로드맵을 불러오지 못했습니다. 데이터 갱신 상태를 확인하거나 다시 시도해 주세요.';
  $('fresh').append(' ',button('다시 시도',()=>refresh({force:true})));
}
function refresh({force=false, switchTo}={}) {
  if(inflight && !switchTo)return inflight;
  if(!force && Date.now()-lastAttempt<minFocusGap)return Promise.resolve();
  const serial=++generation;
  if(switchTo&&controller)controller.abort();
  controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
  const current=()=>serial===generation;
  lastAttempt=Date.now();
  $('refresh').disabled=true;
  inflight=(async()=>{
    let descriptor, saved, newProject=false, indexFailed=false;
    try {
      try {const loaded=normalizeIndex(await json('./projects.json',signal));if(!current())return;index=loaded;setStored(legacyCacheKey+':index',{schemaVersion:1,defaultProject:index.defaultProject,projects:[...index.items.values()]});}
      catch(e){
        if(!current())return;
        if (e.status!==404) {
          indexFailed=true;
          if(!index){const cache=getStored(legacyCacheKey+':index');if(cache)index=normalizeIndex(cache);}
          if(!index)throw e;
        }
      }
      if(!current())return;
      if(index){
        const picked=switchTo??projectParam()??activeProject??index.defaultProject;
        const next=index.items.has(picked)?picked:index.defaultProject;
        descriptor=index.items.get(next); projectOptions(next);
        if(activeProject!==next || (model&&model.repository.toLowerCase()!==descriptor.repository.toLowerCase())){
          remember();newProject=true;activeProject=next;model=null;catalog.hidden=true;detailClear();
          saved=restoreView(next);
          const url=new URL(location.href);
          if(switchTo || projectParam())url.searchParams.set('project',next);
          if(switchTo)url.hash=saved?.selected?new URLSearchParams({task:saved.selected,...(saved.roadmap.scope?{scope:saved.roadmap.scope}:{})}).toString():'';
          history.replaceState(null,'',url);
        }
      }
      projectStatus=descriptor??null;
      if(descriptor?.snapshot===null){
        // Collector explicitly withheld this project: do not serve a browser-cached copy
        // when the configured repository may no longer be verifiably public.
        if (current()) {
          try{localStorage.removeItem(cacheKey(descriptor));}catch{}
          model=null;catalog.hidden=true;detailClear();
          $('heading').textContent=descriptor.repository.split('/').at(-1)+' 로드맵';
          $('fresh').classList.add('warning');
          $('fresh').textContent='프로젝트 스냅샷을 게시할 수 없습니다. 수집 상태와 저장소 공개 여부를 확인해 주세요.';
        }
        return;
      }
      const raw=await json(descriptor?.snapshot??'./roadmap.json',signal);
      if(!current())return;
      if(descriptor&&raw.repository?.toLowerCase()!==descriptor.repository.toLowerCase())throw new Error('프로젝트가 일치하지 않습니다.');
      const first=!model;
      if(first || raw.generatedAt!==model.generatedAt) {
        initialize(raw,indexFailed,first&&!saved);
        if(saved) {viewport.scrollLeft=saved.scroll[0];viewport.scrollTop=saved.scroll[1];$('roadmap-viewport').scrollTo(...saved.mapScroll);}
      } else freshness(indexFailed);
      setStored(cacheKey(descriptor),raw);
    } catch {
      if(!current())return;
      if(model && !newProject) {freshness(true);return;}
      const raw=getStored(cacheKey(descriptor));
      try {
        if(!raw || (descriptor&&raw.repository?.toLowerCase()!==descriptor.repository.toLowerCase()))throw new Error('no cache');
        initialize(raw,true,!saved);
        if(saved) {viewport.scrollLeft=saved.scroll[0];viewport.scrollTop=saved.scroll[1];$('roadmap-viewport').scrollTo(...saved.mapScroll);}
      } catch {showUnavailable();}
    } finally {
      if(current()){inflight=null;$('refresh').disabled=false;}
    }
  })();
  return inflight;
}
function detailClear(){
  $('detail').replaceChildren();$('counts').replaceChildren();
  $('heading').textContent='프로젝트 로드맵';
  $('repo').hidden=true;
  $('fresh').title='';
}
$('refresh').addEventListener('click',()=>refresh({force:true}));
$('project').addEventListener('change',()=>refresh({force:true,switchTo:$('project').value}));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
window.addEventListener('focus',()=>{if(!document.hidden)refresh();});
setInterval(()=>{if(!document.hidden)refresh();},period);
await refresh({force:true});
