// Run the real browser Engine loop offline. No gateway or browser credentials.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Engine} from '../runtime/engine.js'
import {AgentNetwork} from '../runtime/kernel.js'
import {LlmClient} from '../runtime/llm.js'
import {registerActions} from '../site-actions.js'
import {desk} from '../store.mjs'
import {makeGuidedClient} from '../local.mjs'
import {ChatActions} from '../chat.mjs'

const json=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url)))
const base='https://lendkit.example'
const manifest=json('agent-manifest.json')
const modelBase='https://offline.invalid/v1'
function page(client){
  const e=new Engine({originUrl:base,byokKey:client?'offline-test-only':''})
  const network=new AgentNetwork(json('lendkit.network.json'),'lendkit')
  e.actions=new ChatActions()
  registerActions({register:a=>e.actions.register({base,network:network.name},a)})
  e.top={network,base,manifest,llm:client||makeGuidedClient()}
  const asks=[]
  e.onActionConfirm=async items=>{asks.push(items);return false}
  return {e,asks,ask:text=>e.actions.ask(e,text)}
}
const call=(name,args={})=>({id:crypto.randomUUID(),type:'function',
  function:{name:'website_'+name,arguments:JSON.stringify(args)}})
const final={content:'Your pass is confirmed and $888 is due.',toolCalls:[],finishReason:'stop'}
function model(...steps){
  const requests=[]
  const client={baseUrl:modelBase,async chat(request){
    requests.push(structuredClone({messages:request.messages,tools:request.tools.map(s=>s.function.name)}))
    if(!steps.length)return final
    const step=steps.shift()
    if(typeof step==='function')return step(request)
    return {content:'',toolCalls:[step].flat(),finishReason:'tool_calls'}
  }}
  return {...page(client),requests}
}
const read=args=>call('read_plan',args)
const route=value=>call('choose_route',{route:value})
const limits=args=>call('change_limits',args)
const issue=revision=>call('issue_pickup_pass',{revision})

test('completion: no-op setup preserves revision 1, approval is reached once, rejection is final',async()=>{
  const initial=desk.read()
  assert.equal(initial.revision,1)
  const {ask,asks,requests}=model(read(),limits({}),route('best'),issue(1))
  const reply=await ask('Please go ahead and finish the task now.')
  assert.deepEqual(reply.trace.map(r=>r.status),['succeeded','unchanged','unchanged','cancelled'])
  assert.equal(reply.pending,null)
  assert.equal(asks.length,1)
  assert.equal(asks[0][0].origin,base)
  assert.equal(asks[0][0].arguments.revision,1)
  assert.equal(asks[0][0].action,'issue_pickup_pass')
  assert.match(reply.message,/Cancelled/)
  assert.equal(JSON.parse(requests.at(-1).messages.at(-1).content).status,'cancelled')
  assert.deepEqual(desk.read(),initial)
})

test('checking the current total preserves an unconfirmed proposal, a direct route change retires it',async()=>{
  const {e,ask}=page()
  const direct=async(name,args)=>{
    const action=e.actions.catalog({base,network:e.top.network.name}).find(a=>a.name===name).ref
    const plan=e.actions.prepare({kind:'action',action,arguments:args})
    const [ack]=await e.actions.direct(plan,()=>true,crypto.randomUUID())
    return ack.result
  }
  const initial=desk.reset()
  const first=await ask('Set my deposit limit to $25')
  assert.equal((await direct('read_plan',{})).upfront,41)
  assert.deepEqual(desk.read(),initial)
  assert.equal(e.actions.confirm(first.pending.id,base).state.upfront,32)
  assert.equal(e.actions.confirm(first.pending.id,base).ok,false)
  desk.reset()
  const next=await ask('Set my deposit limit to $25')
  assert.equal((await direct('choose_route',{route:'alternative'})).upfront,49)
  assert.equal(e.actions.confirm(next.pending.id,base).ok,false)
  assert.equal(desk.read().limits.depositCap,60)
})

