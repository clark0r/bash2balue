# bash2blue - Cloudflare Worker

Posts random bash.org IRC quotes to Bluesky every 30 minutes.

## Setup Instructions

### 1. Prerequisites
- Cloudflare account with Workers enabled
- Bluesky account
- Node.js 18+ installed locally
- Wrangler CLI installed globally: `npm install -g wrangler`

### 2. Bluesky Setup
1. Go to https://bsky.app/settings/app-passwords
2. Create an app-specific password (name it something like "bash2blue-worker")
3. Save the password - you'll need it for environment variables

### 3. Cloudflare Setup

#### 3a. Create KV Namespace
```bash
npx wrangler kv namespace create QUOTES
npx wrangler kv namespace create QUOTES --preview
```

This will output namespace IDs. Copy them and update `wrangler.toml`:
```toml
[[kv_namespaces]]
binding = "QUOTES"
id = "your-kv-namespace-id"          # from the output above
preview_id = "your-preview-kv-namespace-id"
```

#### 3b. Populate KV with Quotes
```bash
npm install
npm run populate-kv
```

This script uploads each quote individually into the KV namespace, and writes a `quote_ids` index key so the worker can select a random quote efficiently.

### 4. Deploy

#### 4a. Test Locally (Optional)
```bash
npm run dev
```
Then trigger the scheduled event in the Wrangler dashboard.

#### 4b. Set Environment Secrets
```bash
npx wrangler secret put BSKY_USERNAME
# Enter your Bluesky handle (e.g., yourname.bsky.social)

npx wrangler secret put BSKY_PASSWORD
# Enter your app-specific password from Bluesky
```

#### 4c. Deploy to Production
```bash
npm run deploy
```

#### 4d. Manual trigger for testing
To manually test the worker, send a POST request to your worker URL. GET requests are ignored to avoid accidental duplicate posts from browser asset requests.

Example:
```bash
curl -X POST https://yourthing.workers.dev/
```

### 5. Verify Deployment
- Check Cloudflare Dashboard > Workers & Pages > bash2blue
- View logs to confirm scheduled trigger is working

1. **Scheduled Trigger**: Worker runs every 30 minutes (configured in `wrangler.toml` via cron expression `*/30 * * * *`)
2. **Quote Selection**: Worker loads `quote_ids` from KV, picks a random ID, and fetches that quote's value
3. **Bluesky Post**: Authenticates with Bluesky API and posts the selected quote
4. **Error Handling**: Logs errors to Cloudflare Workers dashboard

### KV Layout
- `quote_ids` → newline-separated list of quote IDs
- `<quote id>` → formatted quote text for that ID

## Configuration

### Changing Schedule
Edit `wrangler.toml`:
```toml
[triggers]
crons = ["*/30 * * * *"]  # Every 30 minutes
# Other examples:
# "0 * * * *"         # Every hour at :00
# "0 0 * * *"         # Every day at midnight UTC
```

### Customizing Post Format
Edit the `postToBluesky` function in `src/index.ts` to change the post format:
```typescript
// Add hashtags, mention, etc.
let postText = `"${randomQuote.text}" #bash #quotes`;
```

## Troubleshooting

### KV namespace not found
- Ensure you've created the namespace and updated `wrangler.toml` with correct IDs
- Try: `npx wrangler kv namespace list`

### Bluesky authentication fails
- Check that your username and password are correct
- Ensure you're using an app-specific password, not your main password
- Verify secrets are set: `wrangler secret list`

### Worker not running on schedule
- Check Cloudflare Dashboard logs
- Ensure `crons` in `wrangler.toml` is valid
- Try manually invoking via dashboard for testing

## File Structure

```
bash2blue/
├── src/
│   └── index.ts           # Main worker code
├── scripts/
│   └── populate-kv.js     # Script to populate KV
├── bash_irc_quotes/
│   └── compiled.tsv       # Quote data
├── wrangler.toml          # Cloudflare config
├── tsconfig.json          # TypeScript config
└── package.json           # Dependencies
```

## Cost

Cloudflare Workers pricing (as of 2024):
- Free tier: 100k requests/month (more than enough for 30-minute posts)
- KV storage: Free tier includes 1GB
- This project is well within free tier limits

## License

These quotes are from bash.org and are public domain.
