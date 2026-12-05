// Running as a Discord Activity (the site opened inside Discord, launched from a bot command or
// the App Launcher). The same site works on the web and in Discord; this file covers the
// differences, and does nothing on the web.
//
// Inside Discord:
//  - Discord's SDK is loaded and told the page is ready (config.json "discord.clientId": the
//    Discord application's ID, from the Developer Portal),
//  - everything goes through Discord's proxy, which only reaches the site itself and the URL
//    mappings set in the Developer Portal: files from other sites (the music) are asked for by
//    their mapped path instead (config "discord.urlMappings", the same list as the portal's),
//  - links to other sites open in the browser through Discord (it asks the player first),
//  - downloading a file doesn't work in Discord's frame, so "Download skin" opens the creator in
//    the browser with this skin loaded, ready to download.

// Discord adds these to the Activity's address
const params = new URLSearchParams(location.search);
export const inDiscord = params.has("frame_id") && params.has("instance_id");
export const discordPlatform = params.get("platform");   // "desktop" / "mobile"

let sdk = null, cfg = null;

export async function startDiscord(config) {
  cfg = config || {};
  if (!inDiscord) return null;
  document.documentElement.classList.add("in-discord");
  if (discordPlatform === "mobile") document.documentElement.classList.add("in-discord-mobile");
  // other sites' links: open in the browser (a normal link can't leave Discord's frame)
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    if (!a) return;
    const url = new URL(a.href, location.href);
    if (url.origin === location.origin) return;
    e.preventDefault();
    openExternal(url.href);
  }, true);
  if (!cfg.clientId) {
    console.warn("Discord Activity: set discord.clientId in config.json to the Discord application's ID");
    return null;
  }
  try {
    const { DiscordSDK } = await import("../vendor/discord-sdk.js");
    sdk = new DiscordSDK(cfg.clientId);
    await sdk.ready();
    return sdk;
  } catch (err) {
    console.warn("Discord SDK unavailable", err);
    sdk = null;
    return null;
  }
}

// Another site's address as it's reached from inside Discord (through a URL mapping).
export function mapUrl(url) {
  if (!inDiscord || !/^https?:\/\//.test(url)) return url;
  for (const m of cfg?.urlMappings || []) {
    const target = String(m.target || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const prefix = String(m.prefix || "").replace(/\/+$/, "");
    const rest = url.replace(/^https?:\/\//, "");
    if (target && (rest === target || rest.startsWith(target + "/"))) return prefix + rest.slice(target.length);
  }
  return url;
}

export function openExternal(url) {
  if (sdk) return sdk.commands.openExternalLink({ url }).catch((err) => console.warn("Couldn't open link", err));
  window.open(url, "_blank", "noopener");
}

// ---- a skin's recipe in a link: "<web address>#recipe=<compressed, base64url JSON>"
async function squeeze(text) {
  const data = new TextEncoder().encode(text);
  let bytes = data;
  if ("CompressionStream" in window) {
    bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  }
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return ("CompressionStream" in window ? "z" : "j") + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function unsqueeze(code) {
  const kind = code[0], b64 = code.slice(1).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  let bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (kind === "z") bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  return new TextDecoder().decode(bytes);
}

export async function recipeLink(recipe) {
  const base = cfg?.webUrl || "https://excaliburmc.net/skin_creator/";
  return `${base}#recipe=${await squeeze(JSON.stringify(recipe))}`;
}

// A recipe passed in the address (from Discord's "Download skin"), or null. Clears it from the
// address so a reload doesn't load it again over later changes.
export async function recipeFromAddress() {
  const m = location.hash.match(/^#recipe=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  history.replaceState(null, "", location.pathname + location.search);
  try { return JSON.parse(await unsqueeze(m[1])); } catch (err) { console.warn("Couldn't read the skin in the link", err); return null; }
}