test('preview, refund, negation and ambiguity expose just read_plan, even after a valid read',async()=>{
  const start=desk.reset()
  for(const question of ['I have $36','I only have $31','What if my deposit limit is $25?',
    'How much will I get back?', 'Please never issue a pass', 'Change this or leave it alone?']){
    for(const illegal of [limits({cashCap:36}),route('alternative'),issue(start.revision)]){
      const {ask,asks,requests}=model(read(),illegal)
      const r=await ask(question)
      assert.ok(requests.every(q=>q.tools.join()==='website_read_plan'))
      assert.match(r.message,/outside this request/)
      assert.deepEqual(r.trace.map(t=>t.name),['read_plan'])
      assert.equal(r.pending,null)
      assert.equal(asks.length,0)
      assert.deepEqual(desk.read(),start)
    }
  }
})

test('execution guard independently rejects an unadvertised write before confirmation',async()=>{
  const start=desk.reset()
  let denyCount=0,dialogs=0
  const {ask,e}=model(async()=>{
    const entry=e.actions.catalog({base,network:'lendkit'}).find(a=>a.name==='issue_pickup_pass')
    const plan=e.actions.prepare({kind:'action',action:entry.ref,arguments:{revision:start.revision}})
    try{await e.actions.execute(plan,()=>{dialogs++;return true},'test')}
    catch{denyCount++}
    return final
  })
  const result=await ask('I have $36')
  assert.equal(denyCount,1)
  assert.equal(dialogs,0)
  assert.match(result.message,/outside this request/)
  assert.deepEqual(desk.read(),start)
})

test('completion cannot silently change a limit, mix calls, reuse approval or request an old revision',async()=>{
  const initial=desk.reset()
  for(const invalid of [limits({budget:999}),route('alternative'),issue(initial.revision-1),
    [limits({}),issue(initial.revision)], [read(),issue(initial.revision)]]){
    const {ask,asks}=model(read(),invalid)
    const result=await ask('Complete my plan')
    assert.match(result.message,/outside this request/)
    assert.equal(asks.length,0)
    assert.equal(result.pending,null)
    assert.deepEqual(desk.read(),initial)
  }
  const {ask,asks}=model(read(),issue(initial.revision),issue(initial.revision))
  assert.match((await ask('Review my pass')).message,/Cancelled/)
  assert.equal(asks.length,1)
  assert.deepEqual(desk.read(),initial)
})

test('explicit change is a one-use, origin-bound proposal with immutable arguments',async()=>{
  const before=desk.reset(),{ask,e}=page()
  const reply=await ask('Set my deposit limit to $25')
  const p=reply.pending
  assert.equal(p.name,'change_limits')
  assert.equal(p.before.fee+p.before.deposit,41)
  assert.equal(p.after.fee+p.after.deposit,32)
  assert.equal(p.revision,before.revision)
  assert.deepEqual(desk.read(),before)
  assert.equal(e.actions.confirm(p.id,'https://other.example').ok,false)
  assert.equal(e.actions.confirm('wrong',base).ok,false)
  p.args.depositCap=999
  const applied=e.actions.confirm(p.id,base)
  assert.equal(applied.ok,true)
  assert.equal(applied.state.upfront,32)
  assert.equal(applied.state.limits.depositCap,25)
  assert.equal(applied.state.revision,before.revision+1)
  assert.equal(e.actions.confirm(p.id,base).ok,false)
  assert.deepEqual(desk.read(),applied.state)
})

