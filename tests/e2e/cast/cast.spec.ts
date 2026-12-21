import { test, expect } from '../fixtures/auth.fixture';
import type { components } from '../../../src/lib/api/types';
import {
  makeArtist,
  makeCastLook,
  makeCastMember,
  makeCastReference,
} from '../../../src/mocks/factories/studio';
import { makeLibraryAssetItem } from '../../../src/mocks/factories/library';
import { makeStandardImageMedia } from '../../../src/mocks/factories/media';
import { jsonRoute } from '../helpers/api';
import { expectNoSeriousAxeViolations } from '../helpers/accessibility';

type CastMember = components['schemas']['CastMemberOut'];
type Artist = components['schemas']['ArtistOut'];

const product = {
  product: 'synthara',
  display_name: 'Synthara',
  age_gate: 'none',
  allowed_auth_methods: ['email_password'],
  content_rating: 'sfw',
  payment_providers: ['stripe'],
};
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kFZsAAAAASUVORK5CYII=',
  'base64',
);
const libraryAssetRef = 'upload:library-reference';
const libraryItem = makeLibraryAssetItem({
  asset_ref: libraryAssetRef,
  source: 'upload',
  media: makeStandardImageMedia('library-reference', {
    asset_ref: libraryAssetRef,
    original: {
      url: '/v1/content/uploads/library-reference',
      width: 1,
      height: 1,
      content_type: 'image/png',
      size_bytes: png.byteLength,
    },
  }),
  original_filename: 'library-reference.png',
  display_filename: 'library-reference.png',
});

function mediaFor(asset: string) {
  const id = asset.split(':')[1] ?? 'cast-reference';
  return makeStandardImageMedia(id, {
    asset_ref: asset,
    original: {
      url: `/v1/content/uploads/${id}`,
      width: 1,
      height: 1,
      content_type: 'image/png',
      size_bytes: png.byteLength,
    },
  });
}

