import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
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

export async function loadCoverage(file) {
    const data=JSON.parse(await readFile(file,'utf8'));
    if(!data.parts)return data;
    if(!Array.isArray(data.parts)||!data.parts.length)throw Error('Invalid coverage parts');
    const seen=new Set(),rows=[];
    for(const part of data.parts){
        if(typeof part?.file !== 'string' || !/^[a-z][a-z0-9-]+\.json$/.test(part.file) || seen.has(part.file))
            throw Error('Invalid or duplicate coverage part');
        seen.add(part.file);
        const selected=JSON.parse(await readFile(resolve(dirname(file),part.file),'utf8'));
        if(!Array.isArray(selected)||selected.length!==part.count)throw Error('Coverage part count mismatch: '+part.file);
        rows.push(...selected);
    }
    return {...data,rows};
}

if (process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
    try {
        const [snap,catalog]=process.argv.slice(2);
        if(!snap||!catalog) throw Error('Usage: node scripts/check-coverage.mjs SNAPSHOT CATALOG');
        const input=await loadCoverage(catalog);
        const errs=verifyCoverage(input,JSON.parse(await readFile(snap,'utf8')));
        if(errs.length)throw Error(errs.join('\n'));
        console.log(`Scope coverage: ${input.rows.length} source requirements / candidates, all target references verified.`);
    } catch(e) {console.error(e.message);process.exitCode=1;}
}
