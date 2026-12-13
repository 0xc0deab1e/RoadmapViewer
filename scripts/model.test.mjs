import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, parseIssue } from './model.mjs';
import { collect } from './snapshot.mjs';

const repository = 'example/roadmap';
const make = (number, id, data = {}) => {
    const value = { id, status: 'planned', area: 'Analysis', purpose: 'Purpose', dependsOn: [], acceptance: ['passes'], links: [{ label: 'proof', url: 'https://github.com/example/roadmap/pull/1' }], ...data };
    return { number, title: 'Task ' + id, state: value.status === 'done' || value.status === 'canceled' ? 'closed' : 'open',
        body: 'Unstructured narrative (not exported)\n\n<!-- roadmap:v1\n' + JSON.stringify(value) + '\n-->' };
};
const get = (result, id) => result.tasks.find(t => t.id === id);
test('parses only opted-in issues, not PRs or raw private fields', () => {
    assert.equal(parseIssue({ ...make(1, 'A1'), pull_request: {} }, repository), null);
    assert.equal(parseIssue({ body: 'not a roadmap task' }, repository), null);
    const issue = make(1, 'A1', { token: 'example hidden value' });
    const task = parseIssue(issue, repository);
    assert.equal(task.title, 'Task A1');
    assert.equal(task.url, 'https://github.com/example/roadmap/issues/1');
    assert.ok(!JSON.stringify(task).includes('hidden'));
    assert.throws(() => parseIssue({ ...issue, body: issue.body + '\n' + issue.body }, repository), /exactly one/);
    assert.throws(() => parseIssue(make(1, 'A1', { links: [{ label: 'bad', url: 'javascript:example' }] }), repository), /HTTPS/);
});
test('parent is separate from dependencies, including when parent is held', () => {
    const view = buildSnapshot(repository, [make(1, 'Goal', { status: 'on_hold' }),
        make(2, 'A1', { status: 'done', completedAt: '2026-12-12' }),
        make(3, 'A2', { parent: 'Goal', dependsOn: ['A1'] }), make(4, 'A3', { dependsOn: ['Goal'] })]);
    assert.equal(get(view, 'A2').readiness, 'ready');
    assert.equal(get(view, 'A3').readiness, 'blocked');
    assert.equal(get(view, 'A1').completedAt, '2026-12-12');
});
test('duplicate, missing, canceled, mismatched closed state and cycles fail closed', () => {
    const openDone = { ...make(1, 'A1', { status: 'done' }), state: 'open' };
    const view = buildSnapshot(repository, [openDone, make(2, 'A2', { dependsOn: ['A1'] }),
        make(3, 'D1', { parent: 'D2', dependsOn: ['D2'] }), make(4, 'D2', { parent: 'D1', dependsOn: ['D1'] }),
        make(5, 'Dup'), make(6, 'Dup'), make(7, 'C', { status: 'canceled' }),
        make(8, 'Broken', { dependsOn: ['Dup', 'Missing'] }), make(9, 'UsesCanceled', { dependsOn: ['C'] }),
        make(10, 'BrokenDone', { status: 'done', dependsOn: ['Missing'] }),
        make(11, 'UsesBrokenDone', { dependsOn: ['BrokenDone'] })]);
    assert.equal(get(view, 'A1').status, 'in_review');
    for (const id of ['A2', 'D1', 'D2', 'Broken', 'UsesCanceled', 'UsesBrokenDone']) assert.equal(get(view, id).readiness, 'blocked');
    assert.equal(get(view, 'D1').parent, null);
    assert.equal(get(view, 'Dup'), undefined);
    for (const diagnostic of [/Duplicate/, /missing prerequisite/, /Dependency cycle/, /Parent cycle/, /conflicts/]) assert.ok(view.diagnostics.some(s => diagnostic.test(s)));
});
test('pagination stays on fixed API origin, rechecks public visibility', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
        calls.push(url);
        assert.equal(opts.redirect, 'error');
        if (url.endsWith('page=1')) return Response.json([make(1, 'A1')], { headers: { link: '<https://invalid.invalid>; rel="next"' } });
        if (url.endsWith('page=2')) return Response.json([make(2, 'A2')]);
        return Response.json({ full_name: repository, visibility: 'public', private: false, has_issues: true });
    };
    assert.equal((await collect(repository, { fetchImpl })).tasks.length, 2);
    assert.equal(calls.length, 4);
    assert.ok(calls.every(u => u.startsWith('https://api.github.com/repos/example/roadmap')));
    let count = 0;
    await assert.rejects(() => collect(repository, { fetchImpl: async () => {
        count++; return Response.json({ private: true, visibility: 'private' });
    } }), /public Issues source/);
    assert.equal(count, 1);
});

