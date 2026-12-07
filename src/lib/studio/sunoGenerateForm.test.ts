import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SunoGenerateForm,
  acceptPendingPrefill,
  applyPlanPrefill,
  buildGenerationBody,
  clearAllSunoGenerateFormsForTesting,
  clearSunoGenerateFormsForUser,
  effectiveVoice,
  getSunoGenerateForm,
  readRememberedSunoModel,
  rememberSunoModel,
  type SunoGenerateSnapshot,
  type GenerateOpenSnapshot,
  type SunoVoiceChoice,
} from './sunoGenerateForm.svelte';

const emptyOptions = {
  model: null,
  vocalGender: null,
  controls: { weirdness: null, styleInfluence: null, variety: null },
};

afterEach(() => {
  clearAllSunoGenerateFormsForTesting();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Suno generation form', () => {
  it('builds contract-valid voice bodies for every choice and context', () => {
    const choices: SunoVoiceChoice[] = [
      { kind: 'artist' },
      { kind: 'none' },
      { kind: 'voice', id: 'artist-voice', name: 'Artist voice' },
      { kind: 'voice', id: 'picked-voice', name: 'Picked voice' },
    ];
    for (const instrumental of [false, true]) {
      for (const choice of choices) {
        for (const artistVoiceId of [null, 'artist-voice']) {
          for (const voicesAllowed of [false, true]) {
            for (const vocalGender of [null, 'male'] as const) {
              const snapshot: SunoGenerateSnapshot = {
                pair: { planVersionId: 'plan-id', lyricsVersionId: 'lyrics-id' },
                values: {
                  model: 'V5',
                  voice: choice,
                  vocalGender,
                  controls: emptyOptions.controls,
                },
                instrumental,
                artistVoiceId,
                voicesAllowed,
                advancedControls: false,
              };
              const effective = effectiveVoice(choice, { artistVoiceId, voicesAllowed });
              const body = buildGenerationBody(snapshot);
              expect(body).toMatchObject({
                plan_version_id: 'plan-id',
                lyrics_version_id: 'lyrics-id',
                model: 'V5',
              });
              if (instrumental) {
                expect(body).not.toHaveProperty('voice_id');
                expect(body).not.toHaveProperty('vocal_gender');
                continue;
              }
              if (!voicesAllowed) expect(typeof body.voice_id).not.toBe('string');
              if (effective.kind === 'artist') {
                expect(body).not.toHaveProperty('voice_id');
                expect(body).not.toHaveProperty('vocal_gender');
              } else if (effective.kind === 'voice') {
                expect(body.voice_id).toBe(effective.id);
                expect(body).not.toHaveProperty('vocal_gender');
              } else {
                if (artistVoiceId !== null) expect(body.voice_id).toBeNull();
                else expect(body).not.toHaveProperty('voice_id');
                if (vocalGender === null || !snapshot.advancedControls)
                  expect(body).not.toHaveProperty('vocal_gender');
                else expect(body.vocal_gender).toBe(vocalGender);
              }
              expect(body.voice_id != null && body.vocal_gender !== undefined).toBe(false);
            }
          }
        }
      }
    }
  });

  it.each(
    [false, true].flatMap((advancedControls) =>
      [false, true].flatMap((instrumental) =>
        [
          { name: 'none', voice: { kind: 'none' as const }, artistVoiceId: null },
          { name: 'artist', voice: { kind: 'artist' as const }, artistVoiceId: 'artist-voice' },
          {
            name: 'picked',
            voice: { kind: 'voice' as const, id: 'picked-voice', name: 'Picked voice' },
            artistVoiceId: null,
          },
        ].map((choice) => ({ ...choice, advancedControls, instrumental })),
      ),
    ),
  )(
    'gates the prefilled singer for $name voice, advanced=$advancedControls, instrumental=$instrumental',
    ({ voice, artistVoiceId, advancedControls, instrumental }) => {
      const body = buildGenerationBody({
        pair: { planVersionId: 'plan-id', lyricsVersionId: null },
        values: {
          model: null,
          voice,
          vocalGender: 'female',
          controls: emptyOptions.controls,
        },
        instrumental,
        artistVoiceId,
        voicesAllowed: true,
        advancedControls,
      });
      if (advancedControls && !instrumental && voice.kind === 'none') {
        expect(body.vocal_gender).toBe('female');
      } else {
        expect(body).not.toHaveProperty('vocal_gender');
      }
    },
  );

  it('normalizes the artist’s own picked voice to an omitted voice_id', () => {
    const body = buildGenerationBody({
      pair: { planVersionId: 'plan-id', lyricsVersionId: null },
      values: {
        model: null,
        voice: { kind: 'voice', id: 'artist-voice', name: 'Artist voice' },
        vocalGender: 'male',
        controls: emptyOptions.controls,
      },
      instrumental: false,
      artistVoiceId: 'artist-voice',
      voicesAllowed: true,
      advancedControls: true,
    });
    expect(body).not.toHaveProperty('voice_id');
    expect(body).not.toHaveProperty('vocal_gender');
  });

  it('keeps the key when only a picked voice name changes and changes it for another voice', () => {
    const form = new SunoGenerateForm();
    const snapshot = (name: string, id = 'picked-voice'): SunoGenerateSnapshot => ({
      pair: { planVersionId: 'plan', lyricsVersionId: null },
      values: {
        model: null,
        voice: { kind: 'voice', id, name },
        vocalGender: null,
        controls: emptyOptions.controls,
      },
      instrumental: false,
      artistVoiceId: null,
      voicesAllowed: true,
      advancedControls: true,
    });
    const firstBody = buildGenerationBody(snapshot('First name'));
    const firstKey = form.keyFor(firstBody);
    form.rememberRetryable(firstKey, firstBody);
    const renamedBody = buildGenerationBody(snapshot('Updated name'));
    expect(form.keyFor(renamedBody)).toBe(firstKey);
    const changedVoiceBody = buildGenerationBody(snapshot('Other voice', 'other-voice'));
    expect(form.keyFor(changedVoiceBody)).not.toBe(firstKey);
  });

  it('reuses a retry key only for the identical canonical body', () => {
    const form = new SunoGenerateForm();
    const body = { plan_version_id: 'plan', lyrics_version_id: null };
    const first = form.keyFor(body);
    form.rememberRetryable(first, body);
    expect(form.keyFor({ lyrics_version_id: null, plan_version_id: 'plan' })).toBe(first);
    const changed = { ...body, model: 'V5' };
    expect(form.keyFor(changed)).not.toBe(first);
    form.rememberRetryable(first, body);
    form.forgetAttempt();
    expect(form.keyFor(body)).not.toBe(first);
  });

  it('remembers models only while allowed and clears only the departing user form', () => {
    const departing = getSunoGenerateForm('user-a', 'track');
    const other = getSunoGenerateForm('user-b', 'track');
    departing.values.model = 'V5';
    rememberSunoModel('user-a', 'V5');
    expect(readRememberedSunoModel('user-a')).toBe('V5');
    const open = {
      pair: { planVersionId: 'plan', lyricsVersionId: null },
      planVersionNumber: 1,
      lyricsVersionNumber: null,
      instrumental: false,
      planOptions: emptyOptions,
      artistVoiceId: null,
    };
    const restored = new SunoGenerateForm();
    applyPlanPrefill(restored, open, {
      allowedModels: ['V5'],
      rememberedModel: readRememberedSunoModel('user-a'),
    });
    expect(restored.values.model).toBe('V5');
    const disallowed = new SunoGenerateForm();
    applyPlanPrefill(disallowed, open, {
      allowedModels: ['V4'],
      rememberedModel: readRememberedSunoModel('user-a'),
    });
    expect(disallowed.values.model).toBeNull();
    clearSunoGenerateFormsForUser('user-a');
    expect(getSunoGenerateForm('user-a', 'track')).not.toBe(departing);
    expect(getSunoGenerateForm('user-b', 'track')).toBe(other);
  });

  it('prefills once per plan version and offers a pending prefill after user edits', () => {
    const form = new SunoGenerateForm();
    const open = {
      pair: { planVersionId: 'plan-v1', lyricsVersionId: 'lyrics-v1' },
      planVersionNumber: 1,
      lyricsVersionNumber: 1,
      instrumental: false,
      planOptions: {
        model: 'v6-wild',
        vocalGender: 'female' as const,
        controls: { weirdness: 0.63, styleInfluence: 0.86, variety: 1 },
      },
      artistVoiceId: null,
    };
    const ctx = { allowedModels: ['v6-wild'], rememberedModel: 'V5' };
    applyPlanPrefill(form, open, ctx);
    expect(form.values).toMatchObject({
      model: 'v6-wild',
      vocalGender: 'female',
      controls: { weirdness: 0.63, styleInfluence: 0.86, variety: 1 },
    });
    form.values.controls.weirdness = 0.4;
    form.markEdited();
    applyPlanPrefill(form, open, ctx);
    expect(form.pendingPrefill).toBeNull();
    const next = {
      ...open,
      pair: { planVersionId: 'plan-v2', lyricsVersionId: null },
      planVersionNumber: 2,
      lyricsVersionNumber: null,
      planOptions: { ...open.planOptions, controls: { ...open.planOptions.controls, variety: 2 } },
    };
    applyPlanPrefill(form, next, ctx);
    expect(form.pendingPrefill).toEqual({ planVersionId: 'plan-v2', versionNumber: 2 });
    expect(form.values.controls).toMatchObject({ weirdness: 0.4, variety: 1 });
    expect(acceptPendingPrefill(form, next, ctx)).toBe(true);
    expect(form.values.controls).toMatchObject({ weirdness: 0.63, variety: 2 });
    expect(form.prefilledFor).toBe('plan-v2');
    expect(form.edited).toBe(false);
    expect(form.pendingPrefill).toBeNull();
  });

  it('clears a pending prefill for another plan when returning to the prefilled plan', () => {
    const form = new SunoGenerateForm();
    const ctx = { allowedModels: [], rememberedModel: null };
    const plan = (id: string, version: number, weirdness: number): GenerateOpenSnapshot => ({
      pair: { planVersionId: id, lyricsVersionId: null },
      planVersionNumber: version,
      lyricsVersionNumber: null,
      instrumental: false,
      planOptions: {
        ...emptyOptions,
        controls: { ...emptyOptions.controls, weirdness },
      },
      artistVoiceId: null,
    });
    const a = plan('plan-a', 1, 0.2);
    const b = plan('plan-b', 2, 0.7);

    applyPlanPrefill(form, a, ctx);
    form.values.controls.weirdness = 0.9;
    form.markEdited();
    applyPlanPrefill(form, b, ctx);
    expect(form.pendingPrefill).toEqual({ planVersionId: 'plan-b', versionNumber: 2 });

    applyPlanPrefill(form, a, ctx);
    expect(form.pendingPrefill).toBeNull();
    expect(form.values.controls.weirdness).toBe(0.9);
    expect(form.edited).toBe(true);
  });

  it('clears a pending prefill when opening without a plan', () => {
    const form = new SunoGenerateForm();
    const ctx = { allowedModels: [], rememberedModel: null };
    const plan: GenerateOpenSnapshot = {
      pair: { planVersionId: 'plan-b', lyricsVersionId: null },
      planVersionNumber: 2,
      lyricsVersionNumber: null,
      instrumental: false,
      planOptions: emptyOptions,
      artistVoiceId: null,
    };
    applyPlanPrefill(form, plan, ctx);
    form.markEdited();
    applyPlanPrefill(
      form,
      { ...plan, pair: { planVersionId: 'plan-c', lyricsVersionId: null } },
      ctx,
    );
    expect(form.pendingPrefill?.planVersionId).toBe('plan-c');

    applyPlanPrefill(form, { ...plan, pair: null, planVersionNumber: null }, ctx);
    expect(form.pendingPrefill).toBeNull();
  });

  it('accepts only the prefill for the open plan', () => {
    const form = new SunoGenerateForm();
    const ctx = { allowedModels: [], rememberedModel: null };
    const plan = (id: string, version: number, weirdness: number): GenerateOpenSnapshot => ({
      pair: { planVersionId: id, lyricsVersionId: null },
      planVersionNumber: version,
      lyricsVersionNumber: null,
      instrumental: false,
      planOptions: {
        ...emptyOptions,
        controls: { ...emptyOptions.controls, weirdness },
      },
      artistVoiceId: null,
    });
    const a = plan('plan-a', 1, 0.2);
    const b = plan('plan-b', 2, 0.7);
    applyPlanPrefill(form, a, ctx);
    form.values.controls.weirdness = 0.9;
    form.markEdited();
    applyPlanPrefill(form, b, ctx);

    expect(acceptPendingPrefill(form, a, ctx)).toBe(false);
    expect(form.values.controls.weirdness).toBe(0.9);
    expect(form.pendingPrefill).toBeNull();
    expect(form.edited).toBe(true);

    applyPlanPrefill(form, b, ctx);
    expect(acceptPendingPrefill(form, b, ctx)).toBe(true);
    expect(form.values.controls.weirdness).toBe(0.7);
    expect(form.prefilledFor).toBe('plan-b');
    expect(form.edited).toBe(false);
    expect(form.pendingPrefill).toBeNull();
  });

  it.each([
    { name: 'A, edit, B, A', nextPlans: ['plan-b', 'plan-a'] },
    { name: 'A, edit, B, C', nextPlans: ['plan-b', 'plan-c'] },
    { name: 'A, edit, no plan, A', nextPlans: ['none', 'plan-a'] },
  ])('keeps pending prefill tied to each open plan in sequence $name', ({ nextPlans }) => {
    const form = new SunoGenerateForm();
    const ctx = { allowedModels: [], rememberedModel: null };
    const plan = (id: string): GenerateOpenSnapshot => ({
      pair: { planVersionId: id, lyricsVersionId: null },
      planVersionNumber: id === 'plan-a' ? 1 : id === 'plan-b' ? 2 : 3,
      lyricsVersionNumber: null,
      instrumental: false,
      planOptions: emptyOptions,
      artistVoiceId: null,
    });
    applyPlanPrefill(form, plan('plan-a'), ctx);
    form.markEdited();

    for (const nextPlan of nextPlans) {
      const open =
        nextPlan === 'none'
          ? { ...plan('plan-a'), pair: null, planVersionNumber: null }
          : plan(nextPlan);
      applyPlanPrefill(form, open, ctx);
      expect(
        form.pendingPrefill === null ||
          form.pendingPrefill.planVersionId === open.pair?.planVersionId,
      ).toBe(true);
    }
  });

  it('uses an allowed remembered model or the Suno default when the plan model is unavailable', () => {
    const form = new SunoGenerateForm();
    const open = {
      pair: { planVersionId: 'unavailable-plan', lyricsVersionId: null },
      planVersionNumber: 3,
      lyricsVersionNumber: null,
      instrumental: false,
      planOptions: { ...emptyOptions, model: 'v9-unknown', vocalGender: 'male' as const },
      artistVoiceId: null,
    };
    applyPlanPrefill(form, open, { allowedModels: ['V5'], rememberedModel: 'V5' });
    expect(form.values.model).toBe('V5');
    expect(form.planModelUnavailable).toBe('v9-unknown');
    const defaultForm = new SunoGenerateForm();
    applyPlanPrefill(
      defaultForm,
      { ...open, instrumental: true },
      {
        allowedModels: ['V5'],
        rememberedModel: null,
      },
    );
    expect(defaultForm.values.model).toBeNull();
    expect(defaultForm.values.vocalGender).toBeNull();
    expect(defaultForm.values.controls).toEqual(emptyOptions.controls);
  });

  it('sends controls for instrumental plans, drops gated controls and changes retry key for edits', () => {
    const base = {
      pair: { planVersionId: 'plan', lyricsVersionId: null },
      values: {
        model: null,
        voice: { kind: 'artist' as const },
        vocalGender: null,
        controls: { weirdness: 0.63, styleInfluence: 0.86, variety: 2 },
      },
      instrumental: true,
      artistVoiceId: null,
      voicesAllowed: true,
      advancedControls: false,
    };
    const body = buildGenerationBody(base);
    expect(body.controls).toEqual({ variety: 2 });
    expect(body).not.toHaveProperty('vocal_gender');
    const form = new SunoGenerateForm();
    const firstKey = form.keyFor(body);
    form.rememberRetryable(firstKey, body);
    const changed = buildGenerationBody({
      ...base,
      values: { ...base.values, controls: { ...base.values.controls, variety: 3 } },
    });
    expect(changed.controls).toEqual({ variety: 3 });
    expect(form.keyFor(changed)).not.toBe(firstKey);
  });

  it('omits controls when every selected value is empty and sends advanced values when allowed', () => {
    const base = {
      pair: { planVersionId: 'plan', lyricsVersionId: null },
      values: {
        model: null,
        voice: { kind: 'none' as const },
        vocalGender: null,
        controls: { weirdness: null, styleInfluence: null, variety: null },
      },
      instrumental: false,
      artistVoiceId: null,
      voicesAllowed: true,
    };
    expect(buildGenerationBody({ ...base, advancedControls: true })).not.toHaveProperty('controls');
    expect(
      buildGenerationBody({
        ...base,
        values: {
          ...base.values,
          controls: { weirdness: 0.635, styleInfluence: 0.86, variety: 1 },
        },
        advancedControls: true,
      }).controls,
    ).toEqual({ weirdness: 0.635, style_influence: 0.86, variety: 1 });
  });
});
