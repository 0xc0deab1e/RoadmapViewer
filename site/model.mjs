export const statuses = Object.freeze({
  planned: '미착수', in_progress: '진행 중', in_review: '검수 중',
  done: '완료', on_hold: '보류', canceled: '취소', unknown: '미확인',
});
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
      dependsOn: [...new Set(strings(raw.dependsOn))] };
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
    t.waitingFor = t.dependsOn.filter(dep => byId.get(dep)?.status !== 'done');
    t.readiness = t.kind === 'goal' || t.status !== 'planned' ? 'n_a'
      : (t.waitingFor.length || unresolved.has(t.id) || t.readiness === 'blocked') ? 'blocked' : 'ready';
    t.links = list(t.links).filter(x => x && typeof x.label === 'string' && typeof x.url === 'string');
  }
  return { ...snapshot, tasks, byId, next, depth, unresolved, diagnostics: [...new Set(diagnostics)] };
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
export function selectTasks(model, { query = '', area = '', status = '', hideDone = false, view = 'graph' } = {}) {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return model.tasks.filter(t => {
    if (area && t.area !== area || status && t.status !== status || hideDone && t.status === 'done') return false;
    if ((view === 'ready' || view === 'blocked') && t.readiness !== view) return false;
    const search = [t.id, t.title, t.area, '#' + t.issue, ...strings(t.purpose)].join(' ').toLowerCase();
    return terms.every(q => search.includes(q));
  });
}
