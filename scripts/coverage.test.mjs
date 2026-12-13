import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyCoverage} from './check-coverage.mjs';

test('coverage rows need actual target, evidence and explicit justification for an exclusion',()=>{
    const snapshot={repository:'owner/repo',tasks:[{id:'G-TOP'},{id:'HISTORY'}]};
    const row={id:'TECH-1',domain:'tech',source:'https://github.com/owner/repo/blob/main/docs/ROADMAP.md',
        section:'Alternatives',item:'Evaluate fixed-step effects',disposition:'research',
        targets:['G-TOP','HISTORY'],evidence:'Finite experiment',uncertainty:'Production not established'};
    const base={schemaVersion:1,repository:'owner/repo'};
    assert.deepEqual(verifyCoverage({...base,rows:[row]},snapshot),[]);
    assert.match(verifyCoverage({...base,rows:[{...row,targets:['MISSING']}]},snapshot)[0],/unrecognized/);
    assert.match(verifyCoverage({...base,rows:[{...row,targets:[]}]},snapshot)[0],/exclusion reason/);
    assert.match(verifyCoverage({...base,rows:[row,row]},snapshot)[0],/Duplicate/);
    assert.deepEqual(verifyCoverage({...base,rows:[{...row,targets:[],exclusionReason:'Out of project scope'}]},snapshot),[]);
});
