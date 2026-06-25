import { Resvg } from '@cf-wasm/resvg/workerd';
// @ts-ignore: binary import handled by wrangler Data rule
import fontBuffer from './assets/SourceCodePro-Regular.ttf';

const NICK_COLORS = [
  '#55ff55', '#55ffff', '#ffff55', '#ff55ff',
  '#ff9955', '#5599ff', '#ff5599', '#55ff99',
];

const WIDTH = 540;
const HEIGHT = 720;
const PAD_X = 28;
const PAD_Y = 24;
const TITLE_H = 44;
const STATUS_H = 32;
const CONTENT_H = HEIGHT - TITLE_H - STATUS_H;
const AVAILABLE_H = CONTENT_H - PAD_Y * 2;
const AVAILABLE_W = WIDTH - PAD_X * 2;
const CHAR_RATIO = 0.6;
const LINE_RATIO = 1.5;
const MIN_FONT = 14;
const MAX_FONT = 32;
const MAX_LINES = 40;

interface Line {
  type: 'msg' | 'action' | 'text';
  nick?: string;
  text: string;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function nickColor(nick: string): string {
  let h = 0;
  for (let i = 0; i < nick.length; i++) {
    h = ((h << 5) - h + nick.charCodeAt(i)) | 0;
  }
  return NICK_COLORS[Math.abs(h) % NICK_COLORS.length];
}

function parseLine(line: string): Line {
  let m = line.match(/^<([^>]+)>\s*(.*)/);
  if (m) return { type: 'msg', nick: m[1], text: m[2] };
  m = line.match(/^\*\s+(\S+)\s+(.*)/);
  if (m) return { type: 'action', nick: m[1], text: m[2] };
  return { type: 'text', text: line };
}

function joinContinuationLines(lines: string[]): string[] {
  const result: string[] = [];
  for (const line of lines) {
    if (result.length === 0 || /^<[^>]+>/.test(line) || /^\*\s+\S+/.test(line)) {
      result.push(line);
    } else {
      result[result.length - 1] += ' ' + line;
    }
  }
  return result;
}

function wrapLines(rawLines: string[], maxChars: number): Line[] {
  const out: Line[] = [];

  for (const raw of rawLines) {
    const parsed = parseLine(raw);
    const prefix =
      parsed.type === 'msg' ? `<${parsed.nick}> ` :
      parsed.type === 'action' ? `* ${parsed.nick} ` : '';
    const fullLen = prefix.length + parsed.text.length;

    if (fullLen <= maxChars) {
      out.push(parsed);
      continue;
    }

    let remaining = parsed.text;
    const firstMax = maxChars - prefix.length;

    if (firstMax > 0) {
      let breakAt = firstMax;
      if (remaining.length > firstMax) {
        const sp = remaining.lastIndexOf(' ', firstMax);
        if (sp > firstMax * 0.4) breakAt = sp;
      }
      out.push({
        type: parsed.type,
        nick: parsed.nick,
        text: remaining.substring(0, breakAt).trimEnd(),
      });
      remaining = remaining.substring(breakAt).trimStart();
    }

    const indent = '   ';
    const contMax = maxChars - indent.length;
    while (remaining.length > 0) {
      let breakAt = Math.min(remaining.length, contMax);
      if (remaining.length > contMax) {
        const sp = remaining.lastIndexOf(' ', contMax);
        if (sp > contMax * 0.4) breakAt = sp;
      }
      out.push({ type: 'text', text: indent + remaining.substring(0, breakAt).trimEnd() });
      remaining = remaining.substring(breakAt).trimStart();
    }
  }

  return out;
}

function findOptimalLayout(joined: string[]): {
  fontSize: number;
  lineHeight: number;
  lines: Line[];
} {
  for (let fs = MAX_FONT; fs >= MIN_FONT; fs--) {
    const charWidth = fs * CHAR_RATIO;
    const lineHeight = fs * LINE_RATIO;
    const maxChars = Math.floor(AVAILABLE_W / charWidth);
    const lines = wrapLines(joined, maxChars);
    const textH = lines.length * lineHeight;
    if (textH <= AVAILABLE_H) {
      return { fontSize: fs, lineHeight, lines };
    }
  }
  const charWidth = MIN_FONT * CHAR_RATIO;
  const lineHeight = MIN_FONT * LINE_RATIO;
  const maxChars = Math.floor(AVAILABLE_W / charWidth);
  let lines = wrapLines(joined, maxChars);
  if (lines.length > MAX_LINES) {
    lines = lines.slice(0, MAX_LINES);
    lines.push({ type: 'text', text: '...' });
  }
  return { fontSize: MIN_FONT, lineHeight, lines };
}

function buildSvg(
  lines: Line[],
  fontSize: number,
  lineHeight: number,
  quoteId: string,
  score: string,
): string {
  const statusY = TITLE_H + CONTENT_H;
  const textBlockH = lines.length * lineHeight;
  const textOffsetY = Math.max(0, (CONTENT_H - textBlockH) / 2);
  const font = "'Source Code Pro', monospace";

  const p: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">`,
    `<defs><clipPath id="w"><rect width="${WIDTH}" height="${HEIGHT}" rx="10"/></clipPath></defs>`,
    `<g clip-path="url(#w)">`,
    `<rect width="${WIDTH}" height="${TITLE_H}" fill="#2d2d2d"/>`,
    `<rect y="${TITLE_H}" width="${WIDTH}" height="${CONTENT_H}" fill="#0c0c0c"/>`,
    `<rect y="${statusY}" width="${WIDTH}" height="${STATUS_H}" fill="#000088"/>`,
    `<circle cx="20" cy="${TITLE_H / 2}" r="6" fill="#ff5f56"/>`,
    `<circle cx="40" cy="${TITLE_H / 2}" r="6" fill="#ffbd2e"/>`,
    `<circle cx="60" cy="${TITLE_H / 2}" r="6" fill="#27c93f"/>`,
    `<text x="80" y="${TITLE_H / 2 + 5}" font-family="${font}" font-size="14" fill="#888888">irssi - #bash</text>`,
  ];

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const y = TITLE_H + textOffsetY + (i + 1) * lineHeight - fontSize * 0.25;

