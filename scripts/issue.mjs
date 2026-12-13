import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot, validateRecord } from './model.mjs';

const marker = '<!-- roadmap:v1';
const idPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/;
const reserved = new Set(['__proto__', 'prototype', 'constructor']);
const block = /^<!-- roadmap:v1\r?\n([\s\S]*?)\r?\n-->[\t ]*$/gm;
const terminal = new Map([['done', 'completed'], ['canceled', 'not_planned']]);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const literalPrefix = (issue, id) => String(issue.title ?? '').startsWith(`[${id}]`);
const hasMarker = issue => typeof issue.body === 'string' && issue.body.includes(marker);

export function readMarker(issue) {
    if (!hasMarker(issue)) return null;
    const matches = [...issue.body.matchAll(block)];
    if (matches.length !== 1 || issue.body.split(marker).length !== 2) {
        throw Error(`Issue #${issue.number}: metadata marker missing its delimiters or duplicated`);
    }
    let data;
    try { data = JSON.parse(matches[0][1]); }
    catch { throw Error(`Issue #${issue.number}: invalid marker JSON`); }
    if (!object(data) || typeof data.id !== 'string' || !idPattern.test(data.id)) {
        throw Error(`Issue #${issue.number}: invalid marker task ID`);
    }
    return { data, match: matches[0] };
}

export function withMarker(issue, data) {
    const before = issue.body ?? '';
    const old = readMarker(issue);
    // Hide comment delimiters in JSON strings without changing the decoded text.
    const json = JSON.stringify(data, null, 2).replace(/[<>]/g, c => c === '<' ? '\\u003c' : '\\u003e');
    const nl = before.includes('\r\n') ? '\r\n' : '\n';
    const next = [marker, json.replace(/\n/g, nl), '-->'].join(nl);
    if (old) {
        const offset = old.match.index;
        return before.slice(0, offset) + next + before.slice(offset + old.match[0].length);
    }
    return before ? before + nl + nl + next : next;
}

function indexIssues(issues) {
    const byID = new Map(), bad = [], nums = new Set();
    for (const issue of issues) {
        if (!Number.isSafeInteger(issue.number) || issue.number < 1 || nums.has(issue.number)) {
            throw Error('Incomplete or unstable issue listing; re-run before writing');
        }
        nums.add(issue.number);
        if (issue.pull_request) continue;
        try {
            const metadata = readMarker(issue);
            if (!metadata) continue;
            byID.set(metadata.data.id, [...(byID.get(metadata.data.id) ?? []), { issue, metadata }]);
        } catch (error) { bad.push({ issue, error }); }
    }
    return { byID, bad };
}

function existing(issues, id, issueNo) {
    const { byID, bad } = indexIssues(issues);
    if (bad.length) {
        throw Error(`Cannot safely deduplicate while marker JSON is malformed: ${bad.map(x => '#' + x.issue.number).join(', ')}. Run check.`);
    }
    const matches = byID.get(id) ?? [];
    if (matches.length > 1) throw Error(`Duplicate task ID ${id} on ${matches.map(x => '#' + x.issue.number).join(', ')}`);
    if (issueNo != null) {
        const issue = issues.find(x => x.number === issueNo && !x.pull_request);
        if (!issue) throw Error(`Issue #${issueNo} not found`);
        const metadata = readMarker(issue);
        if (metadata && metadata.data.id !== id) throw Error('Existing Issue has a different stable ID');
        if (matches.length && matches[0].issue.number !== issueNo) throw Error('Stable ID belongs to a different Issue');
        return { issue, metadata };
    }
    if (matches.length) return matches[0];
    if (issues.some(x => !x.pull_request && literalPrefix(x, id))) {
        throw Error(`An Issue title already starts with [${id}]. Verify it and supply --issue NUMBER if it should be reused.`);
    }
    return null;
}

function assertRepo(repository) {
    if (typeof repository !== 'string' || !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
        /\/(?:\.|\.\.)$/.test(repository)) throw Error('Use --repo owner/repository for an explicit GitHub.com repository');
}

