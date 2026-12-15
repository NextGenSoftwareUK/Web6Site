const { test, expect } = require('../fixtures.cjs');

test('sign-in feedback keeps the signup link and directs focus to the missing field', async ({ page }) => {
  const devRequests = [];
  page.on('request', request => {
    if (/^dev\.api\.web[46]\.oasisomniverse\.one$/.test(new URL(request.url()).hostname)) {
      devRequests.push(request.url());
    }
  });

  await page.goto('/web6-sandbox.html');
  const username = page.getByPlaceholder('Username or email');
  const password = page.getByPlaceholder('Password', { exact: true });
  const signup = page.getByRole('link', { name: 'Create one free' });
  const feedback = page.locator('#auth-feedback');

  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(feedback).toHaveText('Enter your username and password.');
  await expect(username).toBeFocused();
  await expect(signup).toHaveAttribute('href', 'https://oportal.oasisomniverse.one/signup');

  await username.fill('validation-only');
  await password.press('Enter');
  await expect(password).toBeFocused();
  await expect(feedback).toHaveText('Enter your username and password.');
  await expect(signup).toBeVisible();
  await expect(page.locator('#jwt')).toHaveValue('');
  expect(devRequests).toEqual([]);
});
