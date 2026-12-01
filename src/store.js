const fs = require("node:fs/promises");
const path = require("node:path");

const settingsPath = path.resolve(process.env.SETTINGS_FILE || "./data/settings.json");
const defaultSettings = {
  welcomeEnabled: false,
  welcomeChannelId: "",
  welcomeMessage: "Welcome {user} to **{server}**! You are member **#{memberCount}**. 🎉",
  embedColor: "#5865F2",
  inviteLink: "",
};

async function readAll() {
  try {
    const contents = await fs.readFile(settingsPath, "utf8");
    const parsed = JSON.parse(contents);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

async function getSettings(guildId) {
  const all = await readAll();
  return { ...defaultSettings, ...(all[guildId] || {}) };
}

async function saveSettings(guildId, settings) {
  const all = await readAll();
  all[guildId] = { ...defaultSettings, ...settings };
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  const temporaryPath = `${settingsPath}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temporaryPath, settingsPath);
  return all[guildId];
}

module.exports = { defaultSettings, getSettings, saveSettings };
