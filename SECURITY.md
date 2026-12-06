# Security Policy

## Supported Versions

Security fixes are applied to the latest `main` branch and latest tagged release for Paper `1.21.8`.

## Reporting a Vulnerability

Please report security vulnerabilities privately via GitHub Security Advisories on this repository (or by emailing `security@softmax.com`). Do not open public GitHub issues for undisclosed vulnerabilities.

## Deployment Hardening

CraftMax exposes an authenticated WebSocket / TLS control endpoint for AI sidecars:

- **Bind address:** Bind the adapter endpoint to loopback (`127.0.0.1`) or a private tailnet/VPC interface. Never expose the unencrypted WebSocket port directly to the public internet.
- **Bearer tokens:** Store adapter tokens in private `0600` files outside the repo. Follow the [reference bearer rotation procedure](connector/README.md): the adapter reads the overlap ring, `connector/credentials.mjs` updates it, and discovery observes the active credential. Verify the new connection and body routes before revoking the old bearer.
- **Claims & moderation:** Helper block mutations are bounded by server-enforced player claims. Sidecar-submitted helper/villager text passes through `OwnerTextGate` and Paper server-side moderation. Server-owned paths are separate: the scripted villager fallback uses Paper moderation without the sidecar gate, and the adapter sends its fixed disconnect resting notice directly.
