import AxeBuilder from '@axe-core/playwright';
import { Buffer } from 'node:buffer';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';

function makeMedia(
  url: string,
  mediaType: 'image' | 'video' = 'image',
  variants: Array<{ label: string; width: number; height: number; url: string }> = [],
) {
  return {
    media_type: mediaType,
    original: {
      url,
      width: mediaType === 'video' ? null : 1024,
      height: mediaType === 'video' ? null : 1024,
      content_type: mediaType === 'video' ? 'video/mp4' : 'image/jpeg',
      size_bytes: mediaType === 'video' ? 5000000 : 102400,
    },
    variants,
  };
}

test.describe('Library cast holders', () => {
  test('held image details name cast members and link to their pages', async ({
    authenticatedPage: page,
  }) => {
    const assetRef = 'upload:cast-holder-e2e';
    const media = { ...makeMedia('/v1/content/uploads/cast-holder-e2e'), asset_ref: assetRef };
    const heldItem = {
      ...itemUpload,
      asset_ref: assetRef,
      media,
      held: true,
      available_actions: ['download', 'favorite'],
    };
    const detail = {
      ...heldItem,
      display_title: 'Cast reference image',
      prompt: null,
      negative_prompt: null,
      provider: null,
      aspect_ratio: null,
      token_cost: null,
      completed_at: null,
      lineage: null,
      descendants: { job_count: 0, frame_count: 0 },
    };
    const member = {
      id: '00000000-0000-4000-8000-000000000812',
      name: 'Mira Vale',
      appearance: null,
      reference_count: 1,
      look_count: 0,
      cover: null,
      created_at: '2025-01-01T00:00:00Z',
      updated_at: '2025-01-01T00:00:00Z',
    };

    await page.route('**/v1/providers', jsonRoute({ providers: [], user_context: null }));
    await page.route(
      '**/v1/studio/artists**',
      jsonRoute({ items: [], limit: 50, has_more: false }),
    );
    await page.route('**/v1/studio/cast**', (route) => {
      const url = new URL(route.request().url());
      return jsonRoute({
        items: url.searchParams.get('holding') === assetRef ? [member] : [],
        limit: 50,
        has_more: false,
        next_cursor: null,
      })(route);
    });
    await page.route(
      (url) => url.pathname === '/v1/library',
      jsonRoute({
        items: [heldItem],
        limit: 20,
        has_more: false,
        next_cursor: null,
      }),
    );
    await page.route('**/v1/library/assets/**', jsonRoute(detail));

    // Enter Studio once so its capability probe resolves; the Library must not call the
    // holding endpoint while that capability is still unknown.
    await page.goto('/app/cast');
    await expect(page.getByRole('heading', { name: 'Cast', level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Library' }).click();
    await expect(page.getByText(/1\s*loaded/i)).toBeVisible({ timeout: 5000 });
    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    const details = page.getByRole('dialog', { name: 'Asset details' });
    await expect(details.getByTestId('library-held-badge')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Used by cast' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mira Vale' })).toHaveAttribute(
      'href',
      '/app/cast/00000000-0000-4000-8000-000000000812',
    );
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  });
});

// Single-output t2i image asset — opens AssetDetailsSheet on click.
const itemImageSingle = {
  asset_ref: 'output:a0000000-0000-4000-8000-000000000001',
  source: 'output',
  media: makeMedia('/v1/content/outputs/a0000000-0000-4000-8000-000000000001'),
  created_at: '2025-01-01T00:00:00Z',
  expires_at: '2025-07-01T00:00:00Z',
  display_title: null,
  original_filename: null,
  is_favorite: false,
  duration_ms: null,
  job_id: 'job_001',
  output_count: 1,
  model: 'grok-imagine-image',
  generation_type: 't2i',
  available_actions: ['remix', 'download', 'favorite', 'rename', 'delete'],
  tags: [],
};

// Multi-output i2i job — opens the unified rich viewer on click.
const itemImageGroup = {
  asset_ref: 'output:a0000000-0000-4000-8000-00000000002a',
  source: 'output',
  media: makeMedia('/v1/content/outputs/a0000000-0000-4000-8000-00000000002a'),
  created_at: '2025-01-02T00:00:00Z',
  expires_at: '2025-07-02T00:00:00Z',
  display_title: null,
  original_filename: null,
  is_favorite: false,
  duration_ms: null,
  job_id: 'job_002',
  output_count: 2,
  model: 'grok-imagine-image',
  generation_type: 'i2i',
  available_actions: ['remix', 'download', 'favorite', 'delete'],
  tags: [],
};

// Single-output t2v video asset.
const itemVideoSingle = {
  asset_ref: 'output:a0000000-0000-4000-8000-000000000003',
  source: 'output',
  media: makeMedia('/v1/content/outputs/a0000000-0000-4000-8000-000000000003', 'video'),
  created_at: '2025-01-03T00:00:00Z',
  expires_at: '2025-07-03T00:00:00Z',
  display_title: null,
  original_filename: null,
  is_favorite: false,
  duration_ms: 4000,
  job_id: 'job_003',
  output_count: 1,
  model: 'grok-imagine-video',
  generation_type: 't2v',
  available_actions: ['reproduce', 'download', 'favorite', 'delete'],
  tags: [],
};

// Uploaded asset — provenance badge should read "Uploaded".
const itemUpload = {
  asset_ref: 'upload:b0000000-0000-4000-8000-000000000001',
  source: 'upload',
  media: makeMedia('/v1/content/uploads/b0000000-0000-4000-8000-000000000001'),
  created_at: '2025-01-04T00:00:00Z',
  expires_at: '2025-07-04T00:00:00Z',
  display_title: null,
  original_filename: 'photo.jpg',
  display_filename: null,
  is_favorite: false,
  duration_ms: null,
  job_id: null,
  output_count: null,
  model: null,
  generation_type: null,
  available_actions: ['download', 'favorite', 'delete'],
  tags: [],
};

const mockLibraryItems = [itemImageSingle, itemImageGroup, itemVideoSingle, itemUpload];

const mockLibraryPage = {
  items: mockLibraryItems,
  limit: 20,
  has_more: false,
  next_cursor: null,
};

const mockAssetDetailImage = {
  ...itemImageSingle,
  prompt: 'A beautiful sunset over mountains with golden light streaming through clouds',
  negative_prompt: null,
  provider: 'grok',
  aspect_ratio: '1:1',
  token_cost: 10,
  completed_at: '2025-01-01T00:01:00Z',
  lineage: null,
  descendants: { job_count: 0, frame_count: 0 },
};

const mockAssetDetailVideo = {
  ...itemVideoSingle,
  prompt: 'City lights at night timelapse',
  negative_prompt: null,
  provider: 'grok',
  aspect_ratio: '16:9',
  token_cost: 20,
  completed_at: '2025-01-03T00:01:00Z',
  lineage: null,
  descendants: { job_count: 0, frame_count: 0 },
};

const mockAssetDetailGroup = {
  ...itemImageGroup,
  prompt: 'Ocean waves crashing on shore under a stylised sky',
  negative_prompt: null,
  provider: 'grok',
  aspect_ratio: '16:9',
  token_cost: 15,
  completed_at: '2025-01-02T00:01:00Z',
  lineage: null,
  descendants: { job_count: 0, frame_count: 0 },
};

const mockAssetDetailGroupVariationB = {
  ...mockAssetDetailGroup,
  asset_ref: 'output:a0000000-0000-4000-8000-00000000002b',
  media: makeMedia('/v1/content/outputs/a0000000-0000-4000-8000-00000000002b'),
  display_title: 'Ocean variation two',
};

const mockGroupDetail = {
  job_id: 'job_002',
  badge: 'image',
  prompt: 'Ocean waves crashing on shore under a stylised sky',
  negative_prompt: null,
  outputs: [
    {
      id: 'a0000000-0000-4000-8000-00000000002a',
      asset_ref: 'output:a0000000-0000-4000-8000-00000000002a',
      output_index: 0,
      created_at: '2025-01-02T00:01:00Z',
      expires_at: '2025-07-02T00:00:00Z',
      media: makeMedia('/v1/content/outputs/a0000000-0000-4000-8000-00000000002a'),
    },
    {
      id: 'a0000000-0000-4000-8000-00000000002b',
      asset_ref: 'output:a0000000-0000-4000-8000-00000000002b',
      output_index: 1,
      created_at: '2025-01-02T00:01:00Z',
      expires_at: '2025-07-02T00:00:00Z',
      media: makeMedia('/v1/content/outputs/a0000000-0000-4000-8000-00000000002b'),
    },
  ],
  media_type: 'image',
  model: 'grok-imagine-image',
  provider: 'grok',
  generation_type: 'i2i',
  aspect_ratio: '16:9',
  token_cost: 15,
  created_at: '2025-01-02T00:00:00Z',
  completed_at: '2025-01-02T00:01:00Z',
  lineage: null,
};

const mockProvidersResponse = {
  providers: [
    {
      provider: 'grok',
      name: 'Grok',
      available: true,
      provisioning_mode: 'always_on',
      models: [
        {
          model_key: 'grok-imagine-image',
          name: 'Grok Image',
          description: 'Image generation model',
          generation_modes: {
            t2i: { source_media: null },
            i2i: {
              source_media: { min: 1, max: 1, media_types: ['image'], roles: null },
            },
          },
          is_enabled: true,
          max_images: 4,
          max_prompt_length: 4096,
          supports_negative_prompt: true,
          aspect_ratios: ['1:1', '16:9', '3:4'],
          image: null,
          video: null,
        },
        {
          model_key: 'grok-imagine-video',
          name: 'Grok Video',
          description: 'Video generation model',
          // Matches current backend master: t2v, i2v (1 owned image), v2v (1 owned
          // video) — no flf2v (Grok video does not advertise it).
          generation_modes: {
            t2v: { source_media: null },
            i2v: {
              source_media: { min: 1, max: 1, media_types: ['image'], roles: null },
            },
            v2v: {
              source_media: { min: 1, max: 1, media_types: ['video'], roles: null },
            },
          },
          is_enabled: true,
          max_images: 1,
          max_prompt_length: 4096,
          supports_negative_prompt: true,
          aspect_ratios: ['1:1', '16:9', '3:4'],
          image: null,
          video: {
            bills_input_video_seconds: false,
            min_duration: 1,
            max_duration: 15,
            resolutions: ['480p', '720p'],
            supported_parameters: [],
          },
        },
      ],
    },
  ],
  user_context: null,
};

async function swipeLeft(swipeContent: Locator, distance: number) {
  await swipeContent.evaluate((element, swipeDistance) => {
    const startX = 200;
    const startY = 100;

    function dispatchTouch(type: string, clientX?: number) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', {
        value: clientX === undefined ? [] : [{ clientX, clientY: startY }],
      });
      element.dispatchEvent(event);
    }

    dispatchTouch('touchstart', startX);
    dispatchTouch('touchmove', startX - swipeDistance);
    dispatchTouch('touchend');
  }, distance);
}

