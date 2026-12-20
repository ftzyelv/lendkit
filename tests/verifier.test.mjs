import test from 'node:test'
import assert from 'node:assert/strict'
import * as planner from '../planner.mjs'
import { verifyCatalog } from '../verify-plans.mjs'

test('the grid exercises the featured comparison, Sunday shortfall and deposit limit', () => {
  const examples = new Map()
  const stats = verifyCatalog({
    ...planner,
    solve(input) {
      const result = planner.solve(input)
      const { tasks, budget, maxStops, day, cashCap, depositCap } = input
      if (tasks.join(',') === 'move,protect,assemble' && budget === 12 && maxStops === 2)
        examples.set([day, cashCap, depositCap].join('/'), result)
      return result
    }
  })
  assert.equal(stats.checked, 3600)
  assert.deepEqual([stats.cash36, stats.deposit25, stats.both], [900, 1200, 300])
  const { best, alternative } = examples.get('sat/36/60')
  const price = plan => [plan.stops.length, plan.fee, plan.deposit]
  assert.deepEqual(price(best), [2, 9, 27])
  assert.deepEqual(price(alternative), [1, 10, 22])
  assert.deepEqual(price(examples.get('sat/999/25').best), [1, 10, 22])
  const sunday = examples.get('sun/36/60')
  assert.deepEqual([sunday.minimumCash, sunday.shortfall], [46, 10])
})

// A campus equipment desk with a different item, branch and task vocabulary.
const camera = { id: 'camera', branch: 'media', covers: ['film'], days: ['sat'], fee: 5, deposit: 28, buy: 120 }
const desk = {
  ITEMS: [camera],
  TASKS: [{ id: 'film' }],
  solve({ day, budget, depositCap, cashCap }) {
    const unavailable = { ok: false, best: null, alternative: null }
    if (day !== 'sat' || budget < 5 || depositCap < 28) return unavailable
    if (cashCap < 33) return { ...unavailable, minimumCash: 33, shortfall: 33 - cashCap }
    const best = { items: [camera], stops: ['media'], fee: 5, deposit: 28, buy: 120 }
    return { ok: true, best, alternative: null }
  }
}

test('case counts and expected plans adapt to a replacement catalog', () => {
  assert.deepEqual(verifyCatalog(desk), {
    checked: 240, feasible: 24, infeasible: 216, alternatives: 0,
    shortfalls: 8, cash36: 60, deposit25: 80, both: 20
  })
})

test('the checker rejects an incorrect cash shortfall and identifies the input', () => {
  assert.throws(() => verifyCatalog({
    ...desk,
    solve(input) {
      const result = desk.solve(input)
      if (result.shortfall) result.shortfall++
      return result
    }
  }), /Incorrect pickup shortfall[\s\S]*"cashCap":31/)
})
