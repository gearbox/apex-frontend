<script lang="ts">
  import Sheet from './Sheet.svelte';

  let { variant, onclose }: { variant: 'nested' | 'hidden'; onclose: () => void } = $props();
</script>

<Sheet ariaLabel="Keyboard test sheet" {onclose}>
  {#if variant === 'nested'}
    <dialog open>
      <button type="button">Nested first</button>
      <button type="button">Nested last</button>
    </dialog>
  {:else}
    <button type="button">Visible control</button>
    <div hidden><button type="button">Hidden control</button></div>
  {/if}
</Sheet>
