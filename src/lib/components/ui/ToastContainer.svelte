<script lang="ts">
  import { toasts } from '$lib/stores/toasts';
  import Toast from './Toast.svelte';
</script>

<div
  class="toast-region pointer-events-none fixed bottom-20 left-0 right-0 z-[310] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end md:pr-6"
>
  {#each $toasts as toast (toast.id)}
    <div class="pointer-events-auto w-full max-w-sm">
      <Toast {toast} />
    </div>
  {/each}
</div>

<style>
  /* Phone overlays keep their actions at the bottom, so toasts move to the top while one is open. */
  @media (max-width: 767px) {
    :global(body:has([aria-modal='true'])) .toast-region {
      top: calc(var(--safe-area-top) + 0.75rem);
      bottom: auto;
    }
  }
</style>
