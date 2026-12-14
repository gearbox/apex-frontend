<script lang="ts">
  import FeedbackDialog from '$lib/components/feedback/FeedbackDialog.svelte';
  import LegalReacceptanceModal from '$lib/components/legal/LegalReacceptanceModal.svelte';
  import { feedbackDialog } from '$lib/stores/feedbackDialog.svelte';
  import { legalReacceptanceRequired } from '$lib/stores/legal';
</script>

{#if feedbackDialog.isOpen}
  <FeedbackDialog />
{/if}
{#if $legalReacceptanceRequired}
  <LegalReacceptanceModal />
{/if}
