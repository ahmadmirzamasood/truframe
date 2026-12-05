# Vercel integration setup (owner)

Publishing to Vercel uses a **Vercel integration** that users install on their own account or team. They own the site and pay for it. Until the integration exists, the code runs against an in-memory Vercel (`packages/integrations/src/vercel/mock.ts`).

## Create the integration

In Vercel, open Integrations → Integration Console → **Create** and choose a connectable account integration. Make one for staging and one for production.

| Field | Value |
|---|---|
| URL slug | Your choice; it becomes `VERCEL_INTEGRATION_SLUG` |
| Redirect URL | `https://<app host>/api/integrations/vercel/callback` |
| Access tokens | Issue only short-lived access tokens |
| Scopes | **Project: read and write**, **Deployment: read and write**, **Integration configuration: read and write**. Nothing else |

## Secrets

The publishing code reads these. Set all three as Workers secrets on the web app and on the jobs worker, which also needs the same `INTEGRATIONS_KEY`; never commit them or paste them into a chat. The client secret gives access to every account that installed the integration.

| Name | Value |
|---|---|
| `VERCEL_INTEGRATION_CLIENT_ID` | The client ID |
| `VERCEL_INTEGRATION_CLIENT_SECRET` | The client secret |
| `VERCEL_INTEGRATION_SLUG` | The URL slug |

## Check it for real

Use a test account, and remove its projects afterwards:

1. Publish without GitHub. The address ZeroCanvas shows must open in a private window.
2. Publish with GitHub. The user must first install **Vercel's own GitHub app** on the repository. Vercel's docs don't say what error comes back when it is missing, so note it.
3. Remove the integration in Vercel, then publish. ZeroCanvas must ask the user to connect again.
