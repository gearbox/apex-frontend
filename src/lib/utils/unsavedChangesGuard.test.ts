import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeforeNavigate } from '@sveltejs/kit';

const navigationMock = vi.hoisted(() => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$app/navigation', () => navigationMock);

import { guardUnsavedChanges, type ResumeNavigation } from './unsavedChangesGuard';

const targetUrl = new URL('https://example.test/next');

function navigation(overrides: Partial<BeforeNavigate> & Pick<BeforeNavigate, 'type'>) {
  const target = {
    url: targetUrl,
    params: null,
    route: { id: null },
    scroll: null,
  };
  return {
    from: target,
    to: target,
    willUnload: false,
    complete: Promise.resolve(),
    cancel: vi.fn(),
    ...overrides,
  } as unknown as BeforeNavigate;
}

function registeredGuard(): (navigation: BeforeNavigate) => void {
  return navigationMock.beforeNavigate.mock.calls.at(-1)?.[0] as (
    navigation: BeforeNavigate,
  ) => void;
}

beforeEach(() => {
  navigationMock.beforeNavigate.mockReset();
  navigationMock.goto.mockReset();
});

describe('guardUnsavedChanges', () => {
  it('guards only user exits while dirty', () => {
    let dirty = false;
    const onBlocked = vi.fn<(resume: ResumeNavigation) => void>();
    guardUnsavedChanges({ isDirty: () => dirty, onBlocked });
    const guard = registeredGuard();

    const clean = navigation({ type: 'link' });
    guard(clean);
    expect(clean.cancel).not.toHaveBeenCalled();
    expect(onBlocked).not.toHaveBeenCalled();

    dirty = true;
    const link = navigation({ type: 'link' });
    guard(link);
    expect(link.cancel).toHaveBeenCalledOnce();
    expect(onBlocked).toHaveBeenCalledOnce();

    const popstate = navigation({ type: 'popstate', delta: -1 });
    guard(popstate);
    expect(popstate.cancel).toHaveBeenCalledOnce();
    expect(onBlocked).toHaveBeenCalledTimes(2);

    const leave = navigation({ type: 'leave', to: null, willUnload: true });
    guard(leave);
    expect(leave.cancel).toHaveBeenCalledOnce();
    expect(onBlocked).toHaveBeenCalledTimes(2);

    const appRedirect = navigation({ type: 'goto' });
    guard(appRedirect);
    expect(appRedirect.cancel).not.toHaveBeenCalled();
    expect(onBlocked).toHaveBeenCalledTimes(2);
  });

  it('resume continues the held navigation once', () => {
    let dirty = true;
    const onBlocked = vi.fn<(resume: ResumeNavigation) => void>();
    const historyGo = vi.spyOn(history, 'go').mockImplementation(() => {});
    guardUnsavedChanges({ isDirty: () => dirty, onBlocked });
    const guard = registeredGuard();

    const back = navigation({ type: 'popstate', delta: -2 });
    guard(back);
    onBlocked.mock.calls[0]?.[0]();
    expect(historyGo).toHaveBeenCalledWith(-2);
    expect(navigationMock.goto).not.toHaveBeenCalled();

    const nextPopstate = navigation({ type: 'popstate', delta: -1 });
    guard(nextPopstate);
    expect(nextPopstate.cancel).not.toHaveBeenCalled();

    navigationMock.beforeNavigate.mockReset();
    const linkBlocked = vi.fn<(resume: ResumeNavigation) => void>();
    guardUnsavedChanges({ isDirty: () => dirty, onBlocked: linkBlocked });
    const linkGuard = registeredGuard();
    const link = navigation({ type: 'link' });
    linkGuard(link);
    linkBlocked.mock.calls[0]?.[0]();
    expect(navigationMock.goto).toHaveBeenCalledWith(targetUrl);
    const afterLink = navigation({ type: 'link' });
    linkGuard(afterLink);
    expect(afterLink.cancel).not.toHaveBeenCalled();

    dirty = false;
    historyGo.mockRestore();
  });
});
