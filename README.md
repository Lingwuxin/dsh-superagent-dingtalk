# @lingwuxin/dsh-superagent-dingtalk

**English** | [简体中文](README.zh-CN.md)

A community DingTalk Stream Source plugin for dsh-superagent. It receives text messages sent to an enterprise internal robot, applies the host's Source and Policy flow, and sends concise Markdown replies to the originating group or direct conversation.

> **Community, unofficial, and experimental.** This project is maintained by Lingwuxin. It is not an official DeepSeek Harness, DeepSeek, DingTalk, or Alibaba product, and it is not endorsed by those organizations. See [NOTICE.md](NOTICE.md).
>
> This repository does **not** claim that the package has been published to npm or that a live DingTalk end-to-end test has passed. Use the local-checkout installation below unless you have separately verified a published artifact.

## Identity and host compatibility

| Item | Value |
| --- | --- |
| Package name | `@lingwuxin/dsh-superagent-dingtalk` |
| Cordis plugin ID | `dsh-superagent-dingtalk` |
| Source kind | `dingtalk` |
| Repository | <https://github.com/Lingwuxin/dsh-superagent-dingtalk> |
| License | MIT; see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) |

This is an add-on, not a standalone bot and not a replacement for dsh-superagent. Install it into the same dedicated DeepSeek Harness profile that runs dsh-superagent.

**The compatible host is a local dsh-superagent revision providing the matching experimental `SourceRegistry` / `SourceKind` contract.** That contract is internal and experimental, not a stable public DeepSeek Harness plugin SDK. This repository carries only the minimal structural host types it needs; it does not bundle the host implementation. A DeepSeek Harness version satisfying `engines.dsh` alone does not guarantee that dsh-superagent's internal Source contract is compatible. Review and externally load-test the built plugin against the intended local host revision before upgrading either component.

The package metadata currently requires Node.js `^22.19.0 || >=24.0.0` and declares its DeepSeek Harness range in `package.json`. pnpm is used for development and building.

## What it does

- Opens a DingTalk robot **Stream** connection; a public callback URL is not required for this receiving mode.
- Accepts non-empty **text** callbacks for the configured `robotCode`.
- Listens only to explicitly configured group conversations, and optionally to direct messages.
- Treats group callbacks as mentions: DingTalk's robot Stream delivers group messages when the robot is mentioned. The plugin does not read unaddressed group traffic.
- Uses a manually maintained **staffId allowlist** in the host Policy. An empty allowlist authorizes no one to originate work.
- Discovers recently seen group conversations for a settings dropdown without granting those groups access.
- Provides only the triggering message as Thread context and sends group/direct replies as DingTalk Markdown text.
- Reconnects the Stream when needed and rereads credentials as they change. Access tokens for outbound OpenAPI calls are cached in memory.

## Install from a local checkout

First install and configure dsh-superagent in a dedicated profile, following that host's deployment guide. The examples below use the profile name `superagent`; substitute your actual profile name.

DSH installs plugins with `dsh plugin add`. For a source checkout, build it and pass a `link:` package spec so installation does not depend on an npm release:

```sh
git clone https://github.com/Lingwuxin/dsh-superagent-dingtalk.git
cd dsh-superagent-dingtalk
pnpm install
pnpm build
dsh plugin --profile superagent add "link:$PWD"
```

The profile-qualified command is the explicit form of `dsh plugin add`; it avoids accidentally installing into another profile. The bundle's `cordis.patch.yml` declares the Cordis plugin ID `dsh-superagent-dingtalk`. Do not add a second entry with the same ID.

Restart the dedicated profile after installation if it is already running, then open its Superagent panel. Confirm that **Settings → Sources → DingTalk** exists before entering credentials. Never put the AppSecret itself in `cordis.patch.yml`, Source settings, Tickets, issues, or shell history.

## Configure DingTalk

### 1. Create and publish the robot app

In the DingTalk developer console:

