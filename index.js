/**
 * DiscordAutoKick
 *
 * A moderation bot that keeps throwaway/spam accounts out of a server.
 * When a member joins, the bot checks how old their Discord account is
 * (taken from the account's creation timestamp). If the account is
 * younger than the configured minimum age, the member is kicked and a
 * notice is posted to a designated log channel.
 *
 * Only new joins are checked, existing members are never affected.
 *
 * Everything is managed in Discord itself through the /helper command
 * (restricted to server administrators):
 *   /helper setage <days>       - change the minimum account age
 *   /helper status              - show settings, kick count and uptime
 *   /helper check <user>        - show an account's age without kicking
 *   /helper whitelist <user>    - exempt an account from the age check (run again to remove)
 *   /helper setchannel <channel> - change where kick notices are posted
 *   /helper setmessage <text>   - change the DM sent to kicked users
 *
 * Initial configuration comes from a `.env` file (see `.env.example`);
 * changes made with /helper are saved to `settings.json` and take priority.
 */

require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const { settings, save } = require('./settings');

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const startedAt = Date.now();

/*
 * GuildMembers is a privileged intent and must also be enabled on the
 * bot's page in the Discord Developer Portal, or join events won't arrive.
 */
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

/* Whole number of days since the account was created. */
function accountAgeDays(user) {
  return Math.floor((Date.now() - user.createdTimestamp) / MS_PER_DAY);
}

/* Turn a duration in milliseconds into a readable string like "2d 3h 15m". */
function formatUptime(ms) {
  const totalMinutes = Math.floor(ms / (1000 * 60));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return parts.join(' ');
}

/* Fill in the {server}, {days} and {minDays} placeholders in the kick DM. */
function buildKickMessage(guild, ageDays) {
  return settings.kickMessage
    .replaceAll('{server}', guild.name)
    .replaceAll('{days}', String(ageDays))
    .replaceAll('{minDays}', String(settings.minAgeDays));
}

/*
 * The /helper command and its subcommands. Restricted to administrators
 * both here (so non-admins never see it) and again when handling the
 * interaction, in case a server admin loosens the command permissions.
 */
const helperCommand = new SlashCommandBuilder()
  .setName('helper')
  .setDescription('Manage the new-account auto-kick bot')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub
      .setName('setage')
      .setDescription('Set the minimum account age (0 pauses kicking)')
      .addIntegerOption((opt) =>
        opt.setName('days').setDescription('Minimum age in days').setRequired(true).setMinValue(0).setMaxValue(3650)
      )
  )
  .addSubcommand((sub) => sub.setName('status').setDescription('Show current settings, kick count and uptime'))
  .addSubcommand((sub) =>
    sub
      .setName('check')
      .setDescription("Show a user's account age without kicking them")
      .addUserOption((opt) => opt.setName('user').setDescription('User to check').setRequired(true))
  )
  .addSubcommand((sub) =>
    sub
      .setName('whitelist')
      .setDescription('Exempt a user from the age check (run again to remove them)')
      .addUserOption((opt) => opt.setName('user').setDescription('User to whitelist').setRequired(true))
  )
  .addSubcommand((sub) =>
    sub
      .setName('setchannel')
      .setDescription('Set the channel where kick notices are posted')
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel for kick notices')
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildText)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName('setmessage')
      .setDescription('Set the DM sent to kicked users ({server}, {days} and {minDays} are filled in)')
      .addStringOption((opt) =>
        opt.setName('text').setDescription('The message text').setRequired(true).setMaxLength(1000)
      )
  );

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log(`Kicking new joiners with accounts younger than ${settings.minAgeDays} days.`);

  /*
   * Register the command per guild rather than globally, so changes show
   * up in Discord straight away instead of after up to an hour.
   */
  for (const guild of client.guilds.cache.values()) {
    await guild.commands.set([helperCommand]).catch((err) => {
      console.error(`Could not register commands in ${guild.name}:`, err);
    });
  }
});

/* Register the command in any server the bot is added to later. */
client.on('guildCreate', async (guild) => {
  await guild.commands.set([helperCommand]).catch(() => {});
});

/*
 * Fires whenever a member joins any server the bot is in.
 * Kicks the member if their account is younger than the minimum age,
 * then posts an explanatory embed to the log channel.
 */
