# Changelog

All notable changes to `@lingwuxin/dsh-superagent-dingtalk` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and released versions are intended to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Entries describe source changes; they do not by themselves announce npm publication or live DingTalk E2E certification.

## [Unreleased]

Initial preparation for the `0.1.0` package.

### Added

- Independent Cordis plugin metadata for plugin ID `dsh-superagent-dingtalk` and DingTalk Source kind `dingtalk`, targeting the local dsh-superagent experimental `SourceRegistry` / `SourceKind` contract.
- DingTalk robot Stream lifecycle with credential-file loading, connection health, reconnect handling, shutdown, and callback acknowledgement/redelivery behavior.
- Source settings for Client ID (AppKey), absolute Client Secret file, Robot Code, explicitly selected group conversations, and independently enabled direct messages.
- Owner-only AppSecret-file checks on POSIX, including symbolic-link rejection, plus documentation for equivalent Windows ACLs.
- Group discovery from real callbacks and settings dropdown labels without widening the configured receiving scope.
- Manual staffId Policy allowlist, group-mention and direct-message admission, and current-message-only Thread context.
- Group and direct Markdown replies through DingTalk OpenAPI, in-memory access-token caching, concise IM text validation, and current destination/identity checks.
- Source execution-environment declarations for the Robot Code and originating conversation ID.
- Unit tests with fake/in-memory Stream and mocked HTTP surfaces, build configuration, and initial release/security/community documentation.

### Security

- Uses Zod 4.6.7 to include the fix for GHSA-mrhx-c7xc-m3w5 (oversized constrained collection validation memory exhaustion); the production dependency audit reports no known vulnerabilities.

### Known limitations

- Text callbacks only; no media processing.
- No chat-history recovery, automatic group-member enumeration or roster sync, receive-all group traffic, or original-message deep links.
- DingTalk provides no general outbound idempotency key for the robot send operations used here, so retries after ambiguous failures can duplicate replies.
- The host integration contract is experimental and revision-sensitive.

### Verification status

- Local typechecking, 11 unit tests, and the ESM/declaration build pass.
- The packed tarball was installed outside both source repositories; package-root import, consumer declaration typechecking, real Cordis registration, setup-pending health, and disposal passed.
- A real local DSH profile loaded the linked bundle alongside dsh-superagent; the DingTalk Source reported `installed: true` and Stream health `ready` after restart.
- **No completed live DingTalk message-to-Ticket E2E or npm publication is claimed by this entry.**
