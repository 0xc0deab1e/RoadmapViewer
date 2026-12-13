export const scopeTypes = Object.freeze({committed:'확정 범위',research:'기술·연구 후보',conditional:'조건부 도입',deferred:'유보·미결정',superseded:'대체·폐기'});
const scopeOf = value => Object.hasOwn(scopeTypes,value) ? value : 'committed';
export const statuses = Object.freeze({
  planned: '미착수', in_progress: '진행 중', in_review: '검수 중',
  done: '완료', on_hold: '보류', canceled: '취소', unknown: '미확인',
});
export const achievements = Object.freeze({unmet:'미달성', partial:'부분 달성', achieved:'달성', needs_verification:'검증 필요'});
export const conditionStates = Object.freeze({met:'충족', unmet:'미충족', unknown:'미확인'});
export const conditionKinds = Object.freeze({user_input:'사용자 입력', requirements:'요구 명세', observation:'실게임 관측', external_data:'외부 자료', other:'기타 조건'});
const list = value => Array.isArray(value) ? value : [];
export const strings = value => (Array.isArray(value) ? value : typeof value === 'string' ? [value] : [])
  .filter(x => typeof x === 'string' && x.trim()).map(x => x.trim());
export function normalize(snapshot) {
  if (snapshot?.schemaVersion !== 1 || !Array.isArray(snapshot.tasks) ||
      typeof snapshot.repository !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(snapshot.repository)) {
    throw new Error('지원하지 않는 로드맵 스냅샷입니다.');
  }
  const diagnostics = strings(snapshot.diagnostics);
  const tasks = [];
  const byId = new Map();
  for (const raw of snapshot.tasks) {
    if (typeof raw?.id !== 'string' || !raw.id.trim() || typeof raw.title !== 'string' || !raw.title.trim()) {
      diagnostics.push('필수 ID 또는 제목이 없는 작업 행은 표시하지 않습니다.');
      continue;
    }
    if (byId.has(raw.id)) {
      diagnostics.push('중복 작업 ' + raw.id + '은 첫 행만 표시합니다.');
      continue;
    }
    const t = {...raw, status: Object.hasOwn(statuses, raw.status) ? raw.status : 'unknown',
      area: typeof raw.area === 'string' && raw.area.trim() ? raw.area : '미분류',
      parent: typeof raw.parent === 'string' && raw.parent.trim() ? raw.parent : null,
      dependsOn: [...new Set(strings(raw.dependsOn))],
      relatedGoals: [...new Set(strings(raw.relatedGoals))],
      achievement: raw.achievement && Object.hasOwn(achievements, raw.achievement.state) ? raw.achievement : null,
      externalConditions: list(raw.externalConditions).filter(x => x && typeof x.description === 'string')
        .map(x => ({...x, state:Object.hasOwn(conditionStates,x.state) ? x.state : 'unknown'}))
    };
    tasks.push(t);
    byId.set(t.id, t);
  }
  const next = new Map(tasks.map(t => [t.id, []]));
  const incoming = new Map(tasks.map(t => [t.id, 0]));
  for (const t of tasks) {
    if (t.parent && !byId.has(t.parent)) diagnostics.push(t.id + ': 상위 목표를 찾을 수 없습니다 (' + t.parent + ').');
    for (const dep of t.dependsOn) {
      if (!next.has(dep)) diagnostics.push(t.id + ': 선행 작업을 찾을 수 없습니다 (' + dep + ').');
      else { next.get(dep).push(t); incoming.set(t.id, incoming.get(t.id) + 1); }
    }
  }
  const depth = new Map(tasks.map(t => [t.id, 0]));
  const queue = tasks.filter(t => incoming.get(t.id) === 0);
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    for (const child of next.get(current.id)) {
      depth.set(child.id, Math.max(depth.get(child.id), depth.get(current.id) + 1));
      incoming.set(child.id, incoming.get(child.id) - 1);
      if (incoming.get(child.id) === 0) queue.push(child);
    }
  }
  const unresolved = new Set(tasks.filter(t => incoming.get(t.id) > 0).map(t => t.id));
  if (unresolved.size) {
    diagnostics.push('순환 참조 또는 그 영향으로 정렬할 수 없는 작업 ' + unresolved.size + '건입니다. 관련 선행선은 그리지 않습니다.');
    const last = tasks.reduce((d, t) => unresolved.has(t.id) ? d : Math.max(d, depth.get(t.id)), 0) + 1;
    for (const id of unresolved) depth.set(id, last);
  }
  for (const t of tasks) {
    // Readiness is separate from workflow state. Missing and cyclic prerequisites fail closed.
    t.waitingFor = [...new Set([...strings(t.blockingPrerequisites),
      ...t.dependsOn.filter(dep => byId.get(dep)?.status !== 'done' || byId.get(dep)?.kind === 'goal')])];
    t.externalWaiting = t.externalConditions.filter(x => x.state !== 'met');
    t.readiness = t.kind === 'goal' || t.status !== 'planned' ? 'n_a'
      : (t.waitingFor.length || unresolved.has(t.id) || t.readiness === 'blocked') ? 'blocked' : t.externalWaiting.length || t.readiness === 'conditional' ? 'conditional' : 'ready';
    t.links = list(t.links).filter(x => x && typeof x.label === 'string' && typeof x.url === 'string');
  }
  const children=new Map(), contributions=new Map();
  function add(index,key,task) {
    if (!key) return;
    if (!index.has(key)) index.set(key,[]);
    index.get(key).push(task);
  }
  for (const t of tasks) {
    t.scopeType=scopeOf(t.scopeType);
    t.scopeItems=list(t.scopeItems).filter(x=>typeof x?.title==='string'&&x.title.trim())
      .map(x=>({...x,type:scopeOf(x.type)}));
    add(children,t.parent,t);
    if(t.kind!=='goal')for(const goal of t.relatedGoals)add(contributions,goal,t);
  }
  return { ...snapshot, tasks, byId, next, depth, unresolved, children, contributions,
    diagnostics: [...new Set(diagnostics)] };
}
export function groupOf(task, model, mode) {
  if (mode === 'none') return '전체 작업';
  if (mode === 'parent') {
    if (!task.parent) return '상위 목표 미지정';
    const parent = model.byId.get(task.parent);
    return parent ? parent.id + ' · ' + parent.title : task.parent + ' · 미확인';
  }
  if (mode === 'series') return task.id.match(/^[A-Za-z]+(?=\d)/)?.[0].toUpperCase() ?? '계열 미지정';
  return task.area;
}
export function selectTasks(model, { query = '', area = '', status = '', hideDone = false, scope = '', view = 'graph' } = {}) {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return model.tasks.filter(t => {
    if (view === 'goals' ? t.kind !== 'goal' : t.kind === 'goal') return false;
    if (area && t.area !== area || status && t.status !== status || hideDone && t.status === 'done') return false;
    if (scope && t.scopeType !== scope && !(view==='goals' && t.scopeItems.some(x=>x.type===scope))) return false;
    if ((view === 'ready' || view === 'blocked' || view === 'conditional') && t.readiness !== view) return false;
    const search = [t.id, t.title, t.area, '#' + t.issue, ...strings(t.purpose), ...t.externalConditions.map(c=>c.description), ...strings(t.achievement?.evidence), ...t.scopeItems.flatMap(x=>[x.title,...strings(x.note)])].join(' ').toLowerCase();
    return terms.every(q => search.includes(q));
  });
}

