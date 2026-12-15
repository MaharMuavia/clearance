# Parked

Code that works and is type-checked, but is not part of the app that ships.

- `review-board/`: the two files that connect the AI review board to Forge's models and to a queue. Forge bills every model token to the app's developer, so the board is locked off in this version. Why, and how to bring it back: `src/domain/board/available.ts`. The board's own logic stays in `src/domain/board` and `src/pipeline/board.ts`, with its unit tests.
