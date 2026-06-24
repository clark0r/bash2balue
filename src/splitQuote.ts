export function splitQuoteIntoPosts(quote: string, maxLength = 280): string[] {
  const parts: string[] = [];
  let remaining = quote.trim();

  while (remaining.length > 0) {
    if (remaining.length <= maxLength) {
      parts.push(remaining);
      break;
    }

    let slice = remaining.slice(0, maxLength);
    let splitIndex = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf(' '));

    if (splitIndex <= 0) {
      splitIndex = maxLength;
    }

    const chunk = remaining.slice(0, splitIndex).trimEnd();
    parts.push(chunk);
    remaining = remaining.slice(splitIndex).trimStart();
  }

  return parts;
}
