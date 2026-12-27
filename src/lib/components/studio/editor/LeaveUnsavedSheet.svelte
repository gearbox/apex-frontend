<script lang="ts">
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import SheetActions from '$lib/components/shared/SheetActions.svelte';
  import * as m from '$paraglide/messages';

  let { onstay, onleave }: { onstay: () => void; onleave: () => void } = $props();
</script>

<Sheet labelledby="editor-leave-title" onclose={onstay} panelClass="space-y-4">
  <h2 id="editor-leave-title" class="font-display text-xl font-semibold">
    {m.studio_editor_leave_title()}
  </h2>
  <p>{m.studio_editor_leave_body()}</p>
  <SheetActions
    cancelLabel={m.studio_editor_stay()}
    primaryLabel={m.studio_editor_leave()}
    primaryVariant="danger"
    oncancel={onstay}
    onprimary={onleave}
  />
</Sheet>