async function revealDeleteAction(page: Page) {
  const swipeWrapper = page.locator('.swipe-wrapper').first();
  const swipeContent = swipeWrapper.locator('.swipe-content');
  const deleteAction = swipeWrapper.locator('.delete-action');

  await swipeLeft(swipeContent, 80);
  await expect(swipeContent).toHaveAttribute('style', /translateX\(-80px\)/);
  await expect
    .poll(async () => {
      const [contentBox, actionBox] = await Promise.all([
        swipeContent.boundingBox(),
        deleteAction.boundingBox(),
      ]);
      if (!contentBox || !actionBox) return Number.POSITIVE_INFINITY;
      return Math.round(contentBox.x + contentBox.width - actionBox.x);
    })
    .toBe(0);

  return { swipeWrapper, swipeContent };
}

test.describe('Library deletion', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.route('**/v1/content/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('fake') }),
    );
    // The details and context-menu action rows intentionally wait for provider capabilities
    // before rendering. These deletion flows do not otherwise exercise providers, but must
    // still settle that shared query rather than depend on a local API server.
    await page.route('**/v1/providers', jsonRoute({ providers: [], user_context: null }));
  });

  test(
    'Mobile revealed swipe delete action opens the confirmation dialog',
    { tag: '@mobile' },
    async ({ authenticatedPage: page }) => {
      await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

      await page.goto('/app/library');
      await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

      const { swipeWrapper } = await revealDeleteAction(page);
      const deleteAction = swipeWrapper.locator('.delete-action');
      const box = await deleteAction.boundingBox();
      if (!box) throw new Error('Expected delete action to have a bounding box');

      const actionPoint = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const hitTarget = await page.evaluate(({ x, y }) => {
        const element = document.elementFromPoint(x, y);
        return element?.closest('.delete-action')?.className ?? element?.className ?? null;
      }, actionPoint);
      expect(hitTarget).toContain('delete-action');
      await page.mouse.click(actionPoint.x, actionPoint.y);

      await expect(page.getByText(/permanently deleted/i)).toHaveCount(1);
    },
  );

  test(
    'Mobile open card tap closes the swipe without opening or deleting the card',
    { tag: '@mobile' },
    async ({ authenticatedPage: page }) => {
      await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

      await page.goto('/app/library');
      await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

      const { swipeWrapper, swipeContent } = await revealDeleteAction(page);
      const closeOverlay = swipeWrapper.locator('.swipe-close-overlay');
      const box = await closeOverlay.boundingBox();
      if (!box) throw new Error('Expected close overlay to have a bounding box');

      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

      await expect(closeOverlay).toHaveCount(0);
      await expect(swipeContent).toHaveAttribute('style', /translateX\(0px\)/);
      await expect(page.getByRole('dialog', { name: /asset details/i })).toHaveCount(0);
      await expect(page.getByText(/permanently deleted/i)).toHaveCount(0);
    },
  );

  test(
    'Mobile overswipe still opens the deletion confirmation dialog',
    { tag: '@mobile' },
    async ({ authenticatedPage: page }) => {
      await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

      await page.goto('/app/library');
      await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

      const swipeContent = page.locator('.swipe-wrapper').first().locator('.swipe-content');
      await swipeLeft(swipeContent, 130);

      await expect(page.getByText(/permanently deleted/i)).toHaveCount(1);
    },
  );

  test('Delete button in Asset Details shows confirm dialog', async ({
    authenticatedPage: page,
  }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/assets/**', (route) => {
      if (route.request().method() === 'GET') return jsonRoute(mockAssetDetailImage)(route);
      return route.continue();
    });

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    // Open the single-output asset details sheet
    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(
      page.getByText('A beautiful sunset over mountains with golden light').first(),
    ).toBeVisible({
      timeout: 3000,
    });

    // Click delete button (trash icon)
    await page.getByRole('button', { name: /delete/i }).click();

    // Confirm dialog should appear
    await expect(page.getByText(/permanently deleted/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /cancel/i })).toBeVisible();
  });

  test('Confirm delete calls API and closes the sheet for a single-output asset', async ({
    authenticatedPage: page,
  }) => {
    let deleteRequested = false;
    let deletedPath = '';
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/assets/**', (route) => {
      if (route.request().method() === 'DELETE') {
        deleteRequested = true;
        deletedPath = new URL(route.request().url()).pathname;
        return route.fulfill({ status: 204 });
      }
      return jsonRoute(mockAssetDetailImage)(route);
    });

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(
      page.getByText('A beautiful sunset over mountains with golden light').first(),
    ).toBeVisible({
      timeout: 3000,
    });

    await page.getByRole('button', { name: /delete/i }).click();

    const deleteResponse = page.waitForResponse(
      (res) => res.request().method() === 'DELETE' && res.url().includes('/v1/library/assets/'),
    );
    await page
      .getByRole('button', { name: /delete/i })
      .last()
      .click(); // confirm button in modal
    await deleteResponse;

    expect(deleteRequested).toBe(true);
    expect(deletedPath).toContain('/v1/library/assets/');
    await expect(page.getByRole('dialog', { name: /asset details/i })).toHaveCount(0);
  });

  test('Cancel delete closes dialog without API call', async ({ authenticatedPage: page }) => {
    let deleteRequested = false;
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/assets/**', (route) => {
      if (route.request().method() === 'DELETE') {
        deleteRequested = true;
        return route.fulfill({ status: 204 });
      }
      return jsonRoute(mockAssetDetailImage)(route);
    });

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(
      page.getByText('A beautiful sunset over mountains with golden light').first(),
    ).toBeVisible({
      timeout: 3000,
    });

    await page.getByRole('button', { name: /delete/i }).click();
    await page.getByRole('button', { name: /cancel/i }).click();

    await expect(page.getByText(/permanently deleted/i)).not.toBeVisible();
    expect(deleteRequested).toBe(false);
  });

  test('Right-click context menu shows Delete option on desktop', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    const firstCard = page.locator('[class*="grid"] button.absolute.inset-0.z-0').first();
    await firstCard.click({ button: 'right' });

    await expect(page.getByText(/delete/i).last()).toBeVisible({ timeout: 2000 });
  });
});

test.describe('Library actions — Remix / Reproduce', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.route('**/v1/content/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('fake') }),
    );
    await page.route('**/v1/providers', jsonRoute(mockProvidersResponse));
    await page.route(
      '**/v1/billing/balance',
      jsonRoute({ account_id: 'acc_001', account_type: 'personal', balance: 1000 }),
    );
    await page.route('**/v1/billing/pricing', jsonRoute([]));
  });

  test('Remix button in Asset Details navigates to Create page with I2I mode and source image', async ({
    authenticatedPage: page,
  }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/assets/**', jsonRoute(mockAssetDetailImage));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(
      page.getByText('A beautiful sunset over mountains with golden light').first(),
    ).toBeVisible({
      timeout: 3000,
    });

    await page.getByRole('button', { name: 'Remix' }).click();

    await expect(page).toHaveURL(/\/app\/create/, { timeout: 5000 });

    const promptTextarea = page.locator('textarea').first();
    await expect(promptTextarea).toHaveValue(
      /A beautiful sunset over mountains with golden light/i,
      {
        timeout: 3000,
      },
    );

    await expect(page.getByText(/Source Image/i)).toBeVisible();
    await expect(page.getByText('From generated')).toBeVisible();
  });

  test('Reproduce button on a t2v video asset loads its group before navigating without source media', async ({
    authenticatedPage: page,
  }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/assets/**', jsonRoute(mockAssetDetailVideo));
    await page.route(
      '**/v1/library/groups/job_003',
      jsonRoute({
        job_id: 'job_003',
        badge: 'video',
        source_media: [],
        prompt: 'City lights at night timelapse',
        negative_prompt: null,
        outputs: [],
        media_type: 'video',
        model: 'grok-imagine-video',
        provider: 'grok',
        generation_type: 't2v',
        aspect_ratio: '16:9',
        token_cost: 20,
        created_at: '2025-01-03T00:00:00Z',
        completed_at: '2025-01-03T00:01:00Z',
        lineage: null,
      }),
    );

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    // Third card is the single-output video asset
    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').nth(2).click();
    await expect(page.getByText('City lights at night timelapse').first()).toBeVisible({
      timeout: 3000,
    });

    await page.getByRole('button', { name: 'Reproduce' }).click();

    await expect(page).toHaveURL(/\/app\/create/, { timeout: 5000 });
    const promptTextarea = page.locator('textarea').first();
    await expect(promptTextarea).toHaveValue(/City lights at night timelapse/i, { timeout: 3000 });
    await expect(page.getByText('From generated')).not.toBeVisible();
  });

  test('Reproduce button on a v2v video asset restores its original owned video source_media', async ({
    authenticatedPage: page,
  }) => {
    const itemVideoV2V = {
      asset_ref: 'output:a0000000-0000-4000-8000-000000000004',
      source: 'output',
      media: makeMedia('/v1/content/outputs/a0000000-0000-4000-8000-000000000004', 'video'),
      created_at: '2025-01-04T00:00:00Z',
      expires_at: '2025-07-04T00:00:00Z',
      display_title: null,
      original_filename: null,
      is_favorite: false,
      duration_ms: 6000,
      job_id: 'job_004',
      output_count: 1,
      model: 'grok-imagine-video',
      generation_type: 'v2v',
      available_actions: ['reproduce', 'download', 'favorite', 'delete'],
      tags: [],
    };
    const sourceVideoAssetRef = 'upload:c0000000-0000-4000-8000-000000000001';

    await page.route(
      (url) => url.pathname === '/v1/library',
      jsonRoute({ items: [itemVideoV2V], limit: 20, has_more: false, next_cursor: null }),
    );
    await page.route(
      '**/v1/library/assets/**',
      jsonRoute({
        ...itemVideoV2V,
        prompt: 'Timelapse extended from source clip',
        negative_prompt: null,
        provider: 'grok',
        aspect_ratio: '16:9',
        token_cost: 25,
        completed_at: '2025-01-04T00:01:00Z',
        lineage: null,
        descendants: { job_count: 0, frame_count: 0 },
      }),
    );
    await page.route(
      '**/v1/library/groups/job_004',
      jsonRoute({
        job_id: 'job_004',
        badge: 'video',
        source_media: [
          {
            position: 0,
            asset_ref: sourceVideoAssetRef,
            available: true,
            media: makeMedia('/v1/content/uploads/c0000000-0000-4000-8000-000000000001', 'video'),
          },
        ],
        prompt: 'Timelapse extended from source clip',
        negative_prompt: null,
        outputs: [],
        media_type: 'video',
        model: 'grok-imagine-video',
        provider: 'grok',
        generation_type: 'v2v',
        aspect_ratio: '16:9',
        token_cost: 25,
        created_at: '2025-01-04T00:00:00Z',
        completed_at: '2025-01-04T00:01:00Z',
        lineage: null,
      }),
    );

    let capturedBody: Record<string, unknown> | null = null;
    await page.route('**/v1/generate', async (route) => {
      capturedBody = await route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          job_id: 'job_e2e_v2v',
          status: 'pending',
          name: 'E2E v2v generation',
          model: 'grok-imagine-video',
          generation_type: 'v2v',
          created_at: '2025-01-04T00:02:00Z',
        }),
      });
    });
    await page.route(
      '**/v1/jobs/**',
      jsonRoute({
        id: 'job_e2e_v2v',
        status: 'running',
        name: 'E2E v2v generation',
        provider: 'grok',
        model: 'grok-imagine-video',
        generation_type: 'v2v',
        prompt: 'Timelapse extended from source clip',
        created_at: '2025-01-04T00:02:00Z',
        outputs: [],
      }),
    );

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(page.getByText('Timelapse extended from source clip').first()).toBeVisible({
      timeout: 3000,
    });

    await page.getByRole('button', { name: 'Reproduce' }).click();

    await expect(page).toHaveURL(/\/app\/create/, { timeout: 5000 });
    // The original owned video source_media survives the replay, in its original position —
    // the submitted `generation_type` below confirms it resolves to V2V, not a T2I fallback.
    await expect(page.getByText('From uploads')).toBeVisible();

    const generateBtn = page.getByRole('button', { name: /Generate/i }).first();
    await expect(generateBtn).toBeEnabled();
    await generateBtn.click();

    await expect(page.getByRole('button', { name: /Submitting|Generating/i })).toBeVisible();
    expect(capturedBody).not.toBeNull();
    expect(capturedBody!['generation_type']).toBe('v2v');
    expect(capturedBody!['source_media']).toEqual([{ asset_ref: sourceVideoAssetRef }]);
    expect(capturedBody).not.toHaveProperty('input_video_url');
    expect(capturedBody).not.toHaveProperty('input_image_id');
    expect(capturedBody).not.toHaveProperty('source_output_id');
    expect(capturedBody).not.toHaveProperty('source_images');
  });

  test('Remix button in the unified multi-output viewer navigates to Create with I2I mode', async ({
    authenticatedPage: page,
  }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/groups/job_002', jsonRoute(mockGroupDetail));
    await page.route('**/v1/library/assets/**', jsonRoute(mockAssetDetailGroup));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    // Second card is the multi-output i2i job — opens the rich viewer directly.
    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').nth(1).click();
    await expect(page.getByText('Ocean waves crashing on shore under a stylised sky')).toBeVisible({
      timeout: 3000,
    });

    await page.getByRole('button', { name: 'Remix' }).click();

    await expect(page).toHaveURL(/\/app\/create/, { timeout: 5000 });
    await expect(page.getByText(/Source Image/i)).toBeVisible();
    await expect(page.getByText('From generated')).toBeVisible();
  });
});

