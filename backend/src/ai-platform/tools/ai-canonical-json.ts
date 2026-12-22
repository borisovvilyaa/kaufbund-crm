export function canonicalJson(input: unknown): string {
  if (Array.isArray(input))
    return `[${input.map(canonicalJson).join(',')}]`;
  if (input && typeof input === 'object') {
    const object = input as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(input) ?? 'null';
}
