import { server } from '../mocks/server';
import { resetStudioMockStore } from '../mocks/handlers/studio';
import { resetSunoMockStore } from '../mocks/handlers/integrations';
import { resetLibraryMockStore } from '../mocks/handlers/library';
import { resetChatMockStore } from '../mocks/handlers/chat';
import { resetMcpMockStore } from '../mocks/handlers/mcp';
import { afterAll, afterEach, beforeAll, expect, vi } from 'vitest';

if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((media: string) => ({
      matches: false,
      media,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  });
}

const unhandledRequests: string[] = [];

beforeAll(() =>
  server.listen({
    onUnhandledRequest(request) {
      const description = `${request.method} ${request.url}`;
      unhandledRequests.push(description);
      // Throwing is the only way to stop MSW from performing the request for real: in MSW 2.x a
      // custom callback that only logs and returns bypasses to the network.
      // MSW resolves the aborted request with a synthetic 500; the afterEach assertion fails the test.
      throw new Error(`Unhandled request in a unit test: ${description}`);
    },
  }),
);

afterEach(() => {
  server.resetHandlers();
  resetStudioMockStore();
  resetSunoMockStore();
  resetLibraryMockStore();
  resetChatMockStore();
  resetMcpMockStore();
  // Drain before asserting, so one failing test cannot leak entries into the next.
  const unhandled = unhandledRequests.splice(0);
  expect(unhandled, 'unit tests must mock every request').toEqual([]);
});

afterAll(() => server.close());

/** Test-only: lets the harness self-test consume the requests it deliberately leaves unmocked. */
export function takeUnhandledRequests(): string[] {
  return unhandledRequests.splice(0);
}
