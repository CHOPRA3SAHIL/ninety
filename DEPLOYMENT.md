# NINETY V4.0 — Supabase connected pilot

This is a partial integration of the actual V3.2 source. Use a new Supabase project and a staging folder on GitHub Pages. It is not a production release and must not be used for real-money games until independently tested. No Python server or Edge Function deployment is required for this pilot.

## Files
- `index.html`: V3.2 application with Supabase host login, guest authentication, room joining and existing Live Connect API adapted to RPC.
- `ninety-config.js`: public configuration, placeholders to replace.
- `setup.sql`: database schema, private tables, grants, allowlist and transaction-locked functions.
- `DEPLOYMENT.md`: this guide.

## Setup
1. Open https://supabase.com/dashboard, sign in, create a new project (NINETY). Choose a nearby available region, set a strong database password and store it privately. The database password is not the game host password.
2. In SQL Editor, create a new query, paste the entire `setup.sql`, and Run. If any error occurs, stop and correct it; do not proceed with an incomplete schema.
3. Under Authentication > Users, Add user > Create new user. Enter your email and a unique strong password, and confirm the email if the dashboard offers that option. This is your host login.
4. In SQL Editor run this separately, replacing the example email with your actual host email (escape apostrophes if necessary):
   ```sql
   insert into ninety_private.hosts(id)
   select id from auth.users
   where email = 'YOUR_EMAIL' and is_anonymous is false
   on conflict do nothing;
   select count(*) from ninety_private.hosts;
   ```
   Confirm that exactly one intended host was added.
5. In Authentication settings (Sign In / Providers or equivalent), enable Email/password and Anonymous sign-ins; disable public email signups if possible while keeping anonymous sign-ins functional. Test both. Configure CAPTCHA/rate limits before any public release; the pilot does not supply a CAPTCHA token, so enabling a mandatory CAPTCHA will require frontend integration. The host allowlist blocks unapproved accounts even if registration is enabled. Set Site URL to your staging GitHub Pages URL.
6. From Connect or Settings > API Keys, copy Project URL and publishable key (legacy anon key also works). Edit `ninety-config.js`. NEVER copy service_role, secret key, DB password or host password into the frontend. Only the public URL and public key belong there.
7. In your existing `ninety` GitHub repository, create a folder `v4-test` and upload `index.html` and `ninety-config.js` into it. Do not upload setup.sql or this guide to the public site; keep them locally. Keep your V3.2 root index unchanged. Use the existing Pages publishing branch/folder. If Pages publishes /docs, put v4-test under /docs. Open https://chopra3sahil.github.io/ninety/v4-test/ after deployment (adjust if your Pages URL differs).
8. Music paths are relative in the legacy app. For staging, music may need a copy of your existing music folder or a configured published URL; do not delete the original music files.

## First test (virtual points only)
- Click Host Game, enter your email/password. Verify a non-allowlisted account cannot create a room.
- Select Classic Play · Connected (formerly Live Connect). Configure 2–3 test players and only ordinary Tambola patterns. Disable mini-games/special rewards for this pilot. Create the game and select Connect & share tickets in Live Game. A six-digit room code and each player's private invitation should appear.
- Share each person's invitation privately or use the existing direct ticket links. On a separate phone/browser, enter the room code plus private invitation. The first successful guest session binds that invitation. Verify another browser cannot reuse it. If a player clears browser storage or changes device, there is no transfer UI yet; create a fresh test room.
- Call numbers on the host; players should see them within the existing ~1.8s polling interval plus network time. Mark only called numbers, submit a valid pattern claim, try an invalid one, and test a duplicate claim. First valid claim processed wins; ties are not implemented. Close claims and confirm new draws and claims fail. Grand Finale remains the existing host-generated/shareable snapshot, not automatically pushed.
- Test reconnect, browser refresh, two separate guest identities, invalid room/invitation, unauthorised RPC, expiration, and no future deck access. Inspect the database privately. Do not expose any private tokens or phone numbers in screenshots.

## Scope and limitations
- Source-derived existing standalone Smart/Classic gameplay remains; hosting new standalone games in this build requires internet authentication. Keep V3.2 as a separate offline fallback. The standalone logic is still client-side and not protected from inspection or tampering.
- Classic connected random deck and first-valid-claim verification use PostgreSQL functions; polling replaces Python. Supabase Realtime broadcast, synchronised start/pause, live lobby/presence, cloud settings/history, automatic finale delivery, connected Smart Play, persistent marks across devices, host password recovery UI, open rooms/host approval, recovery/transfer, and cloud prize settlement are NOT implemented. Existing mini/special features remain local and are not centrally verified. Financial ledger remains local. No claim of server-side ticket generation: host generates tickets, database validates shape and locks them.
- SQL has not been executed against an actual Supabase/Postgres instance here. JavaScript syntax checks only plus any separately reported browser smoke tests. No production security review; do not use for real money. SQL assumes the standard Supabase auth schema and Postgres functions.
- Private invitations are UUIDs (not short PINs) to avoid guessing. Room codes are identifiers, not credentials. Direct legacy URLs include encoded ticket details (including phone and token), so share privately. Do not rely on obscurity for security. Anonymous identities can be abused; configure appropriate limits and add CAPTCHA before public use. Local host data and old repository commits are not made private by the new login; rotate any reused legacy password and keep public repository history in mind.