// A Pages index can only point to its own generated subpaths, never to an external site.
export function normalizeIndex(raw) {
  if (raw?.schemaVersion !== 1 || !Array.isArray(raw.projects)) throw new Error('잘못된 프로젝트 목록');
  const items = new Map();
  for (const p of raw.projects) {
    if (typeof p?.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(p.id)
        || typeof p.repository !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(p.repository) || items.has(p.id)) {
      throw new Error('잘못된 프로젝트 정보');
    }
    const snapshot = './data/' + p.id + '.json';
    if (p.snapshot != null && ![snapshot,snapshot.slice(2)].includes(p.snapshot)) throw new Error('지원하지 않는 스냅샷 경로');
    items.set(p.id,{...p,snapshot: p.snapshot === null || p.status==='error' ? null : snapshot});
  }
  if (!items.has(raw.defaultProject)) throw new Error('기본 프로젝트가 없습니다.');
  return {items, defaultProject:raw.defaultProject};
}

// Containment and cross-goal contribution are not prerequisites. Traversal is bounded by
// the snapshot's IDs, even when an old or malformed snapshot contains a hierarchy cycle.
export function goalWork(model,id,deep=false) {
  const result=new Map(), visited=new Set(), stack=[id];
  while(stack.length) {
    const parent=stack.pop();
    if(visited.has(parent))continue;
    visited.add(parent);
    for(const item of model.contributions.get(parent)??[])result.set(item.id,item);
    for(const child of model.children.get(parent)??[]) {
      if(child.kind!=='goal')result.set(child.id,child);
      if(deep)stack.push(child.id);
    }
  }
  return [...result.values()];
}
export function ancestors(model,id) {
  const result=[], seen=new Set([id]);
  for(let t=model.byId.get(id);t?.parent&&!seen.has(t.parent);t=model.byId.get(t.parent)) {
    seen.add(t.parent);
    const parent=model.byId.get(t.parent);
    if(parent)result.push(parent);
  }
  return result;
}