// Adds a role-capable (Aisha Video-shaped) model on top of the roleless Grok
// fixtures above, so `use_as_first_frame` / `use_as_last_frame` are visible
// and resolvable (Phase 4).
const mockProvidersWithAishaVideo = {
  providers: [
    ...mockProvidersResponse.providers,
    {
      provider: 'aisha',
      name: 'Aisha',
      available: true,
      provisioning_mode: 'always_on',
      models: [
        {
          model_key: 'aisha-video',
          name: 'Aisha Video',
          description: 'Aisha video generation model',
          generation_modes: {
            t2v: { source_media: null },
            i2v: {
              source_media: { min: 1, max: 1, media_types: ['image'], roles: ['first_frame'] },
            },
            flf2v: {
              source_media: {
                min: 2,
                max: 2,
                media_types: ['image'],
                roles: ['first_frame', 'last_frame'],
              },
            },
          },
          is_enabled: true,
          max_images: 1,
          max_prompt_length: 4096,
          supports_negative_prompt: true,
          aspect_ratios: ['1:1', '16:9'],
          requires_age_verification: false,
          image: null,
          video: {
            bills_input_video_seconds: false,
            min_duration: 1,
            supported_parameters: [],
            max_duration: 10,
            resolutions: ['480p', '720p'],
          },
        },
      ],
    },
  ],
  user_context: null,
};

