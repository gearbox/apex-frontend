<script lang="ts">
  import { untrack } from 'svelte';
  import { componentSession, type Session, type SessionTracker } from './sessionTracker';
  let {
    capture,
    onTracker,
  }: {
    capture: (session: Session) => void;
    onTracker?: (tracker: SessionTracker) => void;
  } = $props();
  const tracker = componentSession();
  const session = tracker.capture();
  untrack(() => {
    capture(session);
    onTracker?.(tracker);
  });
</script>
