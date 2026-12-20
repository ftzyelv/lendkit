import test from 'node:test'
import assert from 'node:assert/strict'
import {makeStore,desk} from '../store.mjs'
import {registerActions} from '../site-actions.js'
import {ActionRegistry} from '../runtime/actions.js'
import {AgentNetwork} from '../runtime/kernel.js'
import {readFileSync} from 'node:fs'
const get=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url)))
test('reference runtime loads the front agent and all website actions',()=>{
 const entry=get('agent-manifest.json').networks[0],c=get(entry.hocon)
 const net=new AgentNetwork(c,entry.name)
 assert.equal(net.findFrontMan(),entry.front_man)
 const scope={base:'https://lendkit.example',network:entry.name}
 const registry=new ActionRegistry()
 registerActions({register:a=>registry.register(scope,a)})
 const actions=registry.catalog(scope)
 assert.deepEqual(actions.map(a=>a.name).sort(),get('agent-manifest.json').actions.agentTools.sort())
 assert.equal(actions.filter(a=>a.effect==='irreversible').length,1)
})
test('old consent cannot issue a pass for a changed plan',()=>{
 const s=makeStore(), v=s.read().revision
 assert.equal(s.choose('alternative').selected.fee,9)
 assert.equal(s.issue(v).ok,false)
 const r=s.issue(s.read().revision)
 assert.equal(r.pass.plan.stops.length,1)
 assert.equal(s.update({budget:4}).pass,null)
 assert.equal(s.issue(s.read().revision).ok,false)
})
test('visitor and assistant see the same live inventory and limits',()=>{
 const a={};registerActions({register:action=>{a[action.name]=action}})
 assert.equal(a.read_plan.execute().upfront,41)
 assert.equal(a.change_limits.execute({depositCap:25}).selected.fee,10)
 assert.equal(desk.read().selected.deposit,22)
 assert.equal(desk.read().limits.depositCap,25)
 assert.equal(a.change_limits.execute({maxStops:7}).ok,false)
 assert.equal(a.change_limits.execute({day:'sun',budget:0}).ok,false)
 assert.equal(desk.read().limits.budget,0)
})
test('callers cannot modify inventory via state snapshots',()=>{
 const s=makeStore(), r=s.read()
 r.selected.items[0].fee=0;r.limits.tasks.length=0
 assert.equal(s.read().selected.fee,6)
 assert.equal(s.read().limits.tasks.length,3)
})
