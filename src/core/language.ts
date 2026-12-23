export type Language =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'java'
  | 'kotlin'
  | 'go'
  | 'rust'
  | 'csharp'
  | 'cpp'
  | 'php'
  | 'swift'
  | 'ruby'
  | 'unknown';

export const LANGUAGE_NAMES: Record<Language, string> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  python: 'Python',
  java: 'Java',
  kotlin: 'Kotlin',
  go: 'Go',
  rust: 'Rust',
  csharp: 'C#',
  cpp: 'C / C++',
  php: 'PHP',
  swift: 'Swift',
  ruby: 'Ruby',
  unknown: 'Not detected',
};

const EXTENSIONS: Record<string, Language> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  go: 'go',
  rs: 'rust',
  cs: 'csharp',
  c: 'cpp',
  h: 'cpp',
  cc: 'cpp',
  cpp: 'cpp',
  hpp: 'cpp',
  php: 'php',
  swift: 'swift',
  rb: 'ruby',
};

/** Ordered from most to least distinctive: the first rule with enough hits wins. */
const CLUES: [Language, RegExp[]][] = [
  ['php', [/<\?php/]],
  ['go', [/^package \w+\s*$/m, /^func (?:\(\w+ \*?\w+\) )?\w+\(/m]],
  [
    'rust',
    [
      /\bfn \w+(?:<[^>]*>)?\(/,
      /\blet mut\b|\bimpl\b|->\s*(?:Result|Option|Self|&)|::\w+\(|println!/,
    ],
  ],
  [
    'kotlin',
    [
      /\bfun (?:<[^>]+> )?[\w.]+\(/,
      /\b(?:val|var) \w+|\bdata class\b|^package [\w.]+$|: \w+\??\s*[={]/m,
    ],
  ],
  [
    'swift',
    [
      /\bfunc \w+(?:<[^>]*>)?\(/,
      /\blet \w+|\bguard let\b|\bimport (?:Foundation|UIKit|SwiftUI)\b|->/,
    ],
  ],
  ['csharp', [/^\s*(?:using System|namespace \w)/m]],
  [
    'java',
    [
      /\b(?:public|private|protected)\s+(?:static\s+|final\s+)*(?:class|interface|enum|void|[\w<>[\]]+\s+\w+\s*\()/,
    ],
  ],
  ['cpp', [/^\s*#include\s*[<"]/m]],
  [
    'python',
    [
      /^\s*(?:async )?def \w+\s*\([^]*?\)\s*(?:->[^:]+)?:|^\s*class \w+(?:\([^)]*\))?:\s*$|^(?:from [\w.]+ )?import [\w., ]+$/m,
    ],
  ],
  ['ruby', [/^\s*def \w+[?!]?(?:\(.*\))?\s*$/m, /^\s*end\s*$/m]],
  [
    'typescript',
    [
      /\binterface \w+(?:<[^>]*>)?\s*(?:extends [^{]+)?\{|\btype \w+(?:<[^>]*>)?\s*=|[\w)\]]\??:\s*(?:string|number|boolean|void|unknown|any|Promise<)|\bas const\b|\bimport type\b/,
    ],
  ],
  [
    'javascript',
    [
      /\b(?:const|let|var)\s+[\w{[]|\bfunction\b|=>|\brequire\(|\bimport\b[^\n]*\bfrom\b|\bexport\b/,
    ],
  ],
];

export function detectLanguage(code: string, filename = ''): Language {
  const ext = /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase();
  if (ext && EXTENSIONS[ext]) return EXTENSIONS[ext];
  if (/^#!.*\bpython/.test(code)) return 'python';
  if (/^#!.*\bnode/.test(code)) return 'javascript';
  return CLUES.find(([, clues]) => clues.every((re) => re.test(code)))?.[0] ?? 'unknown';
}