1. Create an **enterprise internal app** and add a robot.
2. Select **Stream** as the robot's message-receiving mode.
3. Grant the permissions required to receive robot messages and send group/direct robot messages.
4. Publish the app version and add the robot to the conversations you intend to use.

Keep the app's Client ID (AppKey), AppSecret, and Robot Code available. The host also needs outbound network access to the DingTalk Stream service and `https://api.dingtalk.com`.

### 2. Store the AppSecret in a 0600 file

Only the **absolute path** of the secret file belongs in Source settings. On POSIX systems, create a regular owner-only file. For example, replace `/home/me` and the state directory with paths appropriate for the dedicated host account:

```sh
install -d -m 700 /home/me/.dsh/state/superagent
install -m 600 /dev/null /home/me/.dsh/state/superagent/dingtalk-client-secret
printf 'DingTalk AppSecret: '; IFS= read -r -s secret; printf '\n'
printf '%s' "$secret" > /home/me/.dsh/state/superagent/dingtalk-client-secret
unset secret
```

The POSIX reader rejects group/other permission bits, non-regular files, empty or oversized files, and symbolic links. Use `chmod 600` on an existing secret file when appropriate. On Windows, configure an equivalent owner-only ACL; the POSIX mode-bit check does not replace Windows access control.

The plugin reads the AppSecret from this file for Stream authentication and outbound token requests. It stores the file path in the channel address, not the secret value, and does not intentionally write the secret to Tickets or logs. Protect the file, its parent directories, host state, and backups as sensitive data. Rotate the AppSecret in DingTalk if disclosure is suspected.

### 3. Fill in the Source settings

Open **Settings → Sources → DingTalk** and configure:

| Field | Required | Value |
| --- | --- | --- |
| Client ID (AppKey) | Yes | The enterprise internal app's AppKey |
| Client Secret file | Yes | Absolute path of the owner-only AppSecret file |
| Robot Code | Yes | The published robot's Robot Code |
| Chats | For groups | The explicit allowlist of group `conversationId` values, with optional display names |
| Direct messages | No | Off by default; enable independently if allowlisted users may originate work in direct chat |

Save the settings and check that the DingTalk Source reaches the ready/connected state before discovering groups.

### 4. Discover and explicitly select each group

For every target group:

1. In that DingTalk group, **mention the robot once** with a text message.
2. In **Settings → Sources → DingTalk → Chats**, choose **Refresh discovered chats**.
3. Select the returned conversation from the **Choose a discovered chat** dropdown; manual `conversationId` entry is not normally needed.
4. Save the row. Add or correct the optional display name if useful.

Discovery only remembers a callback's conversation ID, title, and last-seen time so the settings UI can offer a label. **Discovery is not authorization and does not widen receiving access.** A group becomes listened to only after its conversation is selected and saved. Direct messages are not added to the group discovery list.

### 5. Allow individual staff IDs

Open **Policy → On each Source → DingTalk** and add the DingTalk `staffId` of every person allowed to originate work. Display names are optional labels; the `staffId` is the authorization identity.

- Group request: an allowlisted person mentions the robot in a configured group.
- Direct request: an allowlisted person messages the robot directly, and **Direct messages** is enabled.
- An unlisted sender, an unconfigured group, a disabled direct-message scope, or a disabled Source cannot originate work through this plugin.
- There is **no automatic member enumeration or roster synchronization**. Review and maintain the staffId allowlist manually. Removing a group or disabling direct messages also prevents new replies to addresses outside the current receiving scope.

## Message behavior and current limits

### Text only

Inbound callbacks must have `msgtype: "text"` and non-empty text. Other message types are ignored. Outbound acknowledgements, notices, and replies use DingTalk's `sampleMarkdown` message type for the original group or the original direct-message sender.

Outbound text is deliberately concise:

- At most **100 word-like segments**, measured with `Intl.Segmenter('zh', { granularity: 'word' })`.
- At most **5000 UTF-8 bytes** of Markdown text.
- Over-limit messages are rejected rather than split into multiple DingTalk messages.

The host's own prompt and message-size limits still apply. Markdown support does not imply support for attachments or media.