test('goals retain an explicit, independently evidenced achievement', () => {
    const target = make(1, 'Project', {kind:'goal', status:'in_progress',
        achievement:{state:'partial', evidence:'Existing feature does not cover replay', unmet:['Replay must restore a recorded action.']}});
    const extra = make(2, 'A1', {parent:'Project', status:'done'});
    const split = make(3, 'A2', {relatedGoals:['Project']});
    for (const inputs of [[target], [target,extra], [target,extra,split]]) {
        assert.equal(get(buildSnapshot(repository,inputs),'Project').achievement.state,'partial');
    }
    const achieved = make(1,'Project',{kind:'goal',status:'in_progress',
        achievement:{state:'achieved',evidence:'Reproduced',unmet:[]}});
    const regressed = make(1,'Project',{kind:'goal',status:'in_progress',
        achievement:{state:'unmet',evidence:'Replay bug reproduced, invalidating the recorded fixture',unmet:['Replay must restore a recorded action.']}});
    assert.equal(get(buildSnapshot(repository,[achieved,split]),'Project').achievement.state,'achieved');
    assert.equal(get(buildSnapshot(repository,[regressed,extra]),'Project').achievement.state,'unmet');
});
test('condition-only, dependency-only, and combined blocking stay separate', () => {
    const field = {id:'OBS',kind:'observation',description:'Record the game version and event order.',state:'unmet'};
    const view = buildSnapshot(repository,[make(1,'Prior',{status:'done'}),
        make(2,'Need',{status:'unknown'}),make(3,'A',{dependsOn:['Prior'],externalConditions:[field]}),
        make(4,'B',{dependsOn:['Need'],externalConditions:[field]}),make(5,'C',{dependsOn:['Need']}),
        make(6,'D',{dependsOn:['Prior'],externalConditions:[{...field,state:'met',evidence:'Verified recording'}]})]);
    assert.equal(get(view,'A').readiness,'conditional');
    assert.deepEqual(get(view,'A').blockingPrerequisites,[]);
    assert.equal(get(view,'B').readiness,'blocked');
    assert.deepEqual(get(view,'B').blockingPrerequisites,['Need']);
    assert.equal(get(view,'B').externalConditions[0].state,'unmet');
    assert.equal(get(view,'C').readiness,'blocked');
    assert.equal(get(view,'D').readiness,'ready');
    assert.equal(get(view,'Need').readiness,'n_a');
    assert.throws(()=>parseIssue(make(8,'Bad',{externalConditions:[{...field,state:'met'}]}),repository),/external conditions/);
});
test('real UTC dates, v1 linked completion, GitHub close reasons, and unproven completion', () => {
    assert.throws(()=>parseIssue(make(1,'Bad',{status:'done',completedAt:'2026-02-30'}),repository),/date/);
    assert.throws(()=>parseIssue(make(1,'Bad',{status:'done',completedAt:'2027-01-01T24:00:00Z'}),repository),/date/);
    const view=buildSnapshot(repository,[
        make(1,'Legacy',{status:'done'}),
        {...make(2,'ClosedBad',{status:'done'}),state_reason:'not_planned'},
        make(3,'Unproven',{status:'done',links:[]}),make(4,'UsesUnproven',{dependsOn:['Unproven']})]);
    assert.equal(get(view,'Legacy').status,'done');
    assert.equal(get(view,'Legacy').completedAt,null);
    assert.equal(get(view,'ClosedBad').status,'in_review');
    assert.equal(get(view,'Unproven').status,'unknown');
    assert.equal(get(view,'UsesUnproven').readiness,'blocked');
});