client.on('guildMemberAdd', async (member) => {
  try {
    /* An age of 0 means kicking is paused. */
    if (settings.minAgeDays <= 0) return;

    if (settings.whitelist.includes(member.user.id)) {
      console.log(`${member.user.tag} joined and is whitelisted, leaving them be.`);
      return;
    }

    const ageDays = accountAgeDays(member.user);

    /* Account meets the minimum age, nothing to do. */
    if (ageDays >= settings.minAgeDays) return;

    /*
     * The bot can't kick members with a role at or above its own, or the
     * server owner. Log and bail rather than throwing an API error.
     */
    if (!member.kickable) {
      console.warn(`Cannot kick ${member.user.tag} (missing permission or higher role).`);
      return;
    }

    /*
     * Let them know why before kicking (the DM can't be sent afterwards,
     * as the bot no longer shares a server with them). Ignored if their
     * privacy settings block DMs.
     */
    await member.send(buildKickMessage(member.guild, ageDays)).catch(() => {});

    await member.kick(`Account under ${settings.minAgeDays} days old (${ageDays} days)`);

    settings.kickCount += 1;
    save();

    /* Post a notice to the log channel, if one is configured. */
    if (settings.logChannelId) {
      const channel = await member.guild.channels.fetch(settings.logChannelId).catch(() => null);
      if (channel && channel.isTextBased()) {
        const embed = new EmbedBuilder()
          .setColor(0xf39c12)
          .setTitle('New-account auto-kick')
          .setDescription(
            `Kicked **${member.user.username}** (${member.user.tag}), who'd just joined. Their account was only ` +
              `**${ageDays} day(s)** old, under our ${settings.minAgeDays}-day minimum. They're welcome back once it's a bit older.`
          )
          .addFields(
            /* <t:...:F> renders as a full date/time in each viewer's local timezone. */
            { name: 'Account created', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:F>`, inline: true },
            { name: 'User ID', value: member.user.id, inline: true }
          )
          .setThumbnail(member.user.displayAvatarURL())
          .setTimestamp();
        await channel.send({ embeds: [embed] });
      }
    }

    console.log(`Kicked ${member.user.tag} (account ${ageDays} days old).`);
  } catch (err) {
    /* Never let one bad event crash the bot, just log and carry on. */
    console.error('Error handling new member:', err);
  }
});

/* Handles the /helper subcommands. */
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'helper') return;

  /* Belt and braces: re-check even though the command is admin-only. */
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await interaction.reply({ content: 'Only administrators can use this command.', flags: MessageFlags.Ephemeral });
    return;
  }

  try {
    switch (interaction.options.getSubcommand()) {
      case 'setage': {
        const days = interaction.options.getInteger('days');
        settings.minAgeDays = days;
        save();
        await interaction.reply(
          days === 0
            ? 'Auto-kicking is now **paused** (minimum age set to 0).'
            : `Minimum account age is now **${days} day(s)**.`
        );
        break;
      }

      case 'status': {
        const channelText = settings.logChannelId ? `<#${settings.logChannelId}>` : 'Not set';
        const embed = new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle('Auto-kick status')
          .addFields(
            {
              name: 'Minimum account age',
              value: settings.minAgeDays > 0 ? `${settings.minAgeDays} day(s)` : 'Paused (0)',
              inline: true,
            },
            { name: 'Log channel', value: channelText, inline: true },
            { name: 'Total kicks', value: String(settings.kickCount), inline: true },
            { name: 'Whitelisted users', value: String(settings.whitelist.length), inline: true },
            { name: 'Uptime', value: formatUptime(Date.now() - startedAt), inline: true },
            { name: 'Kick message', value: settings.kickMessage }
          );
        await interaction.reply({ embeds: [embed] });
        break;
      }

      case 'check': {
        const user = interaction.options.getUser('user');
        const ageDays = accountAgeDays(user);
        const verdict =
          ageDays >= settings.minAgeDays
            ? 'meets the minimum age.'
            : `is **under** the ${settings.minAgeDays}-day minimum and would be kicked on joining.`;
        await interaction.reply(
          `**${user.username}**'s account was created <t:${Math.floor(user.createdTimestamp / 1000)}:F> ` +
            `(**${ageDays} day(s)** old) and ${verdict}`
        );
        break;
      }

      case 'whitelist': {
        const user = interaction.options.getUser('user');
        const index = settings.whitelist.indexOf(user.id);
        if (index === -1) {
          settings.whitelist.push(user.id);
          save();
          await interaction.reply(`**${user.username}** is now whitelisted and can join regardless of account age.`);
        } else {
          settings.whitelist.splice(index, 1);
          save();
          await interaction.reply(`**${user.username}** has been removed from the whitelist.`);
        }
        break;
      }

      case 'setchannel': {
        const channel = interaction.options.getChannel('channel');
        settings.logChannelId = channel.id;
        save();
        await interaction.reply(`Kick notices will now be posted in ${channel}.`);
        break;
      }

      case 'setmessage': {
        settings.kickMessage = interaction.options.getString('text');
        save();
        await interaction.reply(`The kick DM is now:\n> ${settings.kickMessage}`);
        break;
      }
    }
  } catch (err) {
    console.error('Error handling command:', err);
    const reply = { content: 'Something went wrong handling that command.', flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(reply).catch(() => {});
    } else {
      await interaction.reply(reply).catch(() => {});
    }
  }
});

if (!process.env.DISCORD_TOKEN) {
  console.error('Missing DISCORD_TOKEN in .env, see README.md for setup.');
  process.exit(1);
}

client.login(process.env.DISCORD_TOKEN);
