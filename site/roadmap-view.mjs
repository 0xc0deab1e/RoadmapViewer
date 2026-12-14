import {achievements, statuses, scopeTypes, strings} from './model.mjs';
import {levels, projection, trail} from './roadmap.mjs';

function el(tag,cls,text) {
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!==undefined)n.textContent=text;
  return n;
}
function btn(text,action,cls,label) {
  const n=el('button',cls,text);
  n.type='button';n.onclick=action;
  if(label)n.setAttribute('aria-label',label);
  return n;
}
const container=document.getElementById('roadmap-map');
const chart=document.getElementById('roadmap-chart');
const viewport=document.getElementById('roadmap-viewport');
const breadcrumbs=document.getElementById('roadmap-trail');
const tools=document.getElementById('roadmap-tools');

export function highlightMap(node,project,{focus,overview,choose},hierarchy) {
  const route=new Set(trail(node));
  for(const card of chart.querySelectorAll('.rm-card')) {
    const value=hierarchy.nodes.get(card.dataset.key);
    card.classList.toggle('rm-on-path',Boolean(value&&route.has(value)));
    card.firstElementChild.setAttribute('aria-pressed',String(value===node));
  }
  breadcrumbs.replaceChildren(el('span','rm-trail-label','현재 위치'),btn(project,overview,'rm-crumb'));
  for(const part of trail(node).slice(1)){
    breadcrumbs.append(el('span','rm-trail-separator','›'),part.kind==='goal'
      ?btn(part.title,()=>focus(part),'rm-crumb')
      :btn(part.title,()=>choose(part),'rm-crumb'));
  }
}