/** Install stateful API routes for the member/reference and performer flows. */
async function installCastApi(
  page: import('@playwright/test').Page,
  options: { artists?: Artist[]; duplicateLabelOnce?: string } = {},
) {
  const members: CastMember[] = [];
  const artists = options.artists ?? [];
  let nextMember = 91;
  let nextReference = 91;
  let nextLook = 91;
  let uploads = 0;
  let duplicateLabel = options.duplicateLabelOnce;

  await page.route('**/v1/auth/product-info', jsonRoute(product));
  await page.route('**/v1/integrations/suno', jsonRoute({ error: 'not_found' }, 404));
  await page.route('**/v1/content/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: png }),
  );
  await page.route('**/v1/library**', (route) =>
    jsonRoute({ items: [libraryItem], limit: 30, has_more: false, next_cursor: null })(route),
  );
  await page.route('**/v1/library/projects**', (route) =>
    jsonRoute({ items: [], limit: 50, has_more: false, next_cursor: null })(route),
  );
  await page.route('**/v1/storage/upload', (route) => {
    uploads += 1;
    const id = `device-reference-${uploads}`;
    return jsonRoute(
      {
        id,
        filename: 'device-reference.png',
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        media: mediaFor(`upload:${id}`),
      },
      201,
    )(route);
  });
  await page.route('**/v1/studio/artists**', (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const artistMatch = pathname.match(/\/v1\/studio\/artists\/([^/]+)$/u);
    if (artistMatch) {
      const artist = artists.find((item) => item.id === artistMatch[1]);
      if (request.method() === 'PATCH' && artist) {
        Object.assign(artist, request.postDataJSON());
        return jsonRoute(artist)(route);
      }
      return artist
        ? jsonRoute(artist)(route)
        : jsonRoute(
            { error: 'artist_not_found', message: 'Missing', status_code: 404 },
            404,
          )(route);
    }
    return jsonRoute({ items: artists, limit: 50, has_more: false, next_cursor: null })(route);
  });
  await page.route('**/v1/studio/cast**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const memberMatch = pathname.match(/^\/v1\/studio\/cast\/([^/]+)(?:\/(.*))?$/u);

    if (request.method() === 'POST' && !memberMatch) {
      const body = request.postDataJSON() as {
        name: string;
        appearance: string | null;
        description: string | null;
      };
      const id = `00000000-0000-4000-8000-${String(nextMember++).padStart(12, '0')}`;
      const member = makeCastMember({ id, ...body });
      members.unshift(member);
      return jsonRoute(member, 201)(route);
    }
    if (memberMatch) {
      const [, id, suffix] = memberMatch;
      const member = members.find((item) => item.id === id);
      if (!member)
        return jsonRoute(
          { error: 'cast_member_not_found', message: 'Missing', status_code: 404 },
          404,
        )(route);

      if (!suffix && request.method() === 'GET') return jsonRoute(member)(route);
      if (!suffix && request.method() === 'PATCH') {
        Object.assign(member, request.postDataJSON());
        return jsonRoute(member)(route);
      }
      if (!suffix && request.method() === 'DELETE') {
        const linkedArtist = artists.find((artist) => artist.performer_cast_member_id === id);
        if (linkedArtist)
          return jsonRoute(
            {
              error: 'cast_member_in_use',
              message: 'Unlink performers first.',
              status_code: 409,
              detail: { blockers: 1 },
            },
            409,
          )(route);
        members.splice(members.indexOf(member), 1);
        return route.fulfill({ status: 204 });
      }

      if (suffix === 'references' && request.method() === 'POST') {
        const body = request.postDataJSON() as { label: string; asset: string };
        if (duplicateLabel === body.label) {
          duplicateLabel = undefined;
          return jsonRoute(
            {
              error: 'cast_label_taken',
              message: 'This label is already in use.',
              status_code: 409,
            },
            409,
          )(route);
        }
        const reference = makeCastReference({
          id: `00000000-0000-4000-8001-${String(nextReference++).padStart(12, '0')}`,
          label: body.label,
          asset: body.asset,
          position: member.references.length,
          media: mediaFor(body.asset),
        });
        member.references.push(reference);
        return jsonRoute(reference, 201)(route);
      }
      if (suffix === 'references/order' && request.method() === 'PUT') {
        const { reference_ids } = request.postDataJSON() as { reference_ids: string[] };
        member.references = reference_ids.map((referenceId, position) => {
          const reference = member.references.find((item) => item.id === referenceId)!;
          return { ...reference, position };
        });
        return jsonRoute(member)(route);
      }
      if (suffix === 'looks' && request.method() === 'POST') {
        const body = request.postDataJSON() as { name: string; reference_ids: string[] };
        const selected = new Set(body.reference_ids);
        const look = makeCastLook({
          id: `00000000-0000-4000-8002-${String(nextLook++).padStart(12, '0')}`,
          name: body.name,
          reference_ids: [...member.references]
            .sort((a, b) => a.position - b.position)
            .filter((reference) => selected.has(reference.id))
            .map((reference) => reference.id),
        });
        member.looks.push(look);
        member.looks.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
        return jsonRoute(look, 201)(route);
      }
      const lookMatch = suffix?.match(/^looks\/([^/]+)$/u);
      if (lookMatch) {
        const lookId = lookMatch[1];
        const lookIndex = member.looks.findIndex((item) => item.id === lookId);
        const look = member.looks[lookIndex];
        if (!look)
          return jsonRoute(
            { error: 'cast_look_not_found', message: 'Missing', status_code: 404 },
            404,
          )(route);
        if (request.method() === 'PATCH') {
          const body = request.postDataJSON() as { name?: string; reference_ids?: string[] };
          if (body.name !== undefined) look.name = body.name;
          if (body.reference_ids !== undefined) {
            const selected = new Set(body.reference_ids);
            look.reference_ids = [...member.references]
              .sort((a, b) => a.position - b.position)
              .filter((reference) => selected.has(reference.id))
              .map((reference) => reference.id);
          }
          member.looks.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
          return jsonRoute(look)(route);
        }
        if (request.method() === 'DELETE') {
          member.looks.splice(lookIndex, 1);
          return route.fulfill({ status: 204 });
        }
      }
      const referenceMatch = suffix?.match(/^references\/([^/]+)$/u);
      if (referenceMatch) {
        const referenceId = referenceMatch[1];
        const referenceIndex = member.references.findIndex((item) => item.id === referenceId);
        const reference = member.references[referenceIndex];
        if (!reference)
          return jsonRoute(
            { error: 'cast_reference_not_found', message: 'Missing', status_code: 404 },
            404,
          )(route);
        if (request.method() === 'PATCH') {
          const body = request.postDataJSON() as { label?: string; asset?: string };
          if (body.label !== undefined) reference.label = body.label;
          if (body.asset !== undefined) {
            reference.asset = body.asset;
            reference.media = mediaFor(body.asset);
          }
          return jsonRoute(reference)(route);
        }
        if (request.method() === 'DELETE') {
          member.references.splice(referenceIndex, 1);
          member.references.forEach((item, position) => (item.position = position));
          member.looks.forEach((look) => {
            look.reference_ids = look.reference_ids.filter((id) => id !== referenceId);
          });
          return route.fulfill({ status: 204 });
        }
      }
    }

    const holding = url.searchParams.get('holding');
    const summaries = members
      .filter(
        (member) => !holding || member.references.some((reference) => reference.asset === holding),
      )
      .map((member) => ({
        id: member.id,
        name: member.name,
        appearance: member.appearance,
        reference_count: member.references.length,
        look_count: member.looks.length,
        cover: member.references[0]?.media ?? null,
        created_at: member.created_at,
        updated_at: member.updated_at,
      }));
    return jsonRoute({ items: summaries, limit: 30, has_more: false, next_cursor: null })(route);
  });
  return {
    get uploads() {
      return uploads;
    },
    members,
    artists,
  };
}