test('multi-project refresh isolates equal IDs and preserves only public prior snapshots', async () => {
    const {collectProjects,configOf}=await import('./snapshot.mjs');
    const config={defaultProject:'one',projects:[
        {id:'one',repository:'example/one'},{id:'two',repository:'example/two'},
        {id:'private',repository:'example/private'},{id:'hidden',repository:'example/hidden'}]};
    const checked=[];
    const fetchImpl=async (url,opts)=>{
        const repo=new URL(url).pathname.split('/').slice(2,4).join('/');
        const name=repo.split('/')[1];
        assert.equal(opts.redirect,'error');
        if (name==='hidden') return Response.json({}, {status:404});
        if (url.includes('/issues?')) {
            if(name==='two')return Response.json({}, {status:503});
            if(name==='private')throw Error('private issue API must not be called');
            return Response.json([make(1,'Same',{purpose:'fresh data'})]);
        }
        return Response.json({full_name:repo,private:name==='private',has_issues:true,visibility:name==='private'?'private':'public'});
    };
    const result=await collectProjects(config,{fetchImpl,previous:async(id,repo)=>{
        checked.push(id);
        return buildSnapshot(repo,[make(1,'Same',{purpose:'previous data'})],'2026-12-13T00:00:00Z');
    }});
    assert.deepEqual(checked,['two']);
    assert.deepEqual(result.index.projects.map(x=>x.status),['ok','stale','error','error']);
    assert.equal(result.snapshots.get('one').tasks[0].purpose,'fresh data');
    assert.equal(result.snapshots.get('two').tasks[0].purpose,'previous data');
    assert.equal(result.index.projects[1].generatedAt,'2026-12-13T00:00:00Z');
    assert.equal(result.index.projects[2].snapshot,null);
    assert.equal(configOf({repository:'example/one'}).projects[0].id,'default');
    assert.throws(()=>configOf({...config,projects:[...config.projects,config.projects[0]]}),/Invalid/);
});

test('fails closed on total transient outage but permits clearing explicitly retired sources', async () => {
    const {collectProjects,ensurePublishable}=await import('./snapshot.mjs');
    const rejected = await collectProjects({repository}, {fetchImpl:async()=>Response.json({}, {status:503})});
    assert.throws(()=>ensurePublishable(rejected),/keeping the last deployment/);
    const retired = await collectProjects({repository}, {fetchImpl:async()=>Response.json({visibility:'private',private:true})});
    assert.doesNotThrow(()=>ensurePublishable(retired));
    assert.equal(retired.index.projects[0].snapshot,null);
});
test('credential fallback uses public verification and does not broadcast headers to the previous site', async () => {
    const seen=[];
    const fetchImpl=async(url,opts)=>{
        seen.push([url,opts.headers.Authorization??null]);
        if(opts.headers.Authorization) return Response.json({}, {status:403});
        return Response.json(url.includes('/issues?')?[]:{full_name:repository,private:false,visibility:'public',has_issues:true});
    };
    await collect(repository,{token:'synthetic',fetchImpl});
    assert.equal(seen.length,6);
    assert.ok(seen.every(([url])=>url.startsWith('https://api.github.com/')));
    assert.ok(seen.some(([,auth])=>auth===null));
});

test('goal scope documents independent candidate disposition without changing readiness or goal assessment', () => {
    const achieved={state:'achieved',evidence:'Committed reference path reproduced',unmet:[]};
    const goal=make(1,'GOAL',{kind:'goal',status:'in_progress',achievement:achieved,scopeType:'committed',
        scopeItems:[{title:'Optional search algorithm',type:'research',state:'unmet',note:'Selection not approved'},
                    {title:'Old path',type:'superseded',state:'needs_verification',note:'Replaced by the verified path'}]});
    const view=buildSnapshot(repository,[goal,make(2,'WORK',{parent:'GOAL',status:'planned'})]);
    assert.equal(get(view,'GOAL').achievement.state,'achieved');
    assert.equal(get(view,'GOAL').scopeItems[0].type,'research');
    assert.equal(get(view,'GOAL').readiness,'n_a');
    assert.equal(get(view,'WORK').readiness,'ready');
    assert.throws(()=>parseIssue(make(3,'Bad',{scopeType:'promised'}),repository),/invalid scope type/);
    assert.throws(()=>parseIssue(make(3,'Bad',{scopeItems:[{title:'x',type:'research',state:'unmet',note:'reason'}]}),repository),/belong to goals/);
});
