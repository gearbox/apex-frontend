interface NextPageState {
  readonly hasNextPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly isFetchNextPageError: boolean;
}

/**
 * Whether a scroll sentinel must stay off. A failed page turns automatic paging off until the
 * user retries; otherwise a sentinel that is still in view requests the failing page forever.
 */
export function autoPagingBlocked(query: NextPageState): boolean {
  return !query.hasNextPage || query.isFetchingNextPage || query.isFetchNextPageError;
}
