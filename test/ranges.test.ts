import test from 'node:test'
import assert from 'node:assert/strict'
import { clock, importRows, ranges, checkRanges } from '../ui/ranges.ts'

test('range validation points to each invalid control and prevents partial export', () => {
  const row = { id: 'c001', start: '00:01', end: '00:02' }
  const { cuts, issues } = checkRanges(
    [row, { ...row, start: '00:04', end: '00:03' }, { ...row, id: 'b', end: '00:61' }],
    3000,
  )
  assert.deepEqual(cuts, [])
  assert.deepEqual(
    issues.map(({ row, field }) => [row, field]),
    [
      [1, 'id'],
      [1, 'start'],
      [1, 'end'],
      [2, 'end'],
    ],
  )
  assert.deepEqual(checkRanges([row], 3000).issues, [])
})

test('desktop timestamps preserve milliseconds, priority and long durations', () => {
  const data = [
    { id: 'b', startMs: 28800001, endMs: 28800120 },
    { id: 'a', startMs: 1, endMs: 9000 },
  ]
  const rows = importRows(JSON.stringify(data))
  assert.equal(clock(28800001), '08:00:00.001')
  assert.deepEqual(ranges(rows, null), data)
  assert.equal(ranges([{ id: 'a', start: '01:09.2', end: '01:10' }], null)[0].startMs, 69200)
  assert.throws(() => ranges(rows, 500))
  assert.throws(() => importRows('[]'))
  assert.throws(() => importRows('[{"id":"a","startMs":1.2,"endMs":2}]'))
  assert.throws(() => ranges([{ id: 'x', start: '00:60', end: '01:05' }], null))
})
