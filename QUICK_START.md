# Quick Start Guide

## 1. Install Dependencies
```bash
npm install
```

## 2. Create Cloudflare KV Namespace
```bash
wrangler kv:namespace create QUOTES
wrangler kv:namespace create QUOTES --preview
```
Copy the namespace IDs from the output and update `wrangler.toml`.

## 3. Populate KV with Quotes
```bash
npm run populate-kv
```

## 4. Set Bluesky Credentials
```bash
wrangler secret put BSKY_USERNAME
# Enter: yourname.bsky.social

wrangler secret put BSKY_PASSWORD  
# Enter: your app-specific password from https://bsky.app/settings/app-passwords
```

## 5. Deploy
```bash
npm run deploy
```

## Done! 
Your worker will now post a random quote to Bluesky every hour.

Check your Bluesky feed or the Cloudflare dashboard to verify it's working.
