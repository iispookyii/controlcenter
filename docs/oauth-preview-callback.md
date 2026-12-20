# Google sign-in on an Arena Preview branch

**What this covers:** the `redirect_uri_mismatch` you see when signing in on
`https://controlcenter-git-arena-<branch>-iispookyii.vercel.app`.
This is separate from the Exam/Membership prototype — it is about staff
sign-in only, and it changes nothing for students.

**Production is not touched by any step in this file.** Production keeps using
`https://controlcenter.acti.ph/api/google/callback`.

---

## 1. Why it happens

`api/auth.js` sends Google the callback for the host that is actually serving the
page. A Preview host gets its own callback, so the login cookie (`cc_oauth_state`,
`Path=/api/google/callback`) and the callback stay on the same host.

Google only accepts a callback that is registered on the OAuth **Web application**
client. Until the Preview callback is in that list, Google answers
`redirect_uri_mismatch` before it ever reaches the code.

Two layers therefore have to agree:

| Layer | Where | What it must say |
| --- | --- | --- |
| Code | `api/auth.js` → `googleCallbackUri()` | the host is in the allowed list, so the callback is `https://<host>/api/google/callback` |
| Google | OAuth client → **Authorized redirect URIs** | exactly `https://<host>/api/google/callback` |
| Vercel | Project → Settings → Environment Variables → **Preview** | `GOOGLE_OAUTH_REDIRECT_URI` = the same callback, if you want it fixed per environment |

## 2. What is already done in the repository

- `controlcenter-git-arena-515fd9af-controlcenter-iispookyii.vercel.app` is in the
  allowed-host list of `api/auth.js` (commit on branch `arena/515fd9af-controlcenter`).
- A test covers it: `tests/google-oauth.test.js` → "a Preview branch host uses its
  own callback, and only a known host is accepted". It also proves an unknown
  branch host is refused with `400` instead of being guessed.
- The sign-in itself is never tried from the server in the sandbox: no Google
  request is made here.

## 3. The step that only you can do (Google Cloud Console)

1. Open **APIs & Services → Credentials** in the *same* Google Cloud project that
   holds `GOOGLE_OAUTH_CLIENT_ID`.
2. Open the **Web application** client `controlcenter-web` (the one whose ID is in
   Vercel as `GOOGLE_OAUTH_CLIENT_ID`). Do not create a second client — a new
   client would need its own secret and would break production if you swapped it.
3. Under **Authorized redirect URIs → Add URI**, add exactly:

   ```
   https://controlcenter-git-arena-515fd9af-controlcenter-iispookyii.vercel.app/api/google/callback
   ```

   No trailing slash, no query string, `https` only.
4. **Save**. Google's change can take a few minutes to apply.
5. Keep `https://controlcenter.acti.ph/api/google/callback` in the same list. It is
   the production callback and removing it breaks the live sign-in.

## 4. The step in Vercel (Preview only)

1. **Project → Settings → Environment Variables**.
2. If `GOOGLE_OAUTH_REDIRECT_URI` exists for **Production only**, leave it alone.
3. Add it for **Preview** — scoped to the branch
   `arena/515fd9af-controlcenter` — with the same callback as step 3 above.
   Leaving it unset also works: `api/auth.js` then derives the callback from the
   request host, which is why the host list exists.
4. `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` must already exist for
   Preview; without them the route answers
   `503 Google sign-in is not configured for this site.`
5. Redeploy the branch so the new variables are picked up.

## 5. How to check that it worked

1. Open the stable branch URL (not a unique deployment URL):
   `https://controlcenter-git-arena-515fd9af-controlcenter-iispookyii.vercel.app`
2. Press sign-in. The Google screen must come up **without** `redirect_uri_mismatch`.
3. After choosing the account you land back on the same host, and
   `#/dashboard` opens with the menus your account is allowed to see.
4. If you still see the mismatch, the callback in Google does not match
   byte-for-byte: check for `http` vs `https`, a trailing `/`, or an extra
   `www.`/unique-deployment host.
5. Two traps in the Google form itself:
   - **"Duplicate redirect URIs are not allowed"** means Save was refused, so the
     correct row was never stored. Delete the extra row, keep one, then Save and
     wait for the confirmation. A refused Save looks identical to a saved one when
     you come back later.
   - The input is a single scrolled line, so a correct URI and a cut-off URI look
     the same. Click the row, press `Ctrl+A`, `Ctrl+C`, and paste it somewhere
     plain to read the whole value.
