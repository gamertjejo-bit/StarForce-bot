# StarForce-bot

Discord.js bot with an OAuth2-protected admin dashboard. Server owners and members with **Manage Server** can use `/panel` to open the dashboard and customize welcome messages.

## Features

- `/panel` slash command, restricted to members with Manage Server permission.
- Discord OAuth2 sign-in; dashboard access is limited to manageable servers where the bot is installed.
- Per-server welcome enable/disable, text channel, message, embed color, and optional Discord invite.
- Message placeholders: `{user}`, `{server}`, and `{memberCount}`.
- Settings persist in `data/settings.json` by default.
- Docker deployment with automatic container restart after a crash or host reboot (when Docker starts).

## Setup

1. Install Node.js 18.17 or newer and run `npm install`.
2. Copy `.env.example` to `.env` and set the bot token, Discord application client ID/secret, a long random session secret, and the externally accessible dashboard `BASE_URL`.
3. In the Discord Developer Portal, add the exact `OAUTH_REDIRECT_URI` (default: `${BASE_URL}/auth/callback`) under **OAuth2 → Redirects**. Invite the bot with the `bot` and `applications.commands` scopes and permissions to view/send messages and embed links in the welcome channel.
4. Enable the **Server Members Intent** in the Developer Portal, since the bot listens for new members.
5. Start the app with `npm start`, then use `/panel` in a server where the bot is installed. Global command registration can take a while to appear. For faster development registration, set `DISCORD_TEST_GUILD_ID` to your test server ID.

## Keep the bot running with Docker

The repository includes `Dockerfile` and `compose.yaml`. On an always-on Linux VPS with Docker Engine and the Docker Compose plugin installed:

1. Clone the repository and enter its directory.
2. Copy `.env.example` to `.env` and fill in the required Discord credentials and public dashboard URL. Keep `.env` private; never commit it.
3. Make sure `BASE_URL` and `OAUTH_REDIRECT_URI` use the HTTPS domain configured to reach this server. Configure a reverse proxy such as Caddy or Nginx with TLS and proxy the dashboard to `localhost:3000`. Do not expose port 3000 publicly if the reverse proxy is on the same machine; change the compose port mapping to `127.0.0.1:3000:3000`.
4. Run `docker compose up -d --build`.
5. Check status and logs with `docker compose ps` and `docker compose logs -f starforce-bot`.

Compose uses `restart: unless-stopped`, so Docker restarts the container after a crash and when the host reboots (provided Docker is enabled at boot). Settings are kept in a Docker volume. The health check reports whether the dashboard responds. A restart policy cannot keep the bot online if the VPS, internet connection, Docker daemon, or Discord itself is unavailable; choose a reliable host and enable automatic billing/renewal and monitoring. Hosting it on a sleeping/free service may let it go offline.

## Configuration notes

The OAuth application needs the `identify` and `guilds` scopes, requested by the dashboard during sign-in. The dashboard only exposes guilds where the signed-in user is the owner or has Administrator/Manage Server permission and the bot is present. Ensure the bot can access the selected welcome channel. Settings are JSON-backed for a straightforward single-instance setup.

Use HTTPS in production. The built-in in-memory session store is suitable for local testing; for a multi-instance/production deployment, configure a persistent session store. Back up the settings volume regularly.
