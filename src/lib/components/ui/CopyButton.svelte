<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Check } from '@lucide/svelte';
  import { copyText } from '$lib/utils/clipboard';
  import * as m from '$paraglide/messages';

  interface Props {
    text: string;
    label: string;
    ariaLabel?: string;
    copiedLabel?: string;
    failedLabel?: string;
    onFailure?: () => void;
  }

  let {
    text,
    label,
    ariaLabel = label,
    copiedLabel = m.studio_copied(),
    failedLabel = m.studio_copy_failed(),
    onFailure,
  }: Props = $props();

  let feedback = $state<'copied' | 'failed' | ''>('');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let mounted = true;
  let copySequence = 0;

  onDestroy(() => {
    mounted = false;
    copySequence += 1;
    if (copyTimer) clearTimeout(copyTimer);
  });

  async function copy(): Promise<void> {
    const valueAtClick = text;
    const sequence = ++copySequence;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = undefined;
    feedback = '';

    const copied = await copyText(valueAtClick).catch(() => false);

    if (!mounted || sequence !== copySequence) return;

    if (copied) {
      feedback = 'copied';
      copyTimer = setTimeout(() => {
        if (!mounted || sequence !== copySequence) return;
        feedback = '';
        copyTimer = undefined;
      }, 2_000);
      return;
    }

    feedback = 'failed';
    onFailure?.();
  }

  let announcement = $derived(
    feedback === 'copied' ? copiedLabel : feedback === 'failed' ? failedLabel : '',
  );
</script>

<div class="inline-flex flex-wrap items-center gap-2">
  <button
    type="button"
    class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-surface-hover"
    aria-label={ariaLabel}
    onclick={copy}
  >
    {#if feedback === 'copied'}<Check size={16} aria-hidden="true" />{/if}
    {feedback === 'copied' ? copiedLabel : label}
  </button>
  {#if feedback === 'failed'}
    <span class="text-xs text-danger" data-copy-failure aria-hidden="true">{failedLabel}</span>
  {/if}
  {#if announcement}
    <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
  {/if}
</div>
