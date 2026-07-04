/**
 * Persistent settings for DiscordAutoKick.
 *
 * Values changed with /helper commands are saved to `settings.json` so they
 * survive a restart. Anything not present in that file falls back to the
 * `.env` values, and finally to the built-in defaults.
 */

const fs = require('fs');
const path = require('path');

const SETTINGS_FILE = path.join(__dirname, 'settings.json');

const defaults = {
  minAgeDays: Number(process.env.MIN_ACCOUNT_AGE_DAYS || 30),
  logChannelId: process.env.LOG_CHANNEL_ID || null,
  /*
   * DM sent to a user just before they're kicked. Supports the
   * placeholders {server}, {days} and {minDays}.
   */
  kickMessage: "You've been removed from **{server}** because your account doesn't meet our requirements.",
  /* User IDs allowed to join regardless of account age. */
  whitelist: [],
  kickCount: 0,
};

let settings = { ...defaults };

/* Load anything previously saved, keeping defaults for missing keys. */
try {
  settings = { ...defaults, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) };
} catch {
  /* No settings file yet, defaults will do. */
}

function save() {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

module.exports = { settings, save };
