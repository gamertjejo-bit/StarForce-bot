# StarForce-bot

Discord.js bot with an OAuth2-protected admin dashboard. Server owners and members with **Manage Server** can use `/panel` to open the dashboard and customize welcome messages.

## Features

- `/panel` slash command, restricted to members with Manage Server permission.
- Discord OAuth2 sign-in; dashboard access is limited to manageable servers where the bot is installed.
- Per-server welcome enable/disable, text channel, message, embed color, and optional Discord invite.
- Message placeholders: `{user}`, `{server}`, and `{memberCount}`.
- Settings persist in `data/settings.json` by default.

## Setup

1. Install Node.js 18.17 or newer and run `npm install`.
2. Copy `.env.example` to `.env` and set the bot token, Discord application client ID/secret, a long random session secret, and the externally accessible dashboard `BASE_URL`.
3. In the Discord Developer Portal, add the exact `OAUTH_REDIRECT_URI` (default: `${BASE_URL}/auth/callback`) under **OAuth2 → Redirects**. Invite the bot with the `bot` and `applications.commands` scopes and permissions to view/send messages and embed links in the welcome channel.
4. Enable the **Server Members Intent** in the Developer Portal, since the bot listens for new members.
5. Start the app with `npm start`, then use `/panel` in a server where the bot is installed. Global command registration can take a while to appear. For faster development registration, set `DISCORD_TEST_GUILD_ID` to your test server ID.

The bot and dashboard run in the same process, so the service must remain online. Use HTTPS in production and set `NODE_ENV=production` so session cookies are marked secure. The built-in in-memory session store is suitable for local testing; for a multi-instance/production deployment, configure a persistent session store and back up the settings file.

## Configuration notes

The OAuth application needs the `identify` and `guilds` scopes, requested by the dashboard during sign-in. The dashboard only exposes guilds where the signed-in user is the owner or has Administrator/Manage Server permission and the bot is present. Ensure the bot can access the selected welcome channel. Settings are JSON-backed for a straightforward single-instance setup.
