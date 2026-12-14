export const statuses = ['planned', 'in_progress', 'in_review', 'done', 'on_hold', 'canceled', 'unknown'];
const terminal = new Set(['done', 'canceled']);
const idPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/;
const marker = /^<!-- roadmap:v1\r?\n([\s\S]*?)\r?\n-->[\t ]*$/gm;
const nonempty = x => typeof x === 'string' && x.trim().length > 0;
function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z)?$/.test(value)) return false;
    const date = new Date(value);
    if (!Number.isFinite(+date)) return false;
    const canonical = date.toISOString();
    return value.length === 10 ? canonical.slice(0, 10) === value :
        canonical.slice(0, 19) === value.slice(0, 19);
}
const validId = x => typeof x === 'string' && idPattern.test(x);
export const scopeTypes = ['committed', 'research', 'conditional', 'deferred', 'superseded'];
const goalStates = ['unmet', 'partial', 'achieved', 'needs_verification'];
const conditionKinds = ['user_input', 'requirements', 'observation', 'external_data', 'other'];
const conditionStates = ['met', 'unmet', 'unknown'];
const list = (value, valid) => Array.isArray(value) && value.every(valid);
const contextKeys = ['uses','foundation','limits','questions','approaches','tradeoffs'];
function goalContext(value) {
    if (value == null) return null;
    if (typeof value !== 'object' || Array.isArray(value) ||
        contextKeys.some(key => Object.hasOwn(value,key) && !list(value[key], nonempty))) {
        throw Error('invalid goal context');
    }
    const picked = Object.fromEntries(contextKeys.filter(key => value[key]?.length).map(key => [key, value[key]]));
    return Object.keys(picked).length ? picked : null;
}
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
    if (data.completionEvidence != null && !nonempty(data.completionEvidence)) throw Error('invalid completion evidence');
    if (data.relatedGoals != null && (!list(data.relatedGoals, validId)
        || new Set(data.relatedGoals).size !== data.relatedGoals.length)) throw Error('invalid related goals');
    const conditions = data.externalConditions ?? [];
    if (!list(conditions, x => x && validId(x.id) && conditionKinds.includes(x.kind) && nonempty(x.description)
        && conditionStates.includes(x.state) && (x.evidence == null || nonempty(x.evidence))
        && (x.state !== 'met' || nonempty(x.evidence))) ||
        new Set(conditions.map(x => x.id)).size !== conditions.length) throw Error('invalid external conditions');
    const scopeType = data.scopeType ?? 'committed';
    if (!scopeTypes.includes(scopeType)) throw Error('invalid scope type');
    const scopeItems = data.scopeItems ?? [];
    if (!list(scopeItems, x => x && nonempty(x.title) && scopeTypes.includes(x.type) &&
        goalStates.includes(x.state) && nonempty(x.note)) ||
        new Set(scopeItems.map(x => x.title)).size !== scopeItems.length) throw Error('invalid scope items');
    if (scopeItems.length && data.kind !== 'goal') throw Error('scope items belong to goals');
    if (data.context != null && data.kind !== 'goal') throw Error('context belongs to goals');
    const context = goalContext(data.context);
    const achievement = data.achievement;
    if (achievement != null && (data.kind !== 'goal' || !goalStates.includes(achievement.state) ||
        !nonempty(achievement.evidence) || !list(achievement.unmet, nonempty) ||
        !data.acceptance.length || (achievement.state === 'achieved' && achievement.unmet.length))) {
        throw Error('invalid goal achievement');
    }
    if (data.kind === 'goal' && (data.dependsOn.length || conditions.length)) throw Error('goals cannot have task prerequisites or external conditions');
    // Whitelist values; do not copy Issue narratives, accounts, or undisclosed metadata.
    return { id: data.id, title, kind: data.kind ?? 'task', area: data.area, status: data.status,
        parent: data.parent ?? null, relatedGoals: data.relatedGoals ?? [], dependsOn: data.dependsOn,
        externalConditions: conditions.map(({id, kind, description, state, evidence}) =>
            ({id, kind, description, state, ...(evidence ? {evidence} : {})})),
        purpose: data.purpose, acceptance: data.acceptance,
        links: data.links.map(({ label, url }) => ({ label, url })),
        uncertainty: data.uncertainty ?? '', completedAt: data.completedAt ?? null,
        ...(data.completionEvidence ? {completionEvidence: data.completionEvidence} : {}),
        ...(data.scopeType != null ? {scopeType} : {}),
        ...(context ? {context} : {}),
        ...(scopeItems.length ? {scopeItems: scopeItems.map(({title,type,state,note,context}) => {
            const picked = goalContext(context);
            return {title,type,state,note,...(picked ? {context:picked} : {})};
        })} : {}),
        ...(achievement ? {achievement: {state: achievement.state, evidence: achievement.evidence, unmet: achievement.unmet}} : {}) };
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
    const stateMismatch = terminal.has(task.status) !== (issue.state === 'closed') ||
        (task.status === 'done' && issue.state_reason != null && issue.state_reason !== 'completed') ||
        (task.status === 'canceled' && issue.state_reason != null && !['not_planned', 'duplicate'].includes(issue.state_reason));
    // V1 archived Issue imports use explicit linked evidence plus a scoped acceptance statement.
    // A date alone is not evidence, and a verified completion need not have a date.
    const missingCompletion = task.kind === 'task' && task.status === 'done'
        && (!task.acceptance.length || !task.links.length);
    return { ...task, issue: issue.number, url: `https://github.com/${repository}/issues/${issue.number}`,
        stateMismatch, missingCompletion };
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
            diagnostics.push(`${task.id}: Issue state or close reason conflicts with metadata.`);
            if (terminal.has(task.status)) task.status = task.missingCompletion ? 'unknown' : 'in_review';
        }
        if (task.missingCompletion) {
            invalid.add(task.id);
            task.status = 'unknown';
            diagnostics.push(`${task.id}: insufficient completion evidence; requires linked evidence and scoped acceptance.`);
        }
        if (task.parent && (!tasks.has(task.parent) ||
            (task.kind === 'goal' && tasks.get(task.parent).kind !== 'goal'))) {
            diagnostics.push(`${task.id}: missing or invalid parent ${task.parent}`);
            task.parent = null;
        }
        task.relatedGoals = task.relatedGoals.filter(id => {
            if (tasks.get(id)?.kind === 'goal' && id !== task.id && id !== task.parent) return true;
            diagnostics.push(`${task.id}: invalid related goal ${id}`);
            return false;
        });
        for (const dep of task.dependsOn) {
            if (!tasks.has(dep) || tasks.get(dep).kind === 'goal') diagnostics.push(`${task.id}: missing prerequisite or invalid goal reference ${dep}`);
        }
    }
    const completed = new Map();
    function satisfied(id) {
        if (completed.has(id)) return completed.get(id);
        const task = tasks.get(id);
        const result = Boolean(task && task.kind === 'task' && task.status === 'done' && !invalid.has(id)
            && task.dependsOn.every(satisfied));
        completed.set(id, result);
        return result;
    }
    const published = [...tasks.values()].map(({ stateMismatch, missingCompletion, ...task }) => {
        const blockingPrerequisites = task.dependsOn.filter(id => !satisfied(id));
        const unmet = task.externalConditions.some(c => c.state !== 'met');
        const readiness = task.kind === 'goal' || task.status !== 'planned' ? 'n_a' :
            invalid.has(task.id) || blockingPrerequisites.length ? 'blocked' : unmet ? 'conditional' : 'ready';
        return { ...task, parent: parentCycles.has(task.id) ? null : task.parent,
            blockingPrerequisites, readiness };
    }).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
    return { schemaVersion: 1, repository, generatedAt, tasks: published, diagnostics: diagnostics.sort() };
}
