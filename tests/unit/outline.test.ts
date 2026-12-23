import { describe, expect, it } from 'vitest';
import { detectLanguage } from '../../src/core/language';
import { outlineCode } from '../../src/core/outline';

const names = (code: string, file: string) =>
  outlineCode(code, file).symbols.map((s) => `${s.kind}:${s.name}`);

describe('outlineCode', () => {
  it('reads TypeScript with a real parser', () => {
    const o = outlineCode(
      `import fs from 'node:fs';
/** Adds. */
export const add = (a: number, b: number): number => a + b;

export class Cart {
  // not a doc comment
  total(items: Item[]) {
    // TODO: tax
    for (const i of items) { if (i.free && i.ok) continue; else if (i.x) return 1; }
    return items.map((i) => (i.a ? 1 : 2));
  }
}
function "oops`.replace('function "oops', ''),
      'cart.ts',
    );
    expect(o.method).toBe('parser');
    expect(o.imports).toEqual(['node:fs']);
    expect(o.symbols.map((s) => [s.name, s.line, s.documented])).toEqual([
      ['add', 3, true],
      ['Cart', 5, false],
      ['total', 7, false],
    ]);
    // for + if + && + else if. The nested arrow function is counted separately.
    expect(o.symbols[2].complexity).toBe(5);
    expect(o.symbols[0].params).toBe(2);
    expect(o.todos).toEqual([{ line: 8, text: 'TODO: tax' }]);
  });

  it('reports a syntax error with its line instead of failing', () => {
    const o = outlineCode('function ok() {}\nconst x = ;', 'a.js');
    expect(o.syntaxError?.line).toBe(2);
    expect(o.symbols.map((s) => s.name)).toEqual(['ok']);
  });

  it('parses JSX and generics', () => {
    expect(
      names('export function App<T,>(p: T) { return <b>{String(p)}</b>; }', 'App.tsx'),
    ).toEqual(['function:App']);
    expect(names('const x = <T>(a: T) => a;', 'a.ts')).toEqual(['function:x']);
  });

  it('reads Python, ignoring code inside strings', () => {
    const o = outlineCode(
      `import os
from a.b import c

class Shop:
    """A shop."""

    def buy(self, item, qty=1):
        """Buy it."""
        if item and qty:
            return "def fake(): if"

async def main(
    a,
    b,
):
    # def nope():
    pass
`,
      'shop.py',
    );
    expect(o.imports).toEqual(['os', 'a.b']);
    expect(
      o.symbols.map((s) => [
        s.kind,
        s.name,
        s.line,
        s.endLine,
        s.params,
        s.complexity,
        s.documented,
      ]),
    ).toEqual([
      ['class', 'Shop', 4, 10, 0, 1, true],
      ['method', 'buy', 7, 10, 2, 3, true],
      ['function', 'main', 12, 17, 2, 1, false],
    ]);
  });

  it('finds functions in brace languages and skips calls', () => {
    expect(
      names(
        'package x\nclass A(val b: Int) {\n  fun go(n: Int): Int {\n    if (n > 1) { println(n) }\n    return n\n  }\n}\nfun one() = 1\n',
        'A.kt',
      ),
    ).toEqual(['class:A', 'method:go', 'function:one']);
    expect(
      names(
        'public class A {\n  /** x */\n  public static int run(String[] a) throws E {\n    if (a == null) { return call(a); }\n    return new Foo(a) { };\n  }\n}',
        'A.java',
      ),
    ).toEqual(['class:A', 'method:run']);
    expect(
      names(
        'package m\ntype T struct {\n}\nfunc (t *T) Do(x int) error {\n return nil\n}\nfunc main() {\n}\n',
        'm.go',
      ),
    ).toEqual(['class:T', 'method:Do', 'function:main']);
    expect(names("fn a<'a>(x: &'a str) -> u8 {\n match x { _ => 1 }\n}\n", 'a.rs')).toEqual([
      'function:a',
    ]);
    expect(
      names('#include <x>\nint main(int argc, char** argv) {\n  while (go()) {}\n}\n', 'a.c'),
    ).toEqual(['function:main']);
  });

  it('handles empty and unknown input', () => {
    expect(outlineCode('').lines).toBe(0);
    expect(outlineCode('hello there').method).toBe('none');
  });

  it('stays fast on large input', () => {
    const started = performance.now();
    for (const f of ['a.java', 'a.py', 'a.ts', 'a.cpp'])
      outlineCode('a b c d e f g h '.repeat(8000), f);
    outlineCode('int f(int a) { return a; }\n'.repeat(4000), 'a.cpp');
    expect(performance.now() - started).toBeLessThan(4000);
  });
});

describe('detectLanguage', () => {
  it.each([
    ['package main\n\nfunc main() {}', 'go'],
    ['def f(x):\n  return x', 'python'],
    ['fun main() {\n  val x = 1\n}', 'kotlin'],
    ['const a = (b) => b', 'javascript'],
    ['const a: string = "b"', 'typescript'],
    ['public class A { }', 'java'],
    ['#include <stdio.h>', 'cpp'],
    ['fn main() { println!("x"); }', 'rust'],
    ['using System;\nclass A {}', 'csharp'],
  ])('%s', (code, lang) => expect(detectLanguage(code)).toBe(lang));
});