6. If the saved row is definitely correct and Google still refuses, the app is
   probably using a **different client** than the one being edited. Open
   `/api/auth/google/start` on the Preview host and read `client_id=` in the
   address bar; it must be the client in the Console project whose redirect list
   you just changed.

## 6. If something goes wrong

- **Rollback on Google:** remove only the Preview callback from the authorized
  list. Production's callback is a separate row and stays.
- **Rollback in Vercel:** delete the Preview-scoped `GOOGLE_OAUTH_REDIRECT_URI`.
  The code then falls back to the request host.
- **Rollback in code:** the branch host line in `api/auth.js`. Removing it makes
  Preview sign-in answer `400 This sign-in address is not configured for Google
  OAuth.` instead of trying.
- Every Preview callback that is registered is one more accepted redirect for that
  client. After a branch is merged or dropped, remove its callback from Google so
  the list does not grow forever.

## 6b. Plan B: a dedicated Preview client

Use this when the branch callback is saved in the Console and Google still answers
`redirect_uri_mismatch`. At that point the app is using a different client than the
one being edited, and no amount of editing the old client will help.

1. In the **same** Google Cloud project, **Create credentials → OAuth client ID →
   Web application**, name it e.g. `Control Center Preview`.
2. Its Authorized redirect URIs: the branch callback(s) only, one row each. No
   JavaScript origins are needed — this client is used by the server, not the
   browser SDK.
3. In Vercel → Settings → Environment Variables, add **both** of these for
   **Preview**, scoped to the branch `arena/515fd9af-controlcenter`:
   `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` (Sensitive).
   A branch-scoped entry wins over the project-wide one, so the branch uses the new
   client while every other environment keeps the old one.
4. Redeploy the branch. `GOOGLE_OAUTH_REDIRECT_URI` for this branch is already set,
   so the callback no longer depends on host detection.
5. Production keeps the project-wide client and is untouched; the consent screen is
   shared because both clients live in the same project, so no re-verification.

**Rollback:** delete the two branch-scoped variables and redeploy. The branch falls
back to the project-wide client and behaves exactly as it did before.

## 7. What is deliberately not done

- No Google Cloud project, client or consent-screen change from this session.
- No production environment variable touched.
- No new OAuth client, scope or test-user change.
- Student sign-in does not exist and is not implied by any of this: the Student
  view in Exam/Membership is a staff-side preview with demo data.

---

## 3. One callback for every ACTI address (2026-12-20)

`membership.acti.ph` and `examapp.acti.ph` are the same deployment as
`controlcenter.acti.ph` under other names. Asking each name for its own callback
meant a new Authorized redirect URI in Google Cloud every time, and until one was
added the address answered:

```
{"error":"This sign-in address is not configured for Google OAuth."}
```

That is gone. `api/_oauth.js` now gives every `*.acti.ph` address **one**
callback — `https://controlcenter.acti.ph/api/google/callback` — and writes the
sign-in cookies (the nonce and `cc_sid`) for the shared domain `.acti.ph`, which
the browser sends to every ACTI subdomain. The signed `state` carries the
address the visitor started from, so after the round trip they are handed back to
`https://membership.acti.ph/dashboard.html…`, already signed in. Students work
the same way: their session travels in the URL fragment, so it needs no cookie at
all.

**What this changes on the Google side: none.** The only redirect URI that has
to stay registered is the production callback above. The `examapp` and
`membership` entries can stay or be removed — nothing asks for them any more.

| Address | Callback sent to Google | Cookie domain |
| --- | --- | --- |
| `controlcenter.acti.ph` | `https://controlcenter.acti.ph/api/google/callback` | `.acti.ph` |
| `membership.acti.ph` | the same one | `.acti.ph` |
| `examapp.acti.ph` (or any future `*.acti.ph`) | the same one | `.acti.ph` |
| Preview `…vercel.app` branch | its own `/api/google/callback` | host only (unchanged) |

Preview hosts are not inside `.acti.ph`, so they keep the per-host callback of
section 1: their own URI still has to be registered for branch sign-in.

Two optional environment variables, both with the right defaults:
`AUTH_CANONICAL_HOST` (`controlcenter.acti.ph`) and `AUTH_COOKIE_DOMAIN`
(`.acti.ph`). `GOOGLE_OAUTH_REDIRECT_URI`, when it is set, still wins.

**Signing out** clears both the shared cookie and any host-only one left by an
older build, so one browser answers to one session.

Tests: `tests/google-oauth.test.js` → "membership.acti.ph signs in through the
one registered callback and the shared domain cookie", "a sign-in that finishes
on the callback host hands the visitor back to their own address, signed in",
"signing out on any ACTI address clears the shared session cookie".
