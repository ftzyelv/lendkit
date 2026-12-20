import test from 'node:test'
import assert from 'node:assert/strict'
import {desk,defaults} from '../store.mjs'
import {registerActions} from '../site-actions.js'
import {ActionRegistry} from '../runtime/actions.js'
const scope={base:'https://lendkit.example/',network:'lendkit'}
const actions=new ActionRegistry()
registerActions({register:def=>actions.register(scope,def)})
function call(name,args={},ok=()=>true){
 const action=actions.catalog(scope).find(a=>a.name===name).ref
 return actions.execute(actions.prepare({kind:'action',action,arguments:args}),ok,'sample')
}
test('free tool path uses all four runtime actions, rejects a declined pass and invalidates an approved pass',async()=>{
 desk.update(defaults())
 assert.equal((await call('read_plan'))[0].result.upfront,41)
 assert.equal((await call('choose_route',{route:'alternative'}))[0].result.upfront,49)
 const r=(await call('change_limits',{depositCap:25}))[0].result
 assert.equal(r.upfront,32)
 assert.equal(await call('issue_pickup_pass',{revision:r.revision},()=>false),null)
 assert.equal(desk.read().pass,null)
 const ack=await call('issue_pickup_pass',{revision:r.revision},items=>items.length===1&&items[0].effect==='irreversible'&&items[0].action==='issue_pickup_pass'&&items[0].arguments.revision===r.revision)
 assert.ok(ack[0].result.pass)
 assert.equal(desk.update({day:'sun'}).pass,null)
 assert.equal((await call('issue_pickup_pass',{revision:r.revision}))[0].result.ok,false)
})
test('the direct tool path preserves the cap on failure and never enlarges it on its own',async()=>{
 desk.update(defaults())
 const s=(await call('change_limits',{day:'sun',depositCap:25}))[0].result
 assert.equal(s.ok,false)
 assert.match(s.reason,/\$34/)
 assert.equal(desk.read().limits.depositCap,25)
 assert.throws(()=>call('change_limits',{depositCap:-1}))
})
