# Changelog

All notable changes to semaje-web. Versions follow [Semantic Versioning](https://semver.org).
Release flow: add a `## [X.Y.Z] - YYYY-MM-DD` section, set `version` in `package.json`
(`npm version --no-git-tag-version X.Y.Z`) and the README image pin to `X.Y.Z`, merge, then push
tag `vX.Y.Z`. CI publishes `ghcr.io/semajehq/semaje-web:X.Y.Z` from the tag.

## [Unreleased]

## [2.4.0] - 2026-12-27

Needs semaje-stt 2.3.0 for the new models and progress; older servers keep working without them.

### Added
- Speech models are grouped by language. A single-language model shows "In use for English" (or its language) next to
  the general model, and has a "Stop using" button.
- Downloads run in the background: percent done, still there after a reload, and the reason if one fails. Downloads
  over five minutes used to end in an error.

## [2.3.0] - 2026-12-27

Needs semaje-stt 2.2.0 for speaker models; older servers keep working without them.

### Added
- Settings > Speech models > Speaker labels: choose, download, switch and delete the model that tells people apart.
- Transcribe asks how many people speak when speaker labels are on, and says so when the server has no speaker model.

### Changed
- Model downloads are a labelled button that shows progress, and one runs at a time.
- A transcript without speakers says whether a speaker model was missing.

## [2.2.0] - 2026-12-26

### Changed
- Every screen opens with the teal page head used on the public site, with headings in DM Sans (OFL, bundled, no
  outside font request). Page content lines up with it at one width. New tokens: `--field`, `--field-ink`, `--hot`,
  `--display`; semaje-site's tests keep both in step.
- "Signal room" is now titled "Activity and logs", like its Settings link. The browser tab says "Semaje" and shows the
  brand mark.
- Labels are readable: the old 8 to 11px monospace, upper-case labels are now the app's normal font in sentence case, at
  12px or larger. Monospace is kept for real code, using the system font. `tests/e2e/labels.e2e.mjs` checks every
  screen with data in it at laptop and phone width.

### Fixed
- Opening a transcript no longer scrolls past its title; only a search hit (`?at=`) jumps to a moment.
- The selected Library search type was dark text on teal.

## [2.1.0] - 2026-12-22

### Added
- Single sign-on: a "Sign in with <provider>" button when the API runs `AUTH_ADAPTER=oidc`,
  and the `/login/callback` page that redeems the one-time hand-off. The sign-in mode is read
  from the API at runtime (`GET /api/health`); `VITE_AUTH_MODE` is only the fallback while the
  API is unreachable.
- Meetings: a meeting bot screen (join, Cancel before admission, Stop & transcribe once in the
  call) and calendar (ICS) feeds.
- Local AI: pick from installed models; the provider list shows only what is configured.
- Rendered end-to-end suite (Playwright) runs in CI on every push and pull request; the image
  is published only after it passes.

### Changed
- Server, language and error states say what is true: the app stays usable while the API is
  offline, language coverage is described as a route rather than proven accuracy, and
  speech-model status matches engine readiness.
- Settings: a section list on every Settings page; simpler Integrations page.
- Licensed under Apache-2.0.

### Fixed
- Sign-in errors show the server's message instead of "Your session ended".
- API keys: a blank name is explained, double-create is prevented, revoke asks first.
- Team login detection, mobile capture and authenticated exports.
- "Record again" is disabled while recording is blocked.

## [2.0.0]

First tagged release.
