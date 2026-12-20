import {desk,defaults,sameLimits} from './store.mjs'
import {TASKS,BRANCHES,solve,tradeoff} from './planner.mjs'

const ui = id => document.getElementById(id)
const drawings = {
 move:'M3 2h3l3 16h13M10 6h10v9H10zM15 6v4M9 21a1.5 1.5 0 1 0 .01 0M19 21a1.5 1.5 0 1 0 .01 0',
 protect:'M5 5h15a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6zm0 6h14a4 4 0 0 1 0 8H5a4 4 0 0 1 0-8zm1 4h10M8 8h11',
 assemble:'M19 3a6 6 0 0 0-8 7L3 18a2.2 2.2 0 0 0 3 3l8-8a6 6 0 0 0 7-8l-4 4-3-3z',
 clean:'m18 2-6 11m-3-2 6 3 1 8-14-5 7-6zm0 6-2 2m5-1-1 2',
 kit:'M3 8h18v12H3zM8 8V4h8v4M3 13h18M12 12v3'
}
const icon = (t,size=23)=>'<svg aria-hidden="true" class="icon" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+drawings[t]+'"/></svg>'
const dateName=d=>d==='sat'?'Saturday':'Sunday'
const check = (q,active)=>document.querySelectorAll(q).forEach(b=>b.setAttribute('aria-pressed',String(active(b))))
const stationName = id=>BRANCHES.find(b=>b.id===id).name
const row = (caption,value)=>'<div class="price"><label>'+caption+'</label><b>$'+value+'</b></div>'
const list = plan=>plan.stops.map((id,i)=>'<div class="branch"><span>0'+(i+1)+' · '+stationName(id)+'</span><span>Fee / deposit</span></div>'+
 plan.items.filter(it=>it.branch===id).map(it=>'<div class="item">'+icon(it.covers.length>1?'kit':it.covers[0],18)+'<span>'+it.name+'</span><strong>$'+it.fee+'</strong><small>/ $'+it.deposit+'</small></div>').join('')).join('')