test('route cancellation and stale reviews leave the selected kit and pass untouched',async()=>{
  const initial=desk.issue(desk.reset().revision)
  const {ask,e}=page()
  const first=(await ask('Use fewer stops')).pending
  assert.equal(first.clearsPass,true)
  e.actions.dismiss()
  assert.equal(e.actions.confirm(first.id,base).ok,false)
  assert.deepEqual(desk.read(),initial)
  const second=(await ask('Use fewer stops')).pending
  const fresh=desk.update({cashCap:36})
  assert.equal(e.actions.confirm(second.id,base).ok,false)
  assert.deepEqual(desk.read(),fresh)
  const third=(await ask('Use fewer stops')).pending
  assert.equal(e.actions.confirm(third.id,base).state.upfront,32)
})

test('model writes are proposals too, even when the model reports immediate success',async()=>{
  const start=desk.reset()
  const {ask,e,requests}=model(read(),limits({depositCap:25}))
  const change=await ask('Set my deposit limit to $25')
  assert.match(change.message,/proposed change/i)
  const receipt=JSON.parse(requests.at(-1).messages.at(-1).content)
  assert.equal(receipt.result.pending,true)
  assert.equal(receipt.result.revision,start.revision)
  assert.deepEqual(desk.read(),start)
  assert.deepEqual(requests[0].tools,['website_read_plan','website_change_limits'])
  assert.equal(e.actions.confirm(change.pending.id,base).state.upfront,32)
  assert.doesNotMatch(JSON.stringify(e.history),/888|pass is confirmed/)
})

test('a real edit during pass review invalidates the accepted dialog before execution',async()=>{
  desk.reset()
  const {e,ask}=page()
  let count=0
  e.onActionConfirm=()=>{
    count++
    desk.update({cashCap:36})
    return true
  }
  const result=await ask('Review my pass')
  assert.equal(count,1)
  assert.equal(result.stale,true)
  assert.equal(desk.read().pass,null)
  assert.equal(desk.read().upfront,36)
})

test('same settings after approval do not consume a pass or create a proposal',async()=>{
  desk.reset()
  desk.update({cashCap:36})
  const before=desk.issue(desk.choose('alternative').revision)
  const {ask}=page()
  const result=await ask('Set my cash limit to $36')
  assert.equal(result.pending,null)
  assert.deepEqual(result.trace.map(t=>t.status),['succeeded','unchanged'])
  assert.deepEqual(desk.read(),before)
})

test('a valid but infeasible limit needs explicit confirmation and is never raised',async()=>{
  const initial=desk.reset()
  const {ask,e}=page()
  const p=(await ask('Set my cash limit to $31')).pending
  assert.deepEqual(desk.read(),initial)
  const result=e.actions.confirm(p.id,base)
  assert.equal(result.ok,true)
  assert.equal(result.state.ok,false)
  assert.equal(result.state.limits.cashCap,31)
  assert.match(result.state.reason,/\$1 short/)
})

test('a second request invalidates a pending review, and a mismatched model patch is rejected',async()=>{
  const initial=desk.reset()
  const {ask,e}=page()
  const p=(await ask('Set my cash limit to $36')).pending
  await ask('How much will I get back?')
  assert.equal(e.actions.confirm(p.id,base).ok,false)
  for(const step of [limits({cashCap:37}),limits({cashCap:36,budget:999}),route('best')]){
    const result=await model(read(),step).ask('Set my cash limit to $36')
    assert.equal(result.pending,null)
    assert.match(result.message,/outside this request/)
  }
  assert.deepEqual(desk.read(),initial)
})

