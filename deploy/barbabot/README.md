# Barbabot API on autobots

Only the API runs here. Leave the Cloudflare frontend, Access rules, public Laravel route and Workers VPC binding unchanged. The API has no built-in authentication: keep `127.0.0.1:4001` and the exact trusted frontend origin. CORS is not authentication.

## Bootstrap from an external SSH session

Use the account that owns Pi credentials, sessions and workspaces. Confirm `loginctl show-user "$USER" -p Linger` reports `yes` (an administrator can enable lingering with `loginctl enable-linger USER`). Ensure the pinned Node executable and agent tools in the unit exist. The service does not source shell profiles. Keep optional host-specific variables in `~/.config/pi-simple-api/agent.env` (mode 0600, `KEY=value`, no shell commands); never commit credentials.

First stage an API release and select it via `~/prod/pi-simple-web-runtime/current -> releases/RUN`. Ensure no other supervisor owns the port or can resurrect an old process at boot. From the repository root, for a fresh installation only:

```sh
install -Dm644 deploy/barbabot/pi-simple-api.service ~/.config/systemd/user/pi-simple-api.service
systemctl --user daemon-reload
systemctl --user enable --now pi-simple-api.service
```

Unit edits require `daemon-reload` and a planned restart. Ordinary releases do not change the unit. Logs: `journalctl _SYSTEMD_USER_UNIT=pi-simple-api.service` (requires journal access; volatile journals do not survive a reboot). Inspect `systemctl --user show pi-simple-api.service -p MainPID -p NRestarts -p MemoryCurrent` and compare `/proc/PID/cwd` with `readlink -f ~/prod/pi-simple-web-runtime/current`.

## Releases and recovery

Use the host's `update-pi-simple-web` skill. Pin the successful main commit and its `pi-simple-web-linux-arm64` artifact. Extract only `pi-simple-api-linux-arm64.tar.gz` into a fresh staging directory, record `deployment.json` and publish under `releases/RUN`. Never overwrite a release or install dependencies on the host.

Restarts interrupt conversations. Never restart from a tool call inside the API. Schedule the skill's private activation copy with a separate `systemd-run --user --on-active=60s` timer. The job takes `deploy.lock`, verifies the expected previous target, switches `current` atomically and restarts the unit. It checks PID stability, release directory and loopback listener, not HTTP readiness. On failure it restores the prior link, clears the start limit and retries the previous service.

Check `downloads/RUN/activation-*/deploy.log`, `result.json` and `previous-release` for the relevant job. A timer is not proof of success. For manual rollback use the same detached flow with the previous API release as target and the present link as expected state. If interrupted or recovery fails, inspect the link, PID and journal externally before retrying. Keep known-good releases.
