import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../fixtures/auth.fixture';
import { expectNoSeriousAxeViolations } from '../helpers/accessibility';
import {
  fixtureGeneration,
  openGenerateTab,
  prepareArtistProfile,
  prepareTrack,
  type FixtureVoice,
} from './suno-fixture';

const voice = (id: string, name: string, is_owned = true): FixtureVoice => ({
  id,
  name,
  image_url: null,
  is_owned,
});

test('@cross-browser submits the artist default voice without a voice id or gender', async ({
  authenticatedPage: page,
}) => {
  let submitted: Record<string, unknown> | null = null;
  await prepareTrack(page, {
    submit: (body) => {
      submitted = body;
      return {
        data: fixtureGeneration({ status: 'queued', voice_source: 'artist', songs: [] }),
        status: 202,
      };
    },
  });
  const sheet = await openGenerateTab(page);
  await expect(page.getByLabel('Artist’s voice · Nightglass')).toBeChecked();
  await page.getByRole('button', { name: 'Generate 2 songs' }).click();
  await expect.poll(() => submitted).not.toBeNull();
  expect(submitted).not.toHaveProperty('voice_id');
  expect(submitted).not.toHaveProperty('vocal_gender');
  await expect(sheet).not.toBeVisible();
});

test('@cross-browser picks another voice, keeps Escape inside the picker, then submits it', async ({
  authenticatedPage: page,
}) => {
  let submitted: Record<string, unknown> | null = null;
  await prepareTrack(page, {
    voices: { own: [voice('voice-1', 'Nightglass'), voice('voice-12', 'Voice 12')] },
    submit: (body) => {
      submitted = body;
      return { data: fixtureGeneration({ status: 'queued', songs: [] }), status: 202 };
    },
  });
  const sheet = await openGenerateTab(page);
  await page.getByRole('button', { name: 'Choose another voice…' }).click();
  await page.getByRole('searchbox', { name: 'Search voices' }).fill('Voice 1');
  await page.getByRole('button', { name: /Voice 12/ }).click();
  await expect(page.getByLabel('Voice 12')).toBeChecked();
  await expect(page.getByRole('group', { name: 'Singer' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await page.getByRole('button', { name: 'Choose another voice…' }).click();
  await page.getByRole('searchbox', { name: 'Search voices' }).press('Escape');
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search voices' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Generate 2 songs' }).click();
  await expect.poll(() => submitted).not.toBeNull();
  expect(submitted).toMatchObject({ voice_id: 'voice-12' });
  expect(submitted).not.toHaveProperty('vocal_gender');
});

test('@cross-browser switches voice collections and pages own voices', async ({
  authenticatedPage: page,
}) => {
  const own = Array.from({ length: 23 }, (_, index) =>
    voice(`voice-${index + 1}`, `Voice ${index + 1}`),
  );
  await prepareTrack(page, {
    voices: {
      own,
      loved: [voice('loved-1', 'Beloved', false), voice('loved-2', 'Soft Echo')],
    },
  });
  await openGenerateTab(page);
  await page.getByRole('button', { name: 'Choose another voice…' }).click();
  await page.getByRole('button', { name: 'Loved' }).click();
  await expect(page.getByRole('button', { name: /Beloved/ })).toContainText('By another creator');
  await page.getByRole('button', { name: 'My voices' }).click();
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(page.getByRole('button', { name: /Voice 23/ })).toBeVisible();
});

test('@cross-browser a plan without voice access sends no voice for an artist with a default', async ({
  authenticatedPage: page,
}) => {
  let submitted: Record<string, unknown> | null = null;
  await prepareTrack(page, {
    voices: { canUseVoices: false },
    submit: (body) => {
      submitted = body;
      return { data: fixtureGeneration({ status: 'queued', songs: [] }), status: 202 };
    },
  });
  await openGenerateTab(page);
  await expect(page.getByLabel('No voice')).toBeChecked();
  await expect(page.getByLabel('Artist’s voice')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Choose another voice…' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Generate 2 songs' }).click();
  await expect.poll(() => submitted).not.toBeNull();
  expect(submitted).toHaveProperty('voice_id', null);
});

