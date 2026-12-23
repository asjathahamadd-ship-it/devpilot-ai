import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 20 };

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, COST, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}

/** With no stored hash it still does the same work, so timing does not reveal which emails exist. */
export async function verifyPassword(password: string, stored?: string): Promise<boolean> {
  const [salt, key] = (stored ?? `${'A'.repeat(22)}==.${'A'.repeat(43)}=`)
    .split('.')
    .map((part) => Buffer.from(part, 'base64'));
  const same = timingSafeEqual(await derive(password, salt), key);
  return same && stored !== undefined;
}
