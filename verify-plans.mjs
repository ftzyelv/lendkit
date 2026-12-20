/**
 * LendKit | Independent plan checker for small rental catalogs
 *
 * Save verify-plans.mjs and planner.mjs in the same folder.
 * In that folder run: node verify-plans.mjs  (Node.js 18+, no npm install)
 * The check runs offline. A mismatch prints the input and exits nonzero.
 *
 * The bundled catalog gives 3,600 cases: 2 days x 15 nonempty task sets
 * x 2 stop limits x 5 fee budgets x 3 deposit limits x 4 pickup limits.
 * The pickup limit covers the fee and refundable deposit together.
 * We compare both the best plan and any fewer-stop alternative against
 * every available item subset. This checks the planner on this grid.
 * It does not test chat, reservations, live stock or real-world prices.
 *
 * To try another planner, supply the same ITEMS, TASKS and solve(input)
 * exports in planner.mjs, or call verifyCatalog({ITEMS, TASKS, solve}).
 * When only funds are insufficient, solve returns minimumCash and shortfall.
 * Adjust the grid below for your own catalog. Prices use whole US dollars.
 * Keep the sample small: each extra available item doubles the search.
 */
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import * as planner from './planner.mjs'

const days = ['sat', 'sun']
const stopLimits = [1, 2]
const budgets = [1, 5, 9, 12, 18]
const depositCaps = [22, 25, 60]
const cashCaps = [999, 36, 35, 31] // 999 is the demo's unset limit.

// Include even redundant combinations. No production search or sorting
// routines are used. Equal scores can be satisfied by different kits.
function subsets(values) {
  let sets = [[]]
  for (const value of values) sets = sets.concat(sets.map(set => [...set, value]))
  return sets
}

function describe(items) {
  const sum = key => items.reduce((n, item) => n + item[key], 0)
  return {
    covered: new Set(items.flatMap(item => item.covers)),
    stops: [...new Set(items.map(item => item.branch))].sort(),
    fee: sum('fee'), deposit: sum('deposit'), buy: sum('buy'), count: items.length
  }
}

// Minimize the fee first. Break ties by stops, deposit, then item count.
function optimum(plans) {
  if (!plans.length) return null
  let tied = plans
  for (const score of [p => p.fee, p => p.stops.length, p => p.deposit, p => p.count]) {
    const minimum = tied.reduce((min, p) => Math.min(min, score(p)), Infinity)
    tied = tied.filter(p => score(p) === minimum)
  }
  return tied[0]
}

function checkPlan(plan, expected, stock, tasks, cashCap) {
  if (!expected) return assert.equal(plan, null, 'Expected no plan')
  assert.ok(plan, 'Missing feasible plan')
  const ids = plan.items.map(item => item.id)
  assert.equal(new Set(ids).size, ids.length, 'Repeated item')
  const items = ids.map(id => stock.find(item => item.id === id))
  assert.ok(items.every(Boolean), 'Unknown or unavailable item')
  assert.deepEqual(plan.items, items, 'Item details differ from the catalog')
  const actual = describe(items)
  assert.ok(actual.fee + actual.deposit <= cashCap, 'Pickup total exceeds cash limit')
  assert.ok(tasks.every(task => actual.covered.has(task)), 'Incomplete task coverage')
  assert.deepEqual([...plan.stops].sort(), actual.stops, 'Incorrect pickup branches')
  for (const field of ['fee', 'deposit', 'buy']) {
    assert.equal(plan[field], actual[field], 'Incorrect total for ' + field)
  }
  const rank = p => [p.fee, p.stops.length, p.deposit, p.count]
  assert.deepEqual(rank(actual), rank(expected), 'Expected optimal fee, stops, deposit and item count')
}

export function verifyCatalog({ ITEMS, TASKS, solve }) {
  assert.equal(new Set(ITEMS.map(item => item.id)).size, ITEMS.length, 'Duplicate catalog ID')
  assert.equal(new Set(TASKS.map(task => task.id)).size, TASKS.length, 'Duplicate task ID')
  const taskSets = subsets(TASKS.map(task => task.id)).slice(1)
  let checked = 0, feasible = 0, alternatives = 0, shortfalls = 0
  let cash36 = 0, deposit25 = 0, both = 0
  for (const day of days) {
    const stock = ITEMS.filter(item => item.days.includes(day))
    const candidates = subsets(stock).map(describe)
    for (const tasks of taskSets) {
      const covering = candidates.filter(p => tasks.every(task => p.covered.has(task)))
      for (const maxStops of stopLimits) for (const budget of budgets) {
        for (const depositCap of depositCaps) {
          const eligible = covering.filter(p =>
            p.stops.length <= maxStops && p.fee <= budget && p.deposit <= depositCap)
          // Cheapest rental and lowest pickup total can belong to different kits.
          const minimum = eligible.reduce((n, p) => Math.min(n, p.fee + p.deposit), Infinity)
          for (const cashCap of cashCaps) {
            const input = { day, tasks: [...tasks], maxStops, budget, depositCap, cashCap }
            const valid = eligible.filter(p => p.fee + p.deposit <= cashCap)
            const best = optimum(valid)
            const alternative = best && optimum(valid.filter(p => p.stops.length < best.stops.length))
            try {
              const result = solve(input)
              assert.equal(result.ok, Boolean(best), 'Feasibility mismatch')
              checkPlan(result.best, best, stock, tasks, cashCap)
              checkPlan(result.alternative, alternative, stock, tasks, cashCap)
              if (!best && eligible.length) {
                assert.equal(result.minimumCash, minimum, 'Incorrect minimum pickup total')
                assert.equal(result.shortfall, minimum - cashCap, 'Incorrect pickup shortfall')
                shortfalls++
              }
            } catch (error) {
              error.message += '\nInput: ' + JSON.stringify(input)
              throw error
            }
            checked++
            if (best) feasible++
            if (alternative) alternatives++
            if (cashCap === 36) cash36++
            if (depositCap === 25) deposit25++
            if (cashCap === 36 && depositCap === 25) both++
          }
        }
      }
    }
  }

  const expected = days.length * taskSets.length * stopLimits.length * budgets.length *
    depositCaps.length * cashCaps.length
  assert.ok(expected > 0, 'Empty test grid')
  assert.equal(checked, expected)
  return { checked, feasible, infeasible: checked - feasible, alternatives, shortfalls, cash36, deposit25, both }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stats = verifyCatalog(planner)
  console.log('PASS:', stats.checked, 'cases |', stats.feasible, 'feasible |', stats.infeasible,
    'infeasible |', stats.alternatives, 'with a fewer-stop alternative')
  console.log('Coverage: $36 pickup cap in', stats.cash36, 'cases | $25 deposit cap in',
    stats.deposit25, 'cases | both in', stats.both, 'cases')
  console.log('Minimum pickup total and shortfall verified in', stats.shortfalls, 'cash-only failures.')
}
