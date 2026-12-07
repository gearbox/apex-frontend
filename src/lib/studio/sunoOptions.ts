import type { components } from '$lib/api/types';
import * as m from '$paraglide/messages';

export type PlanSuno = components['schemas']['SunoPlanOptions'];
type WirePlanOptions = components['schemas']['SunoPlanOptionsIn'];
type WireControls = components['schemas']['SunoControlsIn'];
type ExportSunoOptions = components['schemas']['SunoPlanOptionsOut'];

const SUNO_MODEL_PATTERN = /^[a-z0-9][a-z0-9.-]{0,31}$/;
export const SUNO_VARIETY_MAX = 4;
export const SUNO_CONTROL_DEFAULT_PERCENT = 50;

export interface SunoControlValues {
  weirdness: number | null;
  styleInfluence: number | null;
  variety: number | null;
}

export interface SunoOptions {
  model: string | null;
  vocalGender: 'male' | 'female' | null;
  controls: SunoControlValues;
}

export const EMPTY_SUNO_OPTIONS: SunoOptions = Object.freeze({
  model: null,
  vocalGender: null,
  controls: Object.freeze({ weirdness: null, styleInfluence: null, variety: null }),
});

export function isEmptySunoOptions(options: SunoOptions): boolean {
  return (
    (options.model === null || options.model === '') &&
    options.vocalGender === null &&
    options.controls.weirdness === null &&
    options.controls.styleInfluence === null &&
    options.controls.variety === null
  );
}

export function sameSunoOptions(a: SunoOptions, b: SunoOptions): boolean {
  return (
    a.model === b.model &&
    a.vocalGender === b.vocalGender &&
    a.controls.weirdness === b.controls.weirdness &&
    a.controls.styleInfluence === b.controls.styleInfluence &&
    a.controls.variety === b.controls.variety
  );
}

type PlanSunoLike = PlanSuno | WirePlanOptions | ExportSunoOptions | null | undefined;

export function controlsFromWire(
  controls:
    | components['schemas']['SunoControls']
    | components['schemas']['SunoControlsOut']
    | components['schemas']['SunoControlsIn']
    | null
    | undefined,
): SunoControlValues {
  return {
    weirdness: controls?.weirdness ?? null,
    styleInfluence: controls?.style_influence ?? null,
    variety: controls?.variety ?? null,
  };
}

export function optionsFromPlan(suno: PlanSunoLike): SunoOptions {
  return {
    model: suno?.model ?? null,
    vocalGender: suno?.vocal_gender ?? null,
    controls: controlsFromWire(suno?.controls),
  };
}

export function optionsFromSong(
  song: components['schemas']['SunoSongOptionsOut'],
  vocalGender: SunoOptions['vocalGender'],
): SunoOptions {
  return {
    model: song.model,
    vocalGender,
    controls: {
      weirdness: song.weirdness,
      styleInfluence: song.style_influence,
      variety: song.variety,
    },
  };
}

export function toWirePlanOptions(options: SunoOptions): WirePlanOptions | null {
  const normalized: SunoOptions = {
    ...options,
    model: options.model === '' ? null : options.model,
  };
  if (isEmptySunoOptions(normalized)) return null;
  return {
    model: normalized.model,
    vocal_gender: normalized.vocalGender,
    controls: {
      weirdness: normalized.controls.weirdness,
      style_influence: normalized.controls.styleInfluence,
      variety: normalized.controls.variety,
    },
  };
}

export function toGenerationControls(
  controls: SunoControlValues,
  advancedAllowed: boolean,
): WireControls | undefined {
  const wire: WireControls = {};
  if (advancedAllowed && controls.weirdness !== null) wire.weirdness = controls.weirdness;
  if (advancedAllowed && controls.styleInfluence !== null) {
    wire.style_influence = controls.styleInfluence;
  }
  if (controls.variety !== null) wire.variety = controls.variety;
  return Object.keys(wire).length ? wire : undefined;
}

export function toGenerationSinger(
  gender: 'male' | 'female' | null,
  advancedAllowed: boolean,
): 'male' | 'female' | undefined {
  return advancedAllowed && gender !== null ? gender : undefined;
}

export function percentOf(value: number): number {
  return Math.round(value * 100);
}

export function fromPercent(percent: number): number {
  return percent / 100;
}

export function validModel(model: string): boolean {
  return model === '' || SUNO_MODEL_PATTERN.test(model);
}

interface SunoOptionRow {
  key: 'model' | 'singer' | 'weirdness' | 'style_influence' | 'variety';
  label: string;
  value: string;
}

export function sunoVarietyLabel(value: number): string {
  switch (value) {
    case 0:
      return m.suno_variety_0();
    case 1:
      return m.suno_variety_1();
    case 2:
      return m.suno_variety_2();
    case 3:
      return m.suno_variety_3();
    case 4:
      return m.suno_variety_4();
    default:
      return String(value);
  }
}

export function sunoOptionRows(options: SunoOptions): SunoOptionRow[] {
  const rows: SunoOptionRow[] = [];
  if (options.model) {
    rows.push({ key: 'model', label: m.suno_options_model(), value: options.model });
  }
  if (options.vocalGender !== null) {
    rows.push({
      key: 'singer',
      label: m.suno_options_vocal_gender(),
      value: options.vocalGender === 'male' ? m.suno_generate_male() : m.suno_generate_female(),
    });
  }
  if (options.controls.weirdness !== null) {
    rows.push({
      key: 'weirdness',
      label: m.suno_options_weirdness(),
      value: `${percentOf(options.controls.weirdness)}%`,
    });
  }
  if (options.controls.styleInfluence !== null) {
    rows.push({
      key: 'style_influence',
      label: m.suno_options_style_influence(),
      value: `${percentOf(options.controls.styleInfluence)}%`,
    });
  }
  if (options.controls.variety !== null) {
    rows.push({
      key: 'variety',
      label: m.suno_options_variety(),
      value: sunoVarietyLabel(options.controls.variety),
    });
  }
  return rows;
}

export function sunoControlsLine(controls: SunoControlValues): string {
  const parts: string[] = [];
  if (controls.weirdness !== null) {
    parts.push(`${m.suno_options_weirdness()} ${percentOf(controls.weirdness)}%`);
  }
  if (controls.styleInfluence !== null) {
    parts.push(`${m.suno_options_style_influence()} ${percentOf(controls.styleInfluence)}%`);
  }
  if (controls.variety !== null) {
    parts.push(`${m.suno_options_variety()}: ${sunoVarietyLabel(controls.variety)}`);
  }
  return parts.join(' · ');
}
