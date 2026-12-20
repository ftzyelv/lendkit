import {serve} from '../serve.mjs'
import test from 'node:test'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {classify} from '../local.mjs'

test('both browser entry modules parse without a DOM or a provider key',()=>{
 for(const file of ['app.mjs','agent.mjs'])
  execFileSync(process.execPath,['--check',fileURLToPath(new URL('../'+file,import.meta.url))])
})

test('both discovery documents lead with the same read-only $36 example and supported prompts',()=>{
 const json=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'))
 const entry=json('agent-manifest.json').networks[0]
 const meta=json(entry.hocon).metadata
 assert.deepEqual(entry.sample_queries,meta.sample_queries)
 assert.equal(entry.description,meta.description)
 assert.deepEqual(classify(entry.sample_queries[0]),{op:'preview',patch:{cashCap:36}})
 for(const prompt of entry.sample_queries)assert.notEqual(classify(prompt).op,'unknown')
})

test('preview delivers all entry points, imported modules and JSON with correct types',async t=>{
 const server=serve().listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const origin='http://127.0.0.1:'+server.address().port
 const queue=new Set(['/', '/agent-manifest.json','/lendkit.network.json','/links.json','/site-actions.js'])
 for(const path of queue){
  const res=await fetch(origin+path)
  assert.equal(res.status,200,path)
  const type=res.headers.get('content-type')
  assert.equal(res.headers.get('access-control-allow-origin'),'*')
  if(path.endsWith('json')){assert.match(type,/json/);await res.json();continue}
  if(path.endsWith('js'))assert.match(type,/javascript/)
  const raw=await res.text()
  const matches=path==='/'?raw.matchAll(/(?:src|href)="(\.\/[^"]+)"/g):raw.matchAll(/^\s*import\s+.*?\s+from\s*["']([^"']+)["']/gm)
  for(const [,ref] of matches)if(ref.startsWith('./'))queue.add(new URL(ref,origin+path).pathname)
 }
 assert(queue.has('/agent.mjs') && queue.has('/runtime/engine.js'))
 assert.equal((await fetch(origin+'/tests/resources.test.mjs')).status,404)
})
