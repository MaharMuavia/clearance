import { addCommentHandler } from './actions/add-comment';
import { probeHandler } from './actions/probe';
import { jiraClient } from './jira/client';

// Forge function entry points. manifest.yml refers to these as `index.<name>`.
export const addComment = addCommentHandler(jiraClient);
export const phase0Probe = probeHandler(jiraClient);

// Jobs.
export { bootstrapHandler as bootstrap } from './jobs/bootstrap';
export { dailyCheckHandler as dailyCheck } from './jobs/daily-check';
export { selfTestHandler as selfTest } from './jobs/selftest';