export function ghClient(repository, run = execFileSync) {
    assertRepo(repository);
    const endpoint = 'repos/' + repository;
    function api(path, method = 'GET', payload, paged = false) {
        const args = ['api', '--hostname', 'github.com', '-H', 'Accept: application/vnd.github+json',
            '-H', 'X-GitHub-Api-Version: 2022-11-28', '-X', method, endpoint + path];
        if (paged) args.push('--paginate', '--slurp');
        if (payload != null) args.push('--input', '-');
        try {
            return JSON.parse(run('gh', args, { encoding: 'utf8', timeout: 60000, maxBuffer: 20 * 1024 * 1024,
                stdio: ['pipe', 'pipe', 'pipe'], input: payload == null ? undefined : JSON.stringify(payload) }));
        } catch (error) {
            if (error.code === 'ENOENT') throw Error('GitHub CLI (gh) is required');
            const action = method === 'GET' ? 'read' : 'write; outcome may be uncertain, re-run dry-run before retrying';
            throw Error(`GitHub CLI failed: ${action}. Check GitHub.com auth, permission, and connectivity.`);
        }
    }
    return {
        confirm() {
            const meta = api('');
            if (meta.private !== false || meta.visibility !== 'public' ||
                meta.full_name?.toLowerCase() !== repository.toLowerCase() || meta.has_issues !== true) {
                throw Error('This tool only manages the explicitly named public repository with Issues enabled');
            }
        },
        list() {
            const pages = api('/issues?state=all&sort=created&direction=asc&per_page=100', 'GET', null, true);
            if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) {
                throw Error('Expected complete issue pages from gh api --paginate --slurp');
            }
            return pages.flat();
        },
        get(number) { return api('/issues/' + number); },
        create(fields) { return api('/issues', 'POST', fields); },
        update(number, fields) { return api('/issues/' + number, 'PATCH', fields); }
    };
}

function compareVersions(expected, current) {
    if (current.pull_request || current.number !== expected.number ||
        ['title', 'body', 'state', 'state_reason', 'updated_at'].some(k => expected[k] !== current[k])) {
        throw Error('Issue changed after planning; re-run dry-run with the latest data');
    }
}

function assertApplied(issue, expected) {
    if (!issue || issue.pull_request || issue.body !== expected.body || issue.state !== expected.state ||
        (expected.state_reason && issue.state_reason !== expected.state_reason)) {
        throw Error('GitHub did not confirm the intended state/body; inspect the Issue and re-run dry-run');
    }
}

export function execute(options, api, emit = console.log) {
    const { repository, command, input, apply = false, issueNo, repairCloseReason = false } = options;
    assertRepo(repository);
    api.confirm();
    const issues = api.list();
    indexIssues(issues);
    if (command === 'check') {
        const result = buildSnapshot(repository, issues);
        emit(JSON.stringify({ repository, tasks: result.tasks.length, diagnostics: result.diagnostics }, null, 2));
        return { ok: result.diagnostics.length === 0 };
    }
    const id = command === 'upsert' ? input?.id : options.id;
    if (typeof id !== 'string' || !idPattern.test(id)) throw Error('Invalid stable task ID');
    const found = existing(issues, id, issueNo);
    if (command === 'find') {
        emit(JSON.stringify(found ? { id, number: found.issue.number, issueState: found.issue.state,
            status: found.metadata?.data.status ?? null, url: found.issue.html_url } : { id, found: false }));
        return { ok: !!found };
    }
    if (!['upsert', 'patch', 'gate', 'link'].includes(command)) throw Error('Unknown command');
    if (command !== 'upsert' && !found?.metadata) throw Error('Task not found; use upsert to create or adopt it');
    if (!object(input) || Object.keys(input).some(k => reserved.has(k))) throw Error('Expected a JSON object without reserved keys');
    const old = found?.metadata?.data;
    let data;
    if (command === 'upsert') {
        data = { ...input };
        if (old) {
            // Re-running a create after an uncertain response may reconcile state, not overwrite code edits.
            const stable = x => JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))));
            if (stable(old) !== stable(data)) throw Error('ID already exists with different metadata; use patch');
        }
    } else if (command === 'patch') {
        if (Object.hasOwn(input, 'id')) throw Error('Stable ID is immutable');
        data = { ...old, ...input };
    } else if (command === 'gate') {
        if (!nonempty(input.id)) throw Error('The condition requires id');
        const conditions = [...(old.externalConditions ?? [])];
        const at = conditions.findIndex(g => g.id === input.id);
        if (at === -1) conditions.push(input);
        else conditions[at] = { ...conditions[at], ...input };
        data = { ...old, externalConditions: conditions };
    } else {
        if (!nonempty(input.label) || !nonempty(input.url)) throw Error('Provide {label,url} as JSON');
        const links = [...(old.links ?? [])];
        const at = links.findIndex(l => l.url === input.url);
        if (at === -1) links.push(input);
        else links[at] = { ...links[at], ...input };
        data = { ...old, links };
    }
    const parsed = validateRecord(data, found?.issue.title);
    if (parsed.status === 'done' && old?.status !== 'done' && !nonempty(data.completionEvidence)) {
        throw Error('New completion requires explicit completionEvidence; completedAt may be null');
    }
    const state_reason = terminal.get(parsed.status);
    const state = state_reason ? 'closed' : 'open';
    const title = found?.issue.title ?? `[${id}] ${parsed.title}`;
    const number = found?.issue.number ?? Math.max(0, ...issues.map(x => x.number)) + 1;
    const issue = found?.issue ?? { title, number, body: '' };
    const body = withMarker(issue, data);
    const fields = { body, state, ...(state_reason ? { state_reason } : {}) };
    const simulated = { ...issue, ...fields, state_reason: state_reason ?? null };
    const before = new Set(buildSnapshot(repository, issues).diagnostics);
    const projected = [...issues.filter(x => x.number !== number), simulated];
    const additions = buildSnapshot(repository, projected).diagnostics.filter(x => !before.has(x));
    if (additions.length) throw Error('Change introduces data errors:\n' + additions.join('\n'));
    const repair = issue.state === 'closed' && state === 'closed' &&
        issue.state_reason !== state_reason;
    if (repair && !repairCloseReason) throw Error('Close reason differs. Use --repair-close-reason to reopen and close intentionally.');
    const unchanged = !!found && issue.body === body && issue.state === state &&
        (state === 'open' || issue.state_reason === state_reason);
    emit(JSON.stringify({ action: unchanged ? 'no-op' : found ? 'update' : 'create',
        repository, id, issue: found?.issue.number ?? null, previousStatus: old?.status ?? null,
        status: parsed.status, state, state_reason: state_reason ?? null, repairCloseReason: repair,
        changedFields: Object.keys(data).filter(key => JSON.stringify(old?.[key]) !== JSON.stringify(data[key])).sort(),
        applied: false, mode: apply ? 'apply' : 'dry-run' }, null, 2));
    if (!apply || unchanged) return { ok: true, number: found?.issue.number ?? null };

    api.confirm();
    let current;
    if (found) {
        current = api.get(number);
        compareVersions(issue, current);
        if (repair) {
            current = api.update(number, { body, state: 'open' });
            assertApplied(current, { body, state: 'open' });
            compareVersions(current, api.get(number));
        }
        const changed = api.update(number, fields);
        assertApplied(changed, fields);
        current = changed;
    } else {
        if (existing(api.list(), id)) throw Error('Task now exists; re-run dry-run');
        current = api.create({ title, body });
        if (!Number.isSafeInteger(current?.number) || current.number < 1) throw Error('GitHub did not confirm creation; re-run dry-run');
        assertApplied(current, { body, state: 'open' });
        if (state === 'closed') {
            compareVersions(current, api.get(current.number));
            current = api.update(current.number, fields);
            assertApplied(current, fields);
        }
    }
    emit(JSON.stringify({ applied: true, number: current.number, url: current.html_url, state: current.state }));
    return { ok: true, number: current.number };
}

