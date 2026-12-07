import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import {
  fixtureGeneration,
  openGenerateTab,
  prepareTrack,
  type FixtureGeneration,
} from './suno-fixture';

const listedSongs = [
  {
    id: 'song-1',
    title: 'Suno song 1',
    duration_ms: 180000,
    created_at: '2026-12-01T00:00:00Z',
    has_lyrics: true,
    image_url: null,
  },
  {
    id: 'song-2',
    title: 'Suno song 2',
    duration_ms: 180000,
    created_at: '2026-12-02T00:00:00Z',
    has_lyrics: false,
    image_url: null,
  },
  {
    id: 'max-mode-song',
    title: 'Max Mode song',
    duration_ms: 180000,
    created_at: '2026-12-03T00:00:00Z',
    has_lyrics: true,
    image_url: null,
  },
];

const songDetails = {
  'song-1': {
    id: 'song-1',
    title: 'Suno song 1',
    duration_ms: 180000,
    created_at: '2026-12-01T00:00:00Z',
    image_url: null,
    has_lyrics: true,
    style: 'dream pop, warm synths',
    exclude: 'harsh noise',
    lyrics: '[Verse]\nA line from Suno',
    options: { model: 'v6-wild', weirdness: 0.63, style_influence: 0.86, variety: 1 },
    max_mode: false,
  },
  'song-2': {
    id: 'song-2',
    title: 'Suno song 2',
    duration_ms: 180000,
    created_at: '2026-12-02T00:00:00Z',
    image_url: null,
    has_lyrics: false,
    style: 'ambient',
    exclude: '',
    lyrics: '',
    options: null,
    max_mode: false,
  },
  'max-mode-song': {
    id: 'max-mode-song',
    title: 'L'.repeat(230),
    duration_ms: 180000,
    created_at: '2026-12-03T00:00:00Z',
    image_url: null,
    has_lyrics: true,
    style: 'cinematic',
    exclude: '',
    lyrics: '[Verse]\nA line from Max Mode',
    options: null,
    max_mode: true,
  },
  'generating-song': {
    status: 409,
    body: {
      error: 'suno_song_not_ready',
      message: 'The song is still generating.',
      status_code: 409,
    },
  },
};

async function prepareSunoTrack(
  page: import('@playwright/test').Page,
  advancedControls = true,
  submit?: (body: Record<string, unknown>) => { data: unknown; status?: number },
  initialPlanSinger?: 'male' | 'female',
) {
  await prepareTrack(page, {
    songs: () => listedSongs,
    songDetails,
    advancedControls,
    submit,
    initialPlanSinger,
  });
}

async function openImport(page: import('@playwright/test').Page) {
  await page.getByRole('link', { name: 'Paste from Suno' }).first().click();
  await expect(page).toHaveURL(/\/tracks\/t1\/import$/);
  await expect(page.getByRole('heading', { name: 'Paste from Suno' })).toBeVisible();
}

async function openSongList(page: import('@playwright/test').Page) {
  await page.getByText('Fill from a Suno song').click();
  await expect(page.getByRole('button', { name: /Suno song 1/ })).toBeVisible();
}

async function expectNoSeriousAxeViolations(page: import('@playwright/test').Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.filter((item) => ['serious', 'critical'].includes(item.impact ?? '')),
  ).toEqual([]);
}

async function captureDocumentImports(page: import('@playwright/test').Page) {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route('**/v1/studio/tracks/t1/imports/suno', async (route) => {
    if (route.request().method() === 'POST')
      bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fallback();
  });
  return bodies;
}

