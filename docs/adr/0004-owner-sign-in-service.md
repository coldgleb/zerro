# Sign in through a small service that keeps the Zenmoney token

The site asks for its own login and password. A small [service](../../server/app.ts) checks them and keeps the owner's Zenmoney token, so a new device needs no token. The browser still exchanges data with Zenmoney directly; the service never sees it.

There is one owner and [one JSON document](../../server/accounts.ts), no database. The token is encrypted with a data key that is stored only wrapped: by the password and by the secret of each session cookie. The document alone does not reveal the token. A new password therefore drops the saved token. The next browser that signs in with a local token saves it again.

After sign-in the token is also in that browser's storage, as before. This is what keeps the app working offline. A local mark opens the app without a connection. On start the app asks the service about the session: a refusal shows the sign-in page and leaves local data and unsent changes in place.

A token of the same Zenmoney account replaces the old one without touching local data. For another account the app asks first.

On Vercel the service is [one function](../../api/[action].ts) and the document lives in [private Blob storage](../../server/blobStore.ts). Production and previews keep separate documents. Every write names the version it was based on, so two devices cannot overwrite each other's change. The free plan allows few writes. A session is therefore extended at most once a day, and failed logins are counted in memory instead of storage. A firewall rule of the project limits requests to `/api/` across instances.

The first login and password are set on the sign-in page with the `SETUP_CODE` environment variable. To change them, delete `production/account.json` in the project's storage and set them again. [Deployment](../agents/deployment.md) lists the project settings.

The [Docker setup](../../compose.yaml) runs the same service over [a file](../../server/fileStore.ts). There a command asks for the login and password and does not print the password:

```sh
docker compose run --rm zerro-auth node setPassword.ts
```
