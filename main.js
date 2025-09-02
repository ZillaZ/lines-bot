import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import fs from 'fs/promises';
import ioredis from 'ioredis';

const TOKEN = process.env.TOKEN;
const CHANNEL_ID = process.env.CHANNEL_ID;
const tiktokUsername = process.env.USERNAME;

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

puppeteer.use(StealthPlugin());

const browser = await puppeteer.launch({ headless: true });

try {
  console.log('Loading and formatting cookies from tiktok-cookies.json...');
  const cookiesString = await fs.readFile('./tiktok-cookies.json');
  const parsedCookies = JSON.parse(cookiesString);
  await browser.setCookie(...parsedCookies);

  console.log('Cookies loaded successfully.');

} catch (error) {
  console.error('Error loading cookies. The file might be missing or malformed.', error);
  console.log('Continuing without a pre-loaded session.');
}

const page = await browser.newPage();

await page.goto(`https://tiktok.com/@${tiktokUsername}`)
await page.setViewport({ width: 1080, height: 1024 });

function extractUnixTimestamp(vidId) {
  const asBinary = BigInt(vidId).toString(2);
  const first31Chars = asBinary.slice(0, 31);
  const timestamp = parseInt(first31Chars, 2);
  return timestamp;
}

async function get_latest_video() {
  try {
    await page.reload({ waitUntil: ["networkidle0", "domcontentloaded"] });

    await page.waitForSelector('[data-e2e="user-post-item"]');

    const videoElements = await page.$$('[data-e2e="user-post-item"]');

    let mostRecentTime = undefined;
    let mostRecent = undefined;

    for (const videoElement of videoElements) {
      const videoUrl = await videoElement.evaluate(el => el.querySelector('a').href);
      const videoId = videoUrl.split("/").pop()
      const timestamp = extractUnixTimestamp(videoId)
      if(!mostRecentTime || timestamp > mostRecentTime) {
        mostRecentTime = timestamp;
        mostRecent = videoUrl;
      }
    }
    if(!mostRecent) {
      console.log("Something went wrong while picking most recent video.");
    }
    return mostRecent;
  } catch (e) {
    console.error("Browser selector query failed. Taking a screenshot for debug...");

    await page.screenshot({ path: 'tiktok_error.png', fullPage: true });
    console.log("Screenshot saved to tiktok_error.png");

    console.error(e);

    await new Promise((resolve) => setTimeout(resolve, 60000 * 5));
    return await get_latest_video();
  }
}

function format_date(epoch) {
  const date = new Date(epoch * 1000)
  const iso = date.toISOString()
  const partiallyFormatted = iso.replace("T", " ").replace(/-/g, "/").substring(0, 16)
  const hour = partiallyFormatted.substring(11, 13)
  const minute = partiallyFormatted.substring(14)
  const day = partiallyFormatted.split("/")
  return `${day[2].split(" ")[0]}/${day[1]}/${day[0]} ${(+hour) - 3}h${minute}m`
}

async function monitor(channel) {
  const connection = new TikTokLiveConnection(tiktokUsername, {
    fetchRoomInfoOnConnect: true
  });

  try {
    await connection.waitUntilLive()
    await connection.connect()
    console.log("Connected!")
    const roomInfo = connection.roomInfo.data
    channel.send(`## Live On\n### ${roomInfo.title} - Começou em ${format_date(roomInfo.create_time)}\n\n- [TikTok](https://tiktok.com/@${tiktokUsername}/live)\n||@everyone||`)
      .then(e => console.log(`success ${e}`))
      .catch(e => console.error(`Faiokkkk ${e}`))

    connection.on(WebcastEvent.STREAM_END, _ => {
      channel.send(`## Live encerrada em ${format_date((new Date()) / 1000)}`)
      monitor()
    })
  } catch (_) {
    await new Promise((resolve) => setTimeout(resolve, 60000 * 5))
    monitor()
  }
}

let redisClient = ioredis.createClient()

async function check_latest() {
  console.log("GETTING VIDEO")
  let video = await get_latest_video()
  console.log("GOT VIDEO " + video)
  if (!video) {
    console.error("Couldn't fetch latest video")
  } else {
    const latest = await redisClient.get("LATEST")
    if (latest == video) {
      console.log("No new videos...")
    } else {
      await redisClient.set("LATEST", video)
      await redisClient.set("NEW_VIDEO", video)
    }
  }
}

async function notify_new_video(channel) {
    let newVideo = await redisClient.get("NEW_VIDEO")
    if (!newVideo) return
    channel.send(`## Video novo\n[TikTok](${newVideo})`)
    redisClient.del("NEW_VIDEO")
}

client.on(Events.ClientReady, async (readyClient) => {
  console.log(`Logged in as ${readyClient.user.tag}!`);

  let channel = await client.channels.fetch(`${CHANNEL_ID}`)
  console.log(`${CHANNEL_ID} ${channel}`)

  monitor(channel)
  await check_latest()
  await notify_new_video(channel)
  setInterval(check_latest, 60000 * 5)
  setInterval(() => { notify_new_video(channel) }, 60000)
});

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'ping') {
    await interaction.reply('Pong!');
  }
});

client.login(TOKEN);
