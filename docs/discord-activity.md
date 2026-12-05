# Running the creator as a Discord Activity

The same site runs on the web and inside Discord. When Discord opens it, `js/discord.js` notices
(Discord adds `frame_id` and `instance_id` to the address) and switches the few things that work
differently there. On the web nothing changes.

## One-time setup in the Discord Developer Portal

1. Pick the application: the bot that will launch it (an Activity belongs to one application, and
   only that application's bot can launch it), or a new one.
2. **Activities → Settings**: turn Activities on. Discord makes an Entry Point command called
   "Launch" for you, so it shows in the App Launcher (the rocket button) straight away.
3. **Activities → URL Mappings**, in this order (longer prefixes before shorter ones):

   | Prefix   | Target                                                   |
   |----------|----------------------------------------------------------|
   | `/music` | `f005.backblazeb2.com/file/excalibur-skin-creator-music` |
   | `/` (root) | `excaliburmc.net/skin_creator`                         |

   No `https://`; Discord adds it. The `/music` row must match `discord.urlMappings` in
   `config.json`: the site asks for `/music/01.ogg` instead of the Backblaze address there.
4. Copy the application's **Application ID** (General Information) into `config.json`:

   ```json
   "discord": { "clientId": "123456789012345678", ... }
   ```

   Without it the Activity still opens, but can't talk to Discord (links to other sites and
   "Download skin" fall back to plain browser behaviour, which Discord blocks).

## Launching it from a bot command

Besides the App Launcher, a slash command or a button can open it: reply to the interaction with
the "launch activity" response (callback type 12). With discord.py (2.5 or later):

```python
@bot.tree.command(name="skin", description="Open the Excalibur Skin Creator")
async def skin(interaction: discord.Interaction):
    await interaction.response.launch_activity()
```

On an older discord.py, send the raw response instead:

```python
await bot.http.request(
    discord.http.Route("POST", "/interactions/{id}/{token}/callback", id=interaction.id, token=interaction.token),
    json={"type": 12},
)
```

The command has to be registered by the same application that has the Activity.

## What's different inside Discord

- **Download skin** opens the creator in the browser (Discord asks first), with the skin loaded
  from the link (`#recipe=...`), ready to download there. Discord's frame can't save files.
- **Links to other sites** (music and map credits) open in the browser through Discord.
- **Music** streams through the `/music` mapping.

## Trying it

Activities have to be served from a public address, so test with the live site: set the root
mapping to `excaliburmc.net/skin_creator` and launch it in a test server. For local work, run a
tunnel (e.g. `cloudflared tunnel --url http://localhost:8000`) and point the root mapping at the
tunnel's address instead.
