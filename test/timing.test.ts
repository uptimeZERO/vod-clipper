import test from 'node:test'
import assert from 'node:assert/strict'
import { rate, timeline, timecodeFrames } from '../src/timing.ts'

test('60 fps half-open example and source clamp', () => {
  const cuts = timeline(
    [
      { id: 'a', startMs: 70000, endMs: 100000 },
      { id: 'b', startMs: 100001, endMs: 120000 },
    ],
    rate('60/1'),
    6010,
  )
  assert.deepEqual(
    cuts.map((c) => [c.sourceIn, c.sourceOut, c.start, c.end]),
    [
      [4200, 6000, 0, 1800],
      [6000, 6010, 1800, 1810],
    ],
  )
})
test('hour eight, fractional fps, repeated overlaps accumulate exact frame differences', () => {
  const cuts = timeline(
    Array.from({ length: 1000 }, (_, i) => ({ id: String(i), startMs: 28799000, endMs: 28800000 })),
    rate('60000/1001'),
    1800000,
  )
  assert.equal(cuts[0].sourceIn, Math.floor((28799000 * 60) / 1001))
  assert.equal(cuts[0].sourceOut, Math.ceil((28800000 * 60) / 1001))
  assert.equal(cuts.at(-1)?.end, 61000)
})
test('source timecode is independent of elapsed frames', () => {
  assert.equal(timecodeFrames('01:00:00:00', rate('30/1')), 108000)
  assert.equal(timecodeFrames('01:00:00;00', rate('60000/1001')), 215784)
  assert.throws(() => timecodeFrames('00:01:00;00', rate('30000/1001')))
})
test('reject invalid rates, ranges and duplicate IDs', () => {
  for (const v of ['0/0', '59/2', '60']) assert.throws(() => rate(v))
  const a = { id: 'a', startMs: 0, endMs: 100 }
  for (const v of [
    [],
    [a, a],
    [null],
    [{ ...a, startMs: 0.5 }],
    [{ ...a, endMs: 0 }],
    [{ ...a, startMs: 200, endMs: 300 }],
  ])
    assert.throws(() => timeline(v, rate('30/1'), 4))
})
