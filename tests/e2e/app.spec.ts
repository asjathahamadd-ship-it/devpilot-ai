import { expect, test, type Page } from '@playwright/test';

const PASSWORD = 'correct horse battery';

async function signUp(page: Page) {
  // The sign-in form has the same fields, so wait until this one has replaced it.
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  const email = `t${Date.now()}${Math.random().toString(36).slice(2)}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  return email;
}

test.beforeEach(async ({ page }) => {
  // Each test looks like a different visitor, so the sign-up limit does not affect it.
  const ip = Array.from({ length: 4 }, () => Math.floor(Math.random() * 256)).join('.');
  await page.route('**/api/**', (r) =>
    r.continue({ headers: { ...r.request().headers(), 'x-forwarded-for': ip } }),
  );
  // Any script error or blocked resource fails the test.
  page.on('pageerror', (err) => expect.soft(err.message).toBe(''));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) expect.soft(m.text()).toBe('');
  });
});

test('landing page: the live demo works and nothing overflows', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.demo-out .lead')).toHaveText('Start at total.ts:27');
  await page.getByRole('button', { name: 'Python' }).click();
  await expect(page.locator('.demo-out .lead')).toHaveText('Start at summary.py:9');
  await page.getByRole('button', { name: 'Java', exact: true }).click();
  await expect(page.locator('.demo-out .lead')).toHaveText('Start at ReceiptService.java:44');
  await page.getByLabel('Error output').fill('');
  await expect(page.locator('.demo-out')).toContainText('Paste a stack trace');
});

for (const path of [
  '/',
  '/errors',
  '/explain',
  '/docs',
  '/diff',
  '/repo',
  '/login',
  '/signup',
  '/nope',
])
  test(`no sideways scrolling on ${path}`, async ({ page }) => {
    await page.goto(path);
    const example = page.getByRole('button', { name: 'Try an example' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (await example.first().isVisible()) await example.first().click();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(extra).toBeLessThanOrEqual(0);
  });

test('checks send nothing to the server', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => r.url().includes('/api/') && calls.push(r.url()));
  await page.goto('/explain');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(page.getByRole('cell', { name: 'splitLine function' })).toBeVisible();
  expect(calls.every((u) => u.endsWith('/api/session'))).toBe(true);
});

test('explain: outline, jump to line, and code shared with docs', async ({ page }) => {
  await page.goto('/explain');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.getByRole('button', { name: 'Go to line 10', exact: true }).click();
  const selected = await page
    .getByLabel('Code', { exact: true })
    .evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd));
  expect(selected).toContain('export function splitLine');
  await page.getByRole('navigation', { name: 'Tools' }).getByRole('link', { name: 'Docs' }).click();
  await expect(page.locator('.lead')).toHaveText('1 of 3 documented');
});

test('explain: opens a file from the computer', async ({ page }) => {
  await page.goto('/explain');
  await page.getByLabel('Open a code file').setInputFiles({
    name: 'a.py',
    mimeType: 'text/plain',
    buffer: Buffer.from('def go():\n    pass\n'),
  });
  await expect(page.locator('.facts')).toContainText('Python');
  await expect(page.getByRole('cell', { name: 'go function' })).toBeVisible();
});

test('diff: warns about the leaked password without showing it', async ({ page }) => {
  await page.goto('/diff');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(page.locator('.lead')).toHaveText('Do not commit this yet: 1 serious problem');
  await expect(page.locator('.findings')).toContainText('src/mail/send.ts:10');
  await expect(page.locator('.tool-out')).not.toContainText('Kx82mQvL');
  await page.getByLabel('Diff', { exact: true }).fill('not a diff');
  await expect(page.locator('.tool-out')).toContainText('This is not a diff');
});

test('repo: checks a repository and explains failures', async ({ page }) => {
  await page.route('https://api.github.com/repos/me/app', (r) =>
    r.fulfill({
      json: { full_name: 'me/app', description: 'x', default_branch: 'main', license: null },
    }),
  );
  await page.route('https://api.github.com/repos/me/app/git/trees/**', (r) =>
    r.fulfill({
      json: {
        truncated: false,
        tree: [
          { path: 'keystore/app.jks', type: 'blob', size: 9 },
          { path: 'README.md', type: 'blob', size: 9 },
        ],
      },
    }),
  );
  await page.route('https://raw.githubusercontent.com/**', (r) => r.fulfill({ body: '# App' }));
  await page.route('https://api.github.com/repos/me/none', (r) =>
    r.fulfill({ status: 404, json: {} }),
  );
  await page.goto('/repo');
  await page.getByLabel('Repository address').fill('github.com/me/none');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByRole('alert')).toContainText('the repository is public');
  await page.getByLabel('Repository address').fill('github.com/me/app');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.locator('.finding-stop').first()).toContainText('keystore/app.jks');
  await expect(page.getByRole('heading', { name: 'Fix first' })).toBeVisible();
});

test('AI: sign up mid-task, run, save, reread, delete', async ({ page }) => {
  await page.goto('/errors');
  await page.getByRole('button', { name: 'Try an example' }).first().click();
  await page.getByRole('link', { name: 'Create a free account' }).click();
  await signUp(page);
  // The pasted error is still there after signing up.
  await expect(page).toHaveURL(/\/errors$/);
  await expect(page.locator('.lead')).toHaveText('Start at total.ts:27');
  await page.getByLabel(/The code around that line/).fill('const password = "s3cr3tvalue"');
  await expect(page.locator('.ai .notice')).toContainText('1 possible secret found');
  await page.getByRole('button', { name: 'Suggest a fix' }).click();
  await expect(page.locator('.answer')).toContainText('This is a test response.');
  await expect(page.locator('.ai')).toContainText('Saved to your history.');
  await expect(page.locator('.ai')).toContainText('19 of 20 left today');

  await page.getByRole('link', { name: 'History' }).click();
  await page.getByRole('link', { name: /TypeError: Cannot read/ }).click();
  await expect(page.locator('article')).toContainText('This is a test response.');
  await page.reload();
  await expect(page.locator('article')).toContainText('This is a test response.');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('.empty')).toContainText('Nothing saved yet');
});

test('AI: stopping keeps what has arrived', async ({ page }) => {
  await page.goto('/signup');
  await signUp(page);
  await page.getByLabel('Error output').fill('hello');
  await page.getByRole('button', { name: 'Suggest a fix' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Suggest a fix' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('AI answers cannot run code or load images', async ({ page }) => {
  await page.route('**/api/run', (r) =>
    r.fulfill({
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ type: 'text', text: '<img src=x onerror="document.title=1"> ![a](https://evil.example/x.png) [bad](javascript:alert(1)) [ok](https://example.com)\n\n<script>document.title=1</script>' })}\n\ndata: ${JSON.stringify({ type: 'done', id: null, remaining: 1, cutOff: false })}\n\n`,
    }),
  );
  await page.goto('/signup');
  await signUp(page);
  await page.getByLabel('Error output').fill('x');
  await page.getByRole('button', { name: 'Suggest a fix' }).click();
  await expect(page.locator('.answer a[href]')).toHaveCount(1);
  await expect(page.locator('.answer :is(img, script)')).toHaveCount(0);
});

test('account: wrong password, change password, delete', async ({ page }) => {
  await page.goto('/history');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill(`nobody${Math.random()}@example.com`);
  await page.getByLabel('Password').fill('wrong password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('The email or password is not correct.');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await signUp(page);
  await page.getByRole('link', { name: 'Account' }).click();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel(/^New password/).fill('an even longer one');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('status')).toContainText('Password changed');
  await page.getByLabel('Password, to confirm').fill('an even longer one');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
});
