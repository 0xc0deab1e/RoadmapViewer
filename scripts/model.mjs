export const statuses = ['planned', 'in_progress', 'in_review', 'done', 'on_hold', 'canceled'];
const terminal = new Set(['done', 'canceled']);
const idPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/;
const marker = /^<!-- roadmap:v1\r?\n([\s\S]*?)\r?\n-->[\t ]*$/gm;
const nonempty = x => typeof x === 'string' && x.trim().length > 0;
const isDate = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?Z)?$/.test(x) && !Number.isNaN(Date.parse(x));
const list = (value, valid) => Array.isArray(value) && value.every(valid);
const linkOK = value => {
    if (!nonempty(value?.label) || typeof value?.url !== 'string') return false;
    try {
        const u = new URL(value.url);
        return u.protocol === 'https:' && !u.username && !u.password;
    } catch { return false; }
};

export function validateRecord(data, fallbackTitle) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('metadata must be a JSON object');
    const title = data.title ?? fallbackTitle;
    if (typeof data.id !== 'string' || !idPattern.test(data.id)) throw Error('invalid task ID');
    if (![title, data.area, data.purpose].every(nonempty)) throw Error('title, area and purpose are required');
    if (!statuses.includes(data.status)) throw Error('invalid status');
    if (data.kind != null && !['goal', 'task'].includes(data.kind)) throw Error('invalid kind');
    if (data.parent != null && (typeof data.parent !== 'string' || !idPattern.test(data.parent))) throw Error('invalid parent');
    if (!list(data.dependsOn, value => typeof value === 'string' && idPattern.test(value))) throw Error('invalid prerequisites');
    if (new Set(data.dependsOn).size !== data.dependsOn.length) throw Error('duplicate prerequisite');
    if (!list(data.acceptance, nonempty)) throw Error('invalid acceptance list');
    if (!list(data.links, linkOK)) throw Error('invalid link (HTTPS only)');
    if (data.completedAt != null && !isDate(data.completedAt)) throw Error('invalid completion date');
    if (data.completedAt != null && data.status !== 'done') throw Error('completion date is only for done tasks');
    if (data.uncertainty != null && typeof data.uncertainty !== 'string') throw Error('invalid uncertainty');
    // Whitelist fields: never carry through the raw issue body, author, comments, or custom metadata.
    return { id: data.id, title, kind: data.kind ?? 'task', area: data.area, status: data.status, parent: data.parent ?? null,
        dependsOn: data.dependsOn, purpose: data.purpose, acceptance: data.acceptance,
        links: data.links.map(({ label, url }) => ({ label, url })),
        uncertainty: data.uncertainty ?? '', completedAt: data.completedAt ?? null };
}

export function parseIssue(issue, repository) {
    if (issue.pull_request || typeof issue.body !== 'string' || !issue.body.includes('<!-- roadmap:v1')) return null;
    const entries = [...issue.body.matchAll(marker)];
    if (entries.length !== 1 || issue.body.split('<!-- roadmap:v1').length !== 2) throw Error('expected exactly one correctly formatted metadata block');
    let value;
    try { value = JSON.parse(entries[0][1]); } catch { throw Error('invalid JSON metadata'); }
    const task = validateRecord(value, issue.title);
    if (!Number.isSafeInteger(issue.number) || issue.number < 1) throw Error('invalid issue number');
    if (!['open', 'closed'].includes(issue.state)) throw Error('unknown issue state');
    return { ...task, issue: issue.number, url: `https://github.com/${repository}/issues/${issue.number}`,
        stateMismatch: terminal.has(task.status) !== (issue.state === 'closed') ||
            (task.status === 'done' && issue.state_reason === 'not_planned') ||
            (task.status === 'canceled' && issue.state_reason === 'completed') };
}

function cyclicIds(tasks, neighbors) {
    const finished = new Set(), cycle = new Set(), stack = [], active = new Map();
    function visit(id) {
        if (active.has(id)) {
            for (const member of stack.slice(active.get(id))) cycle.add(member);
            return;
        }
        if (finished.has(id) || !tasks.has(id)) return;
        active.set(id, stack.length);
        stack.push(id);
        for (const parent of neighbors(tasks.get(id))) visit(parent);
        stack.pop();
        active.delete(id);
        finished.add(id);
    }
    for (const id of tasks.keys()) visit(id);
    return cycle;
}

export function buildSnapshot(repository, issues, generatedAt = new Date().toISOString()) {
    const grouped = new Map(), diagnostics = [];
    for (const issue of issues) {
        try {
            const task = parseIssue(issue, repository);
            if (task) grouped.set(task.id, [...(grouped.get(task.id) ?? []), task]);
        } catch (error) { diagnostics.push(`#${issue.number}: ${error.message}`); }
    }
    const tasks = new Map();
    for (const [id, values] of grouped) {
        if (values.length === 1) tasks.set(id, values[0]);
        else diagnostics.push(`Duplicate ID ${id}: ${values.map(x => '#' + x.issue).join(', ')}. Omitted from graph.`);
    }
    const depCycles = cyclicIds(tasks, t => t.dependsOn);
    const parentCycles = cyclicIds(tasks, t => t.parent ? [t.parent] : []);
    const invalid = new Set(depCycles);
    if (depCycles.size) diagnostics.push(`Dependency cycle: ${[...depCycles].sort().join(', ')}`);
    if (parentCycles.size) diagnostics.push(`Parent cycle: ${[...parentCycles].sort().join(', ')}`);
    for (const task of tasks.values()) {
        if (task.stateMismatch) {
            invalid.add(task.id);
            diagnostics.push(`${task.id}: Issue open/closed state conflicts with metadata.`);
            if (task.status === 'done' || task.status === 'canceled') task.status = 'in_review';
        }
        if (task.parent && !tasks.has(task.parent)) diagnostics.push(`${task.id}: missing parent ${task.parent}`);
        for (const dep of task.dependsOn) if (!tasks.has(dep)) diagnostics.push(`${task.id}: missing prerequisite ${dep}`);
    }
    // A done task with an invalid/incomplete chain cannot silently unlock its descendants.
    const completed = new Map();
    function satisfied(id) {
        if (completed.has(id)) return completed.get(id);
        const task = tasks.get(id);
        const result = Boolean(task && task.kind !== 'goal' && task.status === 'done' && !invalid.has(id)
            && task.dependsOn.every(satisfied));
        completed.set(id, result);
        return result;
    }
    const published = [...tasks.values()].map(({ stateMismatch, ...task }) => ({
        ...task,
        parent: parentCycles.has(task.id) ? null : task.parent,
        readiness: task.kind === 'goal' || task.status !== 'planned' ? 'n_a' :
            !invalid.has(task.id) && task.dependsOn.every(satisfied) ? 'ready' : 'blocked'
    })).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
    return { schemaVersion: 1, repository, generatedAt, tasks: published, diagnostics: diagnostics.sort() };
}
