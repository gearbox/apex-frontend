<script lang="ts">
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { ApiRequestError } from '$lib/api/errors';
  import { artistQueryOptions, updateArtistMutationOptions } from '$lib/queries/studio';
  import { createCastMemberMutationOptions } from '$lib/queries/studioCast';
  import { createPerformerFlow } from '$lib/studio/cast/createPerformerFlow.svelte';
  import { castMemberSaveError, performerLinkError } from '$lib/studio/castErrors';
  import CastMemberForm, {
    type CastMemberFormPayload,
    type CastMemberFormValue,
  } from '$lib/components/studio/cast/CastMemberForm.svelte';
  import { castMember, castNew } from '$lib/studio/paths';
  import { ROUTES } from '$lib/utils/routes';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
  const qc = useQueryClient();
  const pageSession = componentSession();
  const rawPerformerFor = $derived($page.url.searchParams.get('performer_for') ?? '');
  const performerFor = $derived(UUID.test(rawPerformerFor) ? rawPerformerFor : '');
  const artistQuery = createQuery(() => ({
    ...artistQueryOptions(performerFor),
    enabled: !!performerFor,
  }));
  const createCastMutation = createMutation(() => createCastMemberMutationOptions(qc));
  const linkMutation = createMutation(() => updateArtistMutationOptions(qc, performerFor));

  let value = $state<CastMemberFormValue>({ name: '', appearance: '', description: '' });
  let nameTouched = $state(false);
  let prefilledFor = $state('');
  let fields = $state<
    Partial<Record<'name' | 'appearance' | 'description' | 'label' | 'asset', string>>
  >({});
  let message = $state('');
  let notice = $state('');
  let createFlow = $state<ReturnType<typeof createPerformerFlow> | null>(null);
  const artist = $derived(artistQuery.data);
  const artistMissing = $derived(
    artistQuery.error instanceof ApiRequestError &&
      artistQuery.error.status_code === 404 &&
      artistQuery.error.error === 'artist_not_found',
  );
  let linkedMember = $derived(createFlow?.state.member ?? null);

  $effect(() => {
    if (!performerFor) return;
    if (artist && prefilledFor !== artist.id) {
      prefilledFor = artist.id;
      if (!nameTouched) value.name = artist.name;
    } else if (artistMissing && notice === '') {
      notice = m.studio_cast_artist_missing();
    }
  });

  function showError(error: unknown): void {
    const mapped = castMemberSaveError(error);
    fields = mapped.fields;
    message = mapped.message;
  }

  async function submit(payload: CastMemberFormPayload): Promise<void> {
    if (performerFor && artistQuery.isPending) return;
    fields = {};
    message = '';
    notice = artistMissing ? m.studio_cast_artist_missing() : '';
    if (performerFor && artist) {
      const flow = createPerformerFlow({
        artistId: artist.id,
        session: pageSession,
        mutations: {
          create: (body) => createCastMutation.mutateAsync(body),
          link: (id) => linkMutation.mutateAsync({ performer_cast_member_id: id }),
        },
        onDone: (member) => {
          addToast({
            type: 'success',
            message: m.studio_cast_performer_created({ name: member.name }),
          });
          void goto(castMember(member.id));
        },
        onLateDone: (member) =>
          addToast({
            type: 'success',
            message: m.studio_cast_performer_created({ name: member.name }),
          }),
        onError: (error) => {
          if (createFlow?.state.step === 'link_failed') return;
          showError(error);
        },
        onLateError: (error) => {
          const mapped = performerLinkError(error) || castMemberSaveError(error).message;
          if (mapped) addToast({ type: 'error', message: mapped });
        },
      });
      createFlow = flow;
      await flow.submit(payload);
      if (flow.state.step === 'link_failed' && flow.state.error) {
        notice = m.studio_cast_created_unlinked({
          name: flow.state.member?.name ?? payload.name,
          artist: artist.name,
        });
      }
      return;
    }

    const session = pageSession.capture();
    try {
      const member = await createCastMutation.mutateAsync(payload);
      if (!session.active) {
        addToast({ type: 'success', message: m.studio_cast_member_created({ name: member.name }) });
        return;
      }
      await goto(castMember(member.id));
    } catch (error) {
      if (!session.active) {
        const mapped = castMemberSaveError(error);
        if (mapped.message) addToast({ type: 'error', message: mapped.message });
        return;
      }
      showError(error);
    }
  }

  async function retryLink(): Promise<void> {
    const flow = createFlow;
    if (!flow) return;
    notice = '';
    await flow.retryLink();
    if (flow.state.step === 'link_failed' && artist) {
      notice = m.studio_cast_created_unlinked({
        name: flow.state.member?.name ?? '',
        artist: artist.name,
      });
    }
  }
