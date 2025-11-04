import 'dotenv/config'
import { google } from 'googleapis'
import fs from 'node:fs/promises'
import http from 'node:http'
import { parse } from 'node:url'

const oauth = new google.auth.OAuth2(
  process.env.YT_CLIENT_ID,
  process.env.YT_CLIENT_SECRET,
  'http://localhost:3000/oauth2callback'
)

const scopes = ['https://www.googleapis.com/auth/youtube.force-ssl']
const authUrl = oauth.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: scopes })

console.log('Authorize this app by visiting:\n', authUrl)

const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/oauth2callback')) {
    const { query } = parse(req.url, true)
    res.end('Authentication successful! You can close this window.')
    server.close()

    const { tokens } = await oauth.getToken(query.code)
    const env = await fs.readFile('.env', 'utf8')
    const updated = env.replace(/YT_REFRESH_TOKEN=.*/, `YT_REFRESH_TOKEN=${tokens.refresh_token}`)
    await fs.writeFile('.env', updated)
    console.log('\n✔ Refresh token saved to .env')
    process.exit(0)
  }
})

server.listen(3000, () => console.log('\nListening on http://localhost:3000'))
