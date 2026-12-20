// Page-owned policy. Both the local rules and the optional model run through
// the same Engine, with a short-lived capability set for each visitor turn.
import {ActionRegistry} from './runtime/actions.js'
import {classify,answerInfo,describe,compareCashRoutes} from './local.mjs'
import {desk,sameLimits} from './store.mjs'
import {solve} from './planner.mjs'

const read='read_plan', change='change_limits', choose='choose_route', issue='issue_pickup_pass'
const stale='Your plan changed. Check the latest total and try again.'
const refused='That action was outside this request. Check your current plan.'
const sameArgs=(a,b)=>Object.keys(a).length===Object.keys(b).length &&
  Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k])

// Models sometimes repeat the current day or budget along with the requested
// change. Do not silently apply any other hypothetical constraint.
function matchesPreview(args,patch,limits){
  return Object.keys(patch).every(k=>args[k]===patch[k]) &&
    Object.keys(args).every(k=>Object.hasOwn(patch,k)||args[k]===limits[k])
}

function capabilities(intent){
  if(intent.op==='change')return [read,change]
  if(intent.op==='route')return [read,choose]
  // A request to finish may recheck settings and request a pass for the
  // current revision. The execution guard below permits only no-op setup.
  if(intent.op==='pass')return intent.finish?[read,change,choose,issue]:[read,issue]
  return [read]
}

function allowed(turn,name,args){
  if(!turn.names.includes(name)||!args||typeof args!=='object'||Array.isArray(args))return false
  const {intent,start}=turn
  if(name===read){
    if(!Object.keys(args).length)return true
    if(intent.op==='preview')return matchesPreview(args,intent.patch,start.limits)
    return intent.op==='unknown' // an open-ended model question can run a what-if only
  }
  if(!turn.currentRead||turn.pending||turn.passTried)return false
  if(name===issue)return !start.pass && !!start.selected && sameArgs(args,{revision:start.revision})
  if(intent.finish){
    if(name===change)return Object.keys(args).every(k=>Object.hasOwn(start.limits,k)&&args[k]===start.limits[k])
    return name===choose && sameArgs(args,{route:start.route})
  }
  if(name===change)return sameArgs(args,intent.patch)
  return name===choose && sameArgs(args,{route:intent.route})
}

function prepareChange(turn,name,args,origin,id){
  const s=turn.start
  const limits=name===change?{...s.limits,...args}:s.limits
  const route=name===choose?args.route:s.route
  if(route===s.route && sameLimits(limits,s.limits))return {...s,unchanged:true}
  const next=name===change?solve(limits).best:s[route]
  if(name===choose&&!next)return {ok:false,reason:'There is no such route for the current limits.'}
  const pending={id,name,origin,revision:s.revision,args:structuredClone(args),
    before:s.selected,after:next,oldLimits:s.limits,oldRoute:s.route,clearsPass:!!s.pass}
  turn.pending=pending
  return {ok:true,pending:true,revision:s.revision,action:name,arguments:args,
    message:'Proposed only. No settings changed. Wait for the visitor to confirm on this page.'}
}

function answer(t,guidedText){
  if(t.passIssued)return 'Demo pass '+t.passIssued.code+' created. '+describe(t.start.selected)+'.'
  if(t.passCancelled)return 'Cancelled. No new pass was issued. Your plan is unchanged.'
  if(t.error)return t.error
  if(t.pending)return 'Review the proposed change below. Your current plan is unchanged.'
  if(!t.readResult)return 'No plan was verified. Try “Check my total” or use the controls below.'
  if(t.unchanged)return 'Those settings are already in place. No change was needed.'
  if(guidedText)return guidedText
  const info=answerInfo(t.intent.op,t.readResult)
  if(info)return info
  if(t.preview){
    const {preview:p,patch}=t.preview
    if(!p.ok)return 'Preview only. '+p.reason+' Current plan unchanged.'
    if(patch.cashCap!=null&&patch.cashCap!==999&&p.alternative&&t.canPick)return compareCashRoutes(p)
    const left=patch.cashCap!=null&&patch.cashCap!==999?' $'+(patch.cashCap-p.upfront)+' left.':''
    return 'Preview only · '+describe(p.selected)+'.'+left+' '+p.comparison+' Current plan unchanged.'
  }
  if(t.intent.op==='preview')return 'No matching preview was returned. Your current plan is unchanged.'
  const s=t.readResult
  if(!s.ok)return s.reason
  const prefix=s.pass?'Demo pass '+s.pass.code+' · ':'Current plan · '
  return prefix+describe(s.selected)+'. '+s.selected.items.map(i=>i.name).join(', ')+'.'
}

// Use the reference registry's schema validation, same-origin entries,
// confirmation hook and receipts. No changes to the vendored runtime.
export class ChatActions extends ActionRegistry{
  #turn=null
  #pending=null

