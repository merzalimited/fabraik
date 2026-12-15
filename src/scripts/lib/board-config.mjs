// The shared sources beside this file import the board configuration each repository writes for itself. Fabraik's own is
// at the root, so this re-export lets those sources run from src/. It is not a shared file and is never installed.
export * from '../../../scripts/lib/board-config.mjs';