test('@cross-browser fills from a Suno song, exports and preserves options in editor saves', async ({
  authenticatedPage: page,
}) => {
  await prepareSunoTrack(page);
  const importBodies = await captureDocumentImports(page);
  await openImport(page);
  await openSongList(page);
  await page.getByRole('button', { name: /Suno song 1/ }).click();

  await expect(page.getByRole('textbox', { name: 'Style of Music' })).toHaveValue(
    'dream pop, warm synths',
  );
  await expect(page.getByLabel('Exclude styles')).toHaveValue('harsh noise');
  await expect(page.getByRole('textbox', { name: 'Lyrics' })).toHaveValue(
    '[Verse]\nA line from Suno',
  );
  await page.getByText('More', { exact: true }).click();
  await expect(page.getByLabel('Title (optional)')).toHaveValue('Suno song 1');
  await expect(page.getByLabel('Use these options')).toBeChecked();
  await expect(page.getByLabel('Model')).toHaveValue('v6-wild');
  await expect(page.getByRole('slider', { name: 'Weirdness' })).toHaveAttribute(
    'aria-valuetext',
    '63%',
  );
  await expect(page.getByRole('slider', { name: 'Style influence' })).toHaveAttribute(
    'aria-valuetext',
    '86%',
  );
  await expect(page.getByLabel('Variety')).toHaveValue('1');
  await expect.poll(() => importBodies.filter((body) => body.dry_run === true)).toHaveLength(1);
  await expect(page.getByText('Plan: new version')).toBeVisible();

  await page.getByText('Fill from a Suno song').click();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page).toHaveURL(/\/tracks\/t1$/);
  const imported = importBodies.find((body) => body.dry_run === false);
  expect(imported).toMatchObject({
    style: 'dream pop, warm synths',
    exclude: 'harsh noise',
    lyrics: '[Verse]\nA line from Suno',
    title: 'Suno song 1',
    suno_options: {
      model: 'v6-wild',
      vocal_gender: null,
      controls: { weirdness: 0.63, style_influence: 0.86, variety: 1 },
    },
  });
  expect(imported).not.toHaveProperty('max_mode');
  await expect(page.getByRole('heading', { name: 'Suno options' })).toBeVisible();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export to Suno' });
  await expect(exportDialog.getByRole('region', { name: 'Options to set on Suno' })).toContainText(
    'v6-wild',
  );
  await expect(exportDialog.getByText('63%')).toBeVisible();
  await exportDialog.getByRole('button', { name: 'Close' }).click();

  const versionBodies: Array<Record<string, unknown>> = [];
  await page.route('**/v1/studio/tracks/t1/versions', async (route) => {
    if (route.request().method() === 'POST')
      versionBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fallback();
  });
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Song title').fill('Suno song edited');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved: plan v3')).toBeVisible();
  expect(versionBodies[0]?.content).toMatchObject({
    title: 'Suno song edited',
    suno: {
      model: 'v6-wild',
      vocal_gender: null,
      controls: { weirdness: 0.63, style_influence: 0.86, variety: 1 },
    },
  });

  const weirdness = page.getByRole('slider', { name: 'Weirdness' });
  await weirdness.evaluate((element) => {
    (element as HTMLInputElement).value = '40';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved: plan v4')).toBeVisible();
  expect(versionBodies[1]?.content).toMatchObject({
    suno: { controls: { weirdness: 0.4, style_influence: 0.86, variety: 1 } },
  });

  const longTag = 'x'.repeat(300);
  const tagInput = page.locator('#song-style-tags');
  await tagInput.fill(longTag);
  await tagInput.press('Enter');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved: plan v5')).toBeVisible();
  expect(
    (versionBodies[2]?.content as { global_style: { tags: string[] } }).global_style.tags,
  ).toContain(longTag);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('@cross-browser replaces typed text only after confirmation and handles no-lyrics and Max Mode details', async ({
  authenticatedPage: page,
}) => {
  await prepareSunoTrack(page);
  const imports = await captureDocumentImports(page);
  await openImport(page);
  await page.getByRole('textbox', { name: 'Lyrics' }).fill('Typed lyrics to keep');
  await openSongList(page);
  await page.getByRole('button', { name: /Suno song 1/ }).click();
  const dialog = page.getByRole('dialog', { name: "Replace what's in the boxes?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('textbox', { name: 'Lyrics' })).toHaveValue('Typed lyrics to keep');
  await expect.poll(() => imports).toHaveLength(0);
  await page.getByRole('button', { name: /Suno song 1/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByRole('textbox', { name: 'Lyrics' })).toHaveValue(
    '[Verse]\nA line from Suno',
  );
  await expect.poll(() => imports.filter((body) => body.dry_run === true)).toHaveLength(1);

  await page.goto('/app/studio/p1/tracks/t1/import');
  await openSongList(page);
  await page.getByRole('button', { name: /Suno song 2/ }).click();
  await expect(
    page.getByText('This song has no lyrics, so Instrumental is set to On. You can change it.'),
  ).toBeVisible();
  await expect(page.getByRole('radio', { name: 'On', exact: true })).toBeChecked();
  await expect.poll(() => imports.filter((body) => body.instrumental === true)).toHaveLength(1);

  await page.goto('/app/studio/p1/tracks/t1/import');
  await openSongList(page);
  await page.getByRole('button', { name: /Max Mode song/ }).click();
  await expect(
    page.getByText("Made with Max Mode. Not imported: it multiplies Suno's credit cost."),
  ).toBeVisible();
  await expect(
    page.getByText(
      "The song's title is longer than 200 characters, so the plan keeps its own title.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel('Title (optional)')).toHaveValue('');
  await expect.poll(() => imports.filter((body) => body.dry_run === true)).toHaveLength(3);
  const maxModePreview = imports.filter((body) => body.dry_run === true).at(-1);
  expect(maxModePreview?.title).toBeNull();
  expect(maxModePreview).not.toHaveProperty('max_mode');
});

test('@cross-browser pasting keeps current options by default and can clear them', async ({
  authenticatedPage: page,
}) => {
  await prepareSunoTrack(page);
  const imports = await captureDocumentImports(page);
  await openImport(page);
  await openSongList(page);
  await page.getByRole('button', { name: /Suno song 1/ }).click();
  await expect(page.getByText('Plan: new version')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page).toHaveURL(/\/tracks\/t1$/);

  await openImport(page);
  await expect(page.getByLabel("Keep the plan's options")).toBeChecked();
  await expect(page.getByText('v6-wild')).toBeVisible();
  await page.getByRole('textbox', { name: 'Style of Music' }).fill('new style');
  await page.getByLabel('Exclude styles').fill('new exclude');
  await page.getByLabel('Lyrics').fill('[Verse]\nnew lyrics');
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByText('Plan: new version')).toBeVisible();
  const keepPreview = imports.filter((body) => body.dry_run === true).at(-1);
  expect(keepPreview).not.toHaveProperty('suno_options');

  await page.getByLabel("Clear the plan's options").check();
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect.poll(() => imports.filter((body) => body.dry_run === true)).toHaveLength(3);
  expect(imports.filter((body) => body.dry_run === true).at(-1)?.suno_options).toBeNull();
});

test('@cross-browser returns to the open fill disclosure after connecting Suno', async ({
  authenticatedPage: page,
}) => {
  await prepareSunoTrack(page);
  let connected = false;
  let authorizeBody: Record<string, unknown> | null = null;
  await page.route('**/v1/integrations/suno', (route) =>
    jsonRoute(
      connected
        ? {
            connected: true,
            status: 'active',
            scopes: 'library:read download',
            connected_at: '2026-12-01T00:00:00Z',
            can_generate: true,
          }
        : {
            connected: false,
            status: null,
            scopes: null,
            connected_at: null,
            can_generate: false,
          },
    )(route),
  );
  await page.route('**/v1/integrations/suno/authorize', async (route) => {
    authorizeBody = route.request().postDataJSON() as Record<string, unknown>;
    connected = true;
    const body = authorizeBody as { return_to: string };
    return jsonRoute({
      authorization_url: `${new URL(page.url()).origin}${body.return_to}#suno=connected`,
    })(route);
  });
  await page.goto('/app/studio/p1/tracks/t1/import');
  await page.getByText('Fill from a Suno song').click();
  await page.getByRole('button', { name: 'Connect Suno' }).click();
  await expect(page.getByRole('button', { name: /Suno song 1/ })).toBeVisible();
  expect(authorizeBody).toMatchObject({ return_to: '/app/studio/p1/tracks/t1/import?suno=fill' });
  await expect(
    page.locator('details').filter({ hasText: 'Fill from a Suno song' }),
  ).toHaveAttribute('open', '');
});

test('@cross-browser prefills Generate controls once, gates advanced values, and keeps edits on reopen', async ({
  authenticatedPage: page,
}) => {
  const generationBodies: Array<Record<string, unknown>> = [];
  const submit = (body: Record<string, unknown>) => {
    generationBodies.push(body);
    const controls = body.controls as Record<string, number | undefined> | undefined;
    return {
      data: fixtureGeneration({
        status: 'queued',
        songs: [],
        controls: controls
          ? {
              weirdness: controls.weirdness ?? null,
              style_influence: controls.style_influence ?? null,
              variety: controls.variety ?? null,
            }
          : null,
      } satisfies Partial<FixtureGeneration>),
      status: 202,
    };
  };
  await prepareSunoTrack(page, false, submit, 'female');
  const imports = await captureDocumentImports(page);
  await openImport(page);
  await openSongList(page);
  await page.getByRole('button', { name: /Suno song 1/ }).click();
  await expect(page.getByText('Plan: new version')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page).toHaveURL(/\/tracks\/t1$/);

  let sheet = await openGenerateTab(page);
  const weirdness = sheet.getByRole('slider', { name: 'Weirdness' });
  await expect(weirdness).toHaveAttribute('aria-valuetext', '63%');
  await expect(weirdness).toBeDisabled();
  await expect(sheet.getByRole('slider', { name: 'Style influence' })).toBeDisabled();
  await expect(sheet.getByText('Not on your Suno plan')).toBeVisible();
  await expect(sheet.getByLabel('Variety')).toHaveValue('1');
  await expectNoSeriousAxeViolations(page);
  await sheet.getByLabel('Variety').selectOption('2');
  await sheet.getByRole('button', { name: 'Close' }).click();

  sheet = await openGenerateTab(page);
  await expect(sheet.getByLabel('Variety')).toHaveValue('2');
  const singerGroup = sheet.getByRole('group', { name: 'Singer' });
  const femaleSinger = sheet.getByRole('radio', { name: 'Female' });
  await expect(femaleSinger).toBeChecked();
  await expect(femaleSinger).toBeDisabled();
  await expect(singerGroup).toHaveAttribute(
    'aria-describedby',
    /suno-generation-controls-not-on-plan/,
  );
  await sheet.getByRole('radio', { name: 'No voice' }).check();
  await sheet.getByRole('button', { name: 'Generate 2 songs' }).click();
  await expect.poll(() => generationBodies).toHaveLength(1);
  expect(generationBodies[0]?.controls).toEqual({ variety: 2 });
  expect(generationBodies[0]).not.toHaveProperty('vocal_gender');
  expect(generationBodies[0]).not.toHaveProperty('max_mode');
  void imports;
});
