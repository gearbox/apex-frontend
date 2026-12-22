import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import { stubStudio } from './studio-fixture';

test('@cross-browser connected services handles a return and confirms disconnect', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page);
  let connected = true;
  await page.route('**/v1/integrations/suno', async (route) => {
    if (route.request().method() === 'DELETE') {
      connected = false;
      await route.fulfill({ status: 204 });
    } else {
      await jsonRoute(
        connected
          ? {
              connected: true,
              status: 'reauth_required',
              scopes: null,
              connected_at: '2026-11-01T00:00:00Z',
              can_generate: false,
            }
          : {
              connected: false,
              status: null,
              scopes: null,
              connected_at: null,
              can_generate: false,
            },
      )(route);
    }
  });
  await page.goto('/app/studio/integrations#suno_error=binding_mismatch');
  await expect(
    page.getByText('Finish connecting in the same browser you started in.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/app\/studio\/integrations$/);
  await expect(page.getByText('Your Suno connection stopped working. Reconnect.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByText('Not connected')).toBeVisible();
});

test('@cross-browser feature off hides Connected services on Studio home', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page);
  await page.route(
    '**/v1/integrations/suno',
    jsonRoute({ error: 'not_found', message: 'Not found', status_code: 404 }, 404),
  );
  await page.goto('/app/studio');
  await expect(page.getByRole('heading', { name: 'Studio' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Connected services' })).toHaveCount(0);
});

test('@cross-browser imports a song after credit confirmation and processing retries', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page);
  const connection = {
    connected: true,
    status: 'active',
    scopes: null,
    connected_at: '2026-11-01T00:00:00Z',
    can_generate: false,
  };
  await page.route('**/v1/integrations/suno', jsonRoute(connection));
  await page.route('**/v1/integrations/suno/songs**', (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    const song = {
      id: 'credit-processing-song',
      title: 'Fixture song',
      duration_ms: 30000,
      created_at: '2026-11-01T00:00:00Z',
      has_lyrics: true,
      image_url: null,
    };
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...song,
      id: `song-${index}`,
      title: `Song ${index}`,
    }));
    firstPage[0] = {
      ...song,
      id: 'nolyrics-song',
      title: 'Song without lyrics',
      has_lyrics: false,
    };
    return jsonRoute(
      cursor ? { items: [song], next_cursor: null } : { items: firstPage, next_cursor: 'next' },
    )(route);
  });
  const bodies: Array<Record<string, unknown>> = [];
  const audios: Array<Record<string, unknown>> = [];
  await page.route('**/v1/studio/tracks/t1/audio**', (route) =>
    jsonRoute({ items: audios, limit: 30, has_more: false, next_cursor: null })(route),
  );
  await page.route('**/v1/studio/tracks/t1/imports/suno-song', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    if (!body.confirm_download_credit)
      return jsonRoute(
        {
          error: 'suno_download_requires_credit',
          message: 'Credit required',
          status_code: 409,
          detail: { confirm_field: 'confirm_download_credit', download_credits_remaining: 4 },
        },
        409,
      )(route);
    if (bodies.length < 4)
      return route.fulfill({
        status: 409,
        contentType: 'application/json',
        headers: { 'Retry-After': '1', 'Access-Control-Expose-Headers': 'Retry-After' },
        body: JSON.stringify({ error: 'suno_processing', message: 'Processing', status_code: 409 }),
      });
    const audio = {
      id: 'suno-audio',
      track_id: 't1',
      version_number: 1,
      label: null,
      origin: 'suno',
      external: { provider: 'suno', ref: 'credit-processing-song' },
      asset: {
        media_type: 'audio',
        original: {
          url: '/v1/content/uploads/suno-audio',
          width: null,
          height: null,
          content_type: 'audio/wav',
          size_bytes: 100,
          duration_ms: 30000,
        },
        variants: [],
        asset_ref: 'upload:suno-audio',
      },
      duration_ms: 30000,
      plan_version_id: null,
      lyrics_version_id: null,
      is_current: false,
      current_timeline_id: null,
      timeline_count: 1,
      timeline_complete: null,
      storyboard_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    audios.push(audio);
    return jsonRoute(
      {
        audio,
        documents: null,
        timing_status: 'complete',
        timeline: null,
        timing_counts: { lines_timed: 4, lines_untimed: 0, words_dropped: 0 },
        reused_asset: false,
        documents_missing: false,
      },
      201,
    )(route);
  });
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Suno release');
  await page.getByRole('button', { name: 'Create project' }).click();
  const input = page.locator('#new-track-desktop, #new-track-mobile').filter({ visible: true });
  await input.fill('Track one');
  await input.press('Enter');
  await page
    .getByRole('link', { name: /Track one/ })
    .filter({ visible: true })
    .click();
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  await page.getByRole('tab', { name: 'From Suno' }).click();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Show more' }).click();
  await page.getByRole('button', { name: /Fixture song/ }).click();
  await page.getByRole('checkbox', { name: 'Make it the current audio' }).uncheck();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const creditDialog = page.getByRole('dialog', { name: 'Use a Suno download credit?' });
  await expect(creditDialog.getByText('Download credits left: 4')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(creditDialog).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Add audio to this track' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fixture song' })).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(creditDialog.getByText('Download credits left: 4')).toBeVisible();
  const creditButtons = creditDialog.getByRole('button');
  await expect(creditButtons).toHaveCount(2);
  await expect.poll(() => creditDialog.evaluate((dialog) => dialog.matches(':modal'))).toBe(true);
  await expect(creditDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press('Tab');
    await expect
      .poll(() =>
        creditDialog.evaluate((dialog) => {
          return Array.from(dialog.querySelectorAll('button')).includes(
            document.activeElement as HTMLButtonElement,
          );
        }),
      )
      .toBe(true);
  }
  await creditDialog.getByRole('button', { name: 'Use a credit' }).click();
  await expect(page.getByText(/retrying in/)).toBeVisible();
  await expect(page.getByText(/Suno.s timing saved as a draft/)).toBeVisible();
  const review = page.getByRole('link', { name: 'Review timing' });
  await expect(review).toBeVisible();
  await expect(review).toHaveAttribute('href', /\/tracks\/t1\/audio\/suno-audio\/timeline$/);
  await expect(page.getByRole('link', { name: /Open in Suno/ })).toHaveAttribute(
    'href',
    'https://suno.com/song/credit-processing-song',
  );
  expect(bodies).toHaveLength(4);
  expect(bodies[0]).not.toHaveProperty('confirm_download_credit');
  expect(bodies[1]).not.toHaveProperty('confirm_download_credit');
  expect(bodies[2]).toEqual({ ...bodies[0], confirm_download_credit: true });
  expect(bodies[3]).toEqual(bodies[2]);

  let audioOnlyBody: Record<string, unknown> | undefined;
  await page.route('**/v1/studio/tracks/t1/imports/suno-song', async (route) => {
    audioOnlyBody = route.request().postDataJSON() as Record<string, unknown>;
    const audio = {
      ...audios[0],
      id: 'no-lyrics-audio',
      version_number: 2,
      external: { provider: 'suno', ref: 'nolyrics-song' },
      timeline_count: 0,
    };
    audios.push(audio);
    return jsonRoute(
      {
        audio,
        documents: null,
        timing_status: 'skipped',
        timeline: null,
        timing_counts: null,
        reused_asset: false,
        documents_missing: false,
      },
      201,
    )(route);
  });
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  await page.getByRole('tab', { name: 'From Suno' }).click();
  await page.getByRole('button', { name: /Song without lyrics/ }).click();
  await expect(page.getByRole('radio', { name: /Bring its lyrics and style/ })).toBeDisabled();
  await expect(page.getByRole('radio', { name: /Audio only/ })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Make it the current audio' }).uncheck();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Song added as audio v2.')).toBeVisible();
  expect(audioOnlyBody).toEqual({ song_id: 'nolyrics-song', documents: 'none' });

  audios[0].timeline_count = 0;
  audios[0].lyrics_version_id = 'lyrics-v1';
  await page.route('**/v1/studio/audio/suno-audio/timelines/imports/suno', async (route) => {
    audios[0].timeline_count = 1;
    return jsonRoute(
      {
        timeline: {
          id: 'timing-1',
          audio_version_id: 'suno-audio',
          track_id: 't1',
          version_number: 1,
          parent_id: null,
          origin: 'aligner',
          is_complete: true,
          is_current: false,
          created_at: new Date().toISOString(),
        },
        timing_counts: { lines_timed: 4, lines_untimed: 0, words_dropped: 0 },
      },
      201,
    )(route);
  });
  await page.reload();
  await page.locator('#track-audio-row-suno-audio [data-audio-menu]').click();
  await page.getByRole('menuitem', { name: 'Fetch timing' }).click();
  await expect(page.getByText(/Timing draft saved/)).toBeVisible();
  const reviewAfterFetch = page.getByRole('link', { name: 'Review timing' });
  await expect(reviewAfterFetch).toBeVisible();
  await expect(reviewAfterFetch).toHaveAttribute(
    'href',
    /\/tracks\/t1\/audio\/suno-audio\/timeline$/,
  );
});