  dismiss(){this.#pending=null}

  confirm(id,origin){
    const p=this.#pending
    if(!p||id!==p.id||origin!==p.origin)return {ok:false,reason:'No matching proposal.'}
    this.dismiss() // consume once, even on failure
    if(this.#turn||desk.read().revision!==p.revision)return {ok:false,reason:stale}
    const state=p.name===change?desk.update(p.args):desk.choose(p.args.route)
    // A valid limit may intentionally result in no feasible kit.
    return {ok:true,id:p.id,revision:state.revision,state}
  }

  // The direct buttons are explicit visitor actions, never tools for chat.
  direct(plan,confirm,id){
    if(this.#turn)throw Error('Finish the current question first.')
    // Checking a total beside a pending chat proposal must leave it actionable.
    const entry=plan.length===1?plan[0].entry:null
    if(entry?.name!==read||entry!==this.entries.get(entry.ref))this.dismiss()
    return super.execute(plan,confirm,id)
  }

  async execute(plan,confirm,id){
    const t=this.#turn
    if(!t||t.error||plan.length!==1)throw Error(refused)
    const {entry,args}=plan[0]
    const name=entry.name
    if(t.start.revision!==desk.read().revision)t.error=stale
    else if(entry!==this.entries.get(entry.ref)||new URL(entry.base).origin!==t.origin||
            !allowed(t,name,args))t.error=refused
    if(t.error)throw Error(t.error)

    // Swap only the per-call handler for ordinary chat writes. The registry
    // still returns a real receipt, explicitly describing a pending proposal.
    const ordinary=name===change||name===choose
    const handler=ordinary?(input,{requestId})=>prepareChange(t,name,input,t.origin,requestId):entry.execute
    const execute=(input,context)=>{
      if(this.#turn!==t||t.start.revision!==desk.read().revision)throw Error(stale)
      return handler(input,context)
    }
    if(name===issue)t.passTried=true
    const receipts=await super.execute([{...plan[0],entry:{...entry,execute}}],confirm,id)
    const receipt=receipts?.[0], result=receipt?.result
    let status=receipt?.status||'cancelled'
    if(!receipts&&name===issue)t.passCancelled=true
    else if(status!=='succeeded'||!result){
      t.error='Could not verify the outcome. Check the plan before trying again.'
    }else if(name===read){
      t.readResult=result
      if(!Object.keys(args).length)t.currentRead=true
      if(result.preview){
        const cash={cashCap:args.cashCap}
        t.canPick=!!result.preview.ok&&!!result.preview.alternative&&args.cashCap<999&&
          matchesPreview(args,cash,t.start.limits)
        t.preview={preview:result.preview,revision:result.revision,patch:t.canPick?cash:structuredClone(args)}
      }
    }else if(!result.ok){
      t.error=result.reason||refused
      status='rejected'
    }else if(name===issue)t.passIssued=result.pass
    else if(result.pending)status='proposed'
    else if(result.unchanged){t.unchanged=true;status='unchanged'}
    t.trace.push({name,status})
    t.report([...t.trace])
    return receipts
  }

  async ask(engine,text,report=()=>{}){
    if(this.#turn||engine.actions!==this)throw Error('Chat is unavailable.')
    this.dismiss()
    const intent=classify(text),client=engine.top.llm
    const t={intent,names:capabilities(intent),start:desk.read(),origin:new URL(engine.top.base).origin,
      trace:[],report}
    this.#turn=t
    // Filtering the advertised schemas alone is insufficient. The runner
    // builds its dispatch table before the first model request.
    const chat=async request=>{
      const tools=request.tools.filter(tool=>t.names.some(name=>tool.function.name==='website_'+name))
      const reply=await client.chat({...request,tools,onContentDelta:undefined})
      request.signal?.throwIfAborted()
      if(this.#turn!==t||desk.read().revision!==t.start.revision)throw Error(stale)
      const calls=reply.toolCalls
      if(!Array.isArray(calls))t.error=refused
      else if(calls.length){
        // Require a single, ordered receipt per step. Never dispatch a mixed
        // batch where a pass could race an unsigned change.
        const fn=calls[0]?.function
        let args
        try{args=JSON.parse(fn?.arguments||'{}')}catch{}
        if(!t.error&&calls.length===1&&fn&&tools.some(tool=>tool.function.name===fn.name)
           &&allowed(t,fn.name.slice('website_'.length),args))return reply
        t.error=t.error||refused
      }
      // Only our local rule client can supply final text. Ground model
      // answers before the Engine stores them in its conversation history.
      const content=answer(t,engine.byokKey?'':reply.content)
      return {...reply,content,toolCalls:[],finishReason:'stop'}
    }
    engine.top.llm={baseUrl:client.baseUrl,mock:client.mock,publisherFunded:client.publisherFunded,chat}
    try{
      const message=await engine.run(text)
      if(desk.read().revision!==t.start.revision)return {message:stale,trace:t.trace,stale:true}
      if(!t.error&&t.pending)this.#pending=t.pending
      const cards=!t.error&&t.canPick?t.preview:null
      return {message,trace:t.trace,preview:cards,pending:structuredClone(this.#pending)}
    }catch(error){
      // A provider can drop the stream after the browser has already acted.
      // Never issue another pass or manufacture success to recover.
      if(desk.read().revision!==t.start.revision)return {message:stale,trace:t.trace,stale:true}
      if(t.passIssued||t.passCancelled)return {message:answer(t),trace:t.trace,interrupted:true}
      throw error
    }finally{
      engine.top.llm=client
      this.#turn=null
    }
  }
}
