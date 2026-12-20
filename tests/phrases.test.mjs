import test from 'node:test'
import assert from 'node:assert/strict'
import {classify,makeGuidedClient} from '../local.mjs'
import {registerActions} from '../site-actions.js'
import {desk} from '../store.mjs'

// Offer all four actions so any accidental second (writing) call fails this test.
const actions={}
registerActions({register:action=>{actions[action.name]=action}})
const tools=Object.keys(actions).map(name=>({function:{name:'website_'+name}}))
async function askReadOnly(text){
 const before=desk.read(),previews=[]
 const llm=makeGuidedClient(undefined,value=>previews.push(value))
 const messages=[{role:'user',content:text}]
 const first=await llm.chat({messages,tools})
 assert.deepEqual(first.toolCalls.map(c=>c.function.name),['website_read_plan'],text)
 const args=JSON.parse(first.toolCalls[0].function.arguments)
 const result=await actions.read_plan.execute(args)
 messages.push({role:'tool',name:'website_read_plan',content:JSON.stringify({status:'succeeded',result})})
 const reply=await llm.chat({messages,tools})
 assert.deepEqual(reply.toolCalls,[],text)
 assert.deepEqual(desk.read(),before,text)
 return {args,previews,answer:reply.content}
}

test('typed comparison labels and cash statements preview both options without touching a pass',async()=>{
 desk.issue(desk.reset().revision)
 for(const text of ['Compare $36 options','I have $36','I only have $36','What if I have $36 for everything?','  COMPARE   $36 PICKUP OPTIONS! ']){
  const {args,previews,answer}=await askReadOnly(text)
  assert.deepEqual(args,{cashCap:36})
  assert.equal(previews.length,1)
  assert.equal(previews[0].preview.best.fee,9)
  assert.equal(previews[0].preview.alternative.fee,10)
  assert.match(answer,/\$4 more in hand/)
 }
 assert.match((await askReadOnly('Can I move with $35?')).answer,/\$32 at pickup/)
 assert.match((await askReadOnly('I have $31')).answer,/\$1 short/)
})

test('refund questions use the current kit, not a preview, the cap or a stale amount',async()=>{
 desk.reset()
 await askReadOnly('Compare $36 options')
 for(const text of ['How much will I get back?','What is my refundable deposit?','What’s the deposit?']){
  assert.equal(classify(text).op,'refund')
  const {answer,args}=await askReadOnly(text)
  assert.deepEqual(args,{})
  assert.match(answer,/\$35 refundable deposit.*on time and in good condition.*rental fee is nonrefundable/)
 }
 desk.update({depositCap:25})
 assert.match((await askReadOnly('How much is refundable?')).answer,/\$22 refundable deposit/)
 desk.update({cashCap:31})
 assert.match((await askReadOnly('How much will I get back?')).answer,/No kit is selected/)
})

test('distance and travel costs are explicitly unavailable, even with no feasible kit',async()=>{
 desk.reset()
 for(const text of ['How far apart are the branches?', 'How far apart are the two branches?', 'Do you include travel costs?', 'How long is the drive between the locations?']){
  assert.equal(classify(text).op,'distance')
  const {answer}=await askReadOnly(text)
  assert.match(answer,/no distance or travel time data.*Transportation costs are not included/)
  assert.doesNotMatch(answer,/\d/)
  desk.update({cashCap:31})
 }
})

test('negation, tentative commands and compound requests never select a writing action',async()=>{
 desk.issue(desk.reset().revision)
 for(const text of [
  "Don't change my plan",'Don’t set my cash limit to $36','Never issue a pass',
  'Set my cash limit to $36?', 'Set my cash limit to $36. What still fits?',
  'Choose one stop?', 'Create a demo pass…', 'Set my deposit to $25 and issue a pass',
  'Compare $36 options. Choose one stop.', 'I have $36 or $31', 'Set my cash limit to $36.50',
  'How much will I get back? Issue the pass.', 'Use fewer stops\nNever change my plan.'
 ]){
  assert.ok(['unknown','read','preview'].includes(classify(text).op),text)
  await askReadOnly(text)
 }
 assert.deepEqual(classify('Set my deposit limit to $25'),{op:'change',patch:{depositCap:25}})
 assert.deepEqual(classify('Use fewer stops'),{op:'route',route:'alternative'})
 assert.deepEqual(classify('Review my pass'),{op:'pass'})
})
