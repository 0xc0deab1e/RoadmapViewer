import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const text = x => typeof x === 'string' && x.trim().length > 0;
const https = x => {
    try {return new URL(x).protocol === 'https:';} catch {return false;}
};

export function verifyCoverage(catalog, snapshot) {
    const errors=[];
    if (!catalog || catalog.schemaVersion !== 1 || catalog.repository !== snapshot?.repository ||
        !Array.isArray(catalog.rows) || !catalog.rows.length || !Array.isArray(snapshot.tasks)) {
        return ['Catalog, project identity or snapshot is invalid'];
    }
    const ids=new Set(snapshot.tasks.map(t=>t.id)), seen=new Set();
    for (const [i,row] of catalog.rows.entries()) {
        if (!row || !['id','domain','source','section','item','disposition','evidence'].every(k=>text(row[k])) ||
            !https(row.source) || !Array.isArray(row.targets) || !row.targets.every(text) ||
            typeof row.uncertainty !== 'string') {
            errors.push('Malformed coverage row #'+(i+1));
            continue;
        }
        if (seen.has(row.id)) errors.push('Duplicate coverage ID '+row.id);
        seen.add(row.id);
        if (!row.targets.length && !text(row.exclusionReason)) errors.push(row.id+': needs a target or explicit exclusion reason');
        if (new Set(row.targets).size !== row.targets.length) errors.push(row.id+': duplicate target');
        for(const id of row.targets) if(!ids.has(id)) errors.push(row.id+': unrecognized target '+id);
    }
    return errors;
}

if (process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
    try {
        const [snap,catalog]=process.argv.slice(2);
        if(!snap||!catalog) throw Error('Usage: node scripts/check-coverage.mjs SNAPSHOT CATALOG');
        const input=JSON.parse(await readFile(catalog,'utf8'));
        const errs=verifyCoverage(input,JSON.parse(await readFile(snap,'utf8')));
        if(errs.length)throw Error(errs.join('\n'));
        console.log(`Scope coverage: ${input.rows.length} source requirements / candidates, all target references verified.`);
    } catch(e) {console.error(e.message);process.exitCode=1;}
}
