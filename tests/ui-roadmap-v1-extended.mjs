import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const pw=process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright';
const {chromium}=await import(pw);
const task=(id,title,status,dependsOn=[],extra={})=>({id,title,status,dependsOn,area:'engine',...extra});
const alphaInitial=[task('G','100번 실게임 목표','in_progress',[],{kind:'goal',acceptance:['독립 목표 기준'],
  achievement:{state:'partial',evidence:'현재 관측 두 건',unmet:['실게임 재검증']}}),
task('G2','탐색 기술', 'in_progress',[],{kind:'goal',parent:'G'}),
task('G3','연구 기법', 'in_progress',[],{kind:'goal',parent:'G2',scopeType:'research',scopeItems:[{title:'MCTS',type:'research',state:'needs_verification',note:'연구만 검토'}]}),
task('HIST','기존 탐색 연구 구현','done',[],{parent:'G3'}),
task('X','알파 구현','done',[],{parent:'G'}),
task('Y','외부 조건 검증','planned',['X'],{parent:'G',externalConditions:[{id:'obs',kind:'observation',description:'실제 화면 기록',state:'unmet'}]}),
task('Z','동시 차단 검증','planned',['Y'],{parent:'G',externalConditions:[{id:'input',kind:'user_input',description:'첨부 파일 입력',state:'unknown'}]})];
const betaInitial=[task('X','베타 아이디 동일','planned')];
let revision=1, fail=new Set(), calls=0, withholdBeta=false;
const dest= { '/RoadmapViewer/':['index.html','text/html;charset=utf-8'],
  '/RoadmapViewer/style.css':['style.css','text/css'], '/RoadmapViewer/app.mjs':['app.mjs','text/javascript'],
  '/RoadmapViewer/model.mjs':['model.mjs','text/javascript'] };
for (const f of ['roadmap.mjs','roadmap-view.mjs','roadmap.css','goal-context.mjs'])
  dest['/RoadmapViewer/'+f]=[f,f.endsWith('.css')?'text/css':'text/javascript'];