const itemImageForRoleAction = {
  ...itemImageSingle,
  asset_ref: 'output:c0000000-0000-4000-8000-000000000001',
  available_actions: ['use_as_first_frame', 'use_as_last_frame', 'download', 'favorite', 'delete'],
};

// A second, distinct owned upload for the picker fill — reusing the same
// asset the "Use as Last Frame" action already attached would hit the
// duplicate-source guard instead of filling the empty first_frame slot.
const uploadForFirstFrame = {
  asset_ref: 'upload:d0000000-0000-4000-8000-000000000002',
  source: 'upload',
  media: makeMedia('/v1/content/uploads/d0000000-0000-4000-8000-000000000002'),
  created_at: '2025-01-05T00:00:00Z',
  expires_at: '2025-07-05T00:00:00Z',
  display_title: null,
  original_filename: 'lighthouse-start.jpg',
  display_filename: 'lighthouse-start.jpg',
  is_favorite: false,
  duration_ms: null,
  job_id: null,
  output_count: null,
  model: null,
  generation_type: null,
  available_actions: ['download', 'favorite', 'delete'],
};

const mockAssetDetailForRoleAction = {
  ...itemImageForRoleAction,
  prompt: 'A lighthouse at dusk',
  negative_prompt: null,
  provider: 'grok',
  aspect_ratio: '1:1',
  token_cost: 10,
  completed_at: '2025-01-01T00:01:00Z',
  lineage: null,
  descendants: { job_count: 0, frame_count: 0 },
};

