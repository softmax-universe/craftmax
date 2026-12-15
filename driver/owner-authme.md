# Opt-in test-owner AuthMe binding

`joinOwner` remains an ordinary offline-mode Mineflayer join unless `authMe` is
explicitly supplied. This is a Minecraft test-owner binding, not a gateway,
Softmax sign-in, link service or production password manager.

```js
await joinOwner({host:'127.0.0.1', port:25565, username:'Owner', authMe:{
  stateDir:'/private/test-owner-authme', // create parent first; final dir is 0700
  registerPrompt:'Please, register to the server with the command: /register <password> <ConfirmPassword>',
  loginPrompt:'Please, login with the command: /login <password>',
  registerSuccess:'Successfully registered!',
  loginSuccess:'Successful login!',
  timeoutMs:30_000,
}});
```

Required invariant: configure the exact plain-text system messages for your owned
AuthMe server (including any prefix/localization); player chat and partial matches
never trigger commands. Only an exact configured registration prompt may generate
a random 120-bit password. A login prompt uses only the stored password; no file
means `name belongs to another player`, never a guessed or replacement password.
A join resolves only after both spawn and the matching authentication success.
Sessions/auto-login are deliberately not inferred as authentication: disable them
for this test binding or the bounded authentication wait fails closed.

State is SHA-256 keyed by `[lower(host), port, lower(player)]`; changing an address
alias does not transfer credentials. The private state directory must be owned by
the current Unix UID and exactly 0700. Passwords are exclusive-created 0600 regular
single-link files; unsafe modes, symlink path components, hardlinks and malformed
content are refused, not repaired. Keep the parent directory under your control.
No credential is put in argv or diagnostics; do not add packet/chat loggers around
this binding. Server operators must likewise keep AuthMe command filtering enabled.
Failed joins destroy the owned socket and clear prompt/spawn/deadline listeners.
No authentication command is retried on a duplicate prompt.

Acceptance (no inference/model spend):

```
node --test driver/test/owner-authme.test.mjs driver/test/owner-physics.test.mjs
npm --prefix driver run typecheck
CRAFTMAX_OWNER_PAPER=1 node --test driver/smoke/owner-authme-paper.test.mjs
```

The physical test owns a fresh loopback-only Paper 1.21.8 build 60 world with
checksum-pinned AuthMe 5.6.0, registers, disconnects, logs in with the same file,
checks private permissions, then deletes only its own password and requires the
named login refusal. It stops its child server and removes its private fixture.
This does not qualify gateway linking, helper classes, moderation or other slices
of `docs/ideas/owner-cogent-link.md`.