test('cast member lifecycle: create, add and manage references, then delete @cross-browser', async ({
  authenticatedPage: page,
}) => {
  const api = await installCastApi(page);

  await page.goto('/app/cast');
  await expect(page.getByRole('heading', { name: 'Cast', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Artists and cast' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole('link', { name: 'Create your first cast member' }).click();
  await page.getByLabel('Name').fill('Iris Vale');
  await page.getByLabel('Appearance').fill('silver bob, green eyes');
  await page.getByRole('button', { name: 'New cast member' }).click();
  await expect(page).toHaveURL(/\/app\/cast\/00000000-0000-4000-8000-000000000091$/u);
  await expect(page.getByRole('heading', { name: 'Iris Vale', level: 1 })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.goto('/app/cast');
  await expect(page.getByRole('link', { name: 'Iris Vale' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.goto('/app/cast/00000000-0000-4000-8000-000000000091');
  await expect(page.getByRole('heading', { name: 'Iris Vale', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Add reference' }).click();
  let sheet = page.getByRole('dialog', { name: 'Add reference' });
  await expectNoSeriousAxeViolations(page);
  await expect(sheet.getByRole('button', { name: 'Choose library-reference.png' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Choose library-reference.png' }).click();
  await expect(sheet.getByLabel('Reference label')).toHaveValue('Face');
  await expectNoSeriousAxeViolations(page);
  await sheet.getByRole('button', { name: 'Add reference' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('Face', { exact: true })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await page.getByRole('button', { name: 'Add reference' }).click();
  sheet = page.getByRole('dialog', { name: 'Add reference' });
  await sheet.getByRole('button', { name: 'Device' }).click();
  await sheet.getByLabel('Choose an image from your device').setInputFiles({
    name: 'device-reference.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await expect(sheet.getByLabel('Reference label')).toHaveValue('Full body');
  await sheet.getByRole('button', { name: 'Add reference' }).click();
  await expect(sheet).toHaveCount(0);
  expect(api.uploads).toBe(1);
  await expect(page.getByText('Full body', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Actions for Full body' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const renameDialog = page.getByRole('dialog', { name: 'Rename' });
  await renameDialog.getByLabel('Reference label').fill('Profile');
  await renameDialog.getByRole('button', { name: 'Save' }).click();
  await expect(renameDialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Actions for Profile' }).click();
  await page.getByRole('menuitem', { name: 'Set as cover' }).click();
  const profileCard = page.locator('article').filter({ hasText: 'Profile' });
  await expect(profileCard.getByText('Cover')).toBeVisible();
  await profileCard.getByRole('button', { name: 'Actions for Profile' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  const removeDialog = page.getByRole('dialog', { name: 'Remove' });
  await expect(removeDialog).toContainText('The image stays in your library.');
  await removeDialog.getByRole('button', { name: 'Remove' }).click();
  await expect(removeDialog).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'References' }).getByText('Profile', { exact: true }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete cast member' }).click();
  const deleteDialog = page.getByRole('dialog', { name: 'Delete cast member?' });
  await deleteDialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(/\/app\/cast$/u);
  await expect(page.getByRole('heading', { name: 'Cast', level: 1 })).toBeVisible();
  expect(api.members).toHaveLength(0);
});

test('device label retry reuses the single upload @cross-browser', async ({
  authenticatedPage: page,
}) => {
  const api = await installCastApi(page, { duplicateLabelOnce: 'Face' });

  await page.goto('/app/cast/new');
  await page.getByLabel('Name').fill('Iris Vale');
  await page.getByRole('button', { name: 'New cast member' }).click();
  await expect(page).toHaveURL(/\/app\/cast\/00000000-0000-4000-8000-000000000091$/u);
  await page.getByRole('button', { name: 'Add reference' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add reference' });
  await sheet.getByRole('button', { name: 'Device' }).click();
  await sheet.getByLabel('Choose an image from your device').setInputFiles({
    name: 'device-reference.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await expect(sheet.getByLabel('Reference label')).toHaveValue('Face');
  await sheet.getByRole('button', { name: 'Add reference' }).click();
  await expect(
    sheet.getByText('This member already has a reference with this label.'),
  ).toBeVisible();
  await sheet.getByLabel('Reference label').fill('Hair');
  await sheet.getByRole('button', { name: 'Add reference' }).click();
  await expect(sheet).toHaveCount(0);

  expect(api.uploads).toBe(1);
  expect(api.members[0]?.references.map((reference) => reference.label)).toEqual(['Hair']);
});

test('cast looks keep reference sets and expose empty looks @cross-browser', async ({
  authenticatedPage: page,
}) => {
  const api = await installCastApi(page);
  const member = makeCastMember({
    id: '00000000-0000-4000-8000-000000000092',
    name: 'Iris Vale',
    references: ['Face', 'Profile', 'Full body'].map((label, position) => {
      const referenceId = `00000000-0000-4000-8001-${String(position + 201).padStart(12, '0')}`;
      return makeCastReference({
        id: referenceId,
        label,
        position,
        asset: libraryAssetRef,
        media: mediaFor(libraryAssetRef),
      });
    }),
  });
  api.members.push(member);

  await page.goto(`/app/cast/${member.id}`);
  await expect(page.getByRole('heading', { name: 'Iris Vale', level: 1 })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole('button', { name: 'New look' }).click();
  let sheet = page.getByRole('dialog', { name: 'New look' });
  await sheet.getByLabel('Name').fill('Stage');
  await sheet.getByRole('checkbox', { name: 'Face' }).check();
  await sheet.getByRole('checkbox', { name: 'Profile' }).check();
  await expectNoSeriousAxeViolations(page);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  let lookRow = page.locator('article').filter({ hasText: 'Stage' });
  await expect(lookRow).toContainText('References: 2');
  await expect(lookRow.locator('img')).toHaveCount(2);
  await expectNoSeriousAxeViolations(page);

  await lookRow.getByRole('button', { name: 'Actions for Stage' }).click();
  await page.getByRole('menuitem', { name: 'Edit look' }).click();
  sheet = page.getByRole('dialog', { name: 'Edit look' });
  await sheet.getByLabel('Name').fill('Tour');
  await sheet.getByRole('checkbox', { name: 'Profile' }).uncheck();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  lookRow = page.locator('article').filter({ hasText: 'Tour' });
  await expect(lookRow).toContainText('References: 1');

  await page.getByRole('button', { name: 'Actions for Face' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  const removeDialog = page.getByRole('dialog', { name: 'Remove' });
  await removeDialog.getByRole('button', { name: 'Remove' }).click();
  await expect(removeDialog).toHaveCount(0);
  lookRow = page.locator('article').filter({ hasText: 'Tour' });
  await expect(lookRow).toContainText('References: 0');
  await expect(lookRow.getByText('Empty', { exact: true })).toBeVisible();
  await expect(lookRow).toContainText("Storyboards can't use an empty look.");

  await lookRow.getByRole('button', { name: 'Actions for Tour' }).click();
  await page.getByRole('menuitem', { name: 'Delete look' }).click();
  const deleteDialog = page.getByRole('dialog', { name: 'Delete look' });
  await expect(deleteDialog).toContainText('Its references stay.');
  await deleteDialog.getByRole('button', { name: 'Delete look' }).click();
  await expect(deleteDialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Actions for Tour' })).toHaveCount(0);
});

test('creating an artist performer links the member and prevents its deletion @cross-browser', async ({
  authenticatedPage: page,
}) => {
  const artist = makeArtist({
    id: '00000000-0000-4000-8000-000000000071',
    name: 'Lena Park',
  });
  const api = await installCastApi(page, { artists: [artist] });

  await page.goto(`/app/artists/${artist.id}/profile`);
  await expect(page.getByRole('heading', { name: 'Performer' })).toBeVisible();
  await page.getByRole('link', { name: 'Create one for this artist' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cast/new\\?performer_for=${artist.id}$`, 'u'));
  await expect(page.getByRole('heading', { name: 'Performer for Lena Park' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Lena Park');
  await page.getByRole('button', { name: 'New cast member' }).click();

  await expect(page).toHaveURL(/\/app\/cast\/00000000-0000-4000-8000-000000000091$/u);
  await expect(page.getByRole('heading', { name: 'Lena Park', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Lena Park' })).toBeVisible();
  expect(api.artists[0]?.performer_cast_member_id).toBe(api.members[0]?.id);

  await page.getByRole('button', { name: 'Delete cast member' }).click();
  const deleteDialog = page.getByRole('dialog', { name: 'Delete cast member?' });
  await deleteDialog.getByRole('button', { name: 'Delete' }).click();
  await expect(deleteDialog.getByRole('alert')).toContainText('performs these artists');
  await expect(deleteDialog.getByRole('link', { name: 'Lena Park' })).toHaveAttribute(
    'href',
    `/app/artists/${artist.id}/profile`,
  );
});