const planButton = (key,p,label,route)=>'<button data-route="'+key+'" aria-pressed="'+(route===key)+'"><span>'+label+' · '+p.stops.length+(p.stops.length===1?' stop':' stops')+'</span><b>$'+p.fee+' fee · $'+(p.fee+p.deposit)+' due</b></button>'
let pending=null, previousPass=null
function comparison(s){
 if(s.limits.cashCap!==999){
   const left=s.limits.cashCap-s.upfront
   const other=s.route==='best'?s.alternative:s.best
   const detail=other?' Compared with '+other.stops.length+(other.stops.length===1?' stop, ':' stops, ')+tradeoff(other,s.selected):''
   return '$'+left+' left after pickup from $'+s.limits.cashCap+'.'+detail
 }
 const base=solve({...s.limits,depositCap:999,maxStops:2}).best
 if(base && (base.fee!==s.selected.fee||base.deposit!==s.selected.deposit)){
   return 'Vs. the $'+base.fee+' rental fee before deposit and stop limits · '+tradeoff(base,s.selected)
 }
 if(s.alternative)return 'One fewer stop costs $'+(s.alternative.fee-s.selected.fee)+' more in fees. Bring $'+(s.alternative.fee+s.alternative.deposit)+' for that option.'
 return 'Bring $'+s.upfront+' at pickup. Get $'+s.selected.deposit+' back for an on-time return in good condition.'
}
function render(s){
 const p=s.selected,l=s.limits
 ui('intro').textContent=p&&s.route==='best'&&sameLimits(l,defaults())?
   'A $'+p.fee+' rental fee plus a $'+p.deposit+' refundable deposit means $'+s.upfront+' due at pickup.':
   'Compare rental fees, refundable deposits and the total due at pickup.'
 ui('pass-update').textContent=previousPass&&!s.pass?'Demo pass '+previousPass+' is no longer valid.':''
 previousPass=s.pass?.code
 if(ui('review').open && s.revision!==pending)ui('review').close()
 check('[data-task]',b=>l.tasks.includes(b.dataset.task))
 check('[data-day]',b=>l.day===b.dataset.day)
 check('[data-limit]',b=>l.maxStops===Number(b.dataset.limit))
 for(const n of ['budget','depositCap'])if(ui(n).value!==String(l[n]))ui(n).value=l[n]
 const cash=l.cashCap===999?'':String(l.cashCap)
 if(ui('cashCap').value!==cash)ui('cashCap').value=cash
 ui('date').textContent=dateName(l.day)+' pickup'
 ui('plans').innerHTML=s.ok?planButton('best',s.best,'Lowest fee',s.route)+(s.alternative?planButton('alternative',s.alternative,'Fewer stops',s.route):''):''
 ui('summary').innerHTML=p?'<div class="costline">'+row('Rental fee',p.fee)+row('Refundable deposit',p.deposit)+row('Due at pickup',s.upfront)+'</div><div class="saving">'+comparison(s)+'</div>':'<div class="empty"><h2>Let’s adjust your plan.</h2><p>'+s.reason+'</p></div>'
 ui('list').innerHTML=p?list(p):''
 if(!p)ui('actions').innerHTML=l.tasks.length?'<button class="textbtn" data-action="limits">Restore sample limits</button>':'<button class="textbtn" data-action="reset">Reset sample move</button>'
 else ui('actions').innerHTML=s.pass?'<div class="pass bar" role="status"><strong>Demo pass '+s.pass.code+'</strong><button class="textbtn" data-action="clear">Cancel demo pass</button></div>':'<button data-action="review" class="primary">Review demo pass &nbsp; →</button>'
}
ui('tasks').innerHTML=TASKS.map(t=>'<button data-task="'+t.id+'">'+icon(t.id)+'<span>'+t.label+'</span></button>').join('')
ui('tasks').onclick=e=>{
 const b=e.target.closest('button[data-task]')
 if(!b)return
 const {tasks}=desk.read().limits, t=b.dataset.task
 desk.update({tasks:tasks.includes(t)?tasks.filter(id=>id!==t):[...tasks,t]})
}
ui('reset').onclick=()=>desk.reset()
for(const b of document.querySelectorAll('[data-limit]'))b.onclick=()=>desk.update({maxStops:Number(b.dataset.limit)})
for(const b of document.querySelectorAll('[data-day]'))b.onclick=()=>desk.update({day:b.dataset.day})
for(const n of ['budget','depositCap']){
 const el=ui(n)
 el.oninput=()=>{if(el.validity.valid)desk.update({[n]:el.valueAsNumber})}
 el.onchange=()=>{if(!el.validity.valid)el.value=desk.read().limits[n]}
}
const cashField=ui('cashCap')
cashField.oninput=()=>{
 if(cashField.validity.valid)desk.update({cashCap:cashField.value===''?999:cashField.valueAsNumber})
}
cashField.onchange=()=>{
 if(!cashField.validity.valid)render(desk.read())
}
ui('plans').onclick=e=>{
 const b=e.target.closest('[data-route]')
 if(b){desk.choose(b.dataset.route);document.querySelector('[data-route="'+b.dataset.route+'"]')?.focus({preventScroll:true})}
}
ui('actions').onclick=e=>{
 const action=e.target.closest('[data-action]')?.dataset.action
 if(action==='clear')return desk.clear()
 if(action==='reset')return desk.reset()
 if(action==='limits')return desk.restoreLimits()
 if(action!=='review')return
 const s=desk.read()
 if(!s.selected)return
 pending=s.revision
 ui('review-details').innerHTML='<b>'+dateName(s.limits.day)+' · $'+s.upfront+' at pickup</b>'+list(s.selected)+'<p>$'+s.selected.fee+' rental fee + $'+s.selected.deposit+' refundable deposit.</p>'
 ui('review').showModal()
}
ui('cancel').onclick=()=>ui('review').close()
ui('confirm').onclick=()=>{
 if(!ui('review').open)return
 ui('review').close()
 desk.issue(pending)
}
desk.subscribe(render)
render(desk.read())
