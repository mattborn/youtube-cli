import 'dotenv/config'
import { google } from 'googleapis'
import fs from 'node:fs/promises'
import path from 'node:path'
import readline from 'node:readline/promises'

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const ask = async (q) => {
  await rl.question(`${q} (press enter) `)
  return true
}

const oauth = new google.auth.OAuth2(process.env.YT_CLIENT_ID, process.env.YT_CLIENT_SECRET)
oauth.setCredentials({ refresh_token: process.env.YT_REFRESH_TOKEN })
google.options({ auth: oauth })
const yt = google.youtube('v3')

const esc = (s) => `"${String(s ?? '').replaceAll('"', '""')}"`
const toCSV = (rows) =>
  ['videoId,title,publishedAt,captionIds,languages,kinds', ...rows.map((r) => [r.videoId, esc(r.title), r.publishedAt, esc((r.captionIds || []).join(';')), esc((r.languages || []).join(';')), esc((r.kinds || []).join(';'))].join(','))].join('\n')

const parseCSV = (text) => {
  if (!text?.trim()) return []
  const [header, ...lines] = text.trim().split('\n')
  const keys = header.split(',')
  return lines.map((line) => {
    const arr = []
    let cell = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cell += '"'
          i++
        } else if (ch === '"') quoted = false
        else cell += ch
      } else {
        if (ch === ',') {
          arr.push(cell)
          cell = ''
        } else if (ch === '"') quoted = true
        else cell += ch
      }
    }
    arr.push(cell)
    const obj = {}
    keys.forEach((k, i) => (obj[k] = arr[i]))
    obj.captionIds = (obj.captionIds || '').split(';').filter(Boolean)
    obj.languages = (obj.languages || '').split(';').filter(Boolean)
    obj.kinds = (obj.kinds || '').split(';').filter(Boolean)
    return obj
  })
}

const getUploadsPlaylistId = async () => {
  const { data } = await yt.channels.list({ mine: true, part: 'contentDetails' })
  return data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
}

const listAllVideos = async (uploadsId) => {
  const items = []
  let pageToken
  do {
    const { data } = await yt.playlistItems.list({ maxResults: 50, pageToken, part: 'contentDetails,snippet', playlistId: uploadsId })
    items.push(...(data.items || []).map((i) => ({ publishedAt: i.contentDetails.videoPublishedAt || i.snippet?.publishedAt || '', title: i.snippet?.title || '', videoId: i.contentDetails.videoId })))
    pageToken = data.nextPageToken
  } while (pageToken)
  return items.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt))
}

const listCaptions = async (videoId) => {
  const { data } = await yt.captions.list({ part: 'snippet', videoId })
  return (data.items || []).map((c) => ({ id: c.id, kind: c.snippet?.trackKind || '', lang: c.snippet?.language }))
}

const pickTrack = (caps) => {
  const isEn = (t) => (t.lang || '').toLowerCase().startsWith('en')
  return caps.find((t) => !t.kind && isEn(t)) || caps.find((t) => t.kind === 'ASR' && isEn(t)) || caps.find((t) => !t.kind) || caps[0]
}

const vttToText = (vtt) => {
  return vtt
    .split('\n')
    .filter((line) => !line.match(/^\d+$|^WEBVTT$|^Kind:|^Language:|-->|^$|<\d/))
    .map((line) => line.replace(/<[^>]+>/g, ''))
    .filter((line) => line.trim())
    .join('\n')
    .trim()
}

const downloadCaption = async (captionId, dest) => {
  const res = await yt.captions.download({ id: captionId, tfmt: 'vtt' }, { responseType: 'arraybuffer' })
  const vtt = Buffer.from(res.data).toString('utf8')
  await fs.writeFile(dest, vtt)
  await fs.writeFile(dest.replace('.vtt', '.txt'), vttToText(vtt))
}

try {
  const uploadsId = await getUploadsPlaylistId()
  const csvFile = path.join(uploadsId, 'videos.csv')
  await fs.mkdir(uploadsId, { recursive: true })

  // STEP 1 — cache video IDs
  if (await ask(`Step 1: cache all video IDs for uploads playlist ${uploadsId}?`)) {
    let rows = await listAllVideos(uploadsId)
    await fs.writeFile(csvFile, toCSV(rows))
    console.log(`✔ videos.csv written → ${rows.length} rows`)
  }

  // STEP 2 — append caption IDs
  if (await ask('Step 2: append caption IDs into videos.csv?')) {
    let rows = parseCSV(await fs.readFile(csvFile, 'utf8'))
    for (let i = 0; i < rows.length; i++) {
      const caps = await listCaptions(rows[i].videoId)
      rows[i].captionIds = caps.map((c) => c.id)
      rows[i].kinds = caps.map((c) => c.kind)
      rows[i].languages = caps.map((c) => c.lang)
      process.stdout.write(`\r… captions ${i + 1}/${rows.length}`)
    }
    await fs.writeFile(csvFile, toCSV(rows))
    console.log('\n✔ captions appended')
  }

  // STEP 3 — download transcripts
  if (await ask(`Step 3: download transcripts into ./${uploadsId}/{YEAR}/ ?`)) {
    const rows = parseCSV(await fs.readFile(csvFile, 'utf8'))
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const caps = (r.captionIds || []).map((id, j) => ({ id, kind: (r.kinds || [])[j], lang: (r.languages || [])[j] })).filter(Boolean)
      if (!caps.length) {
        process.stdout.write(`\rskip ${r.videoId} (no captions) ${i + 1}/${rows.length}`)
        continue
      }
      const year = (r.publishedAt || '0000').slice(0, 4)
      const dest = path.join(uploadsId, year)
      await fs.mkdir(dest, { recursive: true })
      await downloadCaption(pickTrack(caps).id, path.join(dest, `${r.videoId}.vtt`))
      process.stdout.write(`\r… saved ${uploadsId}/${year}/${r.videoId}.vtt  ${i + 1}/${rows.length}`)
    }
    console.log('\n✔ done')
  }
} catch (e) {
  console.error('Error:', e.message || e)
} finally {
  rl.close()
}
