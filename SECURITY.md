# Security Policy

## Project status and supported code

`@lingwuxin/dsh-superagent-dingtalk` is a community-maintained, unofficial, experimental plugin. It has no long-term-supported release line and no guaranteed response or remediation SLA. Use a reviewed revision and follow the default branch and [CHANGELOG.md](CHANGELOG.md) for actual changes. This policy does not assert that an npm package has been published.

The intended host is a local dsh-superagent revision with the matching experimental `SourceRegistry` contract. Security review must include that host revision, the built plugin artifact, and deployment configuration; a version-range match alone does not establish compatibility.

## Report a vulnerability

Prefer a [private GitHub Security Advisory](https://github.com/Lingwuxin/dsh-superagent-dingtalk/security/advisories/new) for this repository. Give the maintainer time to investigate and coordinate disclosure before publishing exploit details.

Include:

- The affected commit or artifact digest, host revision, Node.js version, and operating system.
- A minimal reproduction or proof of concept and the security impact.
- The affected boundary, such as secret-file handling, staffId authorization, group/direct scope, callback parsing, dependency handling, or outbound replies.
- Suggested mitigation, if known.

**Never include a real AppSecret, access token, private key, private message content, or unnecessary personal data.** Redact identifiers and use test credentials. If private reporting is unavailable, use [GitHub Issues](https://github.com/Lingwuxin/dsh-superagent-dingtalk/issues) only to request a private contact channel; do not post vulnerability details or secrets there.

## Deployment security model

### AppSecret and host state

- Store the AppSecret as the only sensitive value in an **absolute-path, owner-only regular file**, normally mode `0600` on POSIX. Source settings store the path, not the secret value.
- POSIX builds reject group/other permission bits and symbolic links. On Windows, apply an equivalent owner-only ACL and protect the file and its parent directories.
- Do not place secrets in `cordis.patch.yml`, repository files, environment dumps, Tickets, issues, logs, screenshots, or shell history.
- Restrict host state, logs, databases, backups, and copied checkouts to the dedicated operator account. Message text and metadata can be persisted by the host even when the AppSecret is not.
- Rotate credentials in DingTalk after suspected exposure, preserve owner-only permissions, and verify Stream/OpenAPI health after rotation.

### Authorization and scopes

- Only manually configured `staffId` values may originate work. Treat group discovery as untrusted metadata, not as an allowlist decision.
- Keep direct messages disabled unless required. Select each allowed group explicitly and review both the group list and staffId allowlist after upgrades.
- There is no automatic group-member enumeration or roster synchronization. Removing members in DingTalk does not remove their staffId from this Policy.
- A saved group or direct conversation is also an outbound reply boundary. Remove obsolete groups and credentials, and review pending replies before changing identities.
- Incoming text, nicknames, conversation titles, and callback metadata are untrusted input. Authorization depends on the configured Source scope and staffId Policy, not display names or message claims.

### Process and dependency isolation

The plugin executes in the DeepSeek Harness process with that process's operating-system permissions. It is not a sandbox. Follow dsh-superagent's isolation guidance: use a dedicated profile and, where appropriate, a dedicated OS account containing only the agent's credentials. Keep the dsh-superagent SourceRegistry host, DeepSeek Harness, Node.js, `dingtalk-stream`, `zod`, and transitive dependencies reviewed and up to date.

## Known limitations relevant to risk decisions

- Only the current text message is available as Thread context; no history is recovered.
- Media, automatic member enumeration, and original-message deep links are not implemented.
- Outbound robot sends have no general idempotency key. A retry after an ambiguous network failure can duplicate a reply, so exactly-once delivery is not guaranteed.
- Text and sender allowlisting do not constrain what an otherwise-authorized host agent can do with its configured tools. Apply the host's own execution Policy and operating-system isolation.

## Coordinated disclosure

Do not test against another organization's DingTalk tenant, disrupt production conversations, or access data beyond what is necessary to demonstrate an issue. Use your own test tenant and robot. Public disclosure should omit live credentials and unnecessary user or conversation identifiers, whether or not a fix is available.
