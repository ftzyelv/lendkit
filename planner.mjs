// Synthetic weekend inventory, including illustrative purchase prices, in USD.
// Nothing here checks stock at a real library or creates a reservation.
const freezeRows = rows => Object.freeze(rows.map(Object.freeze))
export const TASKS = freezeRows([
  {id: 'move', label: 'Move boxes'},
  {id: 'protect', label: 'Protect furniture'},
  {id: 'assemble', label: 'Take furniture apart'},
  {id: 'clean', label: 'Clean up'}
])
export const BRANCHES = freezeRows([
  {id: 'east', name: 'East Library'},
  {id: 'west', name: 'West Workshop'}
])

const both = Object.freeze(['sat', 'sun'])
const saturday = Object.freeze(['sat'])
export const ITEMS = freezeRows([
  {id: 'dolly', name: 'Folding hand truck', branch: 'east', covers: ['move'], fee: 3, deposit: 20, buy: 50, days: saturday},
  {id: 'pads', name: 'Moving blankets', branch: 'east', covers: ['protect'], fee: 2, deposit: 10, buy: 18, days: both},
  {id: 'driver', name: 'Ratchet driver set', branch: 'east', covers: ['assemble'], fee: 5, deposit: 20, buy: 28, days: both},
  {id: 'kit', name: 'All-in-one moving kit', branch: 'east', covers: ['move', 'protect', 'assemble'], fee: 9, deposit: 40, buy: 96, days: saturday},
  {id: 'vacuum', name: 'Compact vacuum', branch: 'east', covers: ['clean'], fee: 3, deposit: 15, buy: 60, days: both},
  {id: 'cart', name: 'Platform cart', branch: 'west', covers: ['move'], fee: 6, deposit: 12, buy: 60, days: both},
  {id: 'wrap', name: 'Reusable padded furniture cover', branch: 'west', covers: ['protect'], fee: 3, deposit: 5, buy: 20, days: both},
  {id: 'hex', name: 'Hex key set', branch: 'west', covers: ['assemble'], fee: 1, deposit: 5, buy: 18, days: saturday},
  {id: 'broom', name: 'Broom & dustpan', branch: 'west', covers: ['clean'], fee: 1, deposit: 5, buy: 14, days: both},
  {id: 'reset', name: 'Move-out kit', branch: 'west', covers: ['assemble', 'clean'], fee: 4, deposit: 12, buy: 35, days: both}
].map(row => ({...row, covers: Object.freeze(row.covers)})))

const failed = reason => ({ok: false, best: null, alternative: null, reason})
const compare = (a, b) => a.fee - b.fee || a.stops.length - b.stops.length ||
  a.deposit - b.deposit || a.items.length - b.items.length

export function tradeoff(before, after) {
  const diff=(d,what)=>d?'$'+Math.abs(d)+(d>0?' more ':' less ')+what:''
  const fee=after.fee-before.fee,hold=after.deposit-before.deposit
  const changes=[diff(fee,'in fees'),diff(hold,'on hold'),diff(fee+hold,'upfront')].filter(Boolean)
  if(!changes.length)return 'Same fee and deposit.'
  if(fee+hold===0)changes.push('same total at pickup')
  return changes.join(', ')+'.'
}

function enumerate(tasks, day) {
  const stock = ITEMS.filter(item => item.days.includes(day) && item.covers.some(t => tasks.includes(t)))
  const plans = []
  for (let bits = 1; bits < 2 ** stock.length; bits++) {
    const items = stock.filter((_, i) => bits & (1 << i))
    // Every requested task must be covered. Every tool must contribute at
    // least one unique task, so a redundant pickup never becomes a runner-up.
    const counts = tasks.map(t => items.filter(item => item.covers.includes(t)).length)
    if (counts.includes(0)) continue
    if (items.some(item => !tasks.some((t, i) => counts[i] === 1 && item.covers.includes(t)))) continue
    const total = key => items.reduce((sum, item) => sum + item[key], 0)
    const stops = [...new Set(items.map(item => item.branch))]
    plans.push({items, stops, fee: total('fee'), deposit: total('deposit'), buy: total('buy')})
  }
  return plans.sort(compare)
}

