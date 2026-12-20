import test from 'node:test'
import assert from 'node:assert/strict'
import { solve, ITEMS, TASKS, BRANCHES } from '../planner.mjs'

const ids = p => p.items.map(item => item.id)
const totals = p => [p.fee, p.deposit, p.buy]

test('the inventory uses unique ids, whole USD and registered branches', () => {
  assert.equal(new Set(ITEMS.map(x => x.id)).size, ITEMS.length)
  for (const i of ITEMS) {
    assert.ok(BRANCHES.some(b => b.id === i.branch))
    assert.ok(i.covers.every(c => TASKS.some(t => t.id === c)))
    assert.ok(totals(i).every(v => Number.isInteger(v) && v >= 0))
  }
})

test('default compares two pickups with one, separating fee from deposit', () => {
  const {best, alternative} = solve()
  assert.deepEqual(ids(best), ['dolly','pads','hex'])
  assert.deepEqual(best.stops, ['east', 'west'])
  assert.deepEqual(totals(best), [6, 35, 86])
  assert.deepEqual(ids(alternative), ['kit'])
  assert.deepEqual(alternative.stops, ['east'])
  assert.deepEqual(totals(alternative), [9, 40, 96])
  assert.deepEqual(solve({maxStops: 1}).best, alternative)
  assert.equal(solve({maxStops: 1}).alternative, null)
})

test('limits are inclusive for both plans', () => {
  const {best, alternative} = solve({budget: 6, depositCap: 35})
  assert.equal(best.fee, 6)
  assert.equal(alternative, null)
  assert.deepEqual(ids(solve({depositCap: 22}).best), ['cart','wrap','hex'])
  assert.match(solve({depositCap: 21}).reason, /\$22/)
  assert.match(solve({budget: 5}).reason, /\$6/)
  const impossible = solve({budget: 0, depositCap: 0})
  assert.equal(impossible.ok, false)
  assert.equal(impossible.best, null)
  assert.equal(impossible.alternative, null)
  assert.match(impossible.reason, /\$10.*\$22/)
})

test('Sunday inventory changes the cheapest kit and the one-stop minimum', () => {
  const sunday = solve({day: 'sun'})
  assert.deepEqual(ids(sunday.best), ['pads','cart','reset'])
  assert.equal(sunday.best.fee, 12)
  assert.equal(sunday.alternative, null)
  const blocked = solve({day: 'sun', maxStops: 1})
  assert.equal(blocked.ok, false)
  assert.match(blocked.reason, /\$13/)
  const feasible = solve({day: 'sun', maxStops: 1, budget: 13})
  assert.deepEqual(feasible.best.stops, ['west'])
})

test('cash covers both fee and deposit before fee-first ranking, including the one-stop alternative', () => {
  assert.deepEqual(solve({cashCap:999}),solve())
  for(const [cashCap,fee,deposit,alternativeFee] of [
    [32,10,22,null],[35,10,22,null],[36,9,27,10],[37,7,30,10],
    [40,7,30,10],[41,6,35,10],[48,6,35,10],[49,6,35,9]
  ]){
    const {best,alternative}=solve({cashCap})
    assert.deepEqual([best.fee,best.deposit],[fee,deposit])
    assert.equal(alternative?.fee??null,alternativeFee)
    if(alternative)assert.ok(alternative.fee+alternative.deposit<=cashCap)
  }
  assert.deepEqual(solve({cashCap:35}).best.stops,['west'])
  assert.equal(solve({depositCap:35}).best.fee,6)
})

test('cash shortfalls respect all other limits and never offer an unaffordable kit', () => {
  for(const [input,minimum,missing] of [
    [{cashCap:0},32,32],[{cashCap:31},32,1],[{budget:9,cashCap:31},36,5],
    [{budget:6,cashCap:35},41,6],[{day:'sun',cashCap:35},46,11],
    [{maxStops:1,budget:9,cashCap:35},49,14]
  ]){
    const r=solve(input)
    assert.deepEqual([r.ok,r.best,r.alternative,r.minimumCash,r.shortfall],[false,null,null,minimum,missing])
    assert.ok(r.reason.includes('$'+minimum+' at pickup'))
    assert.ok(r.reason.includes('$'+missing+' short'))
    assert.equal(solve({...input,cashCap:minimum}).ok,true)
    assert.equal(solve({...input,cashCap:minimum-1}).ok,false)
  }
  const r=solve({day:'sun',depositCap:25,cashCap:35})
  assert.equal(r.ok,false)
  assert.match(r.reason,/deposit limit of \$34 and a cash limit of \$46/)
  assert.equal(r.minimumCash,undefined)
})

test('duplicate tasks are harmless and invalid constraints fail closed', () => {
  assert.deepEqual(solve({tasks:['move','move']}), solve({tasks:['move']}))
  for (const input of [null, [], {day: 'mon'}, {budget: NaN}, {budget: -1}, {budget:'6'},
    {tasks: []}, {tasks: 'move'}, {tasks: ['invented']}, {depositCap: Infinity}, {maxStops: 0},
    {cashCap:-1},{cashCap:1000},{cashCap:31.5},{cashCap:'35'},{cashCap:null},{cashCap:NaN}]) {
    const result = solve(input)
    assert.equal(result.ok, false)
    assert.ok(result.reason.length)
    assert.equal(result.best, null)
  }
})

test('all 15 task sets match an independent subset oracle across 600 combinations', () => {
  let checked = 0
  for (const day of ['sat','sun']) {
    // Explore both including and skipping each tool. Keep even redundant
    // combinations so this oracle does not rely on the solver's pruning.
    const candidates = ITEMS.filter(i => i.days.includes(day)).reduce((acc, item) =>
      [...acc, ...acc.map(subset => [...subset, item])], [[]]).map(items => ({
        fee: items.reduce((n, item) => n + item.fee, 0),
        deposit: items.reduce((n, item) => n + item.deposit, 0),
        covered: new Set(items.flatMap(i => i.covers)),
        count: new Set(items.map(i => i.branch)).size
      }))
    for (let mask = 1; mask <= 15; mask++) {
      const tasks = TASKS.filter((t,i) => mask & (1 << i)).map(t => t.id)
      const candidatesForTasks = candidates.filter(c => tasks.every(t => c.covered.has(t)))
      for (const maxStops of [1,2]) for (const budget of [1,5,9,12,18]) for (const depositCap of [22,60]) {
        const plans = candidatesForTasks.filter(c => c.fee <= budget && c.deposit <= depositCap && c.count <= maxStops)
        const {ok,best,alternative} = solve({day,tasks,maxStops,budget,depositCap})
        assert.equal(ok, plans.length > 0)
        assert.equal(best?.fee ?? Infinity, Math.min(...plans.map(c => c.fee)))
        const fewerStops = plans.filter(c => c.count < best.stops.length)
        assert.equal(alternative?.fee ?? Infinity, Math.min(...fewerStops.map(c => c.fee)))
        for (const p of [best,alternative].filter(Boolean)) {
          assert.ok(p.items.every(i => i.days.includes(day)))
          assert.ok(p.fee <= budget && p.deposit <= depositCap && p.stops.length <= maxStops)
          assert.ok(tasks.every(t => p.items.some(i => i.covers.includes(t))))
        }
        checked++
      }
    }
  }
  assert.equal(checked,600)
})
