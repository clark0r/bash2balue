/**
 * Cloudflare Worker for posting bash.org IRC quotes to Bluesky hourly
 * 
 * Environment Variables Required:
 * - BSKY_USERNAME: Your Bluesky handle (e.g., user.bsky.social)
 * - BSKY_PASSWORD: Your Bluesky app-specific password
 */

import { splitQuoteIntoPosts } from './splitQuote';

interface Env {
  QUOTES: KVNamespace;
  BSKY_USERNAME: string;
  BSKY_PASSWORD: string;
}

interface Quote {
  id: string;
  text: string;
}

async function getRandomQuote(env: Env): Promise<Quote | null> {
  const idsRaw = await env.QUOTES.get('quote_ids');
  console.log('KV quote_ids raw:', idsRaw ? `${idsRaw.slice(0, 200)}...` : 'missing');

  if (idsRaw) {
    const ids = idsRaw.split('\n').filter(Boolean);
    console.log(`Found ${ids.length} quote IDs in quote_ids.`);
    if (ids.length > 0) {
      const randomId = ids[Math.floor(Math.random() * ids.length)];
      const text = await env.QUOTES.get(randomId);
      if (text) {
        return { id: randomId, text };
      }
      console.warn(`Quote ${randomId} exists in quote_ids but was not found in KV.`);
    }
  }

  // Fallback #1: list per-key entries in KV and pick a random key (useful when quote_ids is missing)
  try {
    const listResp = await env.QUOTES.list({ limit: 1000 });
    console.log(`KV list returned ${listResp.keys.length} keys`);
    if (listResp.keys && listResp.keys.length > 0) {
      // exclude any index/legacy keys
      const candidateKeys = listResp.keys
        .map((k: any) => k.name)
        .filter((n: string) => n && n !== 'quote_ids' && n !== 'quotes_data');
      console.log(`Candidate keys for sampling: ${Math.min(candidateKeys.length, 10)} shown`);
      if (candidateKeys.length > 0) {
        const randomId = candidateKeys[Math.floor(Math.random() * candidateKeys.length)];
        const text = await env.QUOTES.get(randomId);
        if (text) return { id: randomId, text };
      }
    }
  } catch (e) {
    console.log('KV list() failed or not permitted in this environment:', String(e));
  }

  // Fallback #2: try reading the legacy combined quotes_data key
  const combined = await env.QUOTES.get('quotes_data');
  console.log('KV quotes_data present:', combined ? 'yes' : 'no');
  if (combined) {
    const parsed = parseQuotes(combined);
    console.log(`Parsed ${parsed.length} legacy quotes from quotes_data.`);
    if (parsed.length > 0) {
      const randomQuote = parsed[Math.floor(Math.random() * parsed.length)];
      return {
        id: randomQuote.id,
        text: `Quote #${randomQuote.id} (score ${randomQuote.score})\n\n${randomQuote.text}`,
      };
    }
  }

  console.log('No quotes found in KV. Please populate QUOTES namespace.');
  return null;
}

// Parse TSV data into quote objects for fallback only
function parseQuotes(tsvData: string): Array<{ id: string; score: string; text: string }> {
  const lines = tsvData.trim().split('\n');
  const quotes: Array<{ id: string; score: string; text: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split('\t');
    if (parts.length >= 3) {
      const text = parts[2].replace(/\\n/g, '\n').trim();
      quotes.push({
        id: parts[0],
        score: parts[1],
        text: text,
      });
    }
  }

  return quotes;
}

// Authenticate with Bluesky and get session token
async function authenticateBluesky(
  username: string,
  password: string
): Promise<{ accessJwt: string; did: string }> {
  const response = await fetch('https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      identifier: username,
      password: password,
    }),
  });

  if (!response.ok) {
    let bodyText: string;
    try {
      bodyText = await response.text();
    } catch (e) {
      bodyText = '<unable to read response body>';
    }
    console.error('Bluesky auth failed', { status: response.status, statusText: response.statusText, body: bodyText });
    throw new Error(`Bluesky auth failed: ${response.status} ${response.statusText} - ${bodyText}`);
  }

  const data = (await response.json()) as { accessJwt: string; did: string };
  return data;
}

// Post to Bluesky
interface PostedRecord {
  uri: string;
  cid: string;
}

async function postToBluesky(
  token: string,
  did: string,
  text: string,
  replyTo?: PostedRecord
): Promise<PostedRecord> {
  const now = new Date().toISOString();

  const body: any = {
    repo: did,
    collection: 'app.bsky.feed.post',
    record: {
      text: text,
      createdAt: now,
      langs: ['en'],
    },
  };

  if (replyTo) {
    body.record.reply = {
      root: {
        uri: replyTo.uri,
        cid: replyTo.cid,
      },
      parent: {
        uri: replyTo.uri,
        cid: replyTo.cid,
      },
    };
  }

  const response = await fetch('https://bsky.social/xrpc/com.atproto.repo.createRecord', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Bluesky post failed: ${response.statusText} - ${error}`);
  }

  const responseData = (await response.json()) as { uri?: string; cid?: string };
  const uri = responseData.uri || '';
  const cid = responseData.cid || uri;

  if (!uri) {
    throw new Error('Bluesky createRecord did not return a URI');
  }

  return { uri, cid };
}

async function runQuotePost(env: Env): Promise<Quote> {
  const randomQuote = await getRandomQuote(env);
  if (!randomQuote) {
    throw new Error('No quotes available to post');
  }

  const chunks = splitQuoteIntoPosts(randomQuote.text, 280);

  console.log(`Authenticating with Bluesky as ${env.BSKY_USERNAME}...`);
  const { accessJwt: token, did } = await authenticateBluesky(
    env.BSKY_USERNAME,
    env.BSKY_PASSWORD
  );

  let replyTo: PostedRecord | undefined;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    console.log(`Posting part ${i + 1}/${chunks.length} for quote ${randomQuote.id}...`);
    const posted = await postToBluesky(token, did, chunk, replyTo);
    replyTo = posted;
  }

  console.log(`Successfully posted quote ${randomQuote.id} in ${chunks.length} part(s)`);
  return randomQuote;
}

// Main handler for scheduled trigger and optional manual fetch trigger
export default {
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    try {
      console.log('Starting scheduled quote post...');
      await runQuotePost(env);
    } catch (error) {
      console.error('Error in scheduled worker:', error);
      throw error;
    }
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    // Only allow POST for manual triggers to avoid double-posts caused by
    // browsers also requesting /favicon.ico or other GET requests.
    if (request.method !== 'POST') {
      return new Response('Nothing to see here.', {
        status: 200,
      });
    }

    // Optionally ignore favicon requests explicitly by path
    try {
      const url = new URL(request.url);
      if (url.pathname === '/favicon.ico') {
        return new Response('favicon ignored', { status: 204 });
      }

      const quote = await runQuotePost(env);
      return new Response(`Posted quote ${quote.id}`);
    } catch (error) {
      console.error('Error in manual fetch trigger:', error);
      return new Response(`Error: ${String(error)}`, { status: 500 });
    }
  },
};
