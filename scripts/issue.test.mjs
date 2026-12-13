import test from 'node:test';
import assert from 'node:assert/strict';
import { execute, ghClient, parseArgs, readMarker, withMarker } from './issue.mjs';

const repository = 'example/roadmap';
const record = (id, rest = {}) => ({ id, title: 'Title ' + id, status: 'planned', area: 'Analysis',
    purpose: 'Purpose', dependsOn: [], acceptance: ['Observe expected behavior'], links: [], ...rest });
const fakeIssue = (number, data, rest = {}) => ({ number, title: 'Original title', state: 'open', state_reason: null,
    updated_at: '1', html_url: `https://github.com/${repository}/issues/${number}`,
    body: withMarker({ body: 'Author’s narrative\n  code remains' }, data) + '\nExact trailing narrative.', ...rest });
const checked = (command, rest = {}) => ({ command, repository, ...rest });
function fake(initial = []) {
    const rows = new Map(initial.map(i => [i.number, structuredClone(i)]));
    const calls = [];
    let failUpdate = false, mutateOnGet = false, privateRepo = false;
    const api = {
        confirm() { if (privateRepo) throw Error('Not public'); },
        list() { return [...rows.values()].map(x => structuredClone(x)); },
        get(number) {
            const row = rows.get(number);
            if (mutateOnGet) { mutateOnGet = false; row.body += '\nConcurrent editor'; }
            return structuredClone(row);
        },
        create(fields) {
            calls.push(['create', fields]);
            const number = Math.max(0, ...rows.keys()) + 1;
            const issue = { ...fields, number, state: 'open', state_reason: null, updated_at: '1' };
            rows.set(number, issue);
            return structuredClone(issue);
        },
        update(number, fields) {
            calls.push(['update', number, fields]);
            if (failUpdate) { failUpdate = false; throw Error('Interrupted'); }
            const row = rows.get(number);
            if (fields.state !== row.state) {
                row.state_reason = fields.state === 'closed' ? fields.state_reason : 'reopened';
            }
            row.state = fields.state;
            row.body = fields.body;
            row.updated_at += '1';
            return structuredClone(row);
        }
    };
    return { api, rows, calls, failNextUpdate: () => { failUpdate = true; },
        race: () => { mutateOnGet = true; }, makePrivate: () => { privateRepo = true; } };
}
const quiet = () => {};

test('dry-run is default; an existing stable ID, including a closed Issue, is never re-created', () => {
    const data = record('A1', { status: 'done', completionEvidence: 'Public regression', completedAt: null });
    const f = fake([fakeIssue(4, data, { state: 'closed', state_reason: 'completed' })]);
    const result = execute(checked('upsert', { input: data }), f.api, quiet);
    assert.equal(result.number, 4);
    assert.deepEqual(f.calls, []);
    assert.equal(execute(checked('upsert', { input: data, apply: true }), f.api, quiet).number, 4);
    assert.deepEqual(f.calls, []);
    assert.throws(() => execute(checked('upsert', { input: { ...data, title: 'Changed' }, apply: true }), f.api, quiet), /use patch/);
    const open = fake();
    execute(checked('upsert', { input: record('B1') }), open.api, quiet);
    assert.equal(open.rows.size, 0);
});

test('adopts one candidate with explicit Issue number and preserves narrative outside the marker', () => {
    const f = fake([{ number: 4, title: '[A1] Existing issue title', body: 'existing\r\ntext', state: 'open' }]);
    assert.throws(() => execute(checked('upsert', { input: record('A1'), apply: true }), f.api, quiet), /already starts/);
    execute(checked('upsert', { input: record('A1'), issueNo: 4, apply: true }), f.api, quiet);
    assert.equal(f.rows.get(4).title, '[A1] Existing issue title');
    assert.ok(f.rows.get(4).body.startsWith('existing\r\ntext\r\n\r\n'));
    execute(checked('patch', { id: 'A1', input: { purpose: 'literal --> <!-- roadmap:v1' }, apply: true }), f.api, quiet);
    assert.equal(readMarker(f.rows.get(4)).data.purpose, 'literal --> <!-- roadmap:v1');
    assert.ok(f.rows.get(4).body.startsWith('existing\r\ntext\r\n\r\n'));
    assert.equal(f.rows.size, 1);
});

test('gate and PR link changes are scoped and preserve suffix and existing metadata keys', () => {
    const data = record('A1', { future: 'preserve' });
    const f = fake([fakeIssue(4, data)]);
    execute(checked('gate', { id: 'A1', input: { id: 'observation', kind: 'observation', description: 'Screenshot confirmation',
        state: 'unmet' }, apply: true }), f.api, quiet);
    execute(checked('gate', { id: 'A1', input: { id: 'observation', state: 'met', evidence: 'Public screenshot' },
        apply: true }), f.api, quiet);
    const link = { label: 'PR #7', url: 'https://github.com/example/roadmap/pull/7' };
    execute(checked('link', { id: 'A1', input: link, apply: true }), f.api, quiet);
    execute(checked('link', { id: 'A1', input: link, apply: true }), f.api, quiet);
    const final = f.rows.get(4);
    assert.ok(final.body.endsWith('\nExact trailing narrative.'));
    const parsed = readMarker(final).data;
    assert.equal(parsed.future, 'preserve');
    assert.equal(parsed.externalConditions.length, 1);
    assert.equal(parsed.externalConditions[0].description, 'Screenshot confirmation');
    assert.equal(parsed.externalConditions[0].state, 'met');
    assert.deepEqual(parsed.links, [link]);
    assert.equal(f.calls.length, 3);
});

