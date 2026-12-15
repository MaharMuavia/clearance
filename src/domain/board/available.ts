/**
 * Whether this version of Clearance ships the AI review board.
 *
 * It does not. The board is built and unit-tested, but it has never been run against the live
 * models. Forge bills every model token to the app's developer, with no free allowance, for
 * every site that installs the app (docs/VERIFIED.md, "Fix 2"), so it must not be possible for
 * an admin of any site to switch it on. While this is false, no code path reaches a model, the
 * pages do not mention the board, and the manifest declares no model for Forge to bill.
 *
 * To ship it: set this to true, move the two files in parked/review-board back (to src/llm and
 * src/jobs), put back the `llm` and `consumer` modules and the consumer's function in manifest.yml
 * (they are in the history of that file), export `boardConsumer` from src/index.ts, and give
 * src/pipeline/live.ts the real list of models. test/board-lock.test.ts checks that the switch,
 * the manifest and the export go together.
 */
export const BOARD_AVAILABLE: boolean = false;
