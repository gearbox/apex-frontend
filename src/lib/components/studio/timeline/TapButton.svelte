<script lang="ts">
  let { label, ontap }: { label: string; ontap: () => void } = $props();
  let fromPointer = false;
</script>

<button
  id="timeline-tap-button"
  type="button"
  class="min-h-16 touch-manipulation select-none rounded-xl bg-accent px-8 py-4 text-lg font-semibold text-bg"
  onpointerdown={(event) => {
    if (!event.isPrimary || event.button !== 0) return;
    fromPointer = true;
    ontap();
  }}
  onkeydown={(event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) ontap();
  }}
  onkeyup={(event) => {
    if (event.key === ' ') event.preventDefault();
  }}
  onclick={(event) => {
    const counted = fromPointer && event.detail > 0;
    fromPointer = false;
    if (!counted) ontap();
  }}>{label}</button
>
