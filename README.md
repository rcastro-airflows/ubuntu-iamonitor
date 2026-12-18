# AI Quota Monitor

A GNOME Shell extension for Ubuntu that shows the quota usage and reset windows of AI subscriptions in the top panel.

- Panel: each provider's logo followed by its primary window (Cursor: included usage) or, without one, its most used window, for example `[Claude] 13%  [Cursor] 39%`. `!` marks a provider in error and `–` a provider without quota data. Percentages turn yellow or red at the warning and critical thresholds.
- Popover: every window with a usage bar, a reset countdown and absolute figures when the provider reports them.

Targets GNOME Shell 50 (Ubuntu 26.04).

## Providers

| Provider | Credential source | Endpoint |
|---|---|---|
| Claude | Claude Code login, `~/.claude/.credentials.json`. Read only; the extension never writes or refreshes the token itself. | `GET https://api.anthropic.com/api/oauth/usage` |
| Cursor | Cursor app token from `~/.config/Cursor/User/globalStorage/state.vscdb`, decrypted with the app's GNOME keyring item. Falls back to `~/.config/cursor/auth.json` from `cursor-agent login`. | `GET https://cursor.com/api/usage-summary` |
| z.ai | API key entered in Settings, stored in the GNOME keyring. | `GET https://api.z.ai/api/monitor/usage/quota/limit` |
| Antigravity | First the `agy` CLI (on `PATH`, open or not). If it is missing or fails: the editor's local language server while the editor runs, with listening ports from `ss` and `--csrf_token` from `/proc/<pid>/cmdline`. | `agy usage --json` (weekly limit per model group); fallback `POST http://127.0.0.1:<port>/exa.language_server_pb.LanguageServerService/GetUserStatus` (per-model `quotaInfo`) |
| Codex | Codex / ChatGPT app login, `~/.codex/auth.json` (`tokens.access_token`, `tokens.account_id`). Read only; an expired token is renewed by opening Codex. | `GET https://chatgpt.com/backend-api/wham/usage` (`rate_limit.primary_window` and `secondary_window`) |

None of these endpoints is a documented public API. A provider can stop working when the vendor changes it. Each provider is isolated in `src/providers/<name>/`, so a change affects one adapter.

Through the editor fallback, Antigravity accounts on the free "Starter Quota" tier report no per-model quota, so the popover shows the tier name and "No quota data". `agy usage` reports the weekly limit on that tier. Each `agy usage` call takes about 1.8 s and 0.6 s of CPU, and peaks at about 250 MB of memory while it runs.

The Claude access token lasts 8 hours and only Claude Code renews it. When it expires, the extension runs `claude plugin list` (about 0.5 s, no model request), which makes Claude Code renew the token, and then reads the new one. A failed renewal is retried after 30 minutes; until then the panel shows the error. If the refresh token itself expired, log in again with `claude`.

## Logos

The panel uses monochrome symbolic logos in `icons/`, recoloured by GNOME to match the panel theme.

| Logo | Source |
|---|---|
| Claude, Cursor | [Simple Icons](https://simpleicons.org) 16.40.0 (CC0 for the SVG data) |
| Antigravity | `jetski-logo-black.svg` shipped inside the Antigravity app |
| Codex | OpenAI mark from [LobeHub Icons](https://github.com/lobehub/lobe-icons) `@lobehub/icons-static-svg` 1.107.0 (MIT) |
| z.ai | The "Z" glyph from z.ai's site icon (`z-cdn.chatglm.cn/z-ai/static/logo.svg`) |

The logos are trademarks of their owners. They are fine for personal use; remove them before publishing the extension on extensions.gnome.org.

## Requirements

- GNOME Shell 50
- `python3` (reads Cursor's SQLite database) and `ss` (finds Antigravity's ports); both ship with Ubuntu
- Node.js 22 and pnpm, only to build from source

## Install from a release

The repository is private: you need read access and the GitHub CLI logged in (`gh auth login`).

```bash
gh release download -R rcastro-airflows/ubuntu-iamonitor -p '*.zip' --clobber
gnome-extensions install --force ai-quota-monitor@ubuntu-iamonitor.shell-extension.zip
```

Log out and back in, then run `gnome-extensions enable ai-quota-monitor@ubuntu-iamonitor` (first install only). Run the same two commands to update.

## Publish a release

Raise `version-name` in `metadata.json`, commit and push it on `main`, then run `./scripts/release.sh`. The script checks that `main` is clean and pushed, runs the tests, builds the zip with `./scripts/package.sh`, tags `v<version-name>` and creates the GitHub release with the zip attached.

## Build and install from source

```bash
pnpm install
pnpm test
./scripts/install.sh
```

On Wayland, log out and back in, then enable the extension:

```bash
gnome-extensions enable ai-quota-monitor@ubuntu-iamonitor
```

Open the settings with `gnome-extensions prefs ai-quota-monitor@ubuntu-iamonitor` or from the popover.

## Settings

| Setting | Default |
|---|---|
| Enabled providers | Claude, Cursor, z.ai, Antigravity, Codex |
| Refresh interval | 300 s |
| Request timeout | 15 s per provider |
| Warning / critical threshold | 70 % / 90 % |

## Architecture

```
src/domain/          usage model, severity, countdown and panel summary (pure)
src/application/     refreshAll: concurrent fetch with per-provider timeout
src/ports/           UsageProvider, HttpClient, FileReader, SecretStore, CursorDesktopStore, CommandRunner
src/providers/       one adapter per service; parsing is pure and unit tested
src/crypto/          AES-128-CBC, PBKDF2 and base64 in TypeScript (GJS has no AES)
src/infrastructure/  Soup 3, Gio, libsecret and GLib implementations of the ports
src/ui/              panel button and popover
src/extension.ts     wiring, refresh timer, enable/disable lifecycle
src/prefs.ts         Adw preferences window
```

Domain, application, crypto and provider code imports no `gi://` module, so Vitest runs it under Node.

## Debugging

```bash
journalctl --user -f -o cat /usr/bin/gnome-shell
```
