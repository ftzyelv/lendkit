import test from 'node:test'
import assert from 'node:assert/strict'
import {directRoute,providers,verifyDestination} from '../providers.mjs'
import {LlmClient} from '../runtime/llm.js'
import {OtariConnect} from '../runtime/otari-connect.js'
import {selectTopRouter} from '../runtime/engine.js'
import {readFileSync} from 'node:fs'
const manifest=JSON.parse(readFileSync(new URL('../agent-manifest.json',import.meta.url)))
const self='https://lendkit.example'
const custom='https://other.example/api/v1'
const marker='offline-test-marker'
const resolve=(name,base=custom,key=marker,model=providers[name]?.model||'example-model')=>directRoute(name,key,model,base,self)
for(const [name,base,key] of [
 ['otari',OtariConnect.ROUTER,OtariConnect.KEY_PREFIX+marker],
 ['otari',OtariConnect.EU_ROUTER,OtariConnect.EU_KEY_PREFIX+marker],
 ['openai','https://api.openai.com/v1','sk-proj-'+marker],
 ['anthropic','https://api.anthropic.com/v1','sk-ant-'+marker],
 ['custom',custom,marker]
]){
 test('stream and check destination offline for '+new URL(base).host,async t=>{
  const route=resolve(name,custom+'/',key)
  assert.equal(route.routerOverride,base)
  const router=selectTopRouter(manifest,route.routerOverride,key,route.modelOverride)
  const client=new LlmClient({...router,apiKey:key})
  verifyDestination({top:{llm:client},userRouter:router},route)
  const seen=[]
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const payload=JSON.parse(opts.body)
   seen.push(url)
   assert.equal(opts.headers.Authorization,'Bearer '+key)
   assert.ok(!url.includes(marker))
   assert.equal(payload.model,route.modelOverride)
   assert.ok(payload.stream)
   assert.equal(payload.tools[0].function.name,'website_read_plan')
   if(name==='anthropic')assert.equal(opts.headers['anthropic-dangerous-direct-browser-access'],'true')
   const row=JSON.stringify({model:payload.model,choices:[{delta:{content:'Example reply'},finish_reason:'stop'}]})
   return new Response('data: '+row+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}})
  })
  const reply=await client.chat({model:route.modelOverride,messages:[{role:'user',content:'Read my plan'}],tools:[{type:'function',function:{name:'website_read_plan'}}]})
  assert.equal(reply.content,'Example reply')
  assert.deepEqual(seen,[base+'/chat/completions'])
 })
}
test('reject unsafe targets, changed routes, invalid settings and provider mismatch',()=>{
 for(const url of [self+'/v1','', 'http://other.example','https://u:p@other.example',custom+'?query',custom+'#part',custom+'/chat/completions'])
  assert.throws(()=>resolve('custom',url))
 for(const key of ['',marker,'a b','demo','sk-proj-'+marker,'sk-ant-'+marker])assert.throws(()=>resolve('otari',custom,key))
 assert.throws(()=>resolve('openai',custom,OtariConnect.KEY_PREFIX+marker))
 assert.throws(()=>resolve('custom',custom,marker,''))
 assert.throws(()=>verifyDestination({top:{llm:{baseUrl:custom}},userRouter:{baseUrl:custom}},resolve('openai',custom,'sk-proj-'+marker)))
})