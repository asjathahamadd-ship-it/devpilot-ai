import { parse } from '@babel/parser';
import { detectLanguage, type Language } from './language';

export interface CodeSymbol {
  name: string;
  kind: 'function' | 'method' | 'class';
  line: number;
  endLine: number;
  params: number;
  /** 1 + the number of branches. Classes are always 1. */
  complexity: number;
  documented: boolean;
}

export interface Outline {
  language: Language;
  lines: number;
  codeLines: number;
  imports: string[];
  symbols: CodeSymbol[];
  todos: { line: number; text: string }[];
  /** `parser` is exact; `pattern` is a close estimate used for other languages. */
  method: 'parser' | 'pattern' | 'none';
  syntaxError?: { line: number; message: string };
}

export const COMPLEX_AT = 10;
export const LONG_AT = 60;

export function outlineCode(code: string, filename = '', language?: Language): Outline {
  const lang = language && language !== 'unknown' ? language : detectLanguage(code, filename);
  const allLines = code.split('\n');
  const base = {
    language: lang,
    lines: code ? allLines.length : 0,
    todos: allLines.flatMap((text, i) => {
      const m = /(?:\/\/|#|\/?\*|--).*?\b((?:TODO|FIXME|HACK|XXX)\b.*)/.exec(text);
      return m ? [{ line: i + 1, text: m[1].replace(/\*\/\s*$/, '').trim() }] : [];
    }),
  };
  const masked = mask(code, lang);
  const codeLines = masked.split('\n').filter((l) => l.trim()).length;

  if (lang === 'typescript' || lang === 'javascript') {
    const result = outlineJs(code, filename, lang);
    if ('symbols' in result) return { ...base, codeLines, ...result, method: 'parser' };
    return {
      ...base,
      codeLines,
      imports: [],
      symbols: outlineBraces(code, masked, lang),
      method: 'pattern',
      syntaxError: result,
    };
  }
  if (lang === 'python') {
    return { ...base, codeLines, ...outlinePython(code, masked), method: 'pattern' };
  }
  if (lang === 'unknown' || lang === 'ruby') {
    return { ...base, codeLines, imports: [], symbols: [], method: 'none' };
  }
  return {
    ...base,
    codeLines,
    imports: findImports(code, lang),
    symbols: outlineBraces(code, masked, lang),
    method: 'pattern',
  };
}

/* ---------- JavaScript and TypeScript: a real parser ---------- */

interface Node {
  type: string;
  loc?: { start: { line: number }; end: { line: number } } | null;
  leadingComments?: { type: string; value: string }[] | null;
  [key: string]: unknown;
}

const isNode = (v: unknown): v is Node =>
  typeof v === 'object' && v !== null && typeof (v as Node).type === 'string';

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ClassMethod',
  'ClassPrivateMethod',
  'ObjectMethod',
]);
const BRANCH_TYPES = new Set([
  'IfStatement',
  'ConditionalExpression',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'CatchClause',
  'LogicalExpression',
]);

function children(node: Node): Node[] {
  const out: Node[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key.endsWith('Comments')) continue;
    if (Array.isArray(value)) out.push(...value.filter(isNode));
    else if (isNode(value)) out.push(value);
  }
  return out;
}

function nameOf(node: unknown): string {
  if (!isNode(node)) return '';
  if (node.type === 'PrivateName') return `#${nameOf(node.id)}`;
  if (node.type === 'MemberExpression') return `${nameOf(node.object)}.${nameOf(node.property)}`;
  if (node.type === 'ThisExpression') return 'this';
  return String(node.name ?? node.value ?? '');
}

function complexityOf(fn: Node): number {
  let total = 1;
  const visit = (node: Node) => {
    if (BRANCH_TYPES.has(node.type) || (node.type === 'SwitchCase' && node.test)) total++;
    for (const child of children(node)) if (!FUNCTION_TYPES.has(child.type)) visit(child);
  };
  visit(fn);
  return total;
}