test.describe('Library actions — positional role source (Phase 4)', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.route('**/v1/content/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('fake') }),
    );
    await page.route('**/v1/providers', jsonRoute(mockProvidersWithAishaVideo));
    await page.route(
      '**/v1/billing/balance',
      jsonRoute({ account_id: 'acc_001', account_type: 'personal', balance: 1000 }),
    );
    await page.route('**/v1/billing/pricing', jsonRoute([]));
    // The grid lists the single output asset; the picker (always queried with
    // `source`/`media_type` filters) offers a distinct owned upload, so filling
    // the empty first_frame slot never collides with the asset the "Use as
    // Last Frame" action already attached.
    await page.route(
      (url) => url.pathname === '/v1/library',
      (route) => {
        const requestUrl = new URL(route.request().url());
        const isPickerQuery =
          requestUrl.searchParams.has('source') || requestUrl.searchParams.has('media_type');
        const items = isPickerQuery ? [uploadForFirstFrame] : [itemImageForRoleAction];
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items, limit: 20, has_more: false, next_cursor: null }),
        });
      },
    );
    await page.route('**/v1/library/assets/**', jsonRoute(mockAssetDetailForRoleAction));
  });

  test('Use as Last Frame opens Create with Last frame filled, First frame empty, Generate disabled — then fills First frame for an FLF2V request', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(page.getByText('A lighthouse at dusk').first()).toBeVisible({ timeout: 3000 });

    await page.getByRole('button', { name: 'Use as Last Frame' }).click();
    await expect(page).toHaveURL(/\/app\/create/, { timeout: 5000 });

    const lastFrameSlot = page.getByTestId('role-slot-last_frame');
    const firstFrameSlot = page.getByTestId('role-slot-first_frame');
    await expect(lastFrameSlot.getByText('From generated')).toBeVisible();
    await expect(firstFrameSlot.getByRole('button', { name: /Add first frame/i })).toBeVisible();

    const generateBtn = page.getByRole('button', { name: /Generate/i }).first();
    await expect(generateBtn).toBeDisabled();

    // Fill the first frame from a distinct owned upload via the picker.
    await firstFrameSlot.getByRole('button', { name: 'Library' }).click();
    const picker = page.getByRole('dialog', { name: 'Choose from library' });
    await expect(picker.locator('[aria-pressed]').first()).toBeVisible({ timeout: 5000 });
    await picker.locator('[aria-pressed]').first().click();
    await page.getByRole('button', { name: /Use Selected Image/i }).click();
    await expect(firstFrameSlot.getByText('From uploads')).toBeVisible();

    // The role action preserves the (blank) draft prompt rather than copying
    // provenance text — a real submission still needs one.
    await page.locator('textarea').first().fill('A lighthouse test prompt');

    let capturedBody: Record<string, unknown> | null = null;
    await page.route('**/v1/generate', async (route) => {
      capturedBody = await route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          job_id: 'job_e2e_lib_flf2v',
          status: 'pending',
          name: 'E2E library flf2v',
          model: 'aisha-video',
          generation_type: 'flf2v',
          created_at: '2025-01-01T00:02:00Z',
        }),
      });
    });
    await page.route(
      '**/v1/jobs/**',
      jsonRoute({
        id: 'job_e2e_lib_flf2v',
        status: 'running',
        name: 'E2E library flf2v',
        provider: 'aisha',
        model: 'aisha-video',
        generation_type: 'flf2v',
        prompt: 'A lighthouse at dusk',
        created_at: '2025-01-01T00:02:00Z',
        outputs: [],
      }),
    );

    await expect(generateBtn).toBeEnabled();
    await generateBtn.click();
    await expect(page.getByRole('button', { name: /Submitting|Generating/i })).toBeVisible();
    expect(capturedBody).toMatchObject({ generation_type: 'flf2v' });
  });
});

