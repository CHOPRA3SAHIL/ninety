# V5.5.1 patch
Upload index.html and sw.js over V5.5. No SQL changes. One-off is the default on fresh setup; an existing club draft may recover on refresh. Leaderboard derives metrics from V5.5 RPC; share excludes phone numbers. PWA footer is capability-aware and spans both desktop columns. Actual device testing pending.

# NINETY V5.5 — Control Centre, Family Club & PWA (staging)

## Upgrade an existing V5.4.5 project
1. Finish all live games, back up the current website and database.
2. Run `upgrade-v5.5.sql` once in the existing Supabase SQL Editor. V5.4.2 and V5.4.4 SQL upgrades must already be installed.
3. Upload `index.html`, `manifest.webmanifest`, `sw.js`, `offline.html`, `icon-192.png` and `icon-512.png` into the same staging website directory. Keep `ninety-config.js` and all existing music, sharing and other site assets unchanged. Do not publish SQL files to the public web directory.
4. Open the staging URL over HTTPS and reload every host and player browser. Close old host tabs so older builds cannot keep submitting automatic draws. Confirm the V5.5 label.
5. Test using the checklist below before promoting to production.

For a fresh Supabase database only: use `ninety_master_install_v5.5.sql` instead of the upgrade, then configure Auth, create/allowlist the host and supply the new project URL and public key in the existing config. No existing personal data is included. Do not execute the master SQL against an existing installation.

## Features
- Host control panel: latest call, 90-number progress, patterns awarded, ready/online counts, roster status, pause requests, stale connection warning, shortcuts to Calling, Players, Results, Activity, Settlement, Settings and Family Club; actions reuse the existing game controls.
- Connected Auto Play: existing Supabase schedule and row lock enforce minimum interval and expected call count; browser issues calls only when due, and stops on observed pause, schedule stop, completion or recovery. Auto Play still needs an open, functioning host browser. This is not a background scheduling service.
- Family Club: existing cloud saved teams remain intact and appear as clubs. One-off is default for fresh setup; a saved in-progress club draft is recoverable. Check/uncheck members to set today's attendance without deleting anyone. Minimum two attendees. Edit members permanently with the club editor; one-off games are available. Existing presets and import/export remain. New connected rooms include club label. Historical statistics use phone matching for current club members across the host's retained completed connected games, not historical club attribution. They exclude standalone games, cancelled games and deleted history; shared patterns count per winning member. Statistics are calculated on demand, not continuously.
- Availability-aware winning alerts: existing progress indicators are retained; an additional hint shows one mark away from an available pattern or a locally complete pattern awaiting server confirmation. The existing server remains authoritative for winners.
- Installable PWA: HTTPS, standalone display, icons, install prompt where supported, Safari Add to Home Screen instructions, offline fallback and explicit update check. Navigation is network-first with revalidation; only the static offline page/icons/manifest are stored by the service worker, never private tickets, API responses or game state. Connected games require internet; private URLs are not stored by the worker. Installed launch opens the standard landing page, and existing room/invitation recovery remains necessary. Installation/standalone behaviour varies by browser.

## Test checklist (staging)
- Existing host login, saved teams/presets and existing data; select another club; edit members; sit out then rejoin; duplicate names with different phones; one-off game; refresh during setup; one player blocked; start two+ players in both modes.
- Connected lobby, share invitations, join all, reconnect player, mark valid/invalid numbers, all selected prize patterns, one-mark hint disappears when another player wins, reaction buttons and full-screen animation, audio on iPhone/Android.
- On two host devices, start automatic calling; ensure calls never occur faster than configured interval; pause or stop from other device; reopen/recover, ensure previous timer stops; verify manual calling, closure, final settlement, Grand Finale, same-team replay and history.
- Club leaderboard: compare completed-game count and patterns won against actual retained game results; verify other host cannot request the club.
- Desktop and mobile widths; all control shortcuts, roster statuses, broadcast, game activity, settings and settlement. Test 2, 10 and 50 members.
- HTTPS PWA: install Android/desktop, Add to Home Screen iOS, reopen, verify invitation handling, go offline and retry, test update with game open and after completion.

## Validation performed
36 inline JS blocks and the service worker passed `node --check`; 14 isolated tests of club attendance, host isolation, winning alerts, automatic timer and health panel passed with mock DOM and API state. A full Chromium rendering run was blocked by the environment (ERR_BLOCKED_BY_ADMINISTRATOR). SQL not executed against live Supabase; real mobile/PWA, simultaneous-host and end-to-end financial regression remain pending. Keep staging until those tests pass.

## V5.5.2
Replace index.html and sw.js. Manual update control removed. Browser manages service worker updates; close all old tabs after games finish to activate a waiting worker. No SQL changes.