const due = plan => plan.fee + plan.deposit

function explainFailure(plans, budget, depositCap, maxStops, cashCap) {
  if (!plans.length) return 'No matching kit is available that day. Try the other day.'
  const changes = plans.map(plan => {
    const fee = Math.max(0, plan.fee - budget)
    const hold = Math.max(0, plan.deposit - depositCap)
    const cash = Math.max(0, due(plan) - cashCap)
    const extraStop = plan.stops.length > maxStops
    const edits = []
    if (fee) edits.push('a fee budget of $' + plan.fee)
    if (hold) edits.push('a refundable deposit limit of $' + plan.deposit)
    if (cash) edits.push('a cash limit of $' + due(plan) + ' at pickup')
    if (extraStop) edits.push('two pickup stops')
    return {edits, extraStop, dollars: Math.max(fee + hold, cash), plan}
  })
  // Prefer the fewest changed limits. Preserve a one-stop request on ties,
  // then minimize additional dollars without counting the same cash twice.
  changes.sort((a,b) => a.edits.length - b.edits.length ||
    Number(a.extraStop) - Number(b.extraStop) || a.dollars - b.dollars ||
    compare(a.plan, b.plan))
  const {edits} = changes[0]
  return 'No kit meets all limits. Try ' + edits.join(' and ') + '.' +
    (cashCap < 999 ? ' Limits never increase automatically.' : '')
}

/** Fee is the rental cost. Deposit is a separate refundable hold. Never relax
 * a user limit or switch days on their behalf, even for the alternative. */
export function solve(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return failed('Choose your move details.')
  const {tasks = ['move', 'protect', 'assemble'], day = 'sat', budget = 12,
    maxStops = 2, depositCap = 60, cashCap = 999} = input
  if (!Array.isArray(tasks) || !tasks.length) return failed('Select at least one task.')
  if (!['sat', 'sun'].includes(day)) return failed('Choose Saturday or Sunday.')
  if (![1, 2].includes(maxStops)) return failed('Choose one or two pickup stops.')
  if (![budget, depositCap].every(n => Number.isFinite(n) && n >= 0))
    return failed('Enter a nonnegative fee budget and deposit limit.')
  if (!Number.isInteger(cashCap) || cashCap < 0 || cashCap > 999)
    return failed('Enter a whole-dollar cash limit from $0 to $999.')
  const requested = [...new Set(tasks)]
  if (requested.some(t => !TASKS.some(task => task.id === t))) return failed('Choose only tasks in the catalog.')
  const plans = enumerate(requested, day)
  const eligible = plans.filter(p => p.fee <= budget && p.deposit <= depositCap && p.stops.length <= maxStops)
  if (!eligible.length) return failed(explainFailure(plans, budget, depositCap, maxStops, cashCap))
  const feasible = eligible.filter(p => due(p) <= cashCap)
  if (!feasible.length) {
    // The lowest fee can tie up more cash than a higher fee. Keep every other
    // limit intact when quoting the smallest amount that would work.
    const closest = eligible.reduce((a,b) => due(b) < due(a) ? b : a)
    const minimumCash = due(closest), shortfall = minimumCash - cashCap
    const reason = 'No kit fits $' + cashCap + ' in cash. With your other limits, you need at least $' +
      minimumCash + ' at pickup ($' + closest.fee + ' rental fee + $' + closest.deposit + ' refundable deposit). ' +
      'You are $' + shortfall + ' short. Limits never increase automatically.'
    return {...failed(reason), minimumCash, shortfall}
  }
  const best = feasible[0]
  const alternative = feasible.find(p => p.stops.length < best.stops.length) ?? null
  return {ok: true, best, alternative, reason: ''}
}
