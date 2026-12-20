import test from 'node:test'
import assert from 'node:assert/strict'
import {makeStore,defaults} from '../store.mjs'

function confirmedAlternative(){
 const s=makeStore()
 const choice=s.choose('alternative')
 const original=s.issue(choice.revision)
 assert.equal(original.upfront,49)
 assert.ok(original.pass)
 return {s,original}
}

test('same settings, permutations and duplicate tasks keep the same route and pass',()=>{
 const {s,original}=confirmedAlternative()
 let count=0
 s.subscribe(()=>count++)
 for(const patch of [{day:'sat'},{maxStops:2},{budget:12},{depositCap:60},defaults(),
    {tasks:['assemble','move','move','protect']}])assert.deepEqual(s.update(patch),original)
 assert.deepEqual(s.restoreLimits(),original)
 assert.equal(count,0)
})

test('invalid updates are refused without invalidating the existing pickup pass',()=>{
 const {s,original}=confirmedAlternative()
 for(const patch of [{},{other:true},{budget:-1},{day:'fri'},{tasks:['move','unknown']},{tasks:Array(2)}]){
  assert.equal(s.update(patch).ok,false)
  assert.deepEqual(s.read(),original)
 }
})

test('an actual task change canonicalizes the set and invalidates the previous approval once',()=>{
 const {s,original}=confirmedAlternative()
 let count=0
 s.subscribe(()=>count++)
 const tasks=['clean','clean','move']
 const changed=s.update({tasks})
 tasks.push('protect')
 assert.deepEqual(s.read().limits.tasks,['move','clean'])
 assert.equal(changed.revision,original.revision+1)
 assert.equal(changed.route,'best')
 assert.equal(changed.pass,null)
 assert.equal(s.issue(original.revision).ok,false)
 assert.deepEqual(s.update({tasks:['move','clean']}),changed)
 assert.equal(count,1)
})

test('explicit reset clears a confirmed alternative even with default limits',()=>{
 const {s,original}=confirmedAlternative()
 const fresh=s.reset()
 assert.deepEqual(fresh.limits,defaults())
 assert.equal(fresh.route,'best')
 assert.equal(fresh.upfront,41)
 assert.equal(fresh.pass,null)
 assert.equal(fresh.revision,original.revision+1)
 assert.equal(s.issue(original.revision).ok,false)
})

test('restoreLimits keeps Sunday and selected tasks even when no tasks are selected',()=>{
 for(const tasks of [['clean'],[]]){
  const s=makeStore()
  const blocked=s.update({tasks,day:'sun',maxStops:1,budget:0,depositCap:0})
  assert.equal(blocked.ok,false)
  const restored=s.restoreLimits()
  assert.deepEqual(restored.limits,{...defaults(),tasks,day:'sun'})
  assert.equal(restored.revision,blocked.revision+1)
  assert.equal(restored.ok,tasks.length>0)
  assert.deepEqual(s.reset().limits,defaults())
 }
})

test('applying either preview route emits exactly one state and repeats preserve a new pass',()=>{
 for(const [route,total] of [['best',36],['alternative',32]]){
  const s=makeStore(),initial=s.issue(s.read().revision),updates=[]
  s.subscribe(state=>updates.push(state))
  const patch={cashCap:36}
  const applied=s.applyPreview(patch,route,initial.revision)
  assert.equal(applied.ok,true)
  assert.equal(applied.upfront,total)
  assert.equal(applied.revision,initial.revision+1)
  assert.equal(applied.route,route)
  assert.equal(applied.pass,null)
  assert.deepEqual(updates,[applied])
  assert.deepEqual(s.read(),applied)
  const confirmed=s.issue(applied.revision)
  updates.length=0
  assert.deepEqual(s.applyPreview(patch,route,confirmed.revision),confirmed)
  assert.deepEqual(updates,[])
  const other=route==='best'?'alternative':'best'
  const switched=s.applyPreview(patch,other,confirmed.revision)
  assert.equal(switched.upfront,route==='best'?32:36)
  assert.equal(switched.pass,null)
  assert.equal(switched.revision,confirmed.revision+1)
  assert.deepEqual(updates,[switched])
 }
})

test('an expired, invalid, infeasible or unavailable preview cannot change a confirmed plan',()=>{
 const {s,original}=confirmedAlternative()
 const v=original.revision
 let count=0
 s.subscribe(()=>count++)
 for(const [patch,route,revision] of [
  [{cashCap:36},'best',v-1],[{cashCap:36},'best',undefined],
  [{cashCap:36},'unknown',v],[{cashCap:36},undefined,v],[{cashCap:35},'alternative',v],
  [{cashCap:31},'best',v],[{cashCap:0},'best',v],[{tasks:[]},'best',v],
  [{cashCap:'36'},'best',v],[{cashCap:1000},'best',v],[{cashCap:36,unexpected:true},'best',v],
  [{},'best',v],[null,'best',v]
 ]){
  const result=s.applyPreview(patch,route,revision)
  assert.equal(result.ok,false)
  assert.ok(result.reason)
  assert.deepEqual(s.read(),original)
 }
 assert.equal(count,0)
})
