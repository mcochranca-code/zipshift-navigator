# Client sign-in with Google and Microsoft

People can keep using ZipShift without an account. The optional **client** account can now be opened with
"Continue with Google" or "Continue with Microsoft" as well as email and password. Staff sign-in
(StaffWorkspace: password + two-step sign-in) is unchanged and never accepts Google or Microsoft.

## Environment variables

| Name | Required | Value |
| --- | --- | --- |
| `APP_BASE_URL` | yes, for either provider | Public origin, no trailing slash. Production: `https://zipshift-navigator.vercel.app` |
| `GOOGLE_OAUTH_CLIENT_ID` | for Google | OAuth client ID (Web application) |
| `GOOGLE_OAUTH_CLIENT_SECRET` | for Google | Its client secret |
| `MICROSOFT_OAUTH_CLIENT_ID` | for Microsoft | Application (client) ID of the Entra app registration |
| `MICROSOFT_OAUTH_CLIENT_SECRET` | for Microsoft | A client secret **value** of that registration |
| `MICROSOFT_OAUTH_TENANT` | no | `common` (default: personal and work/school accounts), `organizations`, `consumers`, or a tenant GUID |

A provider with any missing value is hidden: `GET /api/auth/oauth/providers` lists only configured providers and
the profile screen shows only those buttons. Without `APP_BASE_URL` no button shows.

Optional, shared with the referral-status lookup: `RATE_LIMIT_SALT` (else `RESEARCH_PSEUDONYM_SECRET`) salts the
hashed client address used for rate limiting.

## Redirect URIs (register exactly)

- Google: `${APP_BASE_URL}/api/auth/oauth/google/callback` → `https://zipshift-navigator.vercel.app/api/auth/oauth/google/callback`
- Microsoft: `${APP_BASE_URL}/api/auth/oauth/microsoft/callback` → `https://zipshift-navigator.vercel.app/api/auth/oauth/microsoft/callback`

For local testing with `pnpm dev` (Vite on port 3000 proxies `/api` to 3001), set `APP_BASE_URL=http://localhost:3000` and register `http://localhost:3000/api/auth/oauth/<provider>/callback`.
Preview deployments have their own URLs; set `APP_BASE_URL` per environment and register each URI you use.

### Google Cloud Console

1. APIs & Services → OAuth consent screen: app name, support email, scopes `openid`, `email`, `profile` (non-sensitive).
2. Credentials → Create credentials → OAuth client ID → **Web application**.
3. Authorized redirect URI: the Google URI above. (No JavaScript origin is needed; the flow is server-side.)

### Microsoft Entra admin center

1. App registrations → New registration. Supported account types: **Accounts in any organizational directory and personal Microsoft accounts** (matches `MICROSOFT_OAUTH_TENANT=common`).
2. Redirect URI: platform **Web**, the Microsoft URI above.
3. Certificates & secrets → New client secret; use its *Value*. Secrets expire; note the date.
4. Token configuration → Add optional claim → ID token: **`email`** and **`xms_edov`**.
   Personal Microsoft accounts work without this. A work or school account's email is used only when the token
   says the tenant owns the email's domain (`xms_edov`); without that claim, a work account sees
   "We could not confirm the email on that account" and can use email and password instead.

## How it works

Authorization code flow with PKCE (S256), `state` and `nonce`, server-side, with `fetch` + [`jose`](https://github.com/panva/jose)
for ID-token verification (provider JWKS, RS256 only). Scopes: `openid email profile`. No access or refresh tokens are kept.

1. `GET /api/auth/oauth/:provider/start` creates a random state, nonce and PKCE verifier, stores
   `SHA-256(state)`, the verifier and nonce in `oauth_login_states` (10 minutes, single use), sets the httpOnly,
   `SameSite=Lax` cookie `zipshift_oauth_state` (path `/api/auth/oauth`) and redirects to the provider.
2. `GET /api/auth/oauth/:provider/callback` clears that cookie, requires it to equal the `state` query value
   (stops login CSRF), consumes the stored state once, exchanges the code with the verifier, and verifies the
   ID token: signature, `aud` = client ID, issuer, expiry, and `nonce`.
   - Google issuer: `https://accounts.google.com` (or `accounts.google.com`).
   - Microsoft (multi-tenant): `iss` must be exactly `https://login.microsoftonline.com/{tid}/v2.0` with the
     token's own GUID `tid`; a GUID tenant setting requires that tenant, `consumers` only personal accounts,
     `organizations` excludes personal accounts.
3. Linking rules (`decideOAuthAccount` in `server/oauth.ts`):
   - an existing `(provider, subject)` link signs in to its account;
   - otherwise a **verified** email matching a **client** account links to it and signs in;
   - a matching **staff** account (any role other than `client`, or any active staff membership) is refused;
   - otherwise a new client account is created from the verified email;
   - inactive or locked accounts are refused; an unverified or missing email never links or creates.
4. A normal seven-day client session is started (`startSession`) and the browser returns to
   `/?screen=client-profile&oauth=signed_in` (or `created`). Errors return `&oauth_error=<code>`, which the
   profile shows in plain English or Spanish and then removes from the address bar.

Error codes: `cancelled`, `expired`, `unavailable`, `provider_error`, `email_missing`, `email_unverified`,
`staff_account`, `account_inactive`, `locked`, `rate_limited`.

Rate limit: 20 starts and 20 callbacks per client address per 15 minutes (fixed window kept in
`referral_status_lookup_limits` under separate salted keys, with an in-memory fallback).

Audit (`access_audit`): `OAUTH_LOGIN_SUCCEEDED`, `OAUTH_LOGIN_FAILED`, `OAUTH_ACCOUNT_CREATED`,
`OAUTH_IDENTITY_LINKED`, `OAUTH_STAFF_REFUSED`. Details hold the provider and error code only, never the
provider subject or the email.

Route rules: the three routes are `public` in `server/routePolicy.ts`. Research-only accounts may reach only
`GET /api/auth/oauth/providers` (public list); start and callback answer 403 for them.

## Date of birth

Email sign-up requires a date of birth (it is validated, not used for any decision). Google and Microsoft do not
share it with these scopes, so OAuth sign-up does not block on it: the account is created with
`client_profiles.date_of_birth = NULL`, `GET /api/profile` returns `needsDateOfBirth: true`, and the profile
shows a date-of-birth field until it is saved once (`PUT /api/profile` with `dateOfBirth`, same validation as
register; it only fills an empty value).

## Passwords

Accounts created with Google or Microsoft get an unusable password hash (`oauth-only:…`), so email + password
sign-in fails for them until the person uses "Forgot password?" to set one. A person who first made a password
account and later uses Google with the same verified email gets the identity linked and can use either way.
