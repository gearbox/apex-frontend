<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { createDialogController } from '$lib/components/shared/dialogController.svelte';
  import * as m from '$paraglide/messages';
  let {
    title,
    message,
    children,
    confirmLabel,
    cancelLabel,
    tone = 'accent',
    isPending = false,
    error,
    onconfirm,
    oncancel,
  }: {
    title: string;
    message?: string;
    children?: Snippet;
    confirmLabel: string;
    cancelLabel?: string;
    tone?: 'accent' | 'danger';
    isPending?: boolean;
    error?: string;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();
  const titleId = $props.id();
  let cancelButton = $state<HTMLButtonElement>();
  let confirmButton = $state<HTMLButtonElement>();
  const controller = createDialogController({
    canClose: () => !isPending,
    initialFocus: () => cancelButton,
    onClose: () => oncancel(),
  });
  onMount(controller.open);

  function handleTab(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;
    const dialog = controller.dialog;
    const target = event.shiftKey ? confirmButton : cancelButton;
    if (!dialog || !target) return;

    // Keep focus in the native modal if a browser's default Tab action leaves it.
    // Do not cancel the key event; the dialog remains available to other key handlers.
    setTimeout(() => {
      if (dialog.open && !dialog.contains(document.activeElement)) {
        target.focus({ preventScroll: true });
      }
    }, 0);
  }
</script>

<dialog
  bind:this={controller.dialog}
  class="m-auto w-[min(25rem,calc(100%-2rem))] rounded-2xl border border-border bg-surface p-6 text-text backdrop:bg-black/60"
  aria-labelledby={titleId}
  onclick={controller.handleBackdropClick}
  oncancel={controller.handleCancel}
  onkeydown={handleTab}
>
  <h2 id={titleId} class="text-lg font-semibold">{title}</h2>
  {#if message}<p class="mt-3 text-sm text-text-muted">{message}</p>{/if}
  {#if error}<p role="alert" class="mt-3 text-sm text-danger">{error}</p>{/if}
  {#if children}<div class="mt-3 text-sm text-text-muted">{@render children()}</div>{/if}
  <div class="mt-5 flex justify-end gap-3">
    <button
      bind:this={cancelButton}
      type="button"
      class="rounded-lg border border-border px-4 py-2"
      disabled={isPending}
      onclick={controller.requestClose}>{cancelLabel ?? m.common_cancel()}</button
    >
    <button
      bind:this={confirmButton}
      type="button"
      class="rounded-lg px-4 py-2 font-semibold text-bg disabled:opacity-50 {tone === 'danger'
        ? 'bg-danger'
        : 'bg-accent'}"
      disabled={isPending}
      onclick={onconfirm}>{confirmLabel}</button
    >
  </div>
</dialog>
