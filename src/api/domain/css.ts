// CSS text helpers for base.css (CSS is not HTML, so plain string scanning is fine here).

export interface RootBlock { open: number; close: number }

export function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length));
}

/** Locates the first `:root { ... }` block: `open` is the index after "{", `close` the index of "}". */
export function findRootBlock(css: string): RootBlock | null {
  const match = /:root\s*\{/.exec(stripCssComments(css));
  if (!match) return null;
  const open = match.index + match[0].length;
  const close = css.indexOf('}', open);
  return close === -1 ? null : { open, close };
}

export function declarations(body: string): { name: string; value: string }[] {
  return stripCssComments(body)
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const colon = d.indexOf(':');
      return colon === -1 ? { name: d, value: '' } : { name: d.slice(0, colon).trim(), value: d.slice(colon + 1).trim() };
    });
}

export function rootVariables(css: string): Record<string, string> {
  const block = findRootBlock(css);
  const vars: Record<string, string> = {};
  if (!block) return vars;
  for (const d of declarations(css.slice(block.open, block.close))) if (d.name.startsWith('--')) vars[d.name] = d.value;
  return vars;
}

/** Inserts `--name: value;` lines at the end of the existing :root block. Caller guarantees the block exists. */
export function addRootVariables(css: string, vars: { name: string; value: string }[]): string {
  if (vars.length === 0) return css;
  const block = findRootBlock(css)!;
  let head = css.slice(0, block.close);
  if (!head.endsWith('\n')) head += '\n';
  return head + vars.map((v) => `  ${v.name}: ${v.value};\n`).join('') + css.slice(block.close);
}

export function appendCss(css: string, addition: string): string {
  const sep = css === '' || css.endsWith('\n') ? '' : '\n';
  return css + sep + addition.trim() + '\n';
}

/** Class names used in selectors (declaration bodies are skipped). */
export function selectorClasses(css: string): string[] {
  const clean = stripCssComments(css);
  const classes = new Set<string>();
  let start = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '{') {
      const prelude = clean.slice(start, i).trim();
      if (!prelude.startsWith('@')) for (const m of prelude.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)) classes.add(m[1]);
      start = i + 1;
    } else if (ch === '}' || ch === ';') {
      start = i + 1;
    }
  }
  return [...classes].sort();
}
