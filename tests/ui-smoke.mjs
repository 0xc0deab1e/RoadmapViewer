// Run: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_PATH=/path/to/chromium node tests/ui-smoke.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const pw = process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright';
const { chromium } = await import(pw);
const t = (id,title,status,dependsOn,extra={})=>({id,title,area:'Engine',status,dependsOn, ...extra});
const snapshot = {
  schemaVersion:1, repository:'example/demo', generatedAt:new Date().toISOString(),
  tasks:[
    t('A1','기본 엔진','done',[]),
    t('A2','실행 분석','planned',['A1'],{issue:42,url:'https://github.com/example/demo/issues/42',
      parent:'A1',purpose:'스냅샷 테스트',acceptance:['결과 표시'],uncertainty:['실게임 미확인'],
      links:[{label:'PR #7',url:'https://github.com/example/demo/pull/7'},{label:'거부해야 하는 링크',url:'javascript:throw 1'}]}),
    t('A3','후속 기능','planned',['A2']),
    t('O1','운영 지침','planned',[],{area:'Ops'}),
    t('O2','이력 재확인','on_hold',[],{area:'Ops',holdReason:'재현 입력 없음'}),
    t('X1','누락 샘플','planned',['MISSING'],{area:'Ops'}),
  ],
  diagnostics:['합성 데이터 진단'],
};
const dispatch = {
  '/RoadmapViewer/':['index.html','text/html;charset=utf-8'],
  '/RoadmapViewer/style.css':['style.css','text/css'],
  '/RoadmapViewer/app.mjs':['app.mjs','text/javascript'],
  '/RoadmapViewer/model.mjs':['model.mjs','text/javascript'],
};
for (const f of ['roadmap.mjs','roadmap-view.mjs','roadmap.css','goal-context.mjs'])
  dispatch['/RoadmapViewer/'+f]=[f,f.endsWith('.css')?'text/css':'text/javascript'];
let unavailable=false;
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/RoadmapViewer/roadmap.json'){
    res.writeHead(unavailable?503:200,{'Content-Type':'application/json'});
    res.end(JSON.stringify(snapshot));return;
  }
  const file=dispatch[path];
  if(!file){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':file[1]});
  res.end(await readFile(new URL('../site/'+file[0],import.meta.url)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const errors=[];
  const desktop=await browser.newPage({viewport:{width:1280,height:850}});
  desktop.on('pageerror',e=>errors.push(e.message));
  const url='http://127.0.0.1:'+server.address().port+'/RoadmapViewer/';
  await desktop.goto(url);
  await desktop.locator('.node[data-task=A2]').waitFor();
  assert.equal(await desktop.locator('.arrow').count(),2);
  const before=await desktop.locator('#zoom-level').textContent();
  await desktop.getByRole('button',{name:'확대'}).click();
  assert.notEqual(await desktop.locator('#zoom-level').textContent(),before);
  await desktop.locator('.node[data-task=A2]').click();
  assert.match(await desktop.locator('#detail').innerText(),/선행 작업.*A1/s);
  assert.match(await desktop.locator('#detail').innerText(),/후속 작업.*A3/s);
  assert.equal(await desktop.getByRole('link',{name:'Issue #42 ↗'}).getAttribute('href'),'https://github.com/example/demo/issues/42');
  assert.equal(await desktop.getByText('거부해야 하는 링크').count(),0);
  await desktop.getByRole('button',{name:/▾ Engine/}).click();
  assert.equal(await desktop.locator('.node[data-task=A2]').count(),0);
  await desktop.getByRole('button',{name:/▸ Engine/}).click();
  await desktop.locator('#search').fill('#42');
  assert.equal(await desktop.locator('.node').count(),1);
  await desktop.locator('#search').fill('');
  await desktop.locator('#hide-done').check();
  assert.equal(await desktop.locator('.node[data-task=A1]').count(),0);
  await desktop.locator('#hide-done').uncheck();
  await desktop.locator('#area').selectOption('Ops');
  assert.equal(await desktop.locator('.node').count(),3);
  await desktop.locator('#area').selectOption('');
  await desktop.locator('#status').selectOption('on_hold');
  assert.equal(await desktop.locator('.node').count(),1);
  await desktop.locator('#status').selectOption('');
  await desktop.getByRole('button',{name:'착수 가능',exact:true}).click();
  assert.deepEqual(await desktop.locator('#listing [data-task]').evaluateAll(ns=>ns.map(n=>n.dataset.task)),['A2','O1']);
  await desktop.getByRole('button',{name:'선행 작업 대기',exact:true}).click();
  assert.deepEqual(await desktop.locator('#listing [data-task]').evaluateAll(ns=>ns.map(n=>n.dataset.task)),['A3','X1']);
  const mobile=await browser.newPage({viewport:{width:390,height:820},isMobile:true,deviceScaleFactor:2,hasTouch:true});
  mobile.on('pageerror',e=>errors.push(e.message));
  await mobile.goto(url);
  await mobile.locator('.work-item[data-task=A2]').waitFor();
  assert.equal(await mobile.getByRole('button',{name:'상태 보드'}).getAttribute('aria-pressed'),'true');
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  await mobile.locator('.work-item[data-task=A2]').tap();
  assert.match(await mobile.locator('#detail').innerText(),/스냅샷 테스트/);
  await mobile.reload();
  await mobile.getByRole('link',{name:'Issue #42 ↗'}).waitFor();
  unavailable=true;
  await desktop.reload();
  await desktop.getByText(/현재 조회 실패 · 이전 스냅샷/).waitFor();
  const fresh=await browser.newPage();
  await fresh.goto(url);
  await fresh.getByRole('button',{name:'다시 시도'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Chromium desktop + mobile: graph arrows, zoom, group folding, board, search, filters, queues, issue details/deep-link and cache/error fallbacks passed.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