    if (l.type === 'msg' && l.nick) {
      p.push(
        `<text x="${PAD_X}" y="${y}" font-family="${font}" font-size="${fontSize}" fill="#d4d4d4">` +
        `<tspan fill="${nickColor(l.nick)}">${esc(`<${l.nick}>`)}</tspan> ${esc(l.text)}</text>`,
      );
    } else if (l.type === 'action' && l.nick) {
      p.push(
        `<text x="${PAD_X}" y="${y}" font-family="${font}" font-size="${fontSize}" fill="#cc55cc">` +
        `${esc(`* ${l.nick} ${l.text}`)}</text>`,
      );
    } else {
      p.push(
        `<text x="${PAD_X}" y="${y}" font-family="${font}" font-size="${fontSize}" fill="#d4d4d4">` +
        `${esc(l.text)}</text>`,
      );
    }
  }

  const status = quoteId
    ? `[#bash] bash.org #${esc(quoteId)}${score ? ` (+${esc(score)})` : ''}`
    : '[#bash]';
  p.push(
    `<text x="${PAD_X}" y="${statusY + STATUS_H / 2 + 5}" font-family="${font}" font-size="13" fill="#ffffff">${status}</text>`,
  );

  p.push('</g>');
  p.push(`<rect width="${WIDTH}" height="${HEIGHT}" rx="10" fill="none" stroke="#3d3d3d" stroke-width="1"/>`);
  p.push('</svg>');

  return p.join('');
}

export function parseQuoteText(fullText: string): {
  rawLines: string[];
  quoteId: string;
  score: string;
} {
  const all = fullText.split('\n');
  let quoteId = '';
  let score = '';
  let start = 0;

  const hdr = all[0]?.match(/^Quote #(\d+) \(score (-?\d+)\)$/);
  if (hdr) {
    quoteId = hdr[1];
    score = hdr[2];
    start = 1;
  }
  if (all[start]?.trim() === '') start++;

  return { rawLines: all.slice(start), quoteId, score };
}

export async function renderQuoteImage(fullText: string): Promise<Uint8Array> {
  const { rawLines, quoteId, score } = parseQuoteText(fullText);
  const joined = joinContinuationLines(rawLines);
  const { fontSize, lineHeight, lines } = findOptimalLayout(joined);
  const svg = buildSvg(lines, fontSize, lineHeight, quoteId, score);

  const resvg = await Resvg.async(svg, {
    font: {
      fontBuffers: [new Uint8Array(fontBuffer)],
      defaultFontFamily: 'Source Code Pro',
      monospaceFamily: 'Source Code Pro',
    },
  });

  return resvg.render().asPng();
}