const usage = `Usage:
  node scripts/issue.mjs --repo owner/repository find ID
  node scripts/issue.mjs --repo owner/repository check
  node scripts/issue.mjs --repo owner/repository upsert record.json [--issue NUMBER] [--apply]
  node scripts/issue.mjs --repo owner/repository patch ID patch.json [--apply] [--repair-close-reason]
  node scripts/issue.mjs --repo owner/repository gate ID condition.json [--apply]
  node scripts/issue.mjs --repo owner/repository link ID link.json [--apply]
Without --apply the command reads GitHub but does not write.`;

export function parseArgs(args) {
    const options = { apply: false, repairCloseReason: false }, pos = [];
    const seen = new Set();
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (!arg.startsWith('-')) { pos.push(arg); continue; }
        if (seen.has(arg)) throw Error('Do not specify the same option twice');
        seen.add(arg);
        if (arg === '--apply') options.apply = true;
        else if (arg === '--repair-close-reason') options.repairCloseReason = true;
        else if (arg === '--repo') options.repository = args[++i];
        else if (arg === '--issue') {
            const raw = args[++i] ?? '';
            if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw Error('Invalid --issue number');
            options.issueNo = Number(raw);
        } else throw Error('Unknown option: ' + arg);
    }
    [options.command] = pos;
    const size = { check: 1, find: 2, upsert: 2, patch: 3, gate: 3, link: 3 };
    if (!Object.hasOwn(size, options.command) || pos.length !== size[options.command]) throw Error(usage);
    if (['find','check'].includes(options.command) && (options.apply || options.repairCloseReason)) throw Error('Read-only command');
    if (options.issueNo != null && options.command !== 'upsert') throw Error('--issue is only for adopting an existing Issue during upsert');
    if (options.command === 'upsert') [ , options.file] = pos;
    else [ , options.id, options.file] = pos;
    assertRepo(options.repository);
    return options;
}

async function cli() {
    if (process.argv.length === 2 || process.argv.includes('--help') || process.argv.includes('-h')) {
        console.log(usage); return;
    }
    const options = parseArgs(process.argv.slice(2));
    if (options.file) options.input = JSON.parse(await readFile(options.file, 'utf8'));
    if (!execute(options, ghClient(options.repository)).ok) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    cli().catch(error => { console.error(error.message); process.exitCode = 1; });
}
