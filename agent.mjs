import {desk,defaults,sameLimits} from './store.mjs'
import {solve} from './planner.mjs'
import {Engine} from './runtime/engine.js'
import {makeGuidedClient} from './local.mjs'
import {ChatActions} from './chat.mjs'
import {directRoute,providers,verifyDestination} from './providers.mjs'
const area=document.querySelector('#assistant')
area.innerHTML=`
<div class="entry">
 <h2>Ask LendKit</h2>
 <form id="ask-form"><input required maxlength="500" aria-label="Message" data-agent-check="input" placeholder="What’s the deposit?"><button type="submit" data-agent-check="send">Send</button></form>
 <small id="ready" role="status">Loading…</small>
</div>
<div id="suggestions">
 <button class="primary" data-query="I only have $36">Compare $36 options</button>
 <button id="more-queries" aria-controls="examples" aria-expanded="false" type="button">More</button>
 <span id="comparison-hint"></span>
 <div id="examples">
  <button data-query="I only have $35">I only have $35</button>
  <button data-query="What if my deposit limit is $25?">Preview a $25 deposit limit</button>
  <button data-query="Set my deposit limit to $25">Apply $25 deposit limit</button>
  <button data-query="Check my total">Check my total</button>
  <button data-query="Review my pass">Review demo pass</button>
 </div>
</div>
<div id="agent-log" role="log" aria-live="polite"></div><output id="trail"></output>
<section id="route-preview" aria-label="Compare pickup plans" hidden></section>
<section id="change-review" aria-label="Review proposed change" hidden>
 <strong></strong><p></p><small></small>
 <div><button type="button" id="accept-change">Confirm change</button><button type="button" id="cancel-change">Cancel</button></div>
</section>
<div id="connections">
<div id="quick">
<strong>Try the tools for free</strong> <small>· Direct actions in this tab. No model or key needed.</small>
<div><button type="button" data-tool="read_plan" disabled>Check my total</button>
<button type="button" data-tool="choose_route" disabled>Switch to fewer stops</button>
<button type="button" data-tool="change_limits" disabled>Set deposit limit to $25</button>
<button type="button" data-tool="issue_pickup_pass" disabled>Review demo pass</button></div>
<output id="receipt" aria-live="polite"></output>
</div>
<strong>Optional model chat</strong>
<form id="connect-form" autocomplete="off">
<label id="provider-label">Provider<select id="provider"><option value="otari">Otari</option><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="custom">Other compatible API</option></select></label>
<label id="model">Model ID<input id="model-id" spellcheck="false" maxlength="150" placeholder="A model with tool calling"></label>
<label class="wide" id="base-label" hidden>Trusted API base URL<input id="base" type="url" spellcheck="false" placeholder="https://your-provider.example/v1"></label>
<small class="wide" id="destination"></small>
<label id="access">API key<input type="password" autocomplete="off" data-agent-check="key" placeholder="Optional Otari API key"></label>
<button data-agent-check="key-save">Use for this tab</button><button type="button" id="clear-key">Disconnect</button>
<output class="wide" id="connect-state" role="status"></output>
</form>
<small>Guided chat runs locally for free. In model chat your browser sends the key, chat and sample plan directly to your chosen provider. Provider charges may apply. Use a restricted key. Disconnect or reload to clear it. Other APIs must support browser access, streaming and tool calls.</small>
</div>
<dialog id="ask-confirm"><h2>Create this demo pass?</h2><p></p><small></small><div class="bar"><button id="reject-pass">Cancel</button><button id="approve-pass">Confirm</button></div></dialog>`
const connections=area.querySelector('#connections')
area.before(connections)
document.querySelector('.layout').before(area)
const $=q=>area.querySelector(q)||connections.querySelector(q)
const status=$('#ready'), log=$('#agent-log')
let engine=null, epoch=0
function line(text,actor){
 const p=document.createElement('p')
 p.dataset.actor=actor;p.textContent=text;log.append(p);log.scrollTop=log.scrollHeight
}
function confirmPass(items){
 const c=items[0],s=desk.read(),d=$('#ask-confirm')
 if(items.length!==1||c.action!=='issue_pickup_pass'||c.origin!==location.origin||!s.selected||s.pass||s.revision!==c.arguments?.revision||d.open)return false
 d.querySelector('small').textContent=c.origin+' · '+c.action+' · revision '+s.revision
 d.querySelector('p').textContent=(s.limits.day==='sat'?'Saturday':'Sunday')+' · $'+s.upfront+' at pickup. '+s.selected.items.map(i=>i.name).join(', ')+'. $'+s.selected.fee+' rental fee plus $'+s.selected.deposit+' refundable deposit. Only a simulation in this tab. Nothing is booked or charged.'
 return new Promise(resolve=>{
   d.returnValue=''
   $('#approve-pass').onclick=()=>d.close('approve')
   $('#reject-pass').onclick=()=>d.close('cancel')
   d.addEventListener('close',()=>resolve(d.returnValue==='approve'&&s.revision===desk.read().revision),{once:true})
   d.showModal()
 })
}
const review=$('#change-review')
function dismissChange(){
 engine?.actions.dismiss()
 review.hidden=true
 $('#accept-change').onclick=null
 $('#cancel-change').onclick=null
}
function drawChange(p){
 if(!p||desk.read().revision!==p.revision)return
 const format=(key,value)=>key==='route'?(value==='best'?'Lowest fee':'Fewer stops'):
   key==='cashCap'&&value===999?'No cap':'$'+value
 const labels={route:'Pickup plan',budget:'Rental fee limit',depositCap:'Deposit limit',cashCap:'Funds available at pickup'}
 review.querySelector('strong').textContent=Object.entries(p.args).map(([key,value])=>{
   const before=key==='route'?p.oldRoute:p.oldLimits[key]
   return labels[key]+' · '+format(key,before)+' → '+format(key,value)
 }).join(' · ')
 const due=plan=>plan?'$'+(plan.fee+plan.deposit)+' at pickup':'No matching kit'
 review.querySelector('p').textContent=due(p.before)+' → '+due(p.after)+(p.clearsPass?'. This will clear your demo pass.':'')
 review.querySelector('small').textContent=p.origin+' · '+p.name+' '+JSON.stringify(p.args)+' · revision '+p.revision
 const owner=engine
 function finish(accept){
   if(engine!==owner||review.hidden||busy||$('#ask-form button').disabled)return
   const result=accept?owner.actions.confirm(p.id,location.origin):null
   dismissChange()
   log.replaceChildren()
   const s=result?.state
   line(!accept?'Cancelled. Your plan is unchanged.':!result.ok?result.reason:
     s.selected?'Change confirmed. $'+s.upfront+' at pickup.':'Change confirmed. '+s.reason,'agent')
   $('#trail').textContent=p.name+(accept&&result.ok?' · confirmed':' · not applied')
 }
 $('#accept-change').onclick=()=>finish(true)
 $('#cancel-change').onclick=()=>finish(false)
 review.hidden=false
}
const routes=$('#route-preview')
const more=$('#more-queries')
const expand=on=>more.setAttribute('aria-expanded',String(on))
more.onclick=()=>expand(more.getAttribute('aria-expanded')!=='true')
function difference({best,alternative}){
 const fee=alternative.fee-best.fee
 const left=best.fee+best.deposit-alternative.fee-alternative.deposit
 const cash=left>0?'$'+left+' more in hand':left<0?'$'+(-left)+' more due at pickup':'Same total due'
 return 'One fewer stop · '+cash+' · '+(fee?'$'+fee+' more in fees':'Same fee')
}
// The teaser describes the sample move only. Every comparison uses actual quotes.
function updateHint(s){
 const hint=$('#comparison-hint')
 const quote=sameLimits(s.limits,defaults())&&s.route==='best'&&solve({...s.limits,cashCap:36})
 hint.hidden=!quote?.alternative
 hint.textContent=hint.hidden?'':difference(quote)
}
updateHint(desk.read())
let proposal=null
function clearRoutes(){
 proposal=null
 routes.replaceChildren()
 routes.hidden=true
 area.classList.remove('comparing')
}
function drawRoutes(){
 if(!proposal)return
 const {preview,patch,revision}=proposal
 const cap=patch.cashCap, current=desk.read()
 if(cap==null||cap===999||!preview.alternative||current.revision!==revision)return clearRoutes()
 const card=route=>{
  const p=preview[route], due=p.fee+p.deposit
  const stops=p.stops.length+(p.stops.length===1?' stop':' stops')
  const amount=(label,value)=>'<div><small>'+label+'</small><b>$'+value+'</b></div>'
  return '<article><h3>'+stops+'</h3><div class="numbers">'+
    amount('Rental fee',p.fee)+amount('Refundable deposit',p.deposit)+
    amount('Due at pickup',due)+amount('Left after pickup',cap-due)+
    '</div><button type="button" data-pick="'+route+'">Choose '+stops+'</button></article>'
 }
 const unchanged=current.selected?'$'+current.upfront+' plan unchanged':'Limits unchanged'
 routes.innerHTML='<div class="bar"><p><strong>$'+cap+' available at pickup</strong> <span>Preview only · '+unchanged+'</span></p>'+
  '<button type="button" data-pick="keep">Keep current plan</button></div>'+
  '<p class="difference">'+difference(preview)+'</p>'+
  '<div class="choices">'+card('best')+card('alternative')+'</div>'+
  '<p class="apply-note">Choosing a plan applies the $'+cap+' limit.'+(current.pass?' Changing the plan clears your demo pass.':'')+'</p>'
 routes.hidden=false
 area.classList.add('comparing')
 // Preserve keyboard access to the replacement choices without opening a mobile keyboard.
 if(document.activeElement===document.body||$('#suggestions').contains(document.activeElement))
   routes.querySelector('[data-pick=keep]').focus({preventScroll:true})
 requestAnimationFrame(()=>{
  if(!routes.hidden&&routes.getBoundingClientRect().bottom>innerHeight)
    routes.scrollIntoView({block:'nearest'})
 })
}
routes.onclick=ev=>{
 const choice=ev.target.closest('[data-pick]')?.dataset.pick
 if(!choice||!proposal||busy||$('#ask-form button').disabled)return
 const {patch,revision}=proposal
 clearRoutes()
 log.replaceChildren();$('#trail').textContent=''
 if(choice==='keep'){
   line('Kept your current plan. No limit changed.','agent')
 }else{
   const result=desk.applyPreview(patch,choice,revision)
   if(!result.ok)line(result.reason,'agent')
   else line('Selected '+result.selected.stops.length+(result.selected.stops.length===1?' stop':' stops')+' · $'+result.upfront+' at pickup · $'+(result.limits.cashCap-result.upfront)+' left.','agent')
 }
 $('#suggestions .primary').focus({preventScroll:true})
}
const receipt=$('#receipt')
const quickButtons=Array.from(connections.querySelectorAll('[data-tool]'))
let busy=false
function showTools(s=desk.read()){
 for(const b of quickButtons){
  const t=b.dataset.tool
  b.disabled=busy||!engine||(t==='issue_pickup_pass'&&(!s.selected||!!s.pass))||
    (t==='choose_route'&&!s.alternative)||(t==='change_limits'&&s.limits.depositCap===25)
  if(t==='choose_route')b.textContent=s.route==='alternative'?'Switch to lowest fee':'Switch to fewer stops'
 }
}
desk.subscribe(s=>{
 updateHint(s)
 if($('#ask-confirm').open)$('#ask-confirm').close('cancel')
 dismissChange()
 clearRoutes()
 receipt.textContent='';showTools(s)
 if(!$('#ask-form button').disabled){log.replaceChildren();$('#trail').textContent=''}
})
$('#quick').onclick=async ev=>{
 const button=ev.target.closest('button[data-tool]')
 if(!engine||!button||button.disabled||busy||$('#ask-form button').disabled)return
 const e=engine, key=button.dataset.tool, snap=desk.read()
 // A direct read can coexist with an outstanding proposal. A different
 // action replaces it, including the old message and its tool trace.
 if(key!=='read_plan'){
  dismissChange()
  clearRoutes()
  log.replaceChildren()
  $('#trail').textContent=''
 }
 const args={read_plan:{},choose_route:{route:snap.route==='best'?'alternative':'best'},
  change_limits:{depositCap:25},issue_pickup_pass:{revision:snap.revision}}[key]
 busy=true;showTools(snap)
 try{
  const selected=e.actions.catalog({base:e.top.base,network:e.top.network.name}).find(a=>a.name===key)
  const plan=e.actions.prepare({kind:'action',action:selected.ref,arguments:args})
  const ack=await e.actions.direct(plan,items=>{
   if(items.length!==1||items[0].origin!==location.origin||items[0].action!==key||desk.read().revision!==snap.revision)return false
   return key==='issue_pickup_pass'?confirmPass(items):items[0].effect!=='irreversible'
  },'local-'+crypto.randomUUID())
  if(!ack){receipt.textContent='Action cancelled. No new pass was issued.';return}
  if(ack[0]?.status!=='succeeded')throw Error('No receipt')
  const s=ack[0].result
  if(!s.ok){receipt.textContent=s.reason;return}
  if(s.revision!==desk.read().revision){receipt.textContent='Your plan changed. Check the latest total.';return}
  receipt.textContent=(s.pass?'Demo pass '+s.pass.code+' · ':'')+'$'+s.upfront+' at pickup · $'+s.selected.fee+' rental fee + $'+s.selected.deposit+' refundable deposit · '+s.selected.stops.length+(s.selected.stops.length===1?' stop':' stops')
 }catch{receipt.textContent='Could not verify this action. Check the planner above.'}
 finally{busy=false;showTools()}
}
let activeLabel=''
function connectionState(text,error=false){
 const el=$('#connect-state')
 el.textContent=text;el.dataset.error=error?'yes':'no'
}
async function connect(key,route){
 const n=++epoch
 engine=null;activeLabel='';showTools()
 status.textContent='Loading…'
 try{
  const e=new Engine({originUrl:new URL('./',import.meta.url).href,sandboxWorkerUrl:new URL('runtime/sandbox-worker.js',import.meta.url).href,byokKey:key,routerOverride:route?.routerOverride,modelOverride:route?.modelOverride})
  e.actions=new ChatActions()
  e.onConsent=async()=> 'decline'
  e.onActionConfirm=confirmPass
  await e.loadTop()
  if(key)verifyDestination(e,route)
  if(!key)e.top.llm=makeGuidedClient()
  if(n!==epoch)return
  const count=e.actions.catalog({base:e.top.base,network:e.top.network.name}).length
  if(count!==4)throw Error('Unavailable actions')
  engine=e;activeLabel=route?.label||'';showTools()
  status.textContent=key?activeLabel+' · unverified':'Local rules · no key needed'
  if(key)connectionState('Ready for a question at '+route.routerOverride+'. No model reply yet.')
 }catch{if(n===epoch){
   if(key){connectionState('Could not verify the provider. Local chat restored.',true);return connect('')}
   status.textContent='Chat unavailable · planner still works'
 }}
}
const keybox=$('[data-agent-check=key]')
const provider=$('#provider'), model=$('#model-id'), base=$('#base')
function resetChat(){dismissChange();clearRoutes();keybox.value='';log.replaceChildren();$('#trail').textContent='';$('[data-agent-check=input]').value=''}
function disconnect(){resetChat();connectionState('Local chat only.');connect('')}
let currentProvider
function chooseProvider(){
 currentProvider=provider.value
 const p=providers[provider.value],custom=provider.value==='custom'
 model.value=p.model;base.value='';base.disabled=!custom
 $('#base-label').hidden=!custom
 $('#destination').textContent=custom?'Only enter a URL you trust. Confirm the destination before connecting.':
  provider.value==='otari'?'Direct to api.otari.ai or eu.api.otari.ai, based on your key region.':'Direct to '+p.base+'.'
 keybox.placeholder='Optional '+p.label+' API key'
}
provider.onchange=()=>{
 if(provider.value===currentProvider)return
 chooseProvider();disconnect()
}
base.oninput=model.oninput=()=>{keybox.value='';if(activeLabel||!engine)disconnect()}
chooseProvider()
$('#connect-form').onsubmit=e=>{
 e.preventDefault()
 const value=keybox.value.trim()
 if(!value){disconnect();return}
 let route
 try{route=directRoute(provider.value,value,model.value,base.value,location.origin)}
 catch(error){disconnect();connectionState(error.message,true);return}
 if(provider.value==='custom'&&!window.confirm('Send your key and new chat directly to '+route.routerOverride+'? Only continue if you trust this provider.')){disconnect();return}
 resetChat();connectionState('Checking destination…');connect(value,route)
}
$('#clear-key').onclick=disconnect
$('#suggestions').onclick=e=>{
 const b=e.target.closest('[data-query]')
 if(!b||$('#ask-form button').disabled||!engine)return
 $('[data-agent-check=input]').value=b.dataset.query;$('#ask-form').requestSubmit()
}
$('#ask-form').onsubmit=async ev=>{
 ev.preventDefault()
 const box=$('[data-agent-check=input]'), text=box.value.trim()
 if(!text)return
 if(!engine){status.textContent='Tools unavailable. Check the planner below.';return}
 const send=$('[data-agent-check=send]')
 if(send.disabled||busy)return
 expand(false)
 const n=epoch;dismissChange();clearRoutes();box.value='';send.disabled=true;log.replaceChildren();$('#trail').textContent='';line(text,'visitor')
 busy=true;showTools()
 const locked=Array.from($('#connect-form').querySelectorAll('input:not(:disabled),select,button'))
 for(const field of locked)field.disabled=true
 try{
  const reply=await engine.actions.ask(engine,text,calls=>{
   if(n!==epoch)return
   const label=engine.byokKey?activeLabel+' · ':'Local network · '
   $('#trail').textContent=label+calls.map(c=>c.name+(c.status==='succeeded'?' ✓':' ('+c.status+')')).join(' → ')
  })
  if(n===epoch){
   line(reply.message,'agent')
   proposal=reply.preview
   drawRoutes()
   drawChange(reply.pending)
   if(!reply.stale){
    status.textContent=engine.byokKey?(reply.interrupted?activeLabel+' · interrupted':'Connected to '+activeLabel):'Local rules · no key needed'
    if(engine.byokKey)connectionState(reply.interrupted?'Stream interrupted. Showing the confirmed browser result.':'Reply received from '+activeLabel+'.',reply.interrupted)
   }
  }
 }catch{if(n===epoch){
   if(engine.byokKey){status.textContent=activeLabel+' · check access';connectionState('Check provider access, model ID and browser support, or disconnect.',true)}
   line(engine.byokKey?'The provider could not answer. Check access or disconnect for local mode.':'Could not run that request. Please check your plan below.','agent')
 }}
 finally{send.disabled=false;busy=false;showTools();for(const field of locked)field.disabled=false}
}
connect('')
