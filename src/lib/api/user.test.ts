import { describe, it, expect } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { rateLimitResponse } from '../../mocks/rateLimitResponse';
import {
  fetchCurrentUserProfile,
  fetchUserStats,
  changePassword,
  logoutAllDevices,
  deleteAccount,
  resendVerificationEmail,
  verifyAge,
  type UserProfileResponse,
} from './user';
import { ApiRequestError } from './errors';
import { makeUserProfile } from '../../mocks/factories/user';
import { setAuth } from '$lib/stores/auth';
import { songDraftStore } from '$lib/studio/songDraftStore';
import { newDraft } from '$lib/studio/songDraft';
import { activityStore } from '$lib/activity/activityStore';
import { getRunForms } from '$lib/studio/runForms.svelte';
import { getInterviewComposer } from '$lib/studio/chat/interviewComposer.svelte';
import { getChatStreams } from '$lib/studio/chat/chatStreams.svelte';
import { findFlow, getMemoryDraftFlow } from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
import { STORAGE_KEYS } from '$lib/utils/constants';

const BASE = 'http://localhost:8000';

const profile: UserProfileResponse = {
  ...makeUserProfile(),
  locale: 'en',
  is_active: true,
};

describe('fetchCurrentUserProfile()', () => {
  it('returns the generated profile response on success', async () => {
    server.use(http.get(`${BASE}/v1/users/me`, () => HttpResponse.json(profile)));

    await expect(fetchCurrentUserProfile()).resolves.toEqual(profile);
  });

  it('preserves HTTP status and Retry-After on profile failure', async () => {
    server.use(
      http.get(`${BASE}/v1/users/me`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Profile unavailable', status_code: 400 },
          { status: 500, headers: { 'Retry-After': '17' } },
        ),
      ),
    );

    await expect(fetchCurrentUserProfile()).rejects.toMatchObject({
      status_code: 500,
      retry_after_seconds: 17,
    });
  });
});

describe('resendVerificationEmail()', () => {
  it('returns the sent result', async () => {
    server.use(
      http.post(`${BASE}/v1/auth/resend-verification`, () =>
        HttpResponse.json({ message: 'Verification email sent' }),
      ),
    );

    await expect(resendVerificationEmail()).resolves.toEqual({ kind: 'sent' });
  });

  it('returns the already-verified result', async () => {
    server.use(
      http.post(`${BASE}/v1/auth/resend-verification`, () =>
        HttpResponse.json({ message: 'Email is already verified' }),
      ),
    );

    await expect(resendVerificationEmail()).resolves.toEqual({ kind: 'already_verified' });
  });

  it('exposes a 429 ApiRequestError and sends the request only once', async () => {
    let calls = 0;
    server.use(
      http.post(`${BASE}/v1/auth/resend-verification`, () => {
        calls += 1;
        return rateLimitResponse('17');
      }),
    );

    let caught: unknown;
    try {
      await resendVerificationEmail();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiRequestError);
    expect(caught).toMatchObject({
      status_code: 429,
      error: 'rate_limit_exceeded',
      retry_after_seconds: 17,
    });
    expect(calls).toBe(1);
  });
});

