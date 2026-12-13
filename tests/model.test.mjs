import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize,groupOf,selectTasks} from '../site/model.mjs';
const row = (id,status,dependsOn=[],fields={}) => ({id,title:id,area:'Engine',status,dependsOn,...fields});
const model = normalize({schemaVersion:1,repository:'example/demo',tasks:[
  row('A1','done'),row('A2','planned',['A1'],{parent:'A1',issue:22}),
  row('A3','planned',['missing']),row('A4','planned',['A5']),row('A5','planned',['A4']),
  row('A6','planned',['A5']),row('A2','done'),row('A7','on_hold'),
  row('O1','planned',[],{area:'Operations'}),row('GOAL','planned',[],{kind:'goal'}),
]});
test('orders prerequisites, separates hierarchy, and fails closed for unresolved references',()=>{
  assert.equal(model.depth.get('A2'),1);
  assert.equal(model.depth.get('A1'),0);
  assert.equal(groupOf(model.byId.get('A2'),model,'parent'),'A1 · A1');
  assert.deepEqual([...model.unresolved],['A4','A5','A6']);
  assert.equal(model.byId.get('A3').readiness,'blocked');
  assert.equal(model.byId.get('A2').readiness,'ready');
  assert.equal(model.byId.get('A7').readiness,'n_a');
  assert.ok(model.diagnostics.some(line=>line.includes('missing')));
  assert.ok(model.diagnostics.some(line=>line.includes('중복')));
});
test('supports queue, area, status and issue search without treating done as ready',()=>{
  assert.deepEqual(selectTasks(model,{view:'ready'}).map(t=>t.id),['A2','O1']);
  assert.deepEqual(selectTasks(model,{view:'blocked'}).map(t=>t.id),['A3','A4','A5','A6']);
  assert.deepEqual(selectTasks(model,{query:'#22'}).map(t=>t.id),['A2']);
  assert.deepEqual(selectTasks(model,{area:'Engine',status:'done',hideDone:true}),[]);
  assert.throws(()=>normalize({repository:'a/b',tasks:[],schemaVersion:2}),/지원하지 않는/);
});