const stable=Date.now()-60000;
const stamp=rev=>new Date(stable+rev*1000).toISOString();
const json=(res,data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
const server=createServer(async(req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname;
  if(p.endsWith('/projects.json')) {
    calls++;return json(res,{schemaVersion:1,defaultProject:'alpha',projects:[
      {id:'alpha',repository:'sample/alpha',snapshot:'./data/alpha.json',status:'ok'},
      {id:'beta',repository:'sample/beta',snapshot:withholdBeta?null:'./data/beta.json',status:withholdBeta?'error':'ok'}
    ]});
  }
  const id=/\/data\/(alpha|beta)\.json$/.exec(p)?.[1];
  if(id) return fail.has(id)?json(res,{},503):json(res,{schemaVersion:1,repository:'sample/'+id,generatedAt:stamp(revision),
    tasks:id==='beta'?betaInitial:alphaInitial.concat(revision>1?[task('N','새로 발견한 작업','planned',[],{parent:'G'})]:[])});
  if(dest[p]){res.writeHead(200,{'Content-Type':dest[p][1]});return res.end(await readFile(new URL('../site/'+dest[p][0],import.meta.url)));}
  res.writeHead(404).end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const url='http://127.0.0.1:'+server.address().port+'/RoadmapViewer/';
  const page=await browser.newPage({viewport:{width:1320,height:860}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.locator('#roadmap-text').click();
  const tree=page.locator('#goal-tree');
  await tree.getByText('부분 달성',{exact:true}).waitFor();
  await tree.getByText('실게임 재검증',{exact:true}).waitFor();
  assert.equal(await tree.getByText('G2 · 탐색 기술',{exact:true}).count(),0);
  assert.equal(await tree.getByText('기존 탐색 연구 구현',{exact:false}).count(),0);
  await tree.getByRole('button',{name:'100번 실게임 목표 하위 목표'}).click();
  await tree.getByRole('button',{name:'탐색 기술 하위 목표'}).click();
  await tree.getByRole('button',{name:'G3 · 연구 기법',exact:true}).click();
  await page.locator('#detail').getByText('MCTS',{exact:true}).waitFor();
  await page.locator('#scope').selectOption('research');
  await tree.getByRole('button',{name:'G3 · 연구 기법',exact:true}).waitFor();
  await page.locator('#scope').selectOption('');
  await tree.locator('.goal-card').filter({has:page.getByRole('button',{name:'G3 · 연구 기법',exact:true})})
    .last().getByText('기여 작업 1개',{exact:true}).click();
  await tree.getByRole('button',{name:'HIST · 기존 탐색 연구 구현'}).click();
  await page.locator('#detail').getByRole('button',{name:'의존 관계에서 보기'}).click();
  await page.locator('#graph [data-task="HIST"]').waitFor();
  await page.locator('#detail').getByRole('button',{name:'상위 목표에서 보기'}).click();
  await page.locator('#roadmap-text').click();
  await tree.getByRole('button',{name:'G3 · 연구 기법',exact:true}).waitFor();
  await tree.getByRole('button',{name:'탐색 기술 하위 목표'}).click();

  await page.getByRole('button',{name:'조건부 착수',exact:true}).click();
  await page.locator('#listing [data-task=Y]').getByText('실제 화면 기록',{exact:true}).waitFor();
  await page.getByRole('button',{name:'선행 작업 대기',exact:true}).click();
  await page.locator('#listing [data-task=Z]').getByText(/선행: Y.*첨부 파일 입력/).waitFor();
  await page.locator('#listing [data-task=Z]').click();
  await page.locator('#detail').getByText('아직 완료되지 않은 선행 작업').waitFor();
  await page.locator('#detail').getByText(/미확인 · 사용자 입력 · 첨부 파일 입력/).waitFor();
  await page.getByRole('button',{name:'의존 관계',exact:true}).click();
  assert.equal(await page.locator('#canvas .arrow.highlight').count(),2);
  await page.locator('#search').fill('검증');
  await page.locator('#zoom-in').click();
  const zoom=await page.locator('#zoom-level').innerText();
  revision++;
  await page.locator('#refresh').click();
  await page.locator('#fresh[title="'+stamp(revision)+'"]').waitFor();
  assert.equal(await page.locator('#search').inputValue(),'검증');
  assert.equal(await page.locator('#zoom-level').innerText(),zoom);
  assert.match(page.url(),/#task=Z$/);
  assert.equal(await page.locator('#status option').count(),8);
  await page.getByRole('button',{name:'프로젝트 목표',exact:true}).click();
  await page.locator('#search').fill('');
  await tree.getByText('부분 달성',{exact:true}).waitFor();
  await tree.getByText('기여 작업 4개',{exact:true}).waitFor();
  await page.getByLabel('프로젝트',{exact:true}).selectOption('beta');
  await page.getByText('beta 로드맵',{exact:true}).waitFor();
  assert.equal(await page.locator('#canvas [data-task=X]').count(),1);
  await page.locator('#canvas [data-task=X]').click();
  await page.locator('#detail').getByText('베타 아이디 동일',{exact:true}).waitFor();
  assert.match(page.url(),/project=beta#task=X$/);
  fail.add('beta');
  await page.locator('#refresh').click();
  await page.getByText(/현재 조회 실패 · 이전 스냅샷/).waitFor();
  await page.locator('#detail').getByText('베타 아이디 동일',{exact:true}).waitFor();
  await page.getByLabel('프로젝트',{exact:true}).selectOption('alpha');
  await page.getByText('alpha 로드맵',{exact:true}).waitFor();
  await tree.getByText('부분 달성',{exact:true}).waitFor();
  assert.equal(await page.locator('#detail').getByText('베타 아이디 동일',{exact:true}).count(),0);
  const prior=calls;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert.equal(calls,prior);
  const mobile=await browser.newPage({viewport:{width:390,height:820},isMobile:true,deviceScaleFactor:2,hasTouch:true});
  await mobile.goto(url+'?project=beta#task=X');
  await mobile.getByText('로드맵을 불러오지 못했습니다.',{exact:false}).waitFor();
  fail.delete('beta');
  await mobile.locator('#refresh').click();
  await mobile.locator('#detail').getByText('베타 아이디 동일',{exact:true}).waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  withholdBeta=true;
  await mobile.locator('#refresh').click();
  await mobile.getByText(/프로젝트 스냅샷을 게시할 수 없습니다/).waitFor();
  assert.equal(await mobile.locator('#explorer').isVisible(),false);
  assert.equal(await mobile.evaluate(()=>[...Object.keys(localStorage)].some(key=>key.endsWith(':beta:sample/beta'))),false);
  assert.deepEqual(errors,[]);
  console.log('Chromium: goal criteria independent of task counts; conditional+blocked reasons; refresh preservation, project IDs/cache, offline recovery, mobile.');
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