test('@cross-browser a missing artist voice opens the picker and links to the profile', async ({
  authenticatedPage: page,
}) => {
  await prepareTrack(page, {
    generations: () => [
      fixtureGeneration({
        status: 'failed',
        error_code: 'suno_voice_not_found',
        voice_source: 'artist',
        voice_id: 'voice-1',
      }),
    ],
  });
  await expect(
    page.getByText(
      'Suno doesn’t know the artist’s voice anymore. Choose another one, or change it on the artist’s profile.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the artist’s profile' })).toHaveAttribute(
    'href',
    '/app/artists/artist-1/profile',
  );
  await page.getByRole('button', { name: 'Choose a voice' }).click();
  await expect(page.getByRole('dialog', { name: 'Add audio to this track' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Choose a Suno voice' })).toBeVisible();
  const axe = new AxeBuilder({ page }).include('[role="dialog"]');
  expect((await axe.analyze()).violations).toEqual([]);
});

test('@cross-browser the artist profile saves only the Suno voice and preserves persona drafts', async ({
  authenticatedPage: page,
}) => {
  const patches: Record<string, unknown>[] = [];
  await prepareArtistProfile(page, {
    voices: {
      own: [
        voice('voice-1', 'Nightglass'),
        voice('voice-12', 'Voice 12'),
        voice('voice-2', 'Voice 2'),
      ],
    },
    onPatch: (patch) => patches.push(patch),
  });
  const section = page.getByRole('region', { name: 'Suno voice' });
  const persona = page.getByLabel('Persona');
  await expect(section).toBeVisible();
  await persona.fill('An unsaved persona draft');
  await section.getByRole('button', { name: 'Change' }).click();
  await section.getByRole('button', { name: /Voice 12/ }).click();
  await expect.poll(() => patches).toEqual([{ suno_voice_id: 'voice-12' }]);
  await expect(persona).toHaveValue('An unsaved persona draft');

  await section.getByRole('button', { name: 'Change' }).click();
  await section.getByRole('button', { name: /Voice 2/ }).click();
  await expect
    .poll(() => patches)
    .toEqual([{ suno_voice_id: 'voice-12' }, { suno_voice_id: 'voice-2' }]);
  await expect(persona).toHaveValue('An unsaved persona draft');
  await section.getByRole('button', { name: 'Change' }).click();
  const axe = new AxeBuilder({ page }).include(
    'section[aria-labelledby="artist-suno-voice-heading"]',
  );
  expect((await axe.analyze()).violations).toEqual([]);
  await section.getByRole('button', { name: 'Cancel' }).click();
  await section.getByRole('button', { name: 'Remove' }).click();
  await expect
    .poll(() => patches)
    .toEqual([
      { suno_voice_id: 'voice-12' },
      { suno_voice_id: 'voice-2' },
      { suno_voice_id: null },
    ]);
  await expect(persona).toHaveValue('An unsaved persona draft');
});

test('@cross-browser an artist voice can be removed while Suno is not connected', async ({
  authenticatedPage: page,
}) => {
  const patches: Record<string, unknown>[] = [];
  await prepareArtistProfile(page, {
    connected: false,
    onPatch: (patch) => patches.push(patch),
  });
  const section = page.getByRole('region', { name: 'Suno voice' });
  await expect(section.getByRole('link', { name: 'Connected services' })).toHaveAttribute(
    'href',
    '/app/studio/integrations',
  );
  await section.getByRole('button', { name: 'Remove' }).click();
  await expect.poll(() => patches).toEqual([{ suno_voice_id: null }]);
});

test('@cross-browser axe passes with the picker open in the sheet and on the artist page', async ({
  authenticatedPage: page,
}) => {
  await prepareTrack(page, {
    voices: { own: [voice('voice-1', 'Nightglass'), voice('voice-2', 'Amber')] },
  });
  const sheet = await openGenerateTab(page);
  await page.getByRole('button', { name: 'Choose another voice…' }).click();
  await expect(page.getByRole('region', { name: 'Choose a Suno voice' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await expect(sheet).toBeVisible();

  await prepareArtistProfile(page, {
    voices: { own: [voice('voice-1', 'Nightglass'), voice('voice-2', 'Amber')] },
  });
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByRole('region', { name: 'Choose a Suno voice' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});