</script>

<svelte:head>
  <title>{m.studio_cast_new_member()} — {m.studio_cast_title()}</title>
</svelte:head>

<section class="mx-auto w-full max-w-3xl px-4 py-6 md:px-8 md:py-10">
  <a
    href={ROUTES.cast}
    class="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline"
    >{m.studio_cast_back()}</a
  >
  <header class="mb-6 mt-4">
    <h1 class="font-display text-3xl font-semibold tracking-tight text-text md:text-4xl">
      {artist && performerFor
        ? m.studio_cast_performer_for_artist({ name: artist.name })
        : m.studio_cast_new_member()}
    </h1>
    {#if artist && performerFor}<p class="mt-2 text-sm text-text-muted">
        {m.studio_cast_performer_hint()}
      </p>{/if}
  </header>

  {#if notice}<p
      role="status"
      class="mb-5 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text"
    >
      {notice}
    </p>{/if}

  {#if linkedMember && (createFlow?.state.step === 'link_failed' || (createFlow?.state.step === 'linking' && createFlow.state.retrying))}
    <section class="space-y-4 rounded-2xl border border-border bg-surface p-5 md:p-7">
      {#if createFlow.state.step === 'link_failed'}<p role="alert" class="text-sm text-danger">
          {performerLinkError(createFlow.state.error) || m.studio_cast_performer_error()}
        </p>{/if}
      <div class="flex flex-wrap gap-3">
        <button
          type="button"
          class="min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-bg"
          disabled={createFlow.state.step === 'linking'}
          aria-busy={createFlow.state.step === 'linking' ? 'true' : undefined}
          onclick={() => void retryLink()}
        >
          {createFlow.state.step === 'linking'
            ? m.studio_cast_linking()
            : m.studio_cast_try_linking_again()}
        </button>
        <a
          href={castMember(linkedMember.id)}
          class="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold"
          >{m.studio_cast_open_member()}</a
        >
      </div>
    </section>
  {:else}
    {#if performerFor && artistQuery.isPending}<p
        role="status"
        class="mb-4 text-sm text-text-muted"
      >
        {m.common_loading()}
      </p>{/if}
    {#if performerFor && artistQuery.isLoadingError && !artistMissing}
      <div
        role="alert"
        class="mb-4 space-y-3 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm"
      >
        <p>{m.studio_cast_performer_load_error()}</p>
        <div class="flex flex-wrap gap-3">
          <button
            type="button"
            class="min-h-11 rounded-lg border border-border px-4 font-semibold"
            disabled={artistQuery.isFetching}
            aria-busy={artistQuery.isFetching ? 'true' : undefined}
            onclick={() => void artistQuery.refetch()}>{m.common_retry()}</button
          >
          <a
            href={castNew()}
            class="inline-flex min-h-11 items-center font-semibold text-accent underline"
            >{m.studio_cast_create_without_linking()}</a
          >
        </div>
      </div>
    {/if}
    <div class="rounded-2xl border border-border bg-surface p-5 md:p-7">
      <CastMemberForm
        bind:value
        serverFields={fields}
        serverMessage={message}
        disabled={createCastMutation.isPending ||
          createFlow?.busy === true ||
          (performerFor !== '' &&
            (artistQuery.isPending || (artistQuery.isLoadingError && !artistMissing)))}
        submitLabel={createCastMutation.isPending || createFlow?.busy
          ? m.studio_saving()
          : m.studio_cast_new_member()}
        onnameinput={() => (nameTouched = true)}
        onsubmit={submit}
      />
    </div>
  {/if}
</section>
