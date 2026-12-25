# Sign in through a small service that keeps the Zenmoney token

The site asks for its own login and password. A [service next to the static files](../../server/app.ts) checks them and keeps the owner's Zenmoney token, so a new device needs no token. The browser still exchanges data with Zenmoney directly; the service never sees it.

There is one owner and [one JSON file](../../server/accounts.ts), no database. The token is encrypted with a data key that is stored only wrapped: by the password and by the secret of each session cookie. The file alone does not reveal the token. A new password therefore drops the saved token. The next browser that signs in with a local token saves it again.

After sign-in the token is also in that browser's storage, as before. This is what keeps the app working offline. A local mark opens the app without a connection. On start the app asks the service about the session: a refusal shows the sign-in page and leaves local data and unsent changes in place.

A token of the same Zenmoney account replaces the old one without touching local data. For another account the app asks first.

Set or change the login and password on the server. The command asks for them and does not print the password:

```sh
docker compose run --rm zerro-auth node setPassword.ts
```
