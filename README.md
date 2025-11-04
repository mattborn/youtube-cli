# youtube-cli

Download YouTube video transcripts via the YouTube Data API.

## Setup

[Manage Google Cloud project](https://console.cloud.google.com/apis/dashboard?project=pastor-bot)

## Usage

```bash
node auth  # First time only
node main
```

Follow the prompts to:
1. Cache all video IDs from your uploads playlist
2. Fetch caption IDs for each video
3. Download transcripts to `./{playlistId}/{YEAR}/`

## Tasks

- [x] Create Google Cloud project
- [x] Create OAuth credentials
- [x] Add `http://localhost:3000/oauth2callback` to authorized redirect URIs
- [x] Add `YT_CLIENT_ID` and `YT_CLIENT_SECRET` to `.env`
