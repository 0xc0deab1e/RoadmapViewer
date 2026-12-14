import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const module=process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright';
const {chromium}=await import(module);
const filename=process.env.ROADMAP_SNAPSHOT??new URL('../site/roadmap.json',import.meta.url);
const snapshot=JSON.parse(await readFile(filename,'utf8'));
const work=snapshot.tasks.filter(x=>x.kind!=='goal').length;
const assets={'/RoadmapViewer/':['index.html','text/html'],'/RoadmapViewer/style.css':['style.css','text/css'],
 '/RoadmapViewer/app.mjs':['app.mjs','text/javascript'],'/RoadmapViewer/model.mjs':['model.mjs','text/javascript']};
for (const f of ['roadmap.mjs','roadmap-view.mjs','roadmap.css','goal-context.mjs'])
  assets['/RoadmapViewer/'+f]=[f,f.endsWith('.css')?'text/css':'text/javascript'];
const server=createServer(async (req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/RoadmapViewer/roadmap.json') {res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(snapshot));return;}
  const asset=assets[path];
  if(!asset){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':asset[1]+';charset=utf-8'});res.end(await readFile(new URL('../site/'+asset[0],import.meta.url)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const url='http://127.0.0.1:'+server.address().port+'/RoadmapViewer/';
  const desktop=await browser.newPage({viewport:{width:1380,height:900}});
  const errors=[];desktop.on('pageerror',e=>errors.push(e.message));
  await desktop.goto(url);
  await desktop.getByRole('button',{name:'의존 관계',exact:true}).click();
  await desktop.locator('#canvas .node').first().waitFor();
  assert.equal(await desktop.locator('#canvas .node').count(),work);
  await desktop.locator('#search').fill(snapshot.tasks.find(x=>x.issue===114)?.id??snapshot.tasks.find(x=>x.kind!=='goal').id);
  await desktop.locator('#canvas .node').first().click();
  assert.ok(await desktop.locator('#detail a[href*="/issues/"]').count());
  const mobile=await browser.newPage({viewport:{width:390,height:820},isMobile:true,deviceScaleFactor:2,hasTouch:true});
  mobile.on('pageerror',e=>errors.push(e.message));
  await mobile.goto(url);
  await mobile.getByRole('button',{name:'상태 보드',exact:true}).click();
  assert.equal(await mobile.locator('#listing .work-item').count(),work);
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log('Chromium: rendered '+work+' real work nodes and their graph, actual GitHub issue details, mobile board.');
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