function outlineJs(
  code: string,
  filename: string,
  lang: Language,
): { imports: string[]; symbols: CodeSymbol[] } | { line: number; message: string } {
  let program: Node;
  try {
    const ts = lang === 'typescript';
    // In a .ts file `<T>x` is a cast, in .tsx it is a tag, so JSX is tried only where it can appear.
    const jsx = !ts || /\.tsx$/i.test(filename) || (!filename && /<\/|\/>/.test(code));
    program = parse(code, {
      sourceType: 'unambiguous',
      allowReturnOutsideFunction: true,
      plugins: [...(ts ? (['typescript'] as const) : []), ...(jsx ? (['jsx'] as const) : [])],
    }).program as unknown as Node;
  } catch (err) {
    const e = err as { message: string; loc?: { line: number } };
    return { line: e.loc?.line ?? 1, message: e.message.replace(/\s*\(\d+:\d+\)$/, '') };
  }

  const imports = new Set<string>();
  const symbols: CodeSymbol[] = [];

  const hasDoc = (node: Node) =>
    (node.leadingComments ?? []).some((c) => c.type === 'CommentBlock' && c.value.startsWith('*'));

  const add = (
    node: Node,
    name: string,
    kind: CodeSymbol['kind'],
    documented: boolean,
    fn?: Node,
  ) =>
    symbols.push({
      name,
      kind,
      line: node.loc!.start.line,
      endLine: node.loc!.end.line,
      params: Array.isArray(fn?.params) ? fn.params.length : 0,
      complexity: fn ? complexityOf(fn) : 1,
      documented,
    });

  // `doc` carries a comment down from a wrapper such as `export` to what it wraps.
  const visit = (node: Node, doc: boolean) => {
    const documented = doc || hasDoc(node);
    switch (node.type) {
      case 'ImportDeclaration':
        imports.add(nameOf(node.source));
        break;
      case 'CallExpression': {
        const arg = (node.arguments as Node[])[0];
        const callee = node.callee as Node;
        if (
          (nameOf(callee) === 'require' || callee.type === 'Import') &&
          arg?.type === 'StringLiteral'
        )
          imports.add(nameOf(arg));
        break;
      }
      case 'FunctionDeclaration':
        add(node, nameOf(node.id) || 'default', 'function', documented, node);
        break;
      case 'ClassDeclaration':
        add(node, nameOf(node.id) || 'default', 'class', documented);
        break;
      case 'ClassMethod':
      case 'ClassPrivateMethod':
      case 'ObjectMethod':
        add(node, nameOf(node.key), 'method', documented, node);
        break;
      case 'VariableDeclarator':
      case 'ClassProperty':
      case 'ObjectProperty':
      case 'AssignmentExpression': {
        const value = (node.init ?? node.value ?? node.right) as Node | undefined;
        if (value && FUNCTION_TYPES.has(value.type)) {
          const kind = node.type === 'VariableDeclarator' ? 'function' : 'method';
          add(node, nameOf(node.id ?? node.key ?? node.left), kind, documented, value);
        }
        break;
      }
    }
    const passes = /^Export|^VariableDeclaration$|^ExpressionStatement$/.test(node.type);
    for (const child of children(node)) visit(child, passes && documented);
  };
  visit(program, false);
  return { imports: [...imports], symbols: symbols.sort((a, b) => a.line - b.line) };
}

/* ---------- Other languages: careful pattern matching ---------- */

/** Blanks out comments and strings so that patterns only ever see code. Positions are preserved. */
export function mask(code: string, lang: Language): string {
  const hash = lang === 'python' || lang === 'ruby' || lang === 'php';
  const slashes = lang !== 'python' && lang !== 'ruby';
  const quotes =
    lang === 'rust'
      ? '"'
      : lang === 'go' || lang === 'javascript' || lang === 'typescript'
        ? '"\'`'
        : '"\'';
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  let out = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const two = code.slice(i, i + 2);
    let end = -1;
    if ((slashes && two === '//') || (hash && c === '#')) {
      end = code.indexOf('\n', i);
      if (end === -1) end = code.length;
    } else if (slashes && two === '/*') {
      end = code.indexOf('*/', i + 2);
      end = end === -1 ? code.length : end + 2;
    } else if (quotes.includes(c)) {
      const triple = code.slice(i, i + 3);
      if (triple === c.repeat(3) && c !== '`') {
        end = code.indexOf(triple, i + 3);
        end = end === -1 ? code.length : end + 3;
      } else {
        end = i + 1;
        while (end < code.length && code[end] !== c && (c === '`' || code[end] !== '\n'))
          end += code[end] === '\\' && !(c === '`' && lang === 'go') ? 2 : 1;
        end = Math.min(end + 1, code.length);
        // Leave the newline after an unterminated string alone.
        if (c !== '`' && code[end - 1] === '\n') end--;
      }
    }
    if (end > i) {
      out += blank(code.slice(i, end));
      i = end;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const countParams = (list: string) => {
  let depth = 0;
  let count = list.trim() ? 1 : 0;
  for (const c of list.trim().replace(/,\s*$/, '')) {
    if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c)) depth--;
    else if (c === ',' && depth === 0) count++;
  }
  return count;
};

