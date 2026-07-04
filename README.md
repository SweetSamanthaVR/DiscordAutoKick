# DiscordAutoKick

Auto-kicks anyone who **joins** your server with a Discord account under 30 days old, and posts a note in your log channel so the mods know what's happened. It only checks people as they join, so existing members are left well alone. The kicked user gets a short, generic DM letting them know their account doesn't meet the requirements.

## Setup

1. **Create the bot**
   - Head to https://discord.com/developers/applications > *New Application*.
   - Under **Bot**: click *Reset Token* and copy the token somewhere safe.
   - Still under **Bot** > *Privileged Gateway Intents*: turn on **Server Members Intent**. The bot won't see anyone joining without it.

2. **Invite it to your server**
   - Under **OAuth2 > URL Generator**: tick `bot` **and** `applications.commands` (needed for the `/helper` command), then the **Kick Members**, **Send Messages** and **Embed Links** permissions.
   - Open the generated URL and add the bot to your server.
   - In *Server Settings > Roles*, drag the bot's role **above** the roles of anyone it might need to kick, otherwise Discord won't let it.

3. **Configure**
   - Copy `.env.example` to `.env`.
   - Paste your bot token in as `DISCORD_TOKEN`.
   - Right-click your mod-log channel > *Copy Channel ID* (you'll need Developer Mode on in Discord's settings) and set `LOG_CHANNEL_ID`.
   - Change `MIN_ACCOUNT_AGE_DAYS` if 30 days doesn't suit.
   - If your log channel is private, the bot won't be able to post in it by default. Edit the channel > *Permissions*, add the bot (or its role) and allow **View Channel**, **Send Messages** and **Embed Links**. Public channels need nothing extra.

4. **Run it**
   ```
   npm start
   ```

## Managing the bot in Discord
Everything can be changed from within Discord using `/helper`, which only server **administrators** can see and use. Changes are saved to `settings.json` and survive restarts, taking priority over the `.env` values.

| Command | What it does |
|---|---|
| `/helper setage <days>` | Set the minimum account age. `0` pauses kicking entirely. |
| `/helper status` | Show the current settings, total kicks and uptime. |
| `/helper check <user>` | Show a user's account age and whether they'd be kicked, without kicking them. |
| `/helper whitelist <user>` | Exempt a user from the age check. Run it again on the same user to remove them. |
| `/helper setchannel <channel>` | Change where kick notices are posted. |
| `/helper setmessage <text>` | Change the DM sent to kicked users. `{server}`, `{days}` and `{minDays}` are filled in automatically. |

## Testing
Get a mate with a brand-new account (or make a throwaway yourself) to join. They should be kicked straight away and the log channel gets an embed explaining why.

## Keeping it running round the clock
The bot only protects the server while the process is running. A few options:
- Leave it running on your own machine (`npm start` in a terminal).
- Stick it on a cheap VPS or something like Railway or Fly.io, running the same command.

## Licence
MIT, see [LICENSE](LICENSE).