export function renderMap(hierarchy,state,filters,project,actions,selected) {
  const active=container.contains(document.activeElement)?document.activeElement.dataset.control:null;
  const left=viewport.scrollLeft, top=viewport.scrollTop;
  const data=projection(hierarchy,state,filters);
  const legend=document.getElementById('roadmap-legend');
  const caption=document.getElementById('map-caption');
  const shown={goal:0,scope:0,work:0};
  function transition(callback, operation='keep') {
    const old=[viewport.scrollLeft,viewport.scrollTop];
    callback();
    if(operation==='top')viewport.scrollTo(0,0);
    else viewport.scrollTo(...old);
  }
  function branch({node:n,availability,context,children}) {
    const wrap=el('li',`rm-branch rm-${n.kind}-branch`);
    const card=el('div',`rm-card rm-${n.kind} rm-state-${n.status}`);
    card.dataset.key=n.key;
    if(context&&n.depth>1)card.classList.add('rm-context');
    if(n.record.readiness==='conditional'&&n.kind==='work')card.classList.add('rm-conditional');
    ++shown[n.kind];
    const choose=btn(undefined,()=>actions.choose(n),'rm-node');
    choose.dataset.control=n.key+':select';
    choose.title=n.title;
    const title=el('strong','rm-name',n.title);
    const stateLabel=n.kind==='work'?statuses[n.status]:achievements[n.status];
    const meta=el('span','rm-meta');
    meta.append(el('span','rm-status',stateLabel));
    if(n.kind==='scope'||n.kind==='goal'&&n.type!=='committed')meta.append(el('span','rm-type',scopeTypes[n.type]));
    if(n.kind==='work') {
      if(n.record.readiness==='conditional')meta.append(el('span','rm-type','조건부 착수'));
      if(n.record.readiness==='blocked')meta.append(el('span','rm-type','선행 작업 대기'));
      if(n.record.readiness==='ready')meta.append(el('span','rm-type','착수 가능'));
    }
    choose.append(title,meta);
    if(n.kind==='goal' && n.depth===1) {
      const unmet=strings(n.record.achievement?.unmet)[0] || strings(n.record.purpose)[0];
      if(unmet)choose.append(el('span','rm-next',unmet));
    }
    card.append(choose);
    if(n.kind!=='scope' && (availability || n.kind==='goal')) {
      const rail=el('div','rm-card-tools');
      if(availability) {
        const expanded=children.length>0;
        const show=state.overrides.get(n.key)!==false && expanded;
        const expand=btn(show?'접기':`하위 ${availability}개`,()=>{
          if(data.focus && !trail(n).includes(data.focus) && !trail(data.focus).includes(n)) {
            actions.focus(n);
          } else if(data.focus && n!==data.focus && trail(data.focus).includes(n)) {
            actions.focus(n);
          } else {
            state.overrides.set(n.key,!show);
            transition(actions.render);
          }
        },'rm-branch-toggle',n.title+(show?' 하위 접기':' 하위 펼치기'));
        expand.dataset.control=n.key+':expand';
        expand.setAttribute('aria-expanded',String(expanded));
        rail.append(expand);
        if(n===data.focus && children.length<availability && state.overrides.get(n.key)===true) {
          rail.append(el('span','rm-branch-count',`${children.length} / ${availability}`));
        }
      }
      if(n.kind==='goal' && availability && state.focus!==n.key) {
        const focus=btn('분기 보기',()=>actions.focus(n),'rm-focus',n.title+' 분기 보기');
        focus.dataset.control=n.key+':focus';
        rail.append(focus);
      }
      if(rail.childElementCount)card.append(rail);
    }
    wrap.append(card);
    if(children.length) {
      const list=el('ul','rm-children');
      for(const child of children)list.append(branch(child));
      wrap.append(list);
    }
    return wrap;
  }
  const header=el('div','rm-project');
  header.append(el('span','rm-project-kicker','PROJECT'),el('strong',null,project),el('span',null,'목표의 포함 관계'));
  const roots=el('ul','rm-roots');
  if(data.focus && data.tree.children.length>1){
    roots.classList.add('rm-focused');
    const purpose=trail(data.focus)[1];
    roots.style.setProperty('--focus-columns',data.tree.children.map(x=>x.node===purpose?'2fr':'1fr').join(' '));
  }
  for(const b of data.tree.children)roots.append(branch(b));
  if(roots.childElementCount===1)roots.classList.add('rm-single');
  chart.replaceChildren(header,roots);
  chart.style.setProperty('--root-count',Math.max(1,roots.childElementCount));
  chart.style.zoom=String(state.zoom);
  caption.textContent=(data.focus?'분기 · '+data.focus.title+'  |  ':'')+
    `목표 ${shown.goal} · 세부 범위 ${shown.scope} · 작업 ${shown.work}`+
    (data.discover?`  |  필터 일치 ${data.matching.size}개`:'');
  const scales=el('div','rm-levels');
  scales.setAttribute('aria-label','로드맵 상세 수준');
  levels.forEach((label,i)=>{
    const item=btn(label,()=>{
      state.level=i;state.overrides.clear();transition(actions.render);
    },'rm-scale');
    item.setAttribute('aria-pressed',String(i===state.level));item.dataset.control='level:'+i;
    scales.append(item);
  });
  const fit=el('div','rm-fit');
  const fitButton=btn(data.focus?'분기 맞춤':'전체 맞춤',()=>{
    state.zoom=1;actions.render();
    const width=viewport.clientWidth, height=viewport.clientHeight;
    const ratio=Math.min(1,width/chart.scrollWidth,height/chart.scrollHeight);
    if(ratio>0&&ratio<1){state.zoom=Math.max(.45,Math.floor(ratio*100)/100);actions.render();}
    viewport.scrollTo(0,0);
    viewport.focus({preventScroll:true});
  },'rm-action');
  fitButton.dataset.control='fit';
  fitButton.title='현재 표시 범위를 화면에 맞춥니다. 읽을 수 있는 최소 축척 아래에서는 스크롤합니다.';
  const zoom=btn('−',()=>{state.zoom=Math.max(.45,Math.round((state.zoom-.1)*100)/100);transition(actions.render);},'rm-action','지도 축소');
  zoom.dataset.control='out';
  const more=btn('+',()=>{state.zoom=Math.min(1.55,Math.round((state.zoom+.1)*100)/100);transition(actions.render);},'rm-action','지도 확대');
  more.dataset.control='in';
  zoom.disabled=state.zoom<=.45;more.disabled=state.zoom>=1.55;
  fit.append(fitButton,zoom,el('output',null,Math.round(state.zoom*100)+'%'),more);
  const reset=btn('전체 보기',actions.overview,'rm-action');
  reset.dataset.control='reset';
  tools.replaceChildren(scales,fit,reset);
  legend.replaceChildren(...[
    ['achieved','달성 / 완료'],['partial','부분 달성 / 진행 중'],['needs_verification','검증 필요 / 검수 중'],
    ['unmet','미달성 / 미착수'],['on_hold','보류'],['canceled','취소'],['unknown','미확인'],
  ].map(([s,label])=>el('span',`rm-key rm-state-${s}`,label)));
  highlightMap(selected??data.focus,project,actions,hierarchy);
  viewport.scrollTo(left,top);
  if(active)[...container.querySelectorAll('[data-control]')].find(x=>x.dataset.control===active)?.focus({preventScroll:true});
}
