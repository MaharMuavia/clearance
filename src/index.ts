import { getRequestStatusHandler, listMyRequestsHandler, queryLedgerHandler, verifyChainHandler, writeToolHandler } from './actions/handlers';

// Forge function entry points. manifest.yml refers to these as `index.<name>`.

// Governed write tools: one shared pipeline.
export const addComment = writeToolHandler('add-comment');
export const addLabel = writeToolHandler('add-label');
export const updateField = writeToolHandler('update-field');
export const transitionIssue = writeToolHandler('transition-issue');
export const createIssue = writeToolHandler('create-issue');

// Flow tools.
export const getRequestStatus = getRequestStatusHandler;
export const listMyRequests = listMyRequestsHandler;

// The Auditor's read tools.
export const queryLedger = queryLedgerHandler;
export const verifyChain = verifyChainHandler;

// Jobs.
export { boardConsumerHandler as boardConsumer } from './jobs/board-consumer';
export { bootstrapHandler as bootstrap } from './jobs/bootstrap';
export { dailyCheckHandler as dailyCheck } from './jobs/daily-check';
export { devTriggerHandler as devTrigger } from './jobs/dev-trigger';
export { hourlyHandler as hourly } from './jobs/hourly';

// The backend of the Clearance pages.
export { resolverHandler as resolver } from './resolvers/index';
