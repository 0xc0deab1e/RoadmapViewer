import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot } from './model.mjs';

const repoPattern = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const idPattern = /^[a-z0-9][a-z0-9-]{0,39}$/;
const validRepo = repo => typeof repo === 'string' && repoPattern.test(repo) &&
    !repo.endsWith('/.') && !repo.endsWith('/..');
const notPublic = () => Object.assign(Error('Repository is not a confirmed public Issues source'), {code:'NOT_PUBLIC'});

function client(repository, { token, fetchImpl = fetch } = {}) {
    if (!validRepo(repository)) throw Error('Invalid configured repository');
    const root = 'https://api.github.com/repos/' + repository;
    const headers = {Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
    async function request(url) {
        const read = access => fetchImpl(url, {headers:access ? {...headers,Authorization:`Bearer ${access}`} : headers,
            redirect:'error',signal:AbortSignal.timeout(25000)});
        let response = await read(token);
        // Repo-scoped workflow credentials can be denied across repositories. Anonymous access
        // is only a fallback for this explicitly configured source, which must prove it is public.
        if (token && [401,403,404,429].includes(response.status)) response = await read(null);
        if (!response.ok) throw Object.assign(Error(`GitHub API request failed (${response.status})`),{code:`HTTP_${response.status}`});
        return response;
    }
    async function confirmPublic() {
        const meta = await (await request(root)).json();
        if (meta.private !== false || meta.visibility !== 'public' ||
            meta.full_name?.toLowerCase() !== repository.toLowerCase() || meta.has_issues !== true) throw notPublic();
    }
    return {request, confirmPublic, root};
}

export async function collect(repository, options = {}) {
    const {request, confirmPublic, root} = client(repository, options);
    await confirmPublic();
    const issues = [];
    for (let page = 1; page <= 100; page++) {
        const response = await request(`${root}/issues?state=all&sort=created&direction=asc&per_page=100&page=${page}`);
        const batch = await response.json();
        if (!Array.isArray(batch) || batch.length > 100) throw Error('Unrecognized Issues response');
        issues.push(...batch);
        if (!/rel="next"/.test(response.headers.get('link') ?? '')) {
            await confirmPublic();
            const ids = issues.map(x => x.number);
            if (new Set(ids).size !== ids.length) throw Error('Issue listing changed during pagination');
            return buildSnapshot(repository, issues);
        }
    }
    throw Error('Pagination safety limit reached');
}

export function configOf(input) {
    const config = Array.isArray(input.projects) ? input :
        {defaultProject:'default', projects:[{id:'default',repository:input.repository}]};
    if (!config.projects.length || config.projects.length > 10 ||
        !config.projects.every(x => x && typeof x.id === 'string' && idPattern.test(x.id) && validRepo(x.repository)) ||
        new Set(config.projects.map(x => x.id)).size !== config.projects.length ||
        !config.projects.some(x => x.id === config.defaultProject)) throw Error('Invalid project configuration');
    return config;
}

// Only positive, fresh public confirmation permits looking for a prior snapshot.
export async function collectProjects(input, { previous = async () => null, ...options } = {}) {
    const config = configOf(input), snapshots = new Map(), projects = [], retired = [], failures = [];
    for (const {id,repository} of config.projects) {
        const path = `./data/${id}.json`;
        try {
            const snapshot = await collect(repository, options);
            snapshots.set(id, snapshot);
            projects.push({id,repository,snapshot:path,status:'ok',generatedAt:snapshot.generatedAt,error:null});
        } catch (problem) {
            let snapshot, confirmedPublic = false, refused = problem.code === 'NOT_PUBLIC';
            if (!refused) {
                try {
                    await client(repository, options).confirmPublic();
                    confirmedPublic = true;
                    const last = await previous(id, repository, id === config.defaultProject);
                    if (last?.schemaVersion === 1 && last.repository?.toLowerCase() === repository.toLowerCase()
                        && Array.isArray(last.tasks) && Array.isArray(last.diagnostics) &&
                        typeof last.generatedAt === 'string' && Number.isFinite(Date.parse(last.generatedAt))) snapshot = last;
                } catch (error) { refused = error.code === 'NOT_PUBLIC'; }
            }
            // Do not put API error internals into the public Pages manifest.
            const error = refused ? '공개 저장소 확인 실패: 스냅샷을 게시하지 않습니다.' :
                !confirmedPublic ? '공개 접근 여부를 확인하지 못했습니다.' : '최신 이슈 수집에 실패했습니다.';
            if (snapshot) snapshots.set(id,snapshot);
            if (refused) retired.push(id);
            failures.push({id,code:problem.code ?? 'COLLECTION_FAILED'});
            projects.push({id,repository,snapshot:snapshot ? path : null,status:snapshot ? 'stale' : 'error',
                generatedAt:snapshot?.generatedAt ?? null,error});
        }
    }
    return {index:{schemaVersion:1,defaultProject:config.defaultProject,projects},snapshots,retired,failures};
}

export function ensurePublishable({snapshots,retired}) {
    if (snapshots.size === 0 && retired.length === 0) {
        throw Error('No currently publishable snapshot; keeping the last deployment');
    }
}

async function save(path, data) {
    await mkdir(dirname(path), {recursive:true});
    const tmp = path + '.' + process.pid + '.tmp';
    await writeFile(tmp, JSON.stringify(data,null,2)+'\n', {flag:'wx'});
    await rename(tmp,path);
}

function previousReader(value) {
    if (!value) return async () => null;
    const u = new URL(value);
    if (u.protocol !== 'https:' || !/^[A-Za-z0-9-]+\.github\.io$/.test(u.hostname) || u.username ||
        u.password || u.port || u.search || u.hash || !u.pathname.endsWith('/')) throw Error('Invalid prior Pages endpoint');
    return async (id, _repository, isDefault) => {
        const candidates = [`data/${id}.json`, ...(isDefault ? ['roadmap.json'] : [])];
        for (const file of candidates) {
            const response = await fetch(new URL(file, u), {redirect:'error', signal:AbortSignal.timeout(10000)});
            if (response.ok) return response.json();
        }
        return null;
    };
}

async function cli() {
    const args = process.argv.slice(2);
    const config = configOf(JSON.parse(await readFile(new URL('../roadmap.config.json',import.meta.url),'utf8')));
    const options = {token:process.env.GITHUB_TOKEN};
    if (args.length && args[0] !== '--site') {
        const project = config.projects.find(x => x.id === config.defaultProject);
        const snapshot = await collect(project.repository, options);
        await save(resolve(args[0]), snapshot);
        console.log(`Published snapshot file: ${snapshot.tasks.length} tasks, ${snapshot.diagnostics.length} diagnostics`);
        return;
    }
    const site = resolve(args[1] ?? fileURLToPath(new URL('../site',import.meta.url)));
    const result = await collectProjects(config, {...options,previous:previousReader(process.env.ROADMAP_PREVIOUS_BASE)});
    const {index,snapshots} = result;
    for (const failure of result.failures) console.warn(`${failure.id}: ${failure.code}`);
    ensurePublishable(result);
    // Explicitly retired sources must be removed; never republish their data.
    await rm(join(site,'data'),{recursive:true,force:true});
    await rm(join(site,'roadmap.json'),{force:true});
    for (const [id,snapshot] of snapshots) await save(join(site,'data',id+'.json'), snapshot);
    const primary = snapshots.get(index.defaultProject);
    if (primary) await save(join(site,'roadmap.json'),primary);  // backwards compatible URL
    await save(join(site,'projects.json'),index);
    for (const p of index.projects) console.log(`${p.id}: ${p.status}, ${snapshots.get(p.id)?.tasks.length ?? 0} tasks, ${snapshots.get(p.id)?.diagnostics.length ?? 0} diagnostics`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    cli().catch(error => { console.error(error.message); process.exitCode=1; });
}
