/**
 * Cloudflare Worker for posting bash.org IRC quotes to Bluesky every 30 minutes
 *
 * Environment Variables Required:
 * - BSKY_USERNAME: Your Bluesky handle (e.g., user.bsky.social)
 * - BSKY_PASSWORD: Your Bluesky app-specific password
 */

import { renderQuoteImage } from './image';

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

async function uploadBlobToBluesky(
  token: string,
  imageData: Uint8Array
): Promise<{ $type: string; ref: { $link: string }; mimeType: string; size: number }> {
  const response = await fetch('https://bsky.social/xrpc/com.atproto.repo.uploadBlob', {
    method: 'POST',
    headers: {
      'Content-Type': 'image/png',
      Authorization: `Bearer ${token}`,
    },
    body: imageData,
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Blob upload failed: ${response.statusText} - ${error}`);
  }

  const data = (await response.json()) as { blob: { $type: string; ref: { $link: string }; mimeType: string; size: number } };
  return data.blob;
}

async function postImageToBluesky(
  token: string,
  did: string,
  quote: Quote,
  imageData: Uint8Array
): Promise<PostedRecord> {
  const blob = await uploadBlobToBluesky(token, imageData);

  const body = {
    repo: did,
    collection: 'app.bsky.feed.post',
    record: {
      text: `bash.org #${quote.id}`,
      createdAt: new Date().toISOString(),
      langs: ['en'],
      embed: {
        $type: 'app.bsky.embed.images',
        images: [
          {
            alt: quote.text,
            image: blob,
          },
        ],
      },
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
    throw new Error(`Bluesky image post failed: ${response.statusText} - ${error}`);
  }

  const responseData = (await response.json()) as { uri?: string; cid?: string };
  if (!responseData.uri) {
    throw new Error('Bluesky createRecord did not return a URI');
  }
  return { uri: responseData.uri, cid: responseData.cid || responseData.uri };
}

async function runImageQuotePost(env: Env): Promise<Quote> {
  const quote = await getRandomQuote(env);
  if (!quote) {
    throw new Error('No quotes available to post');
  }

  console.log(`Generating image for quote ${quote.id}...`);
  const imageData = await renderQuoteImage(quote.text);
  console.log(`Image generated: ${imageData.length} bytes`);

  console.log(`Authenticating with Bluesky as ${env.BSKY_USERNAME}...`);
  const { accessJwt: token, did } = await authenticateBluesky(
    env.BSKY_USERNAME,
    env.BSKY_PASSWORD
  );

  console.log(`Posting image for quote ${quote.id}...`);
  await postImageToBluesky(token, did, quote, imageData);

  console.log(`Successfully posted image for quote ${quote.id}`);
  return quote;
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
      await runImageQuotePost(env);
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
      const quote = await runImageQuotePost(env);
      return new Response(`Posted image for quote ${quote.id}`);
    } catch (error) {
      console.error('Error in image post:', error);
      return new Response(`Error: ${String(error)}`, { status: 500 });
    }
  }
};
