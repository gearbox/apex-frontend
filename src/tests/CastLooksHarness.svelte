<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { castMemberQueryOptions } from '$lib/queries/studioCast';
  import { isCastMemberNotFound } from '$lib/studio/castErrors';
  import CastLooksSection from '$lib/components/studio/cast/CastLooksSection.svelte';

  let {
    memberId,
    memberGone: forceMemberGone = false,
  }: { memberId: string; memberGone?: boolean } = $props();
  const memberQuery = createQuery(() => castMemberQueryOptions(memberId));
  let memberGone = $derived(forceMemberGone || isCastMemberNotFound(memberQuery.error));
</script>

{#if memberQuery.data}
  <CastLooksSection
    member={memberQuery.data}
    {memberGone}
    onrefresh={() => memberQuery.refetch()}
  />
{/if}
