import {achievements, statuses, scopeTypes, strings} from './model.mjs';

import {contextSections} from './goal-context.mjs';

const collator = new Intl.Collator(['ko', 'en'], {numeric:true});
const compare = (a,b) => collator.compare(a.id,b.id);
export const levels = ['최상위 목적','주요 목표','모든 하위 목표','세부 연구·요구','개별 작업'];
export const newMapState = () => ({level:1, overrides:new Map(), focus:null, scope:null, text:false, zoom:1});
const key = (...parts) => JSON.stringify(parts);

/** A display-only hierarchy. Only the canonical parent draws an edge; related goals
 * remain cross-links in the detail pane and dependencies stay in the separate DAG. */
export function makeHierarchy(model) {
  const nodes = new Map();
  const root = {key:'project',kind:'project',children:[],depth:0};
  nodes.set(root.key,root);
  for (const record of model.tasks) {
    const kind = record.kind === 'goal' ? 'goal' : 'work';
    const status = kind === 'goal' ? record.achievement?.state ?? 'needs_verification' : record.status;
    const node = {key:key(kind,record.id),kind,id:record.id,record,title:record.title,
      type:record.scopeType,status,children:[]};
    nodes.set(node.key,node);
    const counts = new Map();
    for (const item of (kind==='goal' ? record.scopeItems : [])) {
      const base=key(item.type,item.title), occurrence=(counts.get(base)??0)+1;
      counts.set(base,occurrence);
      const scope={key:key('scope',record.id,item.type,item.title,occurrence),kind:'scope',id:record.id,
        record,title:item.title,type:item.type,status:Object.hasOwn(achievements,item.state)?item.state:'needs_verification',
        item,parent:node,children:[]};
      node.children.push(scope);
      nodes.set(scope.key,scope);
    }
  }
  const rank = {goal:0,scope:1,work:2};
  const records=[...model.tasks].sort(compare);
  for(const record of records) {
    const node=nodes.get(key(record.kind==='goal'?'goal':'work',record.id));
    const rawParent=model.byId.get(record.parent);
    let parent=rawParent && nodes.get(key(rawParent.kind==='goal'?'goal':'work',rawParent.id));
    if (node.kind==='goal' && parent?.kind==='work') parent=null;
    // Break malformed containment cycles without losing the nodes.
    const seen=new Set([node]);
    for(let p=parent;p;p=p.parent) {
      if(seen.has(p)){parent=null;break;}
      seen.add(p);
    }
    node.parent=parent??root;
    node.parent.children.push(node);
  }
  const pending=[root];
  for(let i=0;i<pending.length;i++) {
    const p=pending[i];
    p.children.sort((a,b)=>rank[a.kind]-rank[b.kind] || (a.kind==='scope'?0:compare(a,b)));
    for(const child of p.children){child.depth=p.depth+1;pending.push(child);}
  }
  return {root,nodes,find:id=>nodes.get(key('goal',id))??nodes.get(key('work',id))};
}

export function trail(node) {
  const route=[];
  for(let p=node;p;p=p.parent)route.push(p);
  return route.reverse();
}

export function projection(hierarchy, state, {query='',area='',status='',scope='',hideDone=false,hideResearch=false}={}) {
  const {root,nodes}=hierarchy;
  const words=query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  const filtering=!!(words.length||area||status||scope||hideDone||hideResearch);
  const discover=!!(words.length||area||status||scope);
  const catalog=new Map(), matching=new Set(), matchedPaths=new Set();
  for(const n of nodes.values()) {
    if(n===root)continue;
    const r=n.record;
    const excluded=(hideDone&&n.kind==='work'&&n.status==='done') ||
      (hideResearch&&['research','conditional','deferred','superseded'].includes(n.type));
    const label=n.kind==='work'?statuses[n.status]:achievements[n.status];
    const context=contextSections(n.kind==='scope'?n.item.context:r.context).flatMap(({lines})=>lines);
    const hay=[...context,n.title,n.id,'#'+r.issue,label,n.type,scopeTypes[n.type],...(n.kind==='scope'?strings(n.item.note):
      [...strings(r.purpose), ...strings(r.achievement?.evidence), ...r.externalConditions.map(c=>c.description)])].join(' ').toLowerCase();
    if(!excluded && (!area || r.area===area) && (!status || n.status===status) &&
      (!scope||n.type===scope) && words.every(s=>hay.includes(s))) {
      matching.add(n);
      for(const ancestor of trail(n).slice(0,-1)) matchedPaths.add(ancestor);
    }
  }
  const context=n=>n.kind==='goal'&&n.parent===root;
  const eligible=n=>!filtering||matching.has(n)||matchedPaths.has(n)||context(n);
  const focus=nodes.get(state.focus);
  const focusPath=new Set(focus?.kind==='goal'?trail(focus):[]);
  function atLevel(n) {
    if(n.kind==='scope')return state.level>=3;
    if(n.kind==='work')return state.level>=4;
    return state.level>=2 || n.depth<=state.level+1;
  }
  const forceReveal=n=>discover&&(matching.has(n)||matchedPaths.has(n));
  function visit(n, parentOverride=false) {
    const availability=n.children.filter(eligible);
    const next=availability.filter(child=>{
      if(focusPath.size && root!==n && focus!==n && focusPath.has(n)) return focusPath.has(child) || child.kind==='goal';
      if(focusPath.size && n===root && child.kind!=='goal')return false;
      return n===root&&context(child) || (focusPath.has(child)) ||
        (state.overrides.get(n.key)!==false && (parentOverride || atLevel(child) || forceReveal(child)));
    });
    const shown=focusPath.size && !focusPath.has(n) && !trail(n).includes(focus) ? [] : next;
    const branch={node:n,availability:availability.length,context:filtering&&!matching.has(n),children:[]};
    catalog.set(n.key,branch);
    branch.children=shown.map(c=>visit(c,state.overrides.get(c.key)===true));
    return branch;
  }
  const tree=visit(root,state.overrides.get(root.key)===true);
  return {tree,catalog,matching,discover,focus};
}
