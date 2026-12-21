import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Source } from './probe.ts'
import type { Cuts } from './timing.ts'

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function exportXml(s: Source, cuts: Cuts) {
  const rate = `<rate><timebase>${s.fps.base}</timebase><ntsc>${s.fps.ntsc ? 'TRUE' : 'FALSE'}</ntsc></rate>`
  function tc(value: string, frame: number) {
    return `<timecode>${rate}<string>${value}</string><frame>${frame}</frame>
      <displayformat>${value.includes(';') ? 'DF' : 'NDF'}</displayformat></timecode>`
  }
  const picture = `<samplecharacteristics>${rate}<width>${s.width}</width><height>${s.height}</height>
    <anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio>
    <fielddominance>none</fielddominance></samplecharacteristics>`
  const sound = `<samplecharacteristics><samplerate>${s.audio[0]?.sample_rate}</samplerate></samplecharacteristics>`
  const url = pathToFileURL(s.path).href.replaceAll('&', '%26')
  const name = escape(basename(s.path))
  const file = `<file id="file-1"><name>${name}</name><pathurl>${escape(url)}</pathurl>
    ${rate}<duration>${s.frames}</duration>${tc(s.timecode, s.timecodeFrame)}
    <media><video>${picture}</video>
    ${s.audio.map((a) => `<audio>${sound}<channelcount>${a.channels}</channelcount></audio>`).join('')}
    </media></file>`

  // xmeml source track indices enumerate audio channels, starting at one.
  const groups = s.audio.flatMap((a, i) => Array(a.channels).fill(a.channels === 2 ? i + 1 : 0))
  const tracks = [0, ...groups.map((_, i) => i + 1)]
  const type = (track: number) => (track ? 'audio' : 'video')
  const id = (i: number, track: number) => `clip-${i + 1}-${track}`
  function trackXml(track: number) {
    return (
      '<track>' +
      cuts
        .map((c, i) => {
          const links = tracks
            .map(
              (t) => `<link><linkclipref>${id(i, t)}</linkclipref>
        <mediatype>${type(t)}</mediatype><trackindex>${t || 1}</trackindex><clipindex>${i + 1}</clipindex>
        ${groups[t - 1] ? `<groupindex>${groups[t - 1]}</groupindex>` : ''}</link>`,
            )
            .join('')
          return `<clipitem id="${id(i, track)}"><name>${name}</name><enabled>TRUE</enabled>
        <duration>${s.frames}</duration>${rate}
        <start>${c.start}</start><end>${c.end}</end><in>${c.sourceIn}</in><out>${c.sourceOut}</out>
        ${!i && !track ? file : '<file id="file-1"/>'}
        <sourcetrack><mediatype>${type(track)}</mediatype><trackindex>${track || 1}</trackindex></sourcetrack>
        ${links}</clipitem>`
        })
        .join('\n') +
      '</track>'
    )
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
<sequence id="sequence-1"><name>VOD selects</name><duration>${cuts.at(-1)!.end}</duration>
${rate}${tc(s.timelineStart, 0)}
<media><video><format>${picture}</format>${trackXml(0)}</video>
${groups.length ? `<audio><format>${sound}</format>${tracks.slice(1).map(trackXml).join('\n')}</audio>` : ''}
</media></sequence></xmeml>\n`
}
