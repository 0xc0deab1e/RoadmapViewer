import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize} from '../site/model.mjs';
import {makeHierarchy, newMapState, projection, trail} from '../site/roadmap.mjs';

const goal=(id,parent,extra={})=>({id,title:id,parent,kind:'goal',status:'done',achievement:{state:'partial'},...extra});
const work=(id,parent,extra={})=>({id,title:id,parent,status:'done',...extra});
const sample=[
  goal('A',null),goal('B',null),goal('A1','A'),goal('A2','A1'),goal('A3','A2',{
    scopeItems:[{title:'Fusion',type:'research',state:'partial'},{title:'Fusion',type:'research',state:'achieved'}]}),
  work('W','A3',{relatedGoals:['B'],dependsOn:['X']}),work('X','B',{status:'planned',
    externalConditions:[{description:'실게임 증거',state:'unknown'}]}),
];
const make=(tasks=sample)=>makeHierarchy(normalize({schemaVersion:1,repository:'foo/bar',tasks}));
const view=(h,state,filters)=>[...projection(h,state,filters).catalog.values()].map(x=>x.node);
const ids=nodes=>nodes.map(n=>n.id).filter(Boolean);

test('Overview only shows two layers of goals; finer levels reveal research and then work',()=>{
  const h=make(), s=newMapState();
  assert.deepEqual(ids(view(h,s)),['A','A1','B']);
  s.level=2; assert.deepEqual(ids(view(h,s)),['A','A1','A2','A3','B']);
  s.level=3; const scopes=view(h,s).filter(x=>x.kind==='scope');
  assert.equal(scopes.length,2); assert.notEqual(scopes[0].key,scopes[1].key);
  assert.equal(view(h,s).some(x=>x.kind==='work'),false);
  assert.deepEqual(trail(scopes[0]).map(x=>x.id).filter(Boolean),['A','A1','A2','A3','A3']);
  s.level=4; assert.deepEqual(view(h,s).filter(x=>x.kind==='work').map(x=>x.id),['W','X']);
});

test('Work keeps its canonical parent, dependencies and external conditions do not create map edges',()=>{
  const h=make(), w=h.find('W'), x=h.find('X');
  assert.equal(w.parent.id,'A3'); assert.equal(w.record.dependsOn[0],'X');
  assert.equal(h.find('B').children.some(n=>n.id==='W'),false);
  assert.equal(x.children.length,0); assert.equal(x.record.readiness,'conditional');
});

test('Searching a scope exposes its path even at the coarsest scale and keeps other root context',()=>{
  const h=make(),s=newMapState();s.level=0;
  const map=projection(h,s,{query:'Fusion'});
  assert.equal(map.matching.size,2);
  assert.deepEqual(ids([...map.catalog.values()].map(x=>x.node)),['A','A1','A2','A3','A3','A3','B']);
  assert.equal(map.catalog.get(h.find('B').key).context,true);
});

test('Focus keeps the paths and other purposes; hidden completed work does not recompute goal states',()=>{
  const h=make(), s=newMapState();s.focus=h.find('A2').key;s.level=4;
  const focused=view(h,s,{hideDone:true,hideResearch:true});
  assert.deepEqual(ids(focused),['A','A1','A2','A3','B']);
  assert.equal(h.find('A3').status,'partial');
  assert.deepEqual(ids(view(h,s,{hideDone:true})).filter(id=>id==='W'),[]);
});

test('Hierarchy cycles stay navigable and malformed item states are not treated as achieved',()=>{
  const h=make([goal('A','B'),goal('B','A',{scopeItems:[{title:'odd',state:'__proto__'}]}),work('C','C')]);
  const s=newMapState();s.level=4;
  assert.equal(view(h,s).length,h.nodes.size);
  assert.equal(view(h,s).find(x=>x.kind==='scope').status,'needs_verification');
});

test('focus retains sibling goal cards without unfolding their unrelated descendants',()=>{
  const h=make([...sample,goal('ALT','A1'),goal('DEEP','ALT')]), s=newMapState();
  s.focus=h.find('A2').key;s.level=4;
  const result=ids(view(h,s));
  assert.ok(result.includes('ALT'));
  assert.ok(!result.includes('DEEP'));
});

test('research can be found by a question as well as a title',()=>{
  const h=make([goal('A',null,{scopeItems:[{title:'Policy',type:'research',state:'unmet',context:{
    questions:['어떤 방식이 반례를 더 빠르게 찾는가?']}}]})]);
  const map=projection(h,newMapState(),{query:'반례 빠르게'});
  assert.deepEqual([...map.matching].map(n=>n.title),['Policy']);
});
