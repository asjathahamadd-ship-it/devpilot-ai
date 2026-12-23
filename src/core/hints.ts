export interface Hint {
  title: string;
  why: string;
  check: string;
}

/** Common errors with a known meaning. The first match wins, so keep specific rules above general ones. */
const HINTS: [RegExp, Hint][] = [
  [
    /Cannot read propert(?:y|ies) of (undefined|null)|(?:undefined|null) is not an object/,
    {
      title: 'A value was missing when a property was read from it',
      why: 'Something before the dot was undefined or null when this line ran.',
      check:
        'Find where that value comes from. Common causes are data that has not loaded yet, a lookup that found nothing, or an array that is empty.',
    },
  ],
  [
    /is not a function/,
    {
      title: 'Something was called that is not a function',
      why: 'The name exists but holds a different kind of value.',
      check:
        'Check the import (default or named), the spelling, and whether the value was replaced earlier.',
    },
  ],
  [
    /is not iterable/,
    {
      title: 'A loop or spread was used on something that is not a list',
      why: 'The value is probably undefined, null or a plain object.',
      check:
        'Log the value just before this line. An API may return an object with the list inside it.',
    },
  ],
  [
    /Cannot find module|ERR_MODULE_NOT_FOUND|Module not found/,
    {
      title: 'An import could not be found',
      why: 'The package is not installed, or the path is wrong.',
      check:
        'Run your package install again. For your own files, check the path, the extension and upper or lower case, which matters on Linux.',
    },
  ],
  [
    /ModuleNotFoundError|No module named/,
    {
      title: 'Python cannot find a module',
      why: 'It is not installed in the environment that is running, or your own folder is not on the path.',
      check:
        'Run "python -m pip install <name>" with the same Python that runs the program. The install name can differ from the import name.',
    },
  ],
  [
    /EADDRINUSE|Address already in use/i,
    {
      title: 'The port is already taken',
      why: 'Another process, often an earlier run of the same app, is using it.',
      check: 'Stop the other process or choose another port.',
    },
  ],
  [
    /ECONNREFUSED|Connection refused/i,
    {
      title: 'Nothing is listening at that address',
      why: 'The service is stopped, or the host or port is wrong.',
      check:
        'Check that the service is running. Inside a container, localhost means the container itself.',
    },
  ],
  [
    /ENOENT|FileNotFoundError|FileNotFoundException|no such file or directory/i,
    {
      title: 'A file or folder does not exist at that path',
      why: 'Relative paths start from where the program was launched, not from the source file.',
      check: 'Print the full path and the working directory, then compare them.',
    },
  ],
  [
    /heap out of memory|OutOfMemoryError|MemoryError/,
    {
      title: 'The program ran out of memory',
      why: 'It is holding more data than allowed, often a list that keeps growing or a large file read in one go.',
      check:
        'Look for collections that are never cleared, and process large data in pieces before raising the limit.',
    },
  ],
  [
    /Maximum call stack size exceeded|RecursionError|StackOverflowError|stack overflow/i,
    {
      title: 'A function kept calling itself',
      why: 'The recursion never reached a stopping condition.',
      check: 'Look at the frames that repeat, and check the condition that should end the loop.',
    },
  ],
  [
    /KeyError/,
    {
      title: 'A dictionary key does not exist',
      why: 'The key was never set, or is spelled or typed differently.',
      check: 'Print the keys that are present. Use .get() if the key is optional.',
    },
  ],
  [
    /IndexError|IndexOutOfBounds|index out of (?:range|bounds)/i,
    {
      title: 'An index was outside the list',
      why: 'The list is shorter than the code expects, or empty.',
      check: 'Check the length before this line, and look for loops that run one step too far.',
    },
  ],
  [
    /'NoneType' object/,
    {
      title: 'A value was None',
      why: 'A function returned None, or a lookup found nothing.',
      check: 'Trace where the value is assigned. Functions without a return statement give None.',
    },
  ],
  [
    /NullPointerException|NullReferenceException|nil pointer dereference|invalid memory address/,
    {
      title: 'A null reference was used',
      why: 'An object on this line was never created, or a lookup returned nothing.',
      check:
        'Find which reference on the line can be null and handle that case where it is created.',
    },
  ],
  [
    /ClassCastException|InvalidCastException/,
    {
      title: 'An object was treated as the wrong type',
      why: 'The real type at run time differs from the type in the cast.',
      check: 'The message names both types. Check where the object was created.',
    },
  ],
  [
    /NumberFormatException|invalid literal for int|FormatException/,
    {
      title: 'Text could not be turned into a number',
      why: 'The text is empty, or contains spaces, symbols or a decimal point.',
      check: 'Print the text in quotes to see hidden characters, then validate it first.',
    },
  ],
  [
    /JSONDecodeError|Unexpected token .* JSON|not valid JSON|Unexpected end of JSON/,
    {
      title: 'The text is not valid JSON',
      why: 'Often the response is an HTML error page, or it is empty.',
      check: 'Print the first 200 characters of the raw text and check the response status.',
    },
  ],
  [
    /called `(?:Option|Result)::unwrap\(\)`/,
    {
      title: 'unwrap() was called on an empty or failed value',
      why: 'The Option was None, or the Result was an Err.',
      check: 'Replace unwrap() with ?, match or unwrap_or, so that the failure is handled.',
    },
  ],
  [
    /borrow(?:ed)? .*(?:mutable|mutably)|BorrowMutError/,
    {
      title: 'A value was borrowed twice',
      why: 'It is already borrowed somewhere that is still active.',
      check: 'Shorten the first borrow by ending its scope before the second one starts.',
    },
  ],
  [
    /concurrent map (?:read|write|iteration)|ConcurrentModificationException|dictionary changed size during iteration/,
    {
      title: 'A collection changed while it was being used',
      why: 'It was modified during a loop, or by another thread.',
      check: 'Loop over a copy, or protect the collection with a lock.',
    },
  ],
  [
    /deadlock/i,
    {
      title: 'The program is waiting for itself',
      why: 'Every worker is blocked waiting for something that will never arrive.',
      check: 'Check for locks taken in a different order, or a channel with no reader.',
    },
  ],
  [
    /Hydration failed|did not match.*server|hydrat/i,
    {
      title: 'The server and browser rendered different content',
      why: 'The first render used something that differs, such as the time, a random value or browser storage.',
      check: 'Move that value into an effect so that it runs only in the browser.',
    },
  ],
  [
    /Permission denied|EACCES|PermissionError|SecurityException/i,
    {
      title: 'The program is not allowed to do this',
      why: 'The user running it lacks access, or the app has not been granted a permission.',
      check: 'Check the owner of the file, or the permission the platform requires.',
    },
  ],
  [
    /timed? ?out|ETIMEDOUT|TimeoutError/i,
    {
      title: 'An operation took too long',
      why: 'The other side is slow, unreachable or blocked by a firewall.',
      check: 'Try the same request by hand, and check the timeout setting.',
    },
  ],
  [
    /error TS2322|is not assignable to type/,
    {
      title: 'A value has the wrong type',
      why: 'TypeScript expected one type and was given another.',
      check: 'Read the last line of the message first. It names the exact part that differs.',
    },
  ],
  [
    /ReferenceError|NameError|is not defined/,
    {
      title: 'A name was used that does not exist here',
      why: 'It is misspelled, not imported, or declared in another scope.',
      check: 'Check the spelling and the import.',
    },
  ],
  [
    /SyntaxError|IndentationError/,
    {
      title: 'The code could not be read',
      why: 'A bracket, quote, comma or indent is wrong. The mistake is often just before the reported line.',
      check: 'Check the end of the previous line first.',
    },
  ],
];

export const findHint = (text: string): Hint | undefined =>
  HINTS.find(([re]) => re.test(text))?.[1];
