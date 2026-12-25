import { activityStore } from '$lib/activity/activityStore';
import { clearRunFormsForUser } from './runForms.svelte';
import { clearInterviewComposersForUser } from './chat/interviewComposer.svelte';
import { clearChatStreamsForUser } from './chat/chatStreams.svelte';
import { clearAddAudioFlowsForUser } from './addAudioFlow.svelte';
import { clearSunoDownloadFlowsForUser } from './sunoDownloadFlow.svelte';
import { clearSunoGenerateFormsForUser } from './sunoGenerateForm.svelte';
import { clearSunoGenerationRevisions } from '$lib/queries/sunoGeneration';
import { clearMemoryDraftFlowsForUser } from './chat/chatMemoryDraftFlows.svelte';
import { songDraftStore } from './songDraftStore';
import { timelineDraftStore } from './timeline/timelineDraftStore';

export function clearStudioSessionStateForUser(userId: string): void {
  songDraftStore.clearUser(userId);
  timelineDraftStore.clearUser(userId);
  activityStore.clear(userId);
  clearRunFormsForUser(userId);
  clearInterviewComposersForUser(userId);
  clearChatStreamsForUser(userId);
  clearAddAudioFlowsForUser(userId);
  clearSunoDownloadFlowsForUser(userId);
  clearSunoGenerateFormsForUser(userId);
  clearSunoGenerationRevisions();
  clearMemoryDraftFlowsForUser(userId);
}
