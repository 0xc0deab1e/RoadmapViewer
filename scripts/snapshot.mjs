import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot } from './model.mjs';

export async function collect(repository, { token, fetchImpl = fetch } = {}) {
    if (typeof repository !== 'string' || !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
        repository.endsWith('/.') || repository.endsWith('/..')) throw Error('Invalid configured repository');
    const root = 'https://api.github.com/repos/' + repository;
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}) };
    async function request(url) {
        const response = await fetchImpl(url, { headers, redirect: 'error', signal: AbortSignal.timeout(25000) });
        if (!response.ok) throw Error(`GitHub API request failed (${response.status})`);
        return response;
    }
    async function confirmPublic() {
        const meta = await (await request(root)).json();
        if (meta.private !== false || meta.visibility !== 'public' ||
            meta.full_name?.toLowerCase() !== repository.toLowerCase() || meta.has_issues !== true) {
            throw Error('Refusing to collect: enable Issues on the explicitly configured public repository');
        }
    }
    await confirmPublic();
    const issues = [];
    for (let page = 1; page <= 100; page++) {
        const response = await request(`${root}/issues?state=all&sort=created&direction=asc&per_page=100&page=${page}`);
        const batch = await response.json();
        if (!Array.isArray(batch) || batch.length > 100) throw Error('Unrecognized issues response');
        issues.push(...batch);
        const more = /rel="next"/.test(response.headers.get('link') ?? '');
        if (!more) {
            await confirmPublic();
            const ids = issues.map(x => x.number);
            if (new Set(ids).size !== ids.length) throw Error('Issue listing changed during pagination. Retry next refresh.');
            return buildSnapshot(repository, issues);
        }
    }
    throw Error('Pagination safety limit reached. The last successful snapshot remains untouched.');
}

async function cli() {
    const config = JSON.parse(await readFile(new URL('../roadmap.config.json', import.meta.url), 'utf8'));
    const target = resolve(process.argv[2] ?? fileURLToPath(new URL('../site/roadmap.json', import.meta.url)));
    const snapshot = await collect(config.repository, { token: process.env.GITHUB_TOKEN });
    await mkdir(dirname(target), { recursive: true });
    const temporary = target + '.' + process.pid + '.tmp';
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' });
    await rename(temporary, target);
    console.log(`Published snapshot file: ${snapshot.tasks.length} tasks, ${snapshot.diagnostics.length} diagnostics`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    cli().catch(error => { console.error(error.message); process.exitCode = 1; });
}
