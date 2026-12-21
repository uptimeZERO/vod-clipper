import { createInterface } from 'node:readline'
import { transcribe, loadTranscript } from './transcribe.ts'
import { join } from 'node:path'
import { analyse } from './analysis.ts'

const input = createInterface({ input: process.stdin })
const controller = new AbortController()
input.once('close', () => controller.abort())
input.once('line', async (line) => {
  try {
    const options = JSON.parse(line)
    if (options.action === 'analyse') {
      const result = await analyse(
        options.file,
        options.directory,
        options.prefs,
        options.approval,
        options.key,
        controller.signal,
        (progress) => console.log(JSON.stringify({ progress })),
      )
      console.log(JSON.stringify({ result }))
      return
    }
    const result = await transcribe(options, controller.signal, (progress) =>
      console.log(JSON.stringify({ progress })),
    )
    const { segments } = loadTranscript(join(result.out, 'transcript.json'))
    console.log(JSON.stringify({ result: { ...result, segments } }))
  } catch (error) {
    console.log(
      JSON.stringify({
        error: controller.signal.aborted ? 'Cancelled. Completed windows saved.' : String(error),
      }),
    )
  } finally {
    input.close()
    process.stdin.destroy()
  }
})
