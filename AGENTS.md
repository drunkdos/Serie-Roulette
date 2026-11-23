# Repository Guidelines

## Project Structure & Module Organization

This is a Vite, React, and TypeScript MVP for a weighted TV-series picker. The browser UI lives in `src/`: `App.tsx` contains the current application logic and components, `main.tsx` mounts React, and `styles.css` holds global styling. `server.mjs` is the production Node server; it serves `dist/` and provides the poster lookup endpoint. Deployment files are in `deploy/`. Keep generated output such as `dist/` and dependencies in `node_modules/` out of hand-edited changes. There is currently no test directory.

## Build, Test, and Development Commands

- `npm install` installs the locked dependencies.
- `npm run dev` starts Vite’s local development server with hot reload.
- `npm run build` type-checks with `tsc -b` and creates the production bundle in `dist/`.
- `npm run preview` serves the Vite production build locally for a final UI check.
- `npm start` runs `server.mjs` against an existing `dist/` build; use it to verify API and production-serving behavior.

## Coding Style & Naming Conventions

Follow the existing TypeScript style: two-space indentation, semicolons, single quotes, and compact JSX where it remains readable. Use PascalCase for React components and types (`ProviderBadge`, `Show`), camelCase for functions and variables (`findPoster`), and descriptive constants for persisted keys. Keep UI copy in Italian to match the application. No formatter or linter is configured; avoid unrelated reformatting.

## Testing Guidelines

No automated test framework or coverage threshold is configured. Before opening a change, run `npm run build`, then exercise the affected flow with `npm run dev` or `npm run preview`. For changes to selection or persistence, manually verify weighted spinning, episode confirmation/undo, and JSON import/export. Add future tests beside the code they cover using `*.test.ts` or `*.test.tsx`.

## Commit & Pull Request Guidelines

Usable Git history is not available in this checkout, so no repository-specific commit convention can be inferred. Use concise imperative subjects, for example `Fix poster fallback handling`. Keep commits focused. Pull requests should explain the user-facing behavior, list validation commands, link relevant issues, and include screenshots for visual changes.

## Security & Configuration

Do not commit credentials. Copy `server.env.example` to an untracked environment file and set `TMDB_ACCESS_TOKEN` (or `TMDB_API_KEY`) there. Keep server-side secrets out of browser code and preserve the existing input validation and rate limiting in `server.mjs`.