describe('fetchUserStats()', () => {
  it('returns typed stats on success', async () => {
    server.use(
      http.get(`${BASE}/v1/users/me/stats`, () =>
        HttpResponse.json({
          total_jobs: 10,
          completed_jobs: 8,
          failed_jobs: 2,
          total_outputs: 20,
          total_uploads: 5,
          storage_used_bytes: 1024,
        }),
      ),
    );
    const stats = await fetchUserStats();
    expect(stats.total_jobs).toBe(10);
    expect(stats.completed_jobs).toBe(8);
    expect(stats.failed_jobs).toBe(2);
    expect(stats.total_outputs).toBe(20);
    expect(stats.total_uploads).toBe(5);
    expect(stats.storage_used_bytes).toBe(1024);
  });

  it('throws ApiRequestError on server error', async () => {
    server.use(
      http.get(`${BASE}/v1/users/me/stats`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Internal server error', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    await expect(fetchUserStats()).rejects.toThrow(ApiRequestError);
  });
});

describe('changePassword()', () => {
  it('returns message on success', async () => {
    server.use(
      http.post(
        `${BASE}/v1/users/me/password`,
        () =>
          new HttpResponse(JSON.stringify({ message: 'Password changed successfully' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    const result = await changePassword({
      current_password: 'old-pass',
      new_password: 'new-pass-123',
    });
    expect(result.message).toBe('Password changed successfully');
  });

  it('throws ApiRequestError when current password is wrong', async () => {
    server.use(
      http.post(`${BASE}/v1/users/me/password`, () =>
        HttpResponse.json(
          { error: 'invalid_password', message: 'Current password is incorrect', status_code: 400 },
          { status: 400 },
        ),
      ),
    );
    await expect(
      changePassword({ current_password: 'wrong-password', new_password: 'new-pass-123' }),
    ).rejects.toThrow(ApiRequestError);
  });

  it('throws ApiRequestError with correct message on failure', async () => {
    server.use(
      http.post(`${BASE}/v1/users/me/password`, () =>
        HttpResponse.json(
          { error: 'invalid_password', message: 'Current password is incorrect', status_code: 400 },
          { status: 400 },
        ),
      ),
    );
    let caught: unknown;
    try {
      await changePassword({ current_password: 'wrong', new_password: 'new-pass-123' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ApiRequestError);
    expect((caught as ApiRequestError).message).toBe('Current password is incorrect');
  });
});

describe('logoutAllDevices()', () => {
  it('returns message on success', async () => {
    server.use(
      http.post(
        `${BASE}/v1/users/me/logout-all`,
        () =>
          new HttpResponse(JSON.stringify({ message: 'All sessions revoked' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    const result = await logoutAllDevices();
    expect(result.message).toBe('All sessions revoked');
  });

  it('throws ApiRequestError on server error', async () => {
    server.use(
      http.post(`${BASE}/v1/users/me/logout-all`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Internal server error', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    await expect(logoutAllDevices()).rejects.toThrow(ApiRequestError);
  });
});

describe('verifyAge()', () => {
  it('sends date_of_birth and returns updated profile with age_verified: true', async () => {
    server.use(
      http.patch(`${BASE}/v1/users/me`, () =>
        HttpResponse.json({
          id: 'usr_001',
          email: 'test@example.com',
          display_name: 'Test',
          role: 'user',
          subscription_tier: 'free',
          email_verified: true,
          created_at: '2025-01-01T00:00:00Z',
          updated_at: '2026-06-19T00:00:00Z',
          age_verified: true,
          age_verified_at: '2026-06-19T00:00:00Z',
          date_of_birth: '2000-01-01',
        }),
      ),
    );
    const profile = await verifyAge('2000-01-01');
    expect(profile.age_verified).toBe(true);
    expect(profile.date_of_birth).toBe('2000-01-01');
  });

  it('throws ApiRequestError on 400 (underage or write-once)', async () => {
    server.use(
      http.patch(`${BASE}/v1/users/me`, () =>
        HttpResponse.json(
          { error: 'validation_error', message: 'You must be 18 or older.', status_code: 400 },
          { status: 400 },
        ),
      ),
    );
    await expect(verifyAge('2020-01-01')).rejects.toThrow(ApiRequestError);
  });

  it('surfaces the server error message on ApiRequestError', async () => {
    server.use(
      http.patch(`${BASE}/v1/users/me`, () =>
        HttpResponse.json(
          {
            error: 'validation_error',
            message: 'Date of birth has already been set.',
            status_code: 400,
          },
          { status: 400 },
        ),
      ),
    );
    let caught: unknown;
    try {
      await verifyAge('2000-01-01');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ApiRequestError);
    expect((caught as ApiRequestError).message).toBe('Date of birth has already been set.');
  });
});

describe('deleteAccount()', () => {
  it('returns DeleteAccountResponse with deactivated_at', async () => {
    const deactivatedAt = '2026-03-30T12:00:00Z';
    const user = makeUserProfile({ id: 'deleted-draft-user' });
    setAuth(
      {
        accessToken: 'user-access',
        refreshToken: 'user-refresh',
        expiresAt: 'later',
        contentCookieExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      user,
    );
    songDraftStore.save(user.id, 'track-1', {
      savedAt: new Date().toISOString(),
      base: { plan: null, lyrics: null },
      draft: newDraft('blank', 'Untitled', '', () => 'section-1'),
    });
    server.use(
      http.delete(`${BASE}/v1/users/me`, () =>
        HttpResponse.json({
          message: 'Account deactivated',
          deactivated_at: deactivatedAt,
        }),
      ),
    );
    const result = await deleteAccount();
    expect(result.message).toBe('Account deactivated');
    expect(result.deactivated_at).toBe(deactivatedAt);
    expect(localStorage.getItem(`${STORAGE_KEYS.STUDIO_SONG_DRAFT}:${user.id}:track-1`)).toBeNull();
  });

  it('throws ApiRequestError on server error', async () => {
    server.use(
      http.delete(`${BASE}/v1/users/me`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Internal server error', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    await expect(deleteAccount()).rejects.toThrow(ApiRequestError);
  });

  it('account deletion clears activity', async () => {
    const user = makeUserProfile({ id: 'deleted-activity-user' });
    setAuth(
      {
        accessToken: 'user-access',
        refreshToken: 'user-refresh',
        expiresAt: 'later',
        contentCookieExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      user,
    );
    activityStore.add(user.id, {
      id: 'studio_run:run-1',
      kind: 'studio_run',
      at: new Date().toISOString(),
      read: false,
      runId: 'run-1',
      runKind: 'plan',
      status: 'succeeded',
      trackId: 'track-1',
      projectId: 'project-1',
      trackTitle: 'Song',
    });
    const forms = getRunForms(user.id, 'track-1');
    forms.plan.brief = 'A private brief';
    const composer = getInterviewComposer(user.id, 'chat-1');
    composer.setText('A private interview draft');
    getMemoryDraftFlow(user.id, {
      messageId: 'delete-message',
      chatId: 'chat-1',
      artistId: 'artist-1',
    });
    const streams = getChatStreams(user.id);
    streams.delta({ chat_id: 'chat-1', message_id: 'reply-1', seq: 1, text: 'partial' });
    server.use(
      http.delete(`${BASE}/v1/users/me`, () =>
        HttpResponse.json({
          message: 'Account deactivated',
          deactivated_at: '2026-03-30T12:00:00Z',
        }),
      ),
    );

    await deleteAccount();

    expect(activityStore.list(user.id)).toEqual([]);
    expect(getRunForms(user.id, 'track-1')).not.toBe(forms);
    expect(getInterviewComposer(user.id, 'chat-1')).not.toBe(composer);
    expect(getInterviewComposer(user.id, 'chat-1').text).toBe('');
    expect(getChatStreams(user.id)).not.toBe(streams);
    expect(getChatStreams(user.id).view('reply-1').text).toBe('');
    expect(findFlow(user.id, 'delete-message')).toBeUndefined();
  });

  it('a failed account deletion keeps them', async () => {
    const user = makeUserProfile({ id: 'kept-draft-user' });
    setAuth(
      {
        accessToken: 'user-access',
        refreshToken: 'user-refresh',
        expiresAt: 'later',
        contentCookieExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      user,
    );
    songDraftStore.save(user.id, 'track-1', {
      savedAt: new Date().toISOString(),
      base: { plan: null, lyrics: null },
      draft: newDraft('blank', 'Untitled', '', () => 'section-1'),
    });
    server.use(
      http.delete(`${BASE}/v1/users/me`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Internal server error', status_code: 500 },
          { status: 500 },
        ),
      ),
    );

    await expect(deleteAccount()).rejects.toThrow(ApiRequestError);

    expect(songDraftStore.list(user.id)).toHaveLength(1);
  });
});