test('duplicate, malformed, untrusted repo and concurrent edit fail before writing', () => {
    const data = record('A1');
    const dupe = fake([fakeIssue(1, data), fakeIssue(2, data, { state: 'closed' })]);
    assert.throws(() => execute(checked('patch', { id: 'A1', input: {}, apply: true }), dupe.api, quiet), /Duplicate task ID/);
    assert.equal(dupe.calls.length, 0);
    const bad = fake([{ number: 1, body: 'bad\n<!-- roadmap:v1', state: 'open' }]);
    assert.throws(() => execute(checked('upsert', { input: data, apply: true }), bad.api, quiet), /malformed/);
    assert.equal(bad.calls.length, 0);
    const privateRepo = fake();
    privateRepo.makePrivate();
    assert.throws(() => execute(checked('upsert', { input: data, apply: true }), privateRepo.api, quiet), /Not public/);
    const concurrent = fake([fakeIssue(1, data)]);
    concurrent.race();
    assert.throws(() => execute(checked('patch', { id: 'A1', input: { title: 'Changed' }, apply: true }), concurrent.api, quiet), /changed after planning/);
    assert.equal(concurrent.calls.length, 0);
});

test('completion needs grounds, and partial creation safely reconciles on re-run', () => {
    const f = fake();
    assert.throws(() => execute(checked('upsert', { input: record('A1', { status: 'done' }), apply: true }), f.api, quiet),
        /completionEvidence/);
    const data = record('A1', { status: 'done', completionEvidence: 'Verified public regression', links:[{label:'proof',url:'https://github.com/example/roadmap/pull/1'}], completedAt: null });
    const plan = checked('upsert', { input: data, apply: true });
    f.failNextUpdate();
    assert.throws(() => execute(plan, f.api, quiet), /Interrupted/);
    assert.equal(f.rows.size, 1);
    assert.equal(f.rows.get(1).state, 'open');
    assert.equal(execute(checked('check'), f.api, quiet).ok, false);
    execute(plan, f.api, quiet);
    assert.equal(f.rows.size, 1);
    assert.equal(f.rows.get(1).state_reason, 'completed');
    assert.equal(execute(checked('check'), f.api, quiet).ok, true);
});

test('repair a conflicting close reason only when explicitly requested', () => {
    const f = fake([fakeIssue(4, record('A1', { status: 'done', completionEvidence: 'Evidence', links:[{label:'proof',url:'https://github.com/example/roadmap/pull/1'}] }),
        { state: 'closed', state_reason: 'not_planned' })]);
    const options = checked('patch', { id: 'A1', input: {}, apply: true });
    assert.throws(() => execute(options, f.api, quiet), /repair-close-reason/);
    assert.equal(f.calls.length, 0);
    execute({ ...options, repairCloseReason: true }, f.api, quiet);
    assert.deepEqual(f.calls.map(x => x[2].state), ['open', 'closed']);
    assert.equal(f.rows.get(4).state_reason, 'completed');
});

test('reject a new dangling prerequisite or cycle without editing', () => {
    const f = fake([fakeIssue(1, record('A1')), fakeIssue(2, record('A2', { dependsOn: ['A1'] }))]);
    assert.throws(() => execute(checked('patch', { id: 'A1', input: { dependsOn: ['Nope'] }, apply: true }), f.api, quiet),
        /missing prerequisite/);
    assert.throws(() => execute(checked('patch', { id: 'A1', input: { dependsOn: ['A2'] }, apply: true }), f.api, quiet),
        /[Cc]ycle/);
    assert.equal(f.calls.length, 0);
});

test('gh adapter uses authenticated GitHub.com and includes all closed/open pages; explicit repo is required', () => {
    const commands = [];
    const client = ghClient(repository, (command, args, options) => {
        commands.push([command, args, options.input]);
        return args.some(x => x.startsWith('repos/example/roadmap/issues?'))
            ? JSON.stringify([[{ number: 1, state: 'open' }], [{ number: 2, state: 'closed' }]])
            : JSON.stringify({ full_name: repository, private: false, visibility: 'public', has_issues: true });
    });
    client.confirm();
    assert.equal(client.list().length, 2);
    assert.ok(commands[1][1].includes('--slurp'));
    assert.ok(commands[1][1].includes('github.com'));
    assert.throws(() => parseArgs(['upsert', 'record.json']), /explicit/);
    assert.equal(parseArgs(['--repo', repository, 'upsert', 'record.json']).apply, false);
    assert.throws(() => parseArgs(['--repo', repository, 'check', '--apply']), /Read-only/);
});
