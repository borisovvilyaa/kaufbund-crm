// Process-local, ephemeral preview. Persist only the validated final message.
export const previews = new Map<string, string>();
export function answerPrefix(json: string): string {
  // Reject raw JSON control characters while accepting escaped newlines.
  const match =
    // eslint-disable-next-line no-control-regex
    /^\s*\{\s*"status"\s*:\s*"(?:answer|clarification)"\s*,\s*"text"\s*:\s*"((?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*)/.exec(
      json.slice(0, 32000),
    );
  if (!match) return '';
  const text: string = JSON.parse('"' + match[1] + '"');
  return text.slice(0, 8000).replace(/[\ud800-\udbff]$/, '');
}
