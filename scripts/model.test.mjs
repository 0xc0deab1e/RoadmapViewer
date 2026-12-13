import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, parseIssue } from './model.mjs';
import { collect } from './snapshot.mjs';

const repository = 'example/roadmap';
const make = (number, id, data = {}) => {
    const value = { id, status: 'planned', area: 'Analysis', purpose: 'Purpose', dependsOn: [], acceptance: [], links: [], ...data };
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
    } }), /Refusing/);
    assert.equal(count, 1);
});
