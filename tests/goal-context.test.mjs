import assert from 'node:assert/strict';
import test from 'node:test';
import {validateRecord} from '../scripts/model.mjs';
import {formatGoalContext, contextSections} from '../site/goal-context.mjs';

const base={id:'SEARCH',title:'탐색 정책 비교',kind:'goal',status:'planned',area:'Tech',dependsOn:[],
  purpose:'성공률과 평가 예산 비교',acceptance:['동일 예산에서 비교'],links:[{label:'명세',url:'https://example.org/spec'}],
  achievement:{state:'partial',evidence:'Seed와 Exact 검증',unmet:['전투 분기 비용 비교']}};
const topic={title:'표본 감소',type:'research',state:'needs_verification',note:'후보 범위',
  context:{questions:['편향 없이 예산을 줄일 수 있는가?'],privateNote:'do not publish'}};

test('additive v1 goal and scope context whitelists only supported nonempty lists',()=>{
  const goal=validateRecord({...base,context:{uses:['반례 검토'],unknown:'private'},scopeItems:[topic]});
  assert.deepEqual(goal.context,{uses:['반례 검토']});
  assert.deepEqual(goal.scopeItems[0].context,{questions:topic.context.questions});
  assert.equal(validateRecord(base).context,undefined);
  assert.throws(()=>validateRecord({...base,context:{uses:'not a list'}}),/invalid goal context/);
  assert.throws(()=>validateRecord({...base,scopeItems:[{...topic,context:{questions:[null]}}]}),/invalid goal context/);
  assert.throws(()=>validateRecord({...base,kind:'task',context:{uses:['a']}}),/context belongs to goals/);
  assert.deepEqual(contextSections(undefined),[]);
});

test('scope context preserves independent state, distinguishing evidence, connections and prerequisites',()=>{
  const markdown=formatGoalContext({repository:'example/project',record:{...base,url:'https://example.org/42'},
    scope:topic,path:[{title:'기술 탐구'},base],
    related:[{id:'OPT',title:'편성 최적화'}],
    work:[{id:'R7',title:'회귀 실험',dependsOn:['R3'],externalWaiting:[{description:'실제 관측 기록'}],
      links:[...base.links,{label:'일부러 제외',url:'javascript:throw(1)'}]}]});
  for(const expected of ['# 표본 감소','목표 ID: SEARCH','기술 탐구 → 탐색 정책 비교 → 표본 감소','검증 필요',
    '편향 없이 예산','상위 목표의 검증 근거','Seed와 Exact 검증','OPT · 편성 최적화','R7 ← R3','실제 관측 기록']) {
    assert.ok(markdown.includes(expected),expected);
  }
  assert.equal(markdown.match(/https:\/\/example.org\/spec/g)?.length,1);
  assert.doesNotMatch(markdown,/javascript:|privateNote|달성 상태: 부분 달성/);
});

test('goal context surfaces immediate goals and research scopes without flattening the whole hierarchy',()=>{
  const markdown=formatGoalContext({repository:'example/project',record:{...base,scopeItems:[topic]},
    path:[base],children:[{id:'CODE',title:'평가 함수 후보 비교'}]});
  assert.match(markdown,/## 하위 목표\n- CODE · 평가 함수 후보 비교/);
  assert.match(markdown,/## 세부 탐구 범위\n- 표본 감소 · 기술·연구 후보 · 검증 필요/);
});
