import { authHandlers } from './auth';
import { userHandlers } from './users';
import { jobHandlers } from './jobs';
import { libraryHandlers } from './library';
import { billingHandlers } from './billing';
import { adminHandlers } from './admin';
import { eventHandlers } from './events';
import { storageHandlers } from './storage';
import { sessionHandlers } from './sessions';
import { pushHandlers } from './push';
import { legalHandlers } from './legal';
import { feedbackHandlers } from './feedback';
import { studioHandlers } from './studio';
import { studioTimelineHandlers } from './studio-timelines';
import { studioCastHandlers } from './studio-cast';
import { integrationHandlers } from './integrations';
import { chatHandlers } from './chat';
import { mcpHandlers } from './mcp';

export const handlers = [
  ...authHandlers,
  ...userHandlers,
  ...jobHandlers,
  ...libraryHandlers,
  ...billingHandlers,
  ...adminHandlers,
  ...eventHandlers,
  ...storageHandlers,
  ...sessionHandlers,
  ...pushHandlers,
  ...legalHandlers,
  ...feedbackHandlers,
  ...studioHandlers,
  ...studioTimelineHandlers,
  ...studioCastHandlers,
  ...chatHandlers,
  ...mcpHandlers,
  ...integrationHandlers,
];
