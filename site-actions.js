import {desk,sameLimits} from './store.mjs'
import {solve,tradeoff} from './planner.mjs'
export function registerActions(registry){
 const add=(name,effect,description,properties,required,execute)=>registry.register({name,effect,description,inputSchema:{type:'object',additionalProperties:false,properties,required},execute})
 const dollars={type:'integer',minimum:0,maximum:999}
 const previewFields={
  depositCap:{...dollars,description:'Refundable deposit limit only.'},
  budget:{...dollars,description:'Nonrefundable rental fee limit only.'},
  cashCap:{...dollars,description:'Funds available at pickup, rental fee plus refundable deposit. 999 means unset.'},
  day:{type:'string',enum:['sat','sun']},maxStops:{type:'integer',enum:[1,2]}
 }
 add('read_plan','read','Read the current plan, inventory, fees and revision. For a what-if question pass hypothetical limits here. Use preview.selected and preview.upfront for the plan that would be applied. The preview does not change the plan, pass or revision.',previewFields,[],(args={})=>{
  const s=desk.read()
  const result={...s,...desk.catalog()}
  if(Object.keys(args).length){
   const limits={...s.limits,...args}
   const r=solve(limits)
   const route=sameLimits(limits,s.limits)?s.route:'best'
   const selected=r[route]||null
   result.preview={limits,...r,route,selected,upfront:selected?selected.fee+selected.deposit:null,comparison:s.selected&&selected?tradeoff(s.selected,selected):''}
  }
  return result
 })
 add('change_limits','write','In chat, propose only the settings the visitor explicitly requested. A pending proposal requires a separate click on the page. Never relax limits to make a kit fit.',{...previewFields,tasks:{type:'array',items:{type:'string',enum:['move','protect','assemble','clean']},minItems:1,maxItems:4}},[],a=>desk.update(a))
 add('choose_route','write','In chat, propose a switch to best (lowest fee) or alternative (fewer stops). The page waits for the visitor to confirm before switching.',{route:{type:'string',enum:['best','alternative']}},['route'],a=>desk.choose(a.route))
 add('issue_pickup_pass','irreversible','Generate a demo pass in this tab for the visitor-approved current plan revision. No payments or real reservations.',{revision:{type:'integer',minimum:1}},['revision'],a=>desk.issue(a.revision))
}
