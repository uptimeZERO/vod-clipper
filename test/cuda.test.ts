import test from 'node:test'
import assert from 'node:assert/strict'
import { selectTargets } from '../scripts/build-cuda.ts'

const compiler = 'compute_75\r\ncompute_86\r\ncompute_89\r\ncompute_120\r\n'
test('CUDA setup compiles for reported GPUs including two-digit major versions', () => {
  for (const cap of ['7.5', '8.6', '8.9', '12.0']) {
    assert.deepEqual(selectTargets(cap, compiler), [cap.replace('.', '')])
  }
  assert.deepEqual(selectTargets('8.9\r\n7.5\r\n8.9\r\n12.0', compiler), ['75', '89', '120'])
})
test('missing or unsupported capability selects upstream compatibility defaults', () => {
  for (const caps of ['', 'N/A', '13.0', '8.6\n13.0', '7.5\n[Not Supported]']) {
    assert.deepEqual(selectTargets(caps, compiler), [])
  }
  assert.deepEqual(selectTargets('8.6', compiler, '75;89'), ['75', '89'])
  assert.throws(() => selectTargets('8.6', compiler, '999'), /nvcc/)
})
