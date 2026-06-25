/**
 * Cloudflare Worker for posting bash.org IRC quotes to Bluesky every 30 minutes
 * 
 * Environment Variables Required:
 * - BSKY_USERNAME: Your Bluesky handle (e.g., user.bsky.social)
 * - BSKY_PASSWORD: Your Bluesky app-specific password
 */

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
  if (!idsRaw) {
    console.error('Missing quote_ids index in QUOTES KV namespace.');
    return null;
  }

  let ids: string[];
  try {
    const parsed = JSON.parse(idsRaw);
    ids = parsed.map((entry: { name: string }) => entry.name);
  } catch {
    ids = idsRaw.split('\n').filter(Boolean);
  }
  if (ids.length === 0) {
    console.error('quote_ids index is empty.');
    return null;
  }

  const randomId = ids[Math.floor(Math.random() * ids.length)];
  const text = await env.QUOTES.get(randomId);
  if (!text) {
    console.error(`Quote ${randomId} referenced in quote_ids but not found in KV.`);
    return null;
  }

  return { id: randomId, text };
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

async function postQuoteToBluesky(
  token: string,
  did: string,
  quote: Quote
): Promise<PostedRecord> {
  const now = new Date().toISOString();
  const body: any = {
    repo: did,
    collection: 'app.bsky.feed.post',
    record: {
      text: quote.text,
      createdAt: now,
      langs: ['en'],
    },
  };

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

  console.log(`Authenticating with Bluesky as ${env.BSKY_USERNAME}...`);
  const { accessJwt: token, did } = await authenticateBluesky(
    env.BSKY_USERNAME,
    env.BSKY_PASSWORD
  );

  console.log(`Posting quote ${randomQuote.id}...`);
  await postQuoteToBluesky(token, did, randomQuote);

  console.log(`Successfully posted quote ${randomQuote.id}`);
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
    if (request.method !== 'POST') {
      return new Response('Nothing to see here.', { status: 200 });
    }

    try {
      const quote = await runQuotePost(env);
      return new Response(`Posted quote ${quote.id}`);
    } catch (error) {
      console.error('Error in manual fetch trigger:', error);
      return new Response(`Error: ${String(error)}`, { status: 500 });
    }
  }
};
