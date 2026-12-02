# Wallet users

Merged to `main` on 2026-12-01. One part is not proven on chain yet: see "What is not proven".

## What changed

Before, the daemon copied for its own mirror accounts, whose keys it holds. Now a person can sign in with the QoreX wallet and be copied from their own account:

- They follow the traders they choose, at most two at a time (`tradersPerUser` in the config, default 2).
- The daily budget (`policy.dailyCap`) is per followed trader: each trader has their own cap. Taking a trader off gives none of that spend back while the daemon stays up.
- The daemon holds no key of theirs. The user signs one authz grant in QoreX: the relayer account may send `/qorechain.amm.v1.MsgSwapExactIn` for them. The daemon copies by having the relayer broadcast `MsgExec` around a swap whose sender is the user. The relayer pays the fee.
- The user takes the grant back from the dashboard or from QoreX at any time. The daemon checks the grant on chain before every copy and skips with rule 1, `no-permission`, when it is gone.

The mirror accounts and the operator routes behind `X-QoreCopy-Token` work as before, next to the wallet users.

## The flow

1. `POST /auth/challenge {address, site}` returns an id and a one-time message: the site's name, the address, the chain id, a random nonce, the time. Good for five minutes, used once. The web app sets `site` from its own host.
2. The page asks QoreX to sign it (`signArbitrary`).
3. `POST /auth/session {id, address, signature}` checks the signature with `@qorechain/qoresign` against the keys the chain holds for that address, and returns a session token good for 24 hours.
4. The web app keeps the token in an httpOnly cookie and forwards the user's requests to the daemon. Page scripts never see the token.
5. `GET /me` returns the address, the limit, the relayer, the grant the chain holds now, and the grant and revoke messages ready for `signAndBroadcast`.
6. `POST /me/follows {trader}`, `DELETE /me/follows/:trader`, `POST /me/follows/:trader/stop|start`.

`GET /auth/config` is public: chain id, whether sign-in is on, the relayer, the limit.

## Running it

The daemon needs `RELAYER_MNEMONIC` in its environment, and the relayer needs QOR for fees. Without it the daemon starts, says so, and refuses `POST /me/follows` with 503.

`QORECOPY_INSECURE_LOGIN=1` makes sign-in accept any signature. It is for local development without a wallet. The daemon refuses to start with it on a chain that is not a testnet or with `NODE_ENV=production`, and the dashboard shows a "dev sign-in" tag while it is on. Never set it on a machine other people can reach.

The web app no longer needs `QORECOPY_TOKEN`.

## What is not proven

Nothing below has run on the live network, because no test account on the development machine held QOR.

| Claim | How to prove it |
|---|---|
| The chain lets the relayer execute a user's swap under the grant, hybrid signed | `node --env-file=.env.local scripts/spike-authz.ts fund`, then `grant`, `show`, `try-swap`, `revoke`. The relayer must hold a few QOR. `try-swap` prints ACCEPTED or REFUSED with the chain's reason |
| QoreX signs this grant when a web page asks | Sign in on the dashboard with QoreX on the testnet and press "Allow copying". The QoreX docs say it refuses grants of `MsgGrant` and `MsgExec`; they do not name the swap message |
| QoreX sign-in verifies | Press "Connect QoreX". An account that has never sent a transaction has no registered key and is refused |

If the chain or QoreX refuses the grant, the fallback is a deposit account per user, held by the daemon. The code keeps the two kinds of payer apart (`Follower.mirror` is null for a wallet user), so that change stays inside the hand.

## Limits to state in the threat model

- The grant names one message type and an end date, 30 days from signing. It has no amount limit. With it the relayer can swap any amount of the user's tokens in any pool. It cannot send them to another account. The copy size and the daily budget are the daemon's code.
- A host that holds the relayer key can therefore trade a user's balance badly on purpose. Mirror accounts had the same exposure, limited to what was deposited.
- Sessions survive a restart: the daemon keeps the SHA-256 of each token in `data/sessions.json`, never the token. They expire after 24 hours. What users follow is in `data/follows.json`.
- The sign-in message names the site. A wallet user asked to sign it on another page can see the mismatch; nothing forces them to look.
- `GET /followers` lists the mirror pairs only. `GET /copies` and its stream still show every copy with the paying address. The chain shows the same, but a hosted deployment should decide whether to.
- One relayer signs for every wallet user, one transaction at a time. Many users on one trader are served one block apart.
- The relayer pays the fee of every wallet copy. Nothing limits how many accounts one person signs in with.
- Budgets are in memory: a restart gives every account a new daily budget.

## Before a hosted deployment

- The browser reads the daemon through the web app (`/api/daemon`), so the daemon can stay on 127.0.0.1. That proxy has no cap on open streams yet.
- Serve the web app over HTTPS, so the session cookie is marked secure.
- Rate limit `POST /auth/challenge` at the proxy.

## Also fixed here

Found in review of the follow feature on `main`:

- The daemon copied old swaps at every start and after every follow, because the eye replays the latest page of swaps. A pair now copies only swaps in a block after it was created.
- An unfollow did not stop a copy already queued.
- Two follows at the same moment could lose a pair on disk or follow a trader twice.
- The follows file is now written whole and renamed, and entries the daemon cannot act on are dropped and named.
- Copy record ids could collide.
