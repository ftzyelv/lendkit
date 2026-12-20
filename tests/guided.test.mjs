import test from 'node:test'
import assert from 'node:assert/strict'
import {desk} from '../store.mjs'
import {makeGuidedClient} from '../local.mjs'
import {registerActions} from '../site-actions.js'
import {ActionRegistry} from '../runtime/actions.js'
const scope={base:'https://lendkit.example/',network:'lendkit'}
const registry=new ActionRegistry()
registerActions({register:a=>registry.register(scope,a)})
const actions=registry.catalog(scope)
async function ask(q,allow=false,onPreview){
 const llm=makeGuidedClient(undefined,onPreview),messages=[{role:'user',content:q}]
 const trace=[]
 for(let i=0;i<4;i++){
  const r=await llm.chat({messages,tools:actions.map(a=>({function:{...a,name:'website_'+a.name}}))})
  if(!r.toolCalls.length)return {text:r.content,trace}
  const fn=r.toolCalls[0].function, args=JSON.parse(fn.arguments)
  const action=actions.find(a=>'website_'+a.name===fn.name)
  trace.push(action.name)
  const result=await registry.execute(registry.prepare({kind:'action',action:action.ref,arguments:args}),items=>items[0].effect!=='irreversible'||allow,'local-demo')
  messages.push({role:'tool',name:fn.name,content:JSON.stringify(result?.[0]||{status:'cancelled'})})
 }
 throw Error('Loop')
}
test('preview, apply, deny, approve, invalidate',async()=>{
 const initial=desk.reset()
 const preview=await ask('What if my deposit limit is $25?')
 assert.deepEqual(preview.trace,['read_plan'])
 assert.match(preview.text,/\$32.*\$4 more in fees, \$13 less on hold, \$9 less upfront/)
 assert.deepEqual(desk.read(),initial)
 assert.deepEqual((await ask('Set my deposit limit to $25')).trace,['read_plan','change_limits'])
 assert.equal(desk.read().upfront,32)
 assert.match((await ask('Review my pass')).text,/Cancelled/)
 assert.equal(desk.read().pass,null)
 assert.match((await ask('Review my pass',true)).text,/Demo pass LK-/)
 const ticket=desk.read()
 assert.match((await ask('What if Sunday?')).text,/\$34/)
 assert.deepEqual(desk.read(),ticket)
 desk.update({day:'sun'})
 assert.equal(desk.read().pass,null)
 assert.equal(desk.read().limits.depositCap,25)
})
test('negated or ambiguous changes stay read-only',async()=>{
 const initial=desk.reset()
 for(const input of ['Never issue a demo pass','Do not set my deposit limit to $25','Set my deposit to $9999','Set my fee limit to -1','Apply $0.15 deposit','What if my deposit limit is $20?','Check my total']){
  const r=await ask(input)
  assert.deepEqual(r.trace,['read_plan'])
  assert.deepEqual(desk.read(),initial)
 }
})
test('all four website tools are available through guided chat',async()=>{
 desk.reset()
 assert.match((await ask('Use fewer stops')).text,/\$49/)
 assert.match((await ask('Choose lowest fee')).text,/\$41/)
 assert.match((await ask('How much extra for just one stop?')).text,/\$49/)
 assert.equal(desk.read().upfront,41)
 assert.match((await ask('Set my fee limit to $5')).text,/\$6/)
 assert.equal(desk.read().limits.budget,5)
})
test('a preview of unchanged settings matches applying them to a confirmed one-stop alternative',async()=>{
 desk.reset()
 await ask('Use fewer stops')
 await ask('Review my pass',true)
 const confirmed=desk.read()
 assert.ok(confirmed.pass)
 for(const q of ['What if my deposit limit is $60?','What if Saturday?','What if my fee limit is $12?']){
  const r=await ask(q)
  assert.deepEqual(r.trace,['read_plan'])
  assert.match(r.text,/\$49 at pickup.*1 stop.*Same fee and deposit/)
  assert.deepEqual(desk.read(),confirmed)
 }
 assert.match((await ask('Set my deposit limit to $60')).text,/\$49 at pickup.*1 stop/)
 assert.deepEqual(desk.read(),confirmed)
 assert.match((await ask('What if my deposit limit is $59?')).text,/\$41 at pickup.*2 stops.*\$8 less upfront/)
 assert.deepEqual(desk.read(),confirmed)
 assert.match((await ask('Set my deposit limit to $59')).text,/\$41 at pickup.*2 stops/)
 assert.equal(desk.read().pass,null)
})
test('asking for a single stop again acknowledges either one-stop route without a write',async()=>{
 for(const [setup,total] of [['Use fewer stops',49],['Set my deposit limit to $25',32]]){
  desk.reset()
  await ask(setup)
  await ask('Review my pass',true)
  const confirmed=desk.read()
  assert.ok(confirmed.pass)
  for(const q of ['Use one stop','Use fewer stops']){
   const r=await ask(q)
   assert.deepEqual(r.trace,['read_plan'])
   assert.match(r.text,/Already one stop/)
   assert.ok(r.text.includes('$'+total+' at pickup'))
   assert.deepEqual(desk.read(),confirmed)
  }
 }
})
test('a statement of available cash only previews, and an explicit cash limit applies independently',async()=>{
 desk.reset()
 await ask('Review my pass',true)
 const original=desk.read()
 assert.equal(original.limits.cashCap,999)
 assert.equal(original.upfront,41)
 for(const q of ['Can I move with $35 in cash?','I only have $35','What if my cash limit is $35?']){
  const r=await ask(q)
  assert.deepEqual(r.trace,['read_plan'])
  assert.match(r.text,/Preview only.*\$32 at pickup.*\$10 fee.*\$22 refundable.*1 stop.*\$3 left from \$35/)
  assert.deepEqual(desk.read(),original)
 }
 const applied=await ask('Set my cash limit to $35')
 assert.deepEqual(applied.trace,['read_plan','change_limits'])
 assert.match(applied.text,/Current plan.*\$32 at pickup.*\$3 left from \$35/)
 assert.deepEqual(desk.read().limits,{...original.limits,cashCap:35})
 assert.equal(desk.read().pass,null)
 await ask('Review my pass',true)
 const confirmed=desk.read()
 assert.match((await ask('I only have $35')).text,/Same fee and deposit/)
 await ask('Set my cash limit to $35')
 assert.deepEqual(desk.read(),confirmed)
 assert.match((await ask('I only have $32')).text,/Exactly \$32 needed/)
 for(const q of ['Never set my cash limit to $80','Set my cash limit to $1000','Set my cash limit to -1','Set my cash limit to $31.50']){
  assert.deepEqual((await ask(q)).trace,['read_plan'])
 }
 assert.deepEqual(desk.read(),confirmed)
})
test('a cash shortfall does not relax another limit, issue a pass or raise the requested cap',async()=>{
 const original=desk.reset()
 const preview=await ask('I only have $31')
 assert.match(preview.text,/Preview only.*at least \$32.*\$1 short.*never increase automatically.*Current plan unchanged/)
 assert.deepEqual(desk.read(),original)
 const applied=await ask('Set my cash limit to $31')
 assert.match(applied.text,/at least \$32.*\$1 short/)
 assert.deepEqual(desk.read().limits,{...original.limits,cashCap:31})
 assert.equal(desk.read().selected,null)
 assert.deepEqual((await ask('Review my pass',true)).trace,['read_plan'])
 assert.equal(desk.read().pass,null)
 await ask('Set my fee limit to $9')
 assert.match((await ask('Can I move with $35 in cash?')).text,/at least \$36.*\$1 short/)
 assert.deepEqual(desk.read().limits,{...original.limits,cashCap:31,budget:9})
 assert.deepEqual(desk.restoreLimits().limits,original.limits)
})
test('a $36 preview presents both routes and leaves the approved kit untouched until selection',async()=>{
 desk.reset()
 await ask('Review my pass',true)
 const before=desk.read(),cards=[]
 const r=await ask('Can I move with $36 in cash?',false,c=>cards.push(c))
 assert.deepEqual(r.trace,['read_plan'])
 assert.match(r.text,/Preview only.*\$36 at pickup.*\$9 fee.*\$27 refundable.*2 stops/)
 assert.match(r.text,/\$32 at pickup.*\$10 fee.*\$22 refundable.*1 stop/)
 assert.match(r.text,/One fewer stop costs \$1 more in fees and leaves you \$4 more in hand/)
 assert.match(r.text,/Choose a route.*Current plan unchanged/)
 assert.equal(cards.length,1)
 const {preview,revision,patch}=cards[0]
 assert.deepEqual(patch,{cashCap:36})
 assert.equal(revision,before.revision)
 assert.deepEqual(desk.read(),before)
 const picked=desk.applyPreview(patch,'alternative',revision)
 assert.deepEqual(picked.selected,preview.alternative)
 assert.equal(picked.upfront,32)
 assert.equal(picked.pass,null)
 assert.equal(picked.limits.cashCap,36)
 assert.equal(desk.applyPreview(patch,'best',revision).ok,false)
 assert.deepEqual(desk.read(),picked)
})
test('only successful previews supply cards and extra cash at pickup is not called savings',async()=>{
 const original=desk.reset(),cards=[]
 const show=c=>cards.push(c)
 const expensive=await ask('I only have $49',false,show)
 assert.match(expensive.text,/One fewer stop costs \$3 more in fees and requires \$8 more at pickup/)
 const single=await ask('I only have $35',false,show)
 assert.match(single.text,/\$3 left from \$35/)
 assert.doesNotMatch(single.text,/Choose a route/)
 await ask('What if my deposit limit is $25?',false,show)
 await ask('I only have $31',false,show)
 await ask('Check my total',false,show)
 assert.deepEqual(desk.read(),original)
 await ask('Set my cash limit to $36',false,show)
 assert.deepEqual(cards.map(c=>c.patch),[{cashCap:49},{cashCap:35},{depositCap:25}])
 assert.ok(cards.every(c=>c.preview.ok&&c.revision===original.revision))
})
