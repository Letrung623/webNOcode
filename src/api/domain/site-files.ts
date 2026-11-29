export type SiteFiles = Map<string, Uint8Array>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function readText(files: SiteFiles, path: string): string | null {
  const bytes = files.get(path);
  return bytes ? decoder.decode(bytes) : null;
}

export function writeText(files: SiteFiles, path: string, text: string): void {
  files.set(path, encoder.encode(text));
}

export function cloneFiles(files: SiteFiles): SiteFiles {
  return new Map(files);
}
