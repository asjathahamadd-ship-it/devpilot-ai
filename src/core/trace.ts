import { findHint, type Hint } from './hints';

export interface Frame {
  fn: string;
  file: string;
  line: number | null;
  /** True when the frame looks like your code, not a library or the runtime. */
  isApp: boolean;
}
export interface TraceError {
  type: string;
  message: string;
  frames: Frame[];
}
export interface Trace {
  runtime: string;
  /** Outermost error first, root cause last. */
  errors: TraceError[];
  root: TraceError;
  /** The frame to open first. */
  culprit: Frame | null;
  hint?: Hint;
}

type Parser = { runtime: string; test: RegExp; parse: (text: string) => TraceError[] };

const num = (s?: string) => (s ? Number(s) : null);
const splitError = (line: string): [string, string] => {
  const m =
    /^(?:Uncaught\s+)?([\w.$:]*(?:Error|Exception|Warning|Interrupt|Exit|Iteration|Failure|Throwable)[\w.$]*|[A-Z][\w.$]+)(?:\s*\[[\w ]+\])?(?::\s*([\s\S]*))?$/.exec(
      line.trim(),
    );
  return m ? [m[1], (m[2] ?? '').trim()] : ['Error', line.trim()];
};

const LIB_JS =
  /node_modules|^node:|^internal\/|^\(?native|^<anonymous>|\bwebpack\/runtime|^chrome-extension:/;
const LIB_PY = /site-packages|dist-packages|[/\\]lib[/\\]python\d|[/\\]Lib[/\\]|^<frozen/;
const LIB_JVM =
  /^(?:java|javax|jdk|sun|com\.sun|kotlin|kotlinx|scala|android|androidx|dalvik|com\.android|com\.google|org\.(?:springframework|apache|junit|hibernate|gradle|eclipse|jetbrains)|io\.(?:netty|reactivex)|reactor|okhttp3|retrofit2)\./;
const LIB_GO = /\/go\/src\/|\/usr\/local\/go\/|\/pkg\/mod\/|\/libexec\/src\//;
const LIB_NET = /^(?:System|Microsoft|Newtonsoft|Xunit|NUnit)\./;
const LIB_RUST = /^\/rustc\/|\.cargo\/registry|^library\//;
const LIB_RUBY = /\/gems\/|\/lib\/ruby\/|<internal:/;
const LIB_PHP = /[/\\]vendor[/\\]|^\[internal function\]/;

const PARSERS: Parser[] = [
  {
    runtime: 'Python',
    test: /Traceback \(most recent call last\)|^\s*File "[^"]+", line \d+/m,
    parse(text) {
      const errors: TraceError[] = [];
      let frames: Frame[] = [];
      let explicit = false;
      for (const raw of text.split('\n')) {
        // Log prefixes and exception-group bars are not part of the trace.
        const line = raw.replace(/^\s*[|+][-\s|+]*(?=\S)/, '');
        const f = /^\s*File "([^"]+)", line (\d+)(?:, in (.+))?/.exec(line);
        if (f) {
          frames.push({
            fn: f[3]?.trim() ?? '',
            file: f[1],
            line: num(f[2]),
            isApp: !LIB_PY.test(f[1]),
          });
        } else if (/direct cause of the following/.test(line)) {
          explicit = true;
        } else if (
          frames.length &&
          /^[A-Za-z_][\w.]*(?::|$)/.test(line) &&
          !/^Traceback/.test(line)
        ) {
          const [type, message] = splitError(line);
          errors.push({ type, message, frames: frames.reverse() });
          frames = [];
        }
      }
      if (frames.length) errors.push({ type: 'Error', message: '', frames: frames.reverse() });
      // Python prints the original error first. Without "direct cause", the last error is its own problem.
      return explicit ? errors.reverse() : errors.length > 1 ? [errors[errors.length - 1]] : errors;
    },
  },
  {
    runtime: 'Java / Kotlin',
    test: /^\s*at [\w.$<>/@-]+\((?:[\w$-]+\.(?:java|kt|scala|groovy)(?::\d+)?|Native Method|Unknown Source)\)/m,
    parse(text) {
      const errors: TraceError[] = [];
      for (const line of text.split('\n')) {
        const f = /^\s*at ([\w.$<>/@-]+)\(([^():]+)(?::(\d+))?\)/.exec(line);
        if (f) {
          const fn = f[1].replace(/^.*\//, '');
          errors.at(-1)?.frames.push({ fn, file: f[2], line: num(f[3]), isApp: !LIB_JVM.test(fn) });
          continue;
        }
        const head =
          /^(?:Exception in thread "[^"]*" |Caused by: )?((?:[\w$]+\.)+[\w$]*(?:Exception|Error|Throwable)[\w$]*)(?::\s*(.*))?$/.exec(
            line.trim(),
          );
        if (head) errors.push({ type: head[1], message: head[2] ?? '', frames: [] });
      }
      return errors.filter((e) => e.frames.length);
    },
  },
  {
    runtime: 'C# / .NET',
    test: /^\s*at .+ in .+:line \d+|^\s*at (?:System|Microsoft)\.[\w.`<>[\]]+\(/m,
    parse(text) {
      const heads = [
        ...text.matchAll(
          /(?:^|---> |Unhandled exception\. )((?:\w+\.)*\w*Exception)(?: \([^)]*\))?: ?(.*)/gm,
        ),
      ];
      const all: Frame[][] = [[]];
      for (const line of text.split('\n')) {
        if (/End of inner exception/.test(line)) all.push([]);
        const f = /^\s*at (.+?\))(?: in (.+):line (\d+))?\s*$/.exec(line);
        if (f)
          all
            .at(-1)!
            .push({ fn: f[1], file: f[2] ?? '', line: num(f[3]), isApp: !LIB_NET.test(f[1]) });
      }
      // Heads are printed outermost first, but frames innermost first.
      return all.reverse().map((frames, i) => ({
        type: heads[i]?.[1] ?? 'Exception',
        message: (heads[i]?.[2] ?? '').replace(/\s*--->.*$/, ''),
        frames,
      }));
    },
  },
  {
    runtime: 'Go',
    test: /^goroutine \d+ \[|^panic: |^fatal error: /m,
    parse(text) {
      const head = /^(panic|fatal error): (.*)$/m.exec(text);
      const first = text.split(/^goroutine \d+ \[.*$/m)[1] ?? text;
      const frames = [...first.matchAll(/^(\S.*)\((?:.*)\)\s*\n\s+(\S+\.go):(\d+)/gm)]
        .map((m) => ({
          fn: m[1],
          file: m[2],
          line: num(m[3]),
          isApp: !LIB_GO.test(m[2]) && !/^runtime\./.test(m[1]),
        }))
        .filter((f) => f.fn !== 'panic');
      return [{ type: head?.[1] ?? 'panic', message: head?.[2] ?? '', frames }];
    },
  },
  {
    runtime: 'Rust',
    test: /^thread '.*' (?:\(\d+\) )?panicked at/m,
    parse(text) {
      const modern = /panicked at ([^\s'][^:\n]*):(\d+):\d+:\n(.*)/.exec(text);
      const old = /panicked at '([\s\S]*?)', ([^:\n]+):(\d+)/.exec(text);
      const [message, file, line] = modern
        ? [modern[3], modern[1], modern[2]]
        : old
          ? [old[1], old[2], old[3]]
          : ['', '', ''];
      const frames: Frame[] = file
        ? [{ fn: '', file, line: num(line), isApp: !LIB_RUST.test(file) }]
        : [];
      for (const m of text.matchAll(/^\s*\d+: (.+)\n\s+at (\S+?):(\d+)/gm))
        frames.push({ fn: m[1], file: m[2], line: num(m[3]), isApp: !LIB_RUST.test(m[2]) });
      return [{ type: 'panic', message, frames }];
    },
  },
  {
    runtime: 'PHP',
    test: /PHP (?:Fatal|Parse|Warning)|^(?:Fatal|Parse) error: |^#\d+ .+\.php\(\d+\)/m,
    parse(text) {
      const at = String.raw`:\s*(.*?) in (\S+\.php)(?::| on line )(\d+)`;
      const head =
        new RegExp(String.raw`Uncaught ([\w\\]+)` + at).exec(text) ??
        new RegExp(String.raw`(?:PHP )?((?:Fatal|Parse) error|Warning)` + at).exec(text);
      const frames: Frame[] = head
        ? [{ fn: '', file: head[3], line: num(head[4]), isApp: !LIB_PHP.test(head[3]) }]
        : [];
      for (const m of text.matchAll(/^#\d+ (.+?)\((\d+)\): (.+)$/gm))
        frames.push({ fn: m[3], file: m[1], line: num(m[2]), isApp: !LIB_PHP.test(m[1]) });
      return [
        {
          type: head?.[1] ?? 'Error',
          message: head?.[2] ?? '',
          frames,
        },
      ];
    },
  },
  {
    runtime: 'Ruby',
    test: /^\S+\.rb:\d+:in ['`]/m,
    parse(text) {
      const head = /\.rb:\d+:in ['`][^']*': ([\s\S]*?) \(([\w:]+)\)/.exec(text);
      const frames = [...text.matchAll(/^\s*(?:from )?(\S+?\.rb):(\d+):in ['`]([^']*)'/gm)].map(
        (m) => ({
          fn: m[3],
          file: m[1],
          line: num(m[2]),
          isApp: !LIB_RUBY.test(m[1]),
        }),
      );
      return [{ type: head?.[2] ?? 'Error', message: head?.[1] ?? '', frames }];
    },
  },
  {
    runtime: 'TypeScript compiler',
    test: /error TS\d+:/,
    parse(text) {
      return [...text.matchAll(/^(\S+?)[(:](\d+)[,:]\d+\)?(?::| -) error (TS\d+): (.*)$/gm)].map(
        (m) => ({
          type: m[3],
          message: m[4],
          frames: [{ fn: '', file: m[1], line: num(m[2]), isApp: !LIB_JS.test(m[1]) }],
        }),
      );
    },
  },
  {
    runtime: 'JavaScript',
    test: /^\s*at .+:\d+(?::\d+)?\)?|^\S*@\S+:\d+:\d+$/m,
    parse(text) {
      const errors: TraceError[] = [];
      let pending: string[] = [];
      for (const line of text.split('\n')) {
        const v8 =
          /^\s*at (?:(.+?) \()?(?:async )?((?:file:\/\/|https?:\/\/|webpack:\/\/)?.+?):(\d+)(?::\d+)?\)?,?\s*(?:\{.*)?$/.exec(
            line,
          );
        const gecko = v8 ? null : /^(\S*)@(\S+?):(\d+):\d+$/.exec(line);
        const m = v8 ?? gecko;
        if (!m) {
          if (/^\s*at .*(?:<anonymous>|native)\)?$/.test(line)) continue;
          if (line.trim()) pending.push(line.replace(/^.*?\[cause\]:\s*/, ''));
          continue;
        }
        if (pending.length || !errors.length) {
          // Node prints "file:line", the source and a caret above the error. The error starts after those.
          const start = pending.findIndex((l) =>
            /^\s*(?:Uncaught\s+)?[\w.$]*(?:Error|Exception)\b/.test(l),
          );
          const [type, message] = splitError(pending.slice(Math.max(start, 0)).join('\n'));
          errors.push({ type, message, frames: [] });
          pending = [];
        }
        const file = m[2].replace(/^file:\/\//, '').replace(/\?[^:]*$/, '');
        errors.at(-1)!.frames.push({
          fn: (m[1] ?? '').replace(/^async /, ''),
          file,
          line: num(m[3]),
          isApp: !LIB_JS.test(file),
        });
      }
      return errors;
    },
  },
];

