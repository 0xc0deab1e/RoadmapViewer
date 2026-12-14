import {achievements, scopeTypes, strings} from './model.mjs';

export const contextFields = Object.freeze({
  uses:'활용 · 가능해지는 일', foundation:'현재 기반', limits:'현재 한계',
  questions:'탐구 질문', approaches:'비교할 접근법', tradeoffs:'판단 기준 · 제약',
});

export function contextSections(context) {
  return Object.entries(contextFields).flatMap(([key,label])=>{
    const lines=strings(context?.[key]);
    return lines.length?[{label,lines}]:[];
  });
}

function safeUrl(value) {
  try {
    const u=new URL(value);
    return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;
  } catch {return null;}
}

export function formatGoalContext({repository, path, record, scope, related=[], children=[], work=[], pageUrl}) {
  const state=scope?.state ?? record.achievement?.state;
  const heading=scope?.title ?? record.title;
  const out=[`# ${heading}`, '',
    `- 프로젝트: ${repository}`, `- 목표 ID: ${record.id}`,
    `- 목표 경로: ${[...path.map(x=>x.title),...(scope?[scope.title]:[])].join(' → ')}`,
    `- 범위: ${scopeTypes[scope?.type ?? record.scopeType] ?? scopeTypes.committed}`,
    `- 달성 상태: ${achievements[state] ?? achievements.needs_verification}`];
  // Strip irrelevant search parameters: just the project and stable selection identify the view.
  const page=safeUrl(pageUrl); if(page)out.push(`- 로드맵: ${page}`);
  const issue=safeUrl(record.url); if(issue)out.push(`- ${scope?'상위 목표 ':''}Issue: ${issue}`);
  function section(label,values) {
    const lines=strings(values);
    if(lines.length)out.push('',`## ${label}`,...lines.map(s=>'- '+s.replaceAll('\n','\n  ')));
  }
  if(scope)section('세부 범위 · 근거',[scope.note]);
  section(scope?'상위 목표의 목적':'목적',record.purpose);
  for(const {label,lines} of contextSections(scope?scope.context:record.context))section(label,lines);
  section(scope?'상위 목표의 달성 조건':'달성 조건',record.acceptance ?? record.acceptanceCriteria);
  section(scope?'상위 목표의 검증 근거':'검증 근거',record.achievement?.evidence);
  section(scope?'상위 목표의 미충족 조건':'미충족 조건',record.achievement?.unmet);
  section('불확실성',record.uncertainty);
  const reference=x=>`${x.id} · ${x.title}${safeUrl(x.url)?' — '+safeUrl(x.url):''}`;
  if(!scope) {
    section('하위 목표',children.map(reference));
    section('세부 탐구 범위',(record.scopeItems??[]).map(x=>
      `${x.title} · ${scopeTypes[x.type] ?? scopeTypes.committed} · ${achievements[x.state] ?? achievements.needs_verification}`));
  }
  section('관련 목표',related.map(reference));
  section('연결된 작업 (선행 작업과 구분)',work.map(x=>`${x.id} · ${x.title}${safeUrl(x.url)?' — '+safeUrl(x.url):''}`));
  section('연결 작업의 명시적 선행 관계',work.filter(x=>x.dependsOn?.length).map(x=>`${x.id} ← ${x.dependsOn.join(', ')}`));
  section('연결 작업의 외부 착수 조건',work.flatMap(x=>(x.externalWaiting??[]).map(c=>`${x.id} · ${c.description}`)));
  const links=[...(record.links??[]),...work.flatMap(x=>x.links??[])];
  const seen=new Set();
  section('관련 문서 · PR',links.flatMap(({label,url})=>{
    const href=safeUrl(url);
    if(!href||seen.has(href))return [];
    seen.add(href); return [`${label}: ${href}`];
  }));
  return out.join('\n')+'\n';
}
