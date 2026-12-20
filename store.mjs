import {solve,TASKS,BRANCHES,ITEMS} from './planner.mjs'
export const defaults=()=>({tasks:['move','protect','assemble'],day:'sat',budget:12,maxStops:2,depositCap:60,cashCap:999})
// Both preview and apply compare settings after tasks are in catalog order.
export function sameLimits(a,b){
 return a.day===b.day&&a.maxStops===b.maxStops&&a.budget===b.budget&&a.depositCap===b.depositCap&&a.cashCap===b.cashCap&&
  a.tasks.length===b.tasks.length&&a.tasks.every((t,i)=>t===b.tasks[i])
}
export function makeStore(){
 let limits=defaults(), route='best', revision=1, pass=null
 const subscribers=new Set()
 function read(){
  const result=solve(limits), selected=result[route]||null
  return structuredClone({limits,route,revision,...result,selected,pass,upfront:selected?selected.fee+selected.deposit:null})
 }
 function notify(){const state=read();for(const f of subscribers)f(state);return state}
 function replacePlan(next,nextRoute='best'){
  limits=next;route=nextRoute;revision++;pass=null
  return notify()
 }
 function reset(){return replacePlan(defaults())}
 function restoreLimits(){
  const {budget,depositCap,maxStops,cashCap}=defaults()
  return update({budget,depositCap,maxStops,cashCap})
 }
 function prepareLimits(args){
  if(!args||typeof args!=='object'||Array.isArray(args)||!Object.keys(args).length||Object.keys(args).some(k=>!Object.hasOwn(defaults(),k)))return {ok:false,reason:'Unknown setting.'}
  const n={...limits,...args}
  if(!Array.isArray(n.tasks)||[...n.tasks].some(v=>!TASKS.some(t=>t.id===v))||!['sat','sun'].includes(n.day)||![1,2].includes(n.maxStops)||![n.budget,n.depositCap,n.cashCap].every(x=>Number.isInteger(x)&&x>=0&&x<=999))return {ok:false,reason:'Use valid tasks, days and limits from $0 to $999.'}
  // Tasks form a set. Repeating settings or changing their order must not
  // discard the chosen route, a confirmed pass, or an outstanding review.
  n.tasks=TASKS.map(t=>t.id).filter(id=>n.tasks.includes(id))
  return {ok:true,limits:n}
 }
 function update(args){
  const next=prepareLimits(args)
  if(!next.ok)return next
  if(sameLimits(next.limits,limits))return read()
  return replacePlan(next.limits)
 }
 function applyPreview(args,selectedRoute,expectedRevision){
  if(expectedRevision!==revision)return {ok:false,reason:'Your plan changed. Preview it again.'}
  if(!['best','alternative'].includes(selectedRoute))return {ok:false,reason:'Choose a valid route.'}
  const next=prepareLimits(args)
  if(!next.ok)return next
  // Recompute against current inventory before committing. An observer must
  // never see the lowest-fee plan on the way to a selected one-stop option.
  const options=solve(next.limits)
  if(!options[selectedRoute])return {ok:false,reason:options.reason||'That option is not available.'}
  if(route===selectedRoute&&sameLimits(next.limits,limits))return read()
  return replacePlan(next.limits,selectedRoute)
 }
 function choose(r){
  if(!['best','alternative'].includes(r)||!read()[r])return {ok:false,reason:'That option is not available.'}
  if(route!==r){route=r;revision++;pass=null}return notify()
 }
 function issue(v){
  const s=read()
  if(v!==revision||!s.selected)return {ok:false,reason:'Your plan changed. Check it again.'}
  if(!pass)pass={code:'LK-'+String(revision).padStart(3,'0'),day:limits.day,plan:s.selected}
  return notify()
 }
 return {read,update,applyPreview,reset,restoreLimits,choose,issue,clear:()=>{pass=null;revision++;return notify()},subscribe:fn=>subscribers.add(fn),catalog:()=>({tasks:TASKS,branches:BRANCHES,inventory:ITEMS})}
}
export const desk=makeStore()