export function parseTrace(input: string): Trace | null {
  const text = input
    .replace(/\r\n?/g, '\n')
    .replace(/\u001b\[[\d;]*m/g, '')
    // Android logcat adds a prefix to every line.
    .replace(/^\d\d-\d\d [\d:.]+\s+(?:\d+\s+\d+\s+)?[VDIWEF][/ ][\w.]+\s*(?:\(\s*\d+\))?: ?/gm, '');
  for (const parser of PARSERS) {
    if (!parser.test.test(text)) continue;
    const errors = parser.parse(text);
    if (!errors.length) continue;
    // Compiler errors are independent of each other, so the first is the one to fix.
    const root = parser.runtime === 'TypeScript compiler' ? errors[0] : errors[errors.length - 1];
    const ownFrame = (e: TraceError) => e.frames.find((f) => f.isApp && f.line !== null);
    const culprit =
      ownFrame(root) ?? [...errors].reverse().map(ownFrame).find(Boolean) ?? root.frames[0] ?? null;
    return {
      runtime: parser.runtime,
      errors,
      root,
      culprit,
      hint: findHint(`${root.type}: ${root.message}`),
    };
  }
  // No frames, but the message alone may still be recognised.
  const hint = findHint(text);
  if (!hint) return null;
  const line = text.split('\n').find((l) => findHint(l)) ?? text;
  const [type, message] = splitError(line);
  const root = { type, message, frames: [] };
  return { runtime: 'Not detected', errors: [root], root, culprit: null, hint };
}
