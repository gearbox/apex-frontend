import AxeBuilder from '@axe-core/playwright';
import { expectNoSeriousAxeViolations } from '../helpers/accessibility';
import { jsonRoute } from '../helpers/api';
import { test, expect } from '../fixtures/auth.fixture';

const requestId = 'mcp_request_1234567890';

test('@cross-browser consent and profile connections screens pass axe', async ({
  authenticatedPage: page,
}) => {
  await page.route('**/v1/legal/current', jsonRoute({ documents: [] }));
  await page.route(
    `**/v1/mcp/authorization-requests/${requestId}`,
    jsonRoute({
      request_id: requestId,
      client: {
        name: 'Claude Code',
        verified: false,
        verified_name: null,
        redirect: { kind: 'loopback', host: '127.0.0.1' },
      },
      scopes: ['studio:read'],
      expires_at: '2026-12-13T13:00:00Z',
    }),
  );

  await page.goto(`/connect/authorize?request=${requestId}`);
  await expect(
    page.getByRole('heading', { name: 'Connect Claude Code to your account?' }),
  ).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.route(
    '**/v1/users/me/stats',
    jsonRoute({
      total_jobs: 42,
      completed_jobs: 38,
      failed_jobs: 4,
      total_outputs: 76,
      total_uploads: 12,
      storage_used_bytes: 157_286_400,
    }),
  );
  await page.route(
    '**/v1/studio/artists*',
    jsonRoute({ error: 'not_found', message: 'not found' }, 404),
  );
  await page.route('**/v1/mcp/connections', jsonRoute([]));

  await page.goto('/app/profile');
  await expect(page.getByText('Apps with access to your account')).toBeVisible();
  await expect(page.getByText('No apps are connected.')).toBeVisible();
  const connectionsAxe = await new AxeBuilder({ page })
    .include('[data-testid="connections-area"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    connectionsAxe.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    ),
  ).toEqual([]);
});

test('@cross-browser populated profile connections screen passes axe', async ({
  authenticatedPage: page,
}) => {
  await page.route('**/v1/legal/current', jsonRoute({ documents: [] }));
  await page.route(
    '**/v1/users/me/stats',
    jsonRoute({
      total_jobs: 42,
      completed_jobs: 38,
      failed_jobs: 4,
      total_outputs: 76,
      total_uploads: 12,
      storage_used_bytes: 157_286_400,
    }),
  );
  await page.route(
    '**/v1/studio/artists*',
    jsonRoute({ error: 'not_found', message: 'not found' }, 404),
  );
  await page.route(
    '**/v1/mcp/connections',
    jsonRoute([
      {
        grant_id: '0198f3a2-0000-4000-8000-000000000003',
        client: {
          name: 'Claude',
          verified: true,
          verified_name: 'Claude',
          redirect: { kind: 'web', host: 'claude.ai' },
        },
        scopes: ['studio:read'],
        connected_at: '2026-12-12T10:33:00Z',
        last_used_at: '2026-12-12T12:34:00Z',
      },
    ]),
  );

  await page.goto('/app/profile');
  await expect(page.getByText('Apps with access to your account')).toBeVisible();
  await expect(page.getByText('Claude', { exact: true })).toBeVisible();
  await expect(page.getByText('Connect another app')).toBeVisible();
  await expect(page.getByLabel('MCP server address')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();

  const connectionsAxe = await new AxeBuilder({ page })
    .include('[data-testid="connections-area"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    connectionsAxe.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    ),
  ).toEqual([]);
});