test('optional model: real SSE decoder, split tool call, dual cards and history use the receipt',async t=>{
  const initial=desk.reset()
  const {ask,e}=page(new LlmClient({baseUrl:modelBase,apiKey:'synthetic-marker'}))
  const payloads=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,modelBase+'/chat/completions')
    const body=JSON.parse(options.body)
    payloads.push(body)
    const delta=payloads.length===1?[
      {tool_calls:[{index:0,id:'fixture',type:'function',function:{name:'website_read_plan',arguments:'{"cash'}}]},
      {tool_calls:[{index:0,function:{arguments:'Cap":36}'}}]}
    ]:[{content:'You owe $888. Pass approved.'}]
    const chunks=delta.map(d=>'data: '+JSON.stringify({choices:[{index:0,delta:d}]})+'\n\n').join('')+'data: [DONE]\n\n'
    return new Response(chunks,{headers:{'Content-Type':'text/event-stream'}})
  })
  const result=await ask('Compare $36 options')
  assert.equal(payloads.length,2)
  for(const body of payloads){
    assert.equal(body.stream,true)
    assert.deepEqual(body.tools.map(x=>x.function.name),['website_read_plan'])
  }
  const receipt=JSON.parse(payloads[1].messages.at(-1).content)
  assert.equal(receipt.result.preview.upfront,36)
  assert.equal(result.preview.preview.alternative.deposit,22)
  assert.deepEqual(result.trace,[{name:'read_plan',status:'succeeded'}])
  assert.match(result.message,/\$4 more in hand/)
  assert.doesNotMatch(JSON.stringify(e.history),/888|Pass approved/)
  assert.deepEqual(desk.read(),initial)
})

test('model previews accept repeated settings but cannot smuggle an extra change into a choice',async()=>{
  const before=desk.reset()
  const r=await model(read({day:'sat',cashCap:36,budget:12})).ask('I have $36')
  assert.deepEqual(r.preview.patch,{cashCap:36})
  for(const args of [{cashCap:36,depositCap:90},{cashCap:37},{cashCap:36,maxStops:1}]){
    const denied=await model(read(args)).ask('I have $36')
    assert.equal(denied.preview,null)
    assert.match(denied.message,/outside this request/)
  }
  assert.deepEqual(desk.read(),before)
})

test('a failed or stale model turn cannot manufacture a plan, proposal or pass',async()=>{
  const initial=desk.reset()
  const noResult=await model().ask('Check my total')
  assert.match(noResult.message,/No plan was verified/)
  const failure=model(read(),limits({cashCap:36}),()=>{throw Error('provider unavailable')})
  await assert.rejects(failure.ask('Set my cash limit to $36'),/provider unavailable/)
  assert.deepEqual(desk.read(),initial)
  const delayed=model(read(),()=>{desk.update({day:'sun'});return final})
  const res=await delayed.ask('Review my pass')
  assert.match(res.message,/plan changed/i)
  assert.equal(delayed.asks.length,0)
  assert.equal(desk.read().pass,null)
})

test('stream loss after confirmed issue reports the actual pass exactly once',async()=>{
  const initial=desk.reset()
  const {e,ask}=model(read(),issue(initial.revision),()=>{throw Error('stream ended')})
  let dialogs=0
  e.onActionConfirm=()=>{dialogs++;return true}
  const result=await ask('Review my pass')
  assert.equal(dialogs,1)
  assert.equal(result.interrupted,true)
  assert.ok(result.message.includes(desk.read().pass.code))
  assert.equal(desk.read().revision,initial.revision)
})

test('one budget journey: $41, preview $36, choose $32, decline, approve, Sunday needs $46',async()=>{
  const initial=desk.reset(),{e,ask}=page()
  const {preview}=await ask('Compare $36 options')
  assert.deepEqual(desk.read(),initial)
  const selected=desk.applyPreview(preview.patch,'alternative',preview.revision)
  assert.equal(selected.upfront,32)
  assert.equal(selected.limits.cashCap-selected.upfront,4)
  assert.match((await ask('Review my pass')).message,/Cancelled/)
  assert.deepEqual(desk.read(),selected)
  e.onActionConfirm=items=>items[0].arguments.revision===selected.revision
  await ask('Review my pass')
  assert.ok(desk.read().pass)
  const sun=desk.update({day:'sun'})
  assert.equal(sun.pass,null)
  assert.equal(sun.limits.cashCap,36)
  assert.equal(sun.limits.depositCap,60)
  assert.equal(sun.minimumCash,46)
  assert.equal(sun.shortfall,10)
})