test('@cross-browser connects from the sheet and reopens the Suno tab', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page);
  let connected = false;
  await page.route('**/v1/integrations/suno', (route) =>
    jsonRoute({
      connected,
      status: connected ? 'active' : null,
      scopes: null,
      connected_at: connected ? '2026-11-01T00:00:00Z' : null,
      can_generate: false,
    })(route),
  );
  await page.route('**/v1/integrations/suno/authorize', async (route) => {
    const body = route.request().postDataJSON() as { return_to: string };
    expect(body).toEqual({ return_to: '/app/studio/p1/tracks/t1?suno=add' });
    connected = true;
    await jsonRoute({
      authorization_url: `${new URL(page.url()).origin}${body.return_to}#suno=connected`,
    })(route);
  });
  await page.route('**/v1/integrations/suno/songs**', jsonRoute({ items: [], next_cursor: null }));
  await page.route(
    '**/v1/studio/tracks/t1/audio**',
    jsonRoute({ items: [], limit: 30, has_more: false, next_cursor: null }),
  );
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Connect release');
  await page.getByRole('button', { name: 'Create project' }).click();
  const input = page.locator('#new-track-desktop, #new-track-mobile').filter({ visible: true });
  await input.fill('Track one');
  await input.press('Enter');
  await page
    .getByRole('link', { name: /Track one/ })
    .filter({ visible: true })
    .click();
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  await page.getByRole('tab', { name: 'From Suno' }).click();
  await page.getByRole('button', { name: 'Connect Suno' }).click();
  await expect(page.getByText('Suno connected.')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Add audio to this track' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'From Suno' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);
});
