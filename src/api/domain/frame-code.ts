function parseCode(code: string): { prefix: string; num: number } {
  const dash = code.lastIndexOf('-');
  return { prefix: code.slice(0, dash), num: Number(code.slice(dash + 1)) };
}

export function nextFrameCode(prefix: string, existingCodes: string[]): string {
  let max = 0;
  for (const code of existingCodes) {
    const parsed = parseCode(code);
    if (parsed.prefix === prefix && Number.isInteger(parsed.num)) max = Math.max(max, parsed.num);
  }
  return `${prefix}-${String(max + 1).padStart(2, '0')}`;
}

export function compareFrameCodes(a: string, b: string): number {
  const pa = parseCode(a);
  const pb = parseCode(b);
  if (pa.prefix !== pb.prefix) return pa.prefix < pb.prefix ? -1 : 1;
  return pa.num - pb.num;
}
