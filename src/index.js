require("dotenv").config();

const crypto = require("node:crypto");
const {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
} = require("discord.js");
const express = require("express");
const session = require("express-session");
const { defaultSettings, getSettings, saveSettings } = require("./store");

const requiredEnv = ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "BASE_URL", "SESSION_SECRET"];
const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (missingEnv.length) {
  console.error(`Missing required environment variables: ${missingEnv.join(", ")}`);
  process.exit(1);
}

const baseUrl = process.env.BASE_URL.replace(/\/$/, "");
const redirectUri = process.env.OAUTH_REDIRECT_URI || `${baseUrl}/auth/callback`;
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
const app = express();

app.set("trust proxy", 1);
app.use(express.json({ limit: "16kb" }));
app.use(session({
  name: "starforce.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}));

function requireLogin(req, res, next) {
  if (!req.session.accessToken) return res.status(401).json({ error: "Please sign in with Discord first." });
  next();
}

function assertSameOrigin(req, res, next) {
  if (req.get("origin") !== new URL(baseUrl).origin) {
    return res.status(403).json({ error: "Request origin was not accepted." });
  }
  next();
}

async function fetchDiscordJson(url, accessToken) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) {
    const error = new Error(`Discord API request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function getManageableGuilds(req) {
  const guilds = await fetchDiscordJson("https://discord.com/api/users/@me/guilds", req.session.accessToken);
  return guilds.filter((guild) => {
    const permissions = BigInt(guild.permissions || "0");
    const canManage = guild.owner ||
      (permissions & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator ||
      (permissions & PermissionFlagsBits.ManageGuild) === PermissionFlagsBits.ManageGuild;
    return canManage && client.guilds.cache.has(guild.id);
  });
}

async function authorizeGuild(req, res, next) {
  try {
    const guilds = await getManageableGuilds(req);
    if (!guilds.some((guild) => guild.id === req.params.guildId)) {
      return res.status(403).json({ error: "You need Manage Server permissions, and the bot must be in that server." });
    }
    req.authorizedGuild = client.guilds.cache.get(req.params.guildId);
    next();
  } catch (error) {
    console.error("Could not authorize dashboard guild:", error.message);
    req.session.destroy(() => {});
    res.status(401).json({ error: "Your Discord session expired. Please sign in again." });
  }
}

app.get("/auth/login", (req, res) => {
  const state = crypto.randomBytes(24).toString("hex");
  req.session.oauthState = state;
  const authorizeUrl = new URL("https://discord.com/oauth2/authorize");
  authorizeUrl.search = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "identify guilds",
    state,
  }).toString();
  res.redirect(authorizeUrl.toString());
});

app.get("/auth/callback", async (req, res) => {
  if (!req.query.code || !req.query.state || req.query.state !== req.session.oauthState) {
    return res.status(400).send("Discord sign-in could not be verified. Please try again.");
  }
  delete req.session.oauthState;
  try {
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID,
        client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code: req.query.code,
        redirect_uri: redirectUri,
      }),
    });
    if (!tokenResponse.ok) throw new Error("Discord did not accept the sign-in request.");
    const tokenData = await tokenResponse.json();
    const user = await fetchDiscordJson("https://discord.com/api/users/@me", tokenData.access_token);
    req.session.regenerate((error) => {
      if (error) return res.status(500).send("Could not create a secure session.");
      req.session.user = { id: user.id, username: user.username, avatar: user.avatar };
      req.session.accessToken = tokenData.access_token;
      res.redirect("/");
    });
  } catch (error) {
    console.error("Discord OAuth callback failed:", error.message);
    res.status(502).send("Discord sign-in failed. Please try again.");
  }
});

app.post("/auth/logout", (req, res) => {
  req.session.destroy(() => res.status(204).end());
});

app.get("/api/me", (req, res) => {
  res.json({ user: req.session.user || null });
});

app.get("/api/guilds", requireLogin, async (req, res) => {
  try {
    const guilds = await getManageableGuilds(req);
    res.json(guilds.map(({ id, name, icon }) => ({ id, name, icon })));
  } catch (error) {
    console.error("Could not load guilds:", error.message);
    res.status(401).json({ error: "Your Discord session expired. Please sign in again." });
  }
});

app.get("/api/guilds/:guildId/settings", requireLogin, authorizeGuild, async (req, res) => {
  try {
    res.json(await getSettings(req.params.guildId));
  } catch (error) {
    console.error("Could not read settings:", error.message);
    res.status(500).json({ error: "Could not load server settings." });
  }
});

app.put("/api/guilds/:guildId/settings", requireLogin, assertSameOrigin, authorizeGuild, async (req, res) => {
  const body = req.body || {};
  const settings = {
    welcomeEnabled: body.welcomeEnabled === true,
    welcomeChannelId: typeof body.welcomeChannelId === "string" ? body.welcomeChannelId.trim() : "",
    welcomeMessage: typeof body.welcomeMessage === "string" ? body.welcomeMessage.trim() : "",
    embedColor: typeof body.embedColor === "string" ? body.embedColor : "",
    inviteLink: typeof body.inviteLink === "string" ? body.inviteLink.trim() : "",
  };

  if (settings.welcomeMessage.length < 1 || settings.welcomeMessage.length > 1000) {
    return res.status(400).json({ error: "Welcome message must be between 1 and 1000 characters." });
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(settings.embedColor)) {
    return res.status(400).json({ error: "Choose a valid six-digit hex color." });
  }
  if (settings.inviteLink) {
    try {
      const invite = new URL(settings.inviteLink);
      if (invite.protocol !== "https:" || !["discord.gg", "www.discord.gg", "discord.com", "www.discord.com"].includes(invite.hostname)) {
        throw new Error("Invalid invite host");
      }
    } catch {
      return res.status(400).json({ error: "Invite link must be a valid https://discord.gg or Discord invite URL." });
    }
  }
  if (settings.welcomeEnabled) {
    const channel = req.authorizedGuild.channels.cache.get(settings.welcomeChannelId);
    if (!channel || channel.type !== ChannelType.GuildText) {
      return res.status(400).json({ error: "Select a text channel in this server for welcome messages." });
    }
    if (!channel.permissionsFor(client.user).has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks)) {
      return res.status(400).json({ error: "The bot needs View Channel, Send Messages, and Embed Links permissions in that channel." });
    }
  }

  try {
    res.json(await saveSettings(req.params.guildId, settings));
  } catch (error) {
    console.error("Could not save settings:", error.message);
    res.status(500).json({ error: "Could not save server settings." });
  }
});

app.get("/api/guilds/:guildId/channels", requireLogin, authorizeGuild, async (req, res) => {
  const channels = req.authorizedGuild.channels.cache
    .filter((channel) => channel.type === ChannelType.GuildText)
    .map((channel) => ({ id: channel.id, name: channel.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json(channels);
});

app.use(express.static("public", { index: false }));
app.get("*", (_req, res) => res.sendFile(require("node:path").join(process.cwd(), "public", "index.html")));

client.on(Events.GuildMemberAdd, async (member) => {
  try {
    const settings = await getSettings(member.guild.id);
    if (!settings.welcomeEnabled || !settings.welcomeChannelId) return;
    const channel = member.guild.channels.cache.get(settings.welcomeChannelId);
    if (!channel || channel.type !== ChannelType.GuildText) return;

    const message = settings.welcomeMessage
      .replaceAll("{user}", `<@${member.id}>`)
      .replaceAll("{server}", member.guild.name)
      .replaceAll("{memberCount}", String(member.guild.memberCount));
    const embed = new EmbedBuilder()
      .setColor(settings.embedColor || defaultSettings.embedColor)
      .setDescription(message)
      .setThumbnail(member.user.displayAvatarURL());
    if (settings.inviteLink) embed.addFields({ name: "Join the community", value: `[Open the Discord invite](${settings.inviteLink})` });
    await channel.send({ embeds: [embed], allowedMentions: { users: [member.id] } });
  } catch (error) {
    console.error(`Could not send welcome message for ${member.guild.id}:`, error.message);
  }
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Logged in as ${readyClient.user.tag}`);
  const panelCommand = new SlashCommandBuilder()
    .setName("panel")
    .setDescription("Open the StarForce server admin dashboard")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  const route = process.env.DISCORD_TEST_GUILD_ID
    ? Routes.applicationGuildCommands(readyClient.user.id, process.env.DISCORD_TEST_GUILD_ID)
    : Routes.applicationCommands(readyClient.user.id);
  try {
    await rest.put(route, { body: [panelCommand.toJSON()] });
    console.log("Registered /panel command");
  } catch (error) {
    console.error("Could not register /panel:", error.message);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "panel") return;
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return interaction.reply({ content: "You need the Manage Server permission to use the admin panel.", ephemeral: true });
  }
  const dashboardUrl = new URL("/", baseUrl);
  dashboardUrl.searchParams.set("guild", interaction.guildId);
  await interaction.reply({
    content: `Open the StarForce admin dashboard: ${dashboardUrl.toString()}\nSign in with Discord to customize this server.`,
    ephemeral: true,
  });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Dashboard listening on port ${port}`));
client.login(process.env.DISCORD_TOKEN);
