<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  let {
    title,
    inputLabel,
    inputId,
    value = $bindable(),
    maxLength,
    required = true,
    cancelLabel,
    submitLabel,
    isPending = false,
    error,
    submitDisabled = false,
    onsubmit,
    oncancel,
  }: {
    title: string;
    inputLabel: string;
    inputId: string;
    value: string;
    maxLength: number;
    required?: boolean;
    cancelLabel: string;
    submitLabel: string;
    isPending?: boolean;
    error?: string;
    submitDisabled?: boolean;
    onsubmit: () => void | Promise<void>;
    oncancel: () => void;
  } = $props();

  let dialog = $state<HTMLDivElement>();
  let input = $state<HTMLInputElement>();
  let opener: HTMLElement | null = null;

  onMount(() => {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void tick().then(() => input?.focus({ preventScroll: true }));
  });

  onDestroy(() => {
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!isPending) oncancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      dialog?.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])') ?? [],
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
</script>

<div
  bind:this={dialog}
  class="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4"
  role="dialog"
  tabindex="-1"
  aria-modal="true"
  aria-labelledby={`${inputId}-title`}
  onkeydown={handleKeydown}
>
  <form
    class="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-2xl"
    onsubmit={(event) => {
      event.preventDefault();
      void onsubmit();
    }}
  >
    <h2 id={`${inputId}-title`} class="mb-3 text-sm font-semibold text-text">{title}</h2>
    <label class="mb-1 block text-xs font-medium text-text-muted" for={inputId}>{inputLabel}</label>
    <input
      bind:this={input}
      id={inputId}
      bind:value
      {required}
      maxlength={maxLength}
      disabled={isPending}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? `${inputId}-error` : undefined}
      class="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent"
    />
    {#if error}
      <p id={`${inputId}-error`} role="alert" class="mt-1 text-xs text-danger">{error}</p>
    {/if}
    <div class="mt-4 flex justify-end gap-2">
      <button
        type="button"
        class="rounded-lg px-3 py-2 text-xs font-semibold text-text-muted hover:bg-surface-hover"
        onclick={oncancel}
      >
        {cancelLabel}
      </button>
      <button
        type="submit"
        disabled={isPending || submitDisabled}
        class="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
      >
        {submitLabel}
      </button>
    </div>
  </form>
</div>
