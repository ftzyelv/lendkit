// A bounded, rule-based chat client for the reference Engine. It never fetches
// a provider or holds a key. The network decides which tools are available.
// Only explicit requests can change state. A preview solves a copy of the plan.
const help='Try “Compare $36 options”, “Check my total”, “How much will I get back?”, “What if my deposit limit is $25?”, “Set my deposit limit to $25”, “Use fewer stops” or “Review demo pass”.'
export const describe=p=>'$'+(p.fee+p.deposit)+' at pickup · $'+p.fee+' fee + $'+p.deposit+' refundable deposit · '+p.stops.length+(p.stops.length===1?' stop':' stops')
function cashLeft(intent,plan){
 const cap=intent.patch?.cashCap
 if(cap===undefined||cap===999)return ''
 return cap===plan.upfront?' Exactly $'+cap+' needed.':' $'+(cap-plan.upfront)+' left from $'+cap+'.'
}
export function compareCashRoutes({best,alternative}){
 const fee=alternative.fee-best.fee
 const left=best.fee+best.deposit-alternative.fee-alternative.deposit
 const cash=left>0?'leaves you $'+left+' more in hand at pickup':
  left<0?'requires $'+(-left)+' more at pickup':'keeps the same pickup total'
 return 'Preview only · '+describe(best)+'.\n'+describe(alternative)+'.\n'+
  'One fewer stop costs $'+fee+' more in fees and '+cash+'. Choose a route to apply it. Current plan unchanged.'
}
const refundQuestions=[
 /^how much (?:will|do|can) i get back(?: (?:on|upon|after) return)?$/,
 /^how much (?:is refundable|will be refunded)$/,
 /^(?:what is|what's|how much is) (?:my |the )?(?:refundable )?deposit$/
]
const distanceQuestions=[
 /^how (?:far|many miles) (?:apart )?are (?:the )?(?:two )?(?:branches|locations|pickup points|stops)(?: from each other)?$/,
 /^how far is (?:east library from west workshop|west workshop from east library)$/,
 /^(?:what is|what's) the distance between (?:the )?(?:two )?(?:branches|locations|stops)$/,
 /^how long (?:is the drive|does it take to drive) between (?:the )?(?:two )?(?:branches|locations|stops)$/,
 /^(?:what are|do you include) (?:the )?(?:travel|transportation) costs$/
]
// Only whole, unambiguous commands can authorize a proposal or a pass review.
// Keep read-only aliases separate from this small command vocabulary.
export function classify(text){
 const sentence=String(text??'').toLowerCase().trim().replace(/\s+/g,' ').replace(/’/g,"'")
 const q=sentence.replace(/[?!.]+$/,'')
 const command=!/\?|\.\.|…/.test(sentence)
 const cash=q.match(/^(?:can i move with|can i do this with|(?:what if )?i (?:only )?have) \$?(\d{1,3})(?: in cash| cash| at pickup| for pickup| for everything| total| dollars)?$/)
 const compare=q.match(/^(?:please )?compare (?:my )?\$?(\d{1,3}) (?:pickup )?(?:options|plans|routes)$/)
 if(cash||compare)return {op:'preview',patch:{cashCap:Number((cash||compare)[1])}}
 if(refundQuestions.some(pattern=>pattern.test(q)))return {op:'refund'}
 if(distanceQuestions.some(pattern=>pattern.test(q)))return {op:'distance'}
 const change=q.match(/^(set|change|limit|cap|apply|what if|try|preview|suppose|can i do this (?:in one stop )?with|can i use|can i afford) (?:a |my |the )?(?:(deposit|fee|cash)(?: limit| cap| budget)? (?:to |is |at |of )?\$?(\d{1,3})|\$?(\d{1,3}) (deposit|fee|cash)(?: limit| cap| budget)?)(?:[.?] what still fits)?$/)
 if(change){
  const field={deposit:'depositCap',fee:'budget',cash:'cashCap'}[change[2]||change[5]]
  const patch={[field]:Number(change[3]||change[4])}
  if(q.includes('in one stop'))patch.maxStops=1
  const explicit=command&&/^(set|change|limit|cap|apply)$/.test(change[1])&&!q.endsWith('what still fits')
  return {op:explicit?'change':'preview',patch}
 }
 if(command&&/^(?:review|make|create|issue|request)(?: me)? (?:my |a |the )?(?:local |demo )?(?:pickup )?pass(?: for my current kit)?$/.test(q))return {op:'pass'}
 // Completing the current task can open a review. It never grants permission to change it.
 if(command&&/^(?:please )?(?:go ahead and )?(?:finish|complete|finalize) (?:my |the |this )(?:current )?(?:pickup|task|plan|request)(?: now)?$/.test(q))return {op:'pass',finish:true}
 if(command&&/^(switch to|use|choose|select) (?:the )?(fewer stops|one stop|lowest fee|cheapest kit)$/.test(q))return {op:'route',route:/(one stop|fewer stops)/.test(q)?'alternative':'best'}
 if(/^(how much extra for (?:just )?one stop|what if (?:i make )?one stop|compare (?:the )?routes)$/.test(q))return {op:'preview',patch:{maxStops:1}}
 if(/^(?:what if (?:i switch to )?|try |preview )(sun(?:day)?|sat(?:urday)?)$/.test(q))return {op:'preview',patch:{day:q.slice(-3)==='sun'||q.endsWith('sunday')?'sun':'sat'}}
 if(/^(?:check my total|what do i owe|what do i bring|show my plan|how much(?: do i need| is due| at pickup)?|what is my total|total|show my kit|what can i borrow)$/.test(q))return {op:'read'}
 return {op:'unknown'}
}
export function answerInfo(op,state){
 if(op==='distance')return 'This demo has no distance or travel time data. Transportation costs are not included in the pickup total.'
 if(op!=='refund')return ''
 const amount=state?.selected?.deposit
 if(!Number.isInteger(amount)||amount<0)return 'No kit is selected, so there is no deposit to quote.'
 return 'The current kit has a $'+amount+' refundable deposit. This demo assumes you return the kit on time and in good condition. The rental fee is nonrefundable.'
}
export function makeGuidedClient(report=()=>{},onPreview=()=>{}){
 return {baseUrl:'browser://lendkit-rules',async chat({messages,tools,signal}){
  signal?.throwIfAborted?.()
  const at=messages.findLastIndex(m=>m.role==='user')
  const intent=classify(String(messages[at]?.content||''))
  const turn=messages.slice(at+1).filter(m=>m.role==='tool')
  const finish=content=>({content,finishReason:'stop',toolCalls:[],model:'lendkit-rules'})
  const call=(name,args={})=>{
   name='website_'+name
   if(!tools.some(t=>t.function?.name===name))return finish('This network does not offer the requested tool.')
   return {content:'',finishReason:'tool_calls',model:'lendkit-rules',toolCalls:[{type:'function',id:crypto.randomUUID(),function:{name,arguments:JSON.stringify(args)}}]}
  }
  if(!turn.length)return call('read_plan',intent.op==='preview'?intent.patch:{})
  const receipts=turn.map(m=>{try{return JSON.parse(m.content)}catch{return {status:'error'}}})
  report(turn.map((t,i)=>({name:t.name.replace(/^website_/,''),status:receipts[i]?.status||'error'})))
  const last=receipts.at(-1)
  if(last.status==='cancelled')return finish('Cancelled. No new pass was issued. Your plan is unchanged.')
  if(last.status!=='succeeded'||!last.result)return finish('Could not verify that action. Check the plan below before trying again.')
  const s=last.result
  if(turn.length>1){
   if(!s.ok||!s.selected)return finish(s.reason||'No matching plan.')
   const prefix=intent.op==='pass'?(s.pass?'Demo pass '+s.pass.code+' created. ':'No pass was issued. '):'Current plan · '
   return finish(prefix+describe(s.selected)+'.'+cashLeft(intent,s))
  }
  if(intent.op==='change')return call('change_limits',intent.patch)
  if(intent.op==='preview'){
   const p=s.preview
   if(!p)return finish('No preview available. Current plan unchanged.')
   if(!p.ok)return finish('Preview only. '+p.reason+' Current plan unchanged.')
   onPreview({preview:p,revision:s.revision,patch:intent.patch})
   if(intent.patch.cashCap!==undefined&&p.alternative)return finish(compareCashRoutes(p))
   const delta=p.comparison
   return finish('Preview only · '+describe(p.selected)+'.'+cashLeft(intent,p)+' '+(delta?delta+' ':'')+'Current plan unchanged.')
  }
  if(intent.op==='unknown')return finish(help)
  const info=answerInfo(intent.op,s)
  if(info)return finish(info)
  if(!s.ok||!s.selected)return finish(s.reason||'No matching plan.')
  if(intent.op==='pass'){
   if(s.pass)return finish('Demo pass '+s.pass.code+' already exists. No new pass issued.')
   return call('issue_pickup_pass',{revision:s.revision})
  }
  if(intent.op==='route'){
   if(intent.route==='alternative'&&s.selected.stops.length===1)return finish('Already one stop · '+describe(s.selected)+'.')
   if(!s[intent.route])return finish('No route with fewer stops meets these limits. '+describe(s.selected)+'.')
   return call('choose_route',{route:intent.route})
  }
  return finish(describe(s.selected)+'. '+s.selected.items.map(i=>i.name).join(', ')+'.')
 }}
}
