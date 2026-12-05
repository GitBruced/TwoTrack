/** Cue text often carries hard line breaks from the source (<br/>, newlines). */
export function flattenLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ');
}