function closing(masked: string, open: number): number {
  const [a, b] = masked[open] === '(' ? '()' : '{}';
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    if (masked[i] === a) depth++;
    else if (masked[i] === b && --depth === 0) return i;
  }
  return -1;
}

function lineCounter(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (index: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

function outlinePython(code: string, masked: string) {
  const src = code.split('\n');
  const lines = masked.split('\n');
  const lineOf = lineCounter(masked);
  const symbols: (CodeSymbol & { indent: number })[] = [];
  for (const m of masked.matchAll(/^([ \t]*)(async[ \t]+def|def|class)[ \t]+(\w+)/gm)) {
    const indent = m[1].length;
    const line = lineOf(m.index);
    const isClass = m[2] === 'class';
    const after = m.index + m[0].length;
    const hasParens = masked[after] === '(';
    const close = hasParens ? closing(masked, after) : after;
    if (close === -1) continue;
    const params = isClass
      ? 0
      : countParams(masked.slice(after + 1, close).replace(/^\s*(?:self|cls)\s*(?:,|$)/, ''));
    const bodyStart = lineOf(masked.indexOf(':', close)); // 1-based, so also the index of the next line
    let end = bodyStart;
    for (let i = bodyStart; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      if (/^[ \t]*/.exec(lines[i])![0].length <= indent) break;
      end = i + 1;
    }
    let doc = bodyStart;
    while (doc < src.length && !src[doc].trim()) doc++;
    const body = lines.slice(bodyStart, end).join('\n');
    symbols.push({
      name: m[3],
      kind: isClass ? 'class' : 'function',
      line,
      endLine: end,
      params,
      complexity: isClass
        ? 1
        : 1 + (body.match(/\b(?:if|elif|for|while|except|and|or|case)\b/g)?.length ?? 0),
      documented: /^\s*[rRuU]?(?:"""|'''|"|')/.test(src[doc] ?? ''),
      indent,
    });
  }
  for (const s of symbols) {
    const parent = symbols
      .filter((p) => p.line < s.line && p.endLine >= s.endLine && p.indent < s.indent)
      .pop();
    if (s.kind === 'function' && parent?.kind === 'class') s.kind = 'method';
  }
  return {
    imports: findImports(code, 'python'),
    symbols: symbols.map(({ indent: _indent, ...s }) => s),
  };
}

const IMPORTS: Partial<Record<Language, RegExp>> = {
  python: /^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import|import[ \t]+([\w.]+))/gm,
  java: /^\s*import\s+(?:static\s+)?([\w.*]+);/gm,
  kotlin: /^\s*import\s+([\w.*]+)/gm,
  swift: /^\s*import\s+(\w+)/gm,
  csharp: /^\s*using\s+([\w.]+);/gm,
  rust: /^\s*use\s+([\w:]+)/gm,
  cpp: /^\s*#include\s*[<"]([^>"]+)[>"]/gm,
  php: /^\s*use\s+([\w\\]+)/gm,
};

function findImports(code: string, lang: Language): string[] {
  if (lang === 'go') {
    const block = [...code.matchAll(/^import\s+(?:\(([^)]*)\)|(?:\w+\s+)?("[^"]+"))/gm)];
    return block.flatMap((m) => [...(m[1] ?? m[2]).matchAll(/"([^"]+)"/g)].map((s) => s[1]));
  }
  const re = IMPORTS[lang];
  return re ? [...new Set([...code.matchAll(re)].map((m) => m[1] ?? m[2]))] : [];
}

const FUNCTIONS: Partial<Record<Language, RegExp>> = {
  go: /\bfunc\s+(?:\([^)]*\)\s*)?(\w+)\s*(?:\[[^\]]*\]\s*)?(?=\()/g,
  rust: /\bfn\s+(\w+)\s*(?:<[^({]*>)?\s*(?=\()/g,
  kotlin: /\bfun\s+(?:<[^>]+>\s*)?(?:[\w<>?]+\.)?(\w+)\s*(?=\()/g,
  swift: /\b(?:func\s+(\w+)|(init))\s*(?:<[^>]*>)?\s*(?=\()/g,
  php: /\bfunction\s+&?(\w+)\s*(?=\()/g,
  javascript: /\bfunction\s*\*?\s*(\w+)\s*(?=\()/g,
  typescript: /\bfunction\s*\*?\s*(\w+)\s*(?:<[^(]*>)?(?=\()/g,
};
/** Java, C# and C-family functions have no keyword, so they are recognised by shape: `type name(...) {`. */
const TYPED_FUNCTION =
  /(?:^|[;{}]|\n)[ \t]*(?:@\w+(?:\([^)]*\))?\s+)*(?:[\w:<>[\],.?*&~]+[ \t*&]+)+(~?[\w:]+)\s*(?=\()/g;
const NOT_A_NAME =
  /^(?:if|for|while|switch|catch|return|new|else|do|try|using|lock|foreach|sizeof|synchronized|throw|delete)$/;

function outlineBraces(code: string, masked: string, lang: Language): CodeSymbol[] {
  const src = code.split('\n');
  const lineOf = lineCounter(masked);
  const symbols: CodeSymbol[] = [];

  const documented = (line: number) => {
    let i = line - 2;
    while (i >= 0 && /^\s*(?:@\w|#\[|\[\w)/.test(src[i])) i--;
    return i >= 0 && /^\s*(?:\/\/|\/\*|\*)|\*\/\s*$/.test(src[i]);
  };

  for (const m of masked.matchAll(
    /\b(?:class|struct|interface|trait|object|enum)\s+(\w+)[^;{}()=]*(?:\([^{;]*?\)[^;{}=]*)?(?=\{)/g,
  )) {
    const end = closing(masked, m.index + m[0].length);
    const line = lineOf(m.index);
    symbols.push({
      name: m[1],
      kind: 'class',
      line,
      endLine: lineOf(end === -1 ? masked.length : end),
      params: 0,
      complexity: 1,
      documented: documented(line),
    });
  }
  if (lang === 'go') {
    for (const m of masked.matchAll(/^type\s+(\w+)\s+(?:struct|interface)\s*(?=\{)/gm)) {
      const line = lineOf(m.index);
      const end = closing(masked, m.index + m[0].length);
      symbols.push({
        name: m[1],
        kind: 'class',
        line,
        endLine: lineOf(end === -1 ? masked.length : end),
        params: 0,
        complexity: 1,
        documented: documented(line),
      });
    }
  }

  for (const m of masked.matchAll(FUNCTIONS[lang] ?? TYPED_FUNCTION)) {
    const name = m[1] ?? m[2];
    if (NOT_A_NAME.test(name) || /(?:^|\s)(?:return|new|else|throw)\s/.test(m[0])) continue;
    const open = m.index + m[0].length;
    const close = closing(masked, open);
    if (close === -1) continue;
    const rest = /^[^;{}=]*(\{|=(?!=)|;|\}|$)/.exec(masked.slice(close + 1));
    const next = rest?.[1];
    const isExpression = lang === 'kotlin' && next === '=';
    if (next !== '{' && !isExpression) continue; // a call or a bare declaration
    const start = m.index + m[0].lastIndexOf(name);
    const line = lineOf(start);
    const bodyStart = close + rest![0].length;
    let end = isExpression ? masked.indexOf('\n', bodyStart) : closing(masked, bodyStart);
    if (end === -1) end = masked.length;
    const body = masked.slice(bodyStart, end);
    symbols.push({
      name,
      kind: 'function',
      line,
      endLine: lineOf(end),
      params: countParams(masked.slice(open + 1, close)),
      complexity:
        1 +
        (body
          .match(/\b(?:if|for|foreach|while|case|catch|guard)\b|&&|\|\||=>(?=[^>])/g)
          ?.filter((t) => t !== '=>' || lang === 'rust').length ?? 0),
      documented: documented(line),
    });
  }
  for (const s of symbols) {
    if (s.kind !== 'function') continue;
    const inClass = symbols.some(
      (c) => c.kind === 'class' && c.line <= s.line && c.endLine >= s.endLine,
    );
    const goMethod = lang === 'go' && /^\s*func\s*\(/.test(src[s.line - 1]);
    if (inClass || goMethod) s.kind = 'method';
  }
  return symbols.sort((a, b) => a.line - b.line);
}