test.describe('Library page', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.route('**/v1/content/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/jpeg',
        body: Buffer.from('fake-image-bytes'),
      }),
    );
  });

  test(
    '1. Library loads and displays items',
    { tag: '@cross-browser' },
    async ({ authenticatedPage: page }) => {
      await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

      await page.goto('/app/library');
      await expect(page.locator('.animate-pulse').first()).not.toBeVisible({ timeout: 5000 });

      await expect(page.getByText(/4.*loaded/i)).toBeVisible();
    },
  );

  test('2. Empty library state shows message', async ({ authenticatedPage: page }) => {
    await page.route(
      (url) => url.pathname === '/v1/library',
      jsonRoute({ items: [], limit: 20, has_more: false, next_cursor: null }),
    );

    await page.goto('/app/library');
    await expect(
      page.getByText('Your library is empty. Create or upload something!'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start creating' })).toBeVisible();
  });

  test('3. Filter buttons switch media_type (server-side)', async ({ authenticatedPage: page }) => {
    await page.route('**/v1/library*', (route) => {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockLibraryPage),
      });
    });

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    const imageRequest = page.waitForRequest(
      (request) =>
        request.url().includes('/v1/library') && request.url().includes('media_type=image'),
    );
    await page.getByRole('button', { name: 'Images' }).click();
    expect((await imageRequest).url()).toContain('media_type=image');
  });

  test('4. Asset Details sheet opens on card click and shows detail', async ({
    authenticatedPage: page,
  }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/assets/**', jsonRoute(mockAssetDetailImage));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();

    await expect(
      page.getByText('A beautiful sunset over mountains with golden light').first(),
    ).toBeVisible({
      timeout: 3000,
    });
    await expect(page.getByText('1:1')).toBeVisible();
  });

  test('5. Multi-output card opens one rich viewer with selectable variations', async ({
    authenticatedPage: page,
  }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/groups/job_002', jsonRoute(mockGroupDetail));
    await page.route('**/v1/library/assets/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          route.request().url().endsWith('00000000002b')
            ? mockAssetDetailGroupVariationB
            : mockAssetDetailGroup,
        ),
      }),
    );

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').nth(1).click();

    await expect(page.getByRole('dialog', { name: 'Asset details' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Variation 1 of 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Wait for the first detail request before switching, so the second assertion verifies
    // the selected variation's fresh detail rather than racing the viewer's initial request.
    await expect(page.getByText('16:9')).toBeVisible();
    await page.getByRole('button', { name: 'Variation 2 of 2' }).click();
    await expect(page.getByRole('button', { name: 'Variation 2 of 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByText('Ocean variation two')).toBeVisible();
    await expect(page.getByText('16:9')).toBeVisible();
  });

  test('6. Escape key closes Asset Details sheet', async ({ authenticatedPage: page }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));
    await page.route('**/v1/library/assets/**', jsonRoute(mockAssetDetailImage));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(
      page.getByText('A beautiful sunset over mountains with golden light').first(),
    ).toBeVisible({
      timeout: 3000,
    });

    await page.keyboard.press('Escape');
    await expect(
      page.getByText('A beautiful sunset over mountains with golden light').first(),
    ).not.toBeVisible();
  });

  test('7. Provenance badges — Uploaded and Generated are visible', async ({
    authenticatedPage: page,
  }) => {
    await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await expect(page.getByText('Generated').first()).toBeVisible();
    await expect(page.getByText('Uploaded').first()).toBeVisible();
    await expect(page.getByTestId('library-media-icon-image')).toHaveCount(3);
    await expect(page.getByTestId('library-media-icon-video')).toHaveCount(1);
  });

  test(
    'Mobile cards support direct multi-selection without opening their details',
    { tag: '@mobile' },
    async ({ authenticatedPage: page }) => {
      await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

      await page.goto('/app/library');
      await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

      const selectionControls = page.getByTestId('library-selection-control');
      await expect(selectionControls).toHaveCount(4);
      await expect(selectionControls.nth(0)).toBeVisible();
      await expect(selectionControls.nth(1)).toBeVisible();
      const firstControlBox = await selectionControls.nth(0).boundingBox();
      expect(firstControlBox?.width).toBeGreaterThanOrEqual(40);
      expect(firstControlBox?.height).toBeGreaterThanOrEqual(40);

      const [selectionIconBox, badgeBox, favoriteIconBox] = await Promise.all([
        page.getByTestId('library-selection-unchecked').first().boundingBox(),
        page.getByTestId('library-provenance-badge').first().boundingBox(),
        page.getByTestId('library-favorite-icon').first().boundingBox(),
      ]);
      const cardBox = await selectionControls.nth(0).locator('xpath=..').boundingBox();
      if (!selectionIconBox || !badgeBox || !favoriteIconBox || !cardBox) {
        throw new Error('Expected the first card top overlays to have bounding boxes');
      }
      const centerY = (box: { y: number; height: number }) => box.y + box.height / 2;
      const centerX = (box: { x: number; width: number }) => box.x + box.width / 2;
      expect(Math.abs(centerY(selectionIconBox) - centerY(badgeBox))).toBeLessThanOrEqual(1);
      expect(Math.abs(centerY(selectionIconBox) - centerY(favoriteIconBox))).toBeLessThanOrEqual(1);
      expect(Math.abs(centerX(badgeBox) - centerX(cardBox))).toBeLessThanOrEqual(1);

      await selectionControls.nth(0).tap();
      await expect(selectionControls.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('toolbar', { name: '1 selected' })).toBeVisible();
      await expect(page.getByRole('dialog', { name: /asset details/i })).toHaveCount(0);

      await selectionControls.nth(1).tap();
      await expect(selectionControls.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('toolbar', { name: '2 selected' })).toBeVisible();

      await selectionControls.nth(0).tap();
      await expect(selectionControls.nth(0)).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByRole('toolbar', { name: '1 selected' })).toBeVisible();
    },
  );

  test(
    'Selection controls are always visible and remain actionable',
    { tag: '@selection' },
    async ({ authenticatedPage: page }) => {
      await page.route((url) => url.pathname === '/v1/library', jsonRoute(mockLibraryPage));

      await page.goto('/app/library');
      await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

      const selectionControl = page.getByTestId('library-selection-control').first();
      const opacity = () =>
        selectionControl.evaluate((element) => getComputedStyle(element).opacity);
      await expect.poll(opacity).toBe('1');

      await selectionControl.click();
      await page.mouse.move(0, 0);
      await expect.poll(opacity).toBe('1');
    },
  );
});

