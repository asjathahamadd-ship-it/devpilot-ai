import { describe, expect, it } from 'vitest';
import { parseTrace } from '../../src/core/trace';

const at = (text: string) => {
  const t = parseTrace(text)!;
  return {
    runtime: t.runtime,
    type: t.root.type,
    message: t.root.message,
    where: `${t.culprit?.file}:${t.culprit?.line}`,
  };
};

describe('parseTrace', () => {
  it('Node: skips library frames and the source preview', () => {
    const t = parseTrace(`/srv/app/src/cart.ts:42
  return cart.items.map(price)
              ^

TypeError: Cannot read properties of undefined (reading 'items')
    at Array.map (<anonymous>)
    at Object.apply (/srv/app/node_modules/lodash/lodash.js:10:3)
    at total (/srv/app/src/cart.ts:42:15)
    at async handler (file:///srv/app/src/api.ts:8:3)
    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)

Node.js v22.0.0`)!;
    expect(t.root.type).toBe('TypeError');
    expect(t.root.message).toBe("Cannot read properties of undefined (reading 'items')");
    expect(t.culprit).toMatchObject({ fn: 'total', file: '/srv/app/src/cart.ts', line: 42 });
    expect(t.root.frames.at(-2)).toMatchObject({ fn: 'handler', file: '/srv/app/src/api.ts' });
    expect(t.hint?.title).toMatch(/missing/);
  });

  it('Node: follows [cause] to the root', () => {
    expect(
      at(`Error: Save failed
    at save (/app/save.js:5:9) {
  [cause]: RangeError: Too big
      at check (/app/check.js:2:11)
}`),
    ).toEqual({
      runtime: 'JavaScript',
      type: 'RangeError',
      message: 'Too big',
      where: '/app/check.js:2',
    });
  });

  it('Firefox and Safari format', () => {
    expect(
      at('TypeError: x is undefined\nrun@http://localhost:5173/src/a.js?t=12:7:3\n').where,
    ).toBe('http://localhost:5173/src/a.js:7');
  });

  it('Python: picks the last frame that is yours', () => {
    expect(
      at(`Traceback (most recent call last):
  File "/app/main.py", line 10, in <module>
    run()
  File "/app/shop.py", line 22, in run
    requests.get(url)
  File "/usr/lib/python3.12/site-packages/requests/api.py", line 73, in get
    return request("get", url)
requests.exceptions.ConnectionError: refused`),
    ).toEqual({
      runtime: 'Python',
      type: 'requests.exceptions.ConnectionError',
      message: 'refused',
      where: '/app/shop.py:22',
    });
  });

  it('Python: "direct cause" leads back to the original error', () => {
    const one =
      'Traceback (most recent call last):\n  File "a.py", line 1, in f\n    x\nKeyError: \'id\'\n';
    const two =
      'Traceback (most recent call last):\n  File "b.py", line 2, in g\n    y\nValueError: bad\n';
    expect(
      at(`${one}\nThe above exception was the direct cause of the following exception:\n\n${two}`)
        .where,
    ).toBe('a.py:1');
    expect(
      at(`${one}\nDuring handling of the above exception, another exception occurred:\n\n${two}`)
        .where,
    ).toBe('b.py:2');
  });

  it('Java: uses the deepest cause', () => {
    expect(
      at(`Exception in thread "main" org.springframework.BeanException: outer
\tat org.springframework.Factory.make(Factory.java:88)
Caused by: java.lang.NullPointerException: Cannot invoke "User.name()"
\tat java.base/java.util.Objects.requireNonNull(Objects.java:233)
\tat com.shop.UserService.load(UserService.java:31)
\t... 12 more`),
    ).toEqual({
      runtime: 'Java / Kotlin',
      type: 'java.lang.NullPointerException',
      message: 'Cannot invoke "User.name()"',
      where: 'UserService.java:31',
    });
  });

  it('Android logcat', () => {
    expect(
      at(`12-23 11:39:01.123  4321  4321 E AndroidRuntime: FATAL EXCEPTION: main
12-23 11:39:01.123  4321  4321 E AndroidRuntime: java.lang.IllegalStateException: no view
12-23 11:39:01.123  4321  4321 E AndroidRuntime: \tat android.view.View.a(View.java:1)
12-23 11:39:01.123  4321  4321 E AndroidRuntime: \tat com.asjath.app.MainActivity.onCreate(MainActivity.kt:57)`)
        .where,
    ).toBe('MainActivity.kt:57');
  });

  it('Go', () => {
    expect(
      at(`panic: runtime error: index out of range [3] with length 3

goroutine 1 [running]:
main.pick(...)
\t/home/me/app/main.go:9
main.main()
\t/home/me/app/main.go:14 +0x1d
exit status 2`),
    ).toMatchObject({ runtime: 'Go', where: '/home/me/app/main.go:9' });
  });

  it('C#, with an inner exception', () => {
    expect(
      at(`Unhandled exception. System.Exception: outer
 ---> System.FormatException: bad input
   at System.Number.Throw(String s)
   at Shop.Cart.Parse(String s) in /src/Cart.cs:line 12
   --- End of inner exception stack trace ---
   at Shop.Program.Main() in /src/Program.cs:line 5`),
    ).toMatchObject({
      type: 'System.FormatException',
      message: 'bad input',
      where: '/src/Cart.cs:12',
    });
  });

  it('Rust, PHP, Ruby and tsc', () => {
    expect(
      at("thread 'main' panicked at src/main.rs:4:5:\ncalled `Option::unwrap()` on a `None` value")
        .where,
    ).toBe('src/main.rs:4');
    expect(
      at(
        'PHP Fatal error:  Uncaught TypeError: bad arg in /var/www/a.php:12\nStack trace:\n#0 /var/www/b.php(3): f()',
      ),
    ).toMatchObject({ type: 'TypeError', message: 'bad arg', where: '/var/www/a.php:12' });
    expect(
      at("app.rb:3:in 'div': divided by 0 (ZeroDivisionError)\n\tfrom app.rb:7:in '<main>'"),
    ).toMatchObject({ type: 'ZeroDivisionError', where: 'app.rb:3' });
    expect(
      at(
        "src/a.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.\nsrc/b.ts(1,1): error TS1005: x",
      ).where,
    ).toBe('src/a.ts:3');
  });

  it('recognises a bare message, and says so when it cannot help', () => {
    expect(
      parseTrace('Error: listen EADDRINUSE: address already in use :::3000')?.hint?.title,
    ).toMatch(/port/);
    expect(parseTrace('hello world')).toBeNull();
    expect(parseTrace('')).toBeNull();
  });
});