### No history, media, automatic members, or deep links

This version intentionally has a narrow adapter:

- **No chat history:** it does not query or recover conversation history, including messages missed while disconnected. Assessments receive only the current triggering message, marked `current_message_only`.
- **No media:** images, files, audio, video, and other non-text callbacks are not processed; the adapter does not download or upload media.
- **No automatic member enumeration:** group membership cannot populate or synchronize the Policy allowlist.
- **No message deep links:** callbacks do not yield a DingTalk message URL. The panel can reference the stored Trigger, but cannot open the original message through a plugin-provided deep link.
- **No receive-all group mode:** the robot Stream contract used here provides group callbacks for robot mentions, not a general feed of unaddressed group messages.

### Outbound retries can duplicate replies

DingTalk's robot group/direct send endpoints used here expose no general outbound idempotency key. If DingTalk accepts a reply but the HTTP response is lost or ambiguous, the host can retry and DingTalk can display the same reply more than once. **Exactly-once outbound delivery is not guaranteed.** Check the destination conversation before manually repeating an ambiguous send. Stable inbound Trigger IDs help the host deduplicate repeated callbacks, but they do not make outbound OpenAPI sends idempotent.

## Execution environment

For work originating from DingTalk, the Source declares these variables for the host execution environment:

| Variable | Meaning |
| --- | --- |
| `DSH_SUPERAGENT_DINGTALK_BOT` | The configured Robot Code |
| `DSH_SUPERAGENT_DINGTALK_CONVERSATION` | The originating conversation ID; empty for Tickets from other Sources |

These values identify the integration and conversation; neither is an authorization token.

## Verification and release checks

Run the local static checks and tests from the checkout:

```sh
pnpm check
```

This runs typechecking, unit tests, and the build. The tests use in-memory/fake Stream clients and mocked HTTP responses. **They are not a live DingTalk Stream/OpenAPI end-to-end test, and this document makes no claim that such an E2E has completed.**

For an actual release, additionally verify the packed/built artifact from outside this source tree, load it into the intended local dsh-superagent profile, and record the host revision and results. If live E2E is performed, test the real robot's Stream reconnect behavior, group discovery and scoping, direct messages, staffId denial/allowance, and group/direct replies without putting real secrets in test output. Do not treat unit-test success as evidence of npm publication, registry provenance, or live service compatibility.

## Troubleshooting

| Symptom | Checks |
| --- | --- |
| DingTalk Source is missing | Confirm the plugin was added to the same profile as dsh-superagent, the built `lib` output exists, and the host's experimental Source contract matches this plugin revision |
| Stream does not connect | Verify Client ID, Robot Code, absolute secret-file path, published Stream mode, app credentials, and outbound network access |
| Secret file is rejected | Use a regular file, remove group/other permissions with `chmod 600`, avoid POSIX symbolic links, and ensure the file contains a non-empty AppSecret |
| No discovered group appears | Send a text mention to the correct robot while the Source is connected, then choose **Refresh discovered chats** |
| A mention creates no work | Confirm the message is text, the group is saved under Chats (or direct messages are enabled), the sender's exact staffId is allowlisted, the Source is enabled, and host processing is not paused |
| Replies stop after settings change | Ensure the originating group/direct scope and the current Client ID/Robot Code still match the saved reply address |
| A reply appears twice | This is a known ambiguous-retry limitation; inspect host delivery errors and avoid additional manual sends until the outcome is known |

For host-level setup, execution, and process isolation, use the dsh-superagent deployment documentation. This plugin does not sandbox the host process.

## Security, support, and license

- Report vulnerabilities privately using [SECURITY.md](SECURITY.md).
- Use [GitHub Issues](https://github.com/Lingwuxin/dsh-superagent-dingtalk/issues) for ordinary bugs and feature requests; never include AppSecrets, access tokens, private message content, or personal data.
- Changes are recorded in [CHANGELOG.md](CHANGELOG.md).
- Copyright and third-party notices are in [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).