test.describe('Library media rendering', () => {
  // Minimal valid 1×1 GIF — prevents onerror from firing in MediaImage,
  // which would otherwise strip the srcset attribute via the error-fallback path.
  const MINIMAL_GIF = Buffer.from(
    'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    'base64',
  );

  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.route('**/v1/content/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/gif',
        body: MINIMAL_GIF,
      }),
    );
  });

  test('8. Empty-variants: details sheet img uses original src and has no srcset', async ({
    authenticatedPage: page,
  }) => {
    const legacyUrl = '/v1/content/outputs/a0000000-0000-4000-8000-0000000000fe';
    const legacyItem = {
      ...itemImageSingle,
      asset_ref: 'output:a0000000-0000-4000-8000-0000000000fe',
      job_id: 'job_legacy',
      media: makeMedia(legacyUrl, 'image'),
    };
    const legacyDetail = {
      ...mockAssetDetailImage,
      asset_ref: 'output:a0000000-0000-4000-8000-0000000000fe',
      job_id: 'job_legacy',
      media: makeMedia(legacyUrl, 'image'),
      prompt: 'Legacy image',
    };
    const legacyPage = { items: [legacyItem], limit: 20, has_more: false, next_cursor: null };

    await page.route((url) => url.pathname === '/v1/library', jsonRoute(legacyPage));
    await page.route('**/v1/library/assets/**', jsonRoute(legacyDetail));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(page.getByText('Legacy image').first()).toBeVisible({ timeout: 3000 });

    const img = page.locator('img').first();
    await expect(img).toHaveAttribute('src', new RegExp(legacyUrl.replace(/\//g, '\\/')));
    await expect(img).not.toHaveAttribute('srcset');
  });

  test('9. Variants-present: details sheet img srcset contains 150w and 512w', async ({
    authenticatedPage: page,
  }) => {
    const baseUrl = '/v1/content/outputs/a0000000-0000-4000-8000-0000000000fd';
    const variants = [
      { label: 'sm', width: 150, height: 150, url: `${baseUrl}_sm` },
      { label: 'md', width: 512, height: 512, url: `${baseUrl}_md` },
    ];
    const srcsetItem = {
      ...itemImageSingle,
      asset_ref: 'output:a0000000-0000-4000-8000-0000000000fd',
      job_id: 'job_srcset',
      media: makeMedia(baseUrl, 'image', variants),
    };
    const srcsetDetail = {
      ...mockAssetDetailImage,
      asset_ref: 'output:a0000000-0000-4000-8000-0000000000fd',
      job_id: 'job_srcset',
      media: makeMedia(baseUrl, 'image', variants),
      prompt: 'Srcset image',
    };
    const srcsetPage = { items: [srcsetItem], limit: 20, has_more: false, next_cursor: null };

    await page.route((url) => url.pathname === '/v1/library', jsonRoute(srcsetPage));
    await page.route('**/v1/library/assets/**', jsonRoute(srcsetDetail));

    await page.goto('/app/library');
    await expect(page.getByText(/\d+\s*loaded/i)).toBeVisible({ timeout: 5000 });

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(page.getByText('Srcset image').first()).toBeVisible({ timeout: 3000 });

    const img = page.locator('img').first();
    const srcset = await img.getAttribute('srcset');
    expect(srcset).toMatch(/150w/);
    expect(srcset).toMatch(/512w/);
  });
});

test.describe('Library held audio', () => {
  test('Audio filter shows the held pin without expiry and delete reports its holder', async ({
    authenticatedPage: page,
  }) => {
    const assetRef = 'upload:held-audio-e2e';
    const media = {
      media_type: 'audio',
      original: {
        url: '/v1/content/uploads/held-audio-e2e',
        width: null,
        height: null,
        content_type: 'audio/mpeg',
        size_bytes: 2_000_000,
        duration_ms: 92_000,
      },
      variants: [],
      asset_ref: assetRef,
    };
    const heldAudio = {
      asset_ref: assetRef,
      source: 'upload',
      media,
      created_at: '2025-01-04T00:00:00Z',
      expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      display_title: null,
      original_filename: 'held-audio.mp3',
      display_filename: 'held-audio.mp3',
      is_favorite: false,
      duration_ms: 92_000,
      job_id: null,
      output_count: null,
      model: null,
      generation_type: null,
      held: true,
      available_actions: ['download', 'delete'],
      tags: [],
    };
    const assetDetail = {
      ...heldAudio,
      display_title: 'Held audio',
      prompt: null,
      negative_prompt: null,
      provider: null,
      aspect_ratio: null,
      token_cost: null,
      completed_at: null,
      lineage: null,
      descendants: { job_count: 0, frame_count: 0 },
    };

    await page.route('**/v1/providers', jsonRoute({ providers: [], user_context: null }));
    await page.route(
      (url) => url.pathname === '/v1/library',
      (route) => {
        const requestedMedia = new URL(route.request().url()).searchParams.get('media_type');
        return jsonRoute({
          items: requestedMedia === 'audio' ? [heldAudio] : [],
          limit: 20,
          has_more: false,
          next_cursor: null,
        })(route);
      },
    );
    let deleteAttempts = 0;
    await page.route('**/v1/library/assets/**', (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (route.request().method() === 'DELETE') {
        deleteAttempts++;
        return jsonRoute(
          {
            error: 'asset_held',
            message: 'Asset is held by a studio track.',
            status_code: 409,
            detail: {
              holders: [
                {
                  kind: deleteAttempts === 1 ? 'studio.track_audio' : 'studio.track_artwork',
                  count: 1,
                },
              ],
            },
          },
          409,
        )(route);
      }
      if (pathname.endsWith('/peaks')) {
        return jsonRoute({
          version: 1,
          buckets: 1024,
          level: 'overview',
          peaks: Array.from({ length: 2048 }, (_, index) => (index % 2 ? 64 : -64)),
        })(route);
      }
      return jsonRoute(assetDetail)(route);
    });

    await page.goto('/app/library?media=audio');
    await expect(page.getByText(/1\s*loaded/i)).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('library-held-badge')).toBeVisible();
    await expect(page.getByText('Expires soon')).toHaveCount(0);

    await page.locator('[class*="grid"] button.absolute.inset-0.z-0').first().click();
    await expect(page.getByText('No expiry while in use')).toBeVisible();
    await expect(page.getByText('Expires soon')).toHaveCount(0);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations.filter((violation) => violation.id === 'aria-prohibited-attr')).toEqual(
      [],
    );
    await expect(page.locator('[aria-label="Held audio"]')).toHaveAttribute('role', 'group');
    await page.getByRole('button', { name: 'Delete' }).click();
    const confirm = page.getByRole('dialog', { name: /delete/i }).last();
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(
      page.getByText('This asset is in use in Studio (1). Remove it there first.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Delete' }).click();
    const artworkConfirm = page.getByRole('dialog', { name: /delete/i }).last();
    await artworkConfirm.getByRole('button', { name: 'Delete' }).click();
    await expect(
      page.getByText('This image is track or album art in Studio. Change the artwork there first.'),
    ).toBeVisible();
  });
});
