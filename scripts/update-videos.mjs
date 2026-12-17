import fs from 'node:fs/promises';

const catalogPath = new URL('../videos-catalog.json', import.meta.url);
const catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
const originalCatalog = JSON.stringify(catalog);
const channels = catalog.channels;
const sectionMap = {
  entertainment: 'ترفيهية', math: 'رياضيات', selfdev: 'تطوير النفس',
  islamic: 'إسلاميات', gulfVideos: 'خليج'
};
const now = new Date();
const cutoff = now.getTime() - 180 * 24 * 60 * 60 * 1000;
const excluded = /\b(shorts?|short video|music|song|songs|official audio|lyrics|lyric video|nasheed)\b|نشيد|انشودة|أغنية|اغاني|أغان|كليب|مهرجان|شورتس?/i;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const clean = value => value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
function parseEntries(xml) {
  return [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/g)].map(([, body]) => {
    const field = tag => clean(body.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`))?.[1] || '');
    const videoId = field('yt:videoId');
    return { id: videoId, title: field('title'), author: field('name'), published: field('published'), url: `https://www.youtube.com/watch?v=${videoId}` };
  }).filter(item => item.id && /^[A-Za-z0-9_-]{11}$/.test(item.id));
}
function getLevel(title) {
  const t = title.toLowerCase();
  if (/ابتدائ|الصفوف?\s*(الأول|الثاني|الثالث|الرابع|الخامس|السادس)|grade\s*[1-6]|primary/.test(t)) return 'p';
  if (/إعداد|اعداد|المتوسط|الصفوف?\s*(السابع|الثامن|التاسع)|grade\s*[7-9]|middle school/.test(t)) return 'm';
  if (/ثانو|الصفوف?\s*(العاشر|الحادي عشر|الثاني عشر)|grade\s*(10|11|12)|high school/.test(t)) return 'h';
  return undefined;
}
async function videoDetails(item) {
  const shortResponse = await fetch(`https://www.youtube.com/shorts/${item.id}`, {
    redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; videos-catalog/1.0)' }, signal: AbortSignal.timeout(15000)
  });
  if (shortResponse.status === 200) return { isShort: true, title: item.title };
  const location = shortResponse.headers.get('location') || '';
  if (![301, 302, 303, 307, 308].includes(shortResponse.status) || !/youtube\.com\/watch\?v=/.test(location)) {
    throw new Error(`could not verify long-form status (shorts route ${shortResponse.status})`);
  }
  const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(item.url)}&format=json`;
  const response = await fetch(url, { headers: { 'User-Agent': 'videos-catalog/1.0' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`oEmbed returned ${response.status}`);
  const data = await response.json();
  return { isShort: false, title: data.title || item.title };
}
function isoDay(value) { return value ? new Date(value).toISOString().slice(0, 10) : ''; }

const changedChannels = [];
for (const channel of channels) {
  const key = channel.catalogKey;
  if (!sectionMap[key] || channel.section !== sectionMap[key]) continue;
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channel.channelId)}`;
  try {
    const response = await fetch(feedUrl, { headers: { 'User-Agent': 'videos-catalog/1.0' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`RSS returned ${response.status}`);
    const entries = parseEntries(await response.text()).slice(0, 10);
    const videos = [];
    for (const entry of entries) {
      if (/\/shorts\//i.test(entry.url) || excluded.test(entry.title)) continue;
      try {
        const details = await videoDetails(entry);
        const title = details.title || entry.title;
        if (details.isShort || excluded.test(title)) continue;
        const published = entry.published;
        if (!published || Date.parse(published) < cutoff) continue;
        const item = { id: entry.id, t: title, c: channel.name, v: 0, pd: isoDay(published), pt: new Date(published).toISOString().slice(11, 16) };
        if (key === 'selfdev') { item.lang = /[\u0600-\u06FF]/.test(title) ? 'ar' : 'en'; item.topic = 'تطوير النفس'; }
        if (key === 'math') {
          const lvl = getLevel(title);
          if (lvl) item.lvl = lvl;
        }
        if (key === 'selfdev') { item.lang = /[\u0600-\u06FF]/.test(title) ? 'ar' : 'en'; item.topic = 'تطوير النفس'; }
        videos.push(item);
      } catch (error) {
        console.warn(`Skipped unverifiable video ${entry.id} from ${channel.channelId}: ${error.message}`);
      }
      await sleep(150);
      if (videos.length >= 5) break;
    }
    if (videos.length) {
      channel.videos = videos;
      channel.lastPublishedAt = new Date(`${videos[0].pd}T${videos[0].pt || '00:00'}:00Z`).toISOString();
      changedChannels.push({ channel, key, videos });
      console.log(`${channel.name}: ${videos.length} verified non-Shorts videos`);
    } else {
      console.log(`${channel.name}: no verified new videos; preserving prior catalog data`);
    }
  } catch (error) {
    console.warn(`Could not update ${channel.name} (${channel.channelId}): ${error.message}`);
  }
}

for (const key of Object.keys(sectionMap)) {
  const perChannel = new Map();
  for (const channel of channels.filter(ch => ch.catalogKey === key)) {
    const fresh = changedChannels.find(x => x.channel.channelId === channel.channelId)?.videos;
    const saved = (channel.videos || []).length ? channel.videos : (catalog[key] || []).filter(item => item.c === channel.name);
    const items = (channel.seedVideos || []).concat(fresh || saved);
    for (const item of items) {
      if (!perChannel.has(channel.channelId)) perChannel.set(channel.channelId, []);
      perChannel.get(channel.channelId).push(item);
    }
  }
  const all = [...perChannel.values()].flat().sort((a,b) => `${b.pd}T${b.pt || '00:00'}`.localeCompare(`${a.pd}T${a.pt || '00:00'}`));
  if (key === 'entertainment') catalog.entertainment = [...perChannel.values()].map(items => items.sort((a,b) => `${b.pd}T${b.pt || '00:00'}`.localeCompare(`${a.pd}T${a.pt || '00:00'}`))[0]).filter(Boolean);
  else if (key === 'math') catalog.math = all;
  else if (key === 'selfdev') catalog.selfdev = all;
  else if (key === 'islamic') catalog.islamic = all;
  else if (key === 'gulfVideos') catalog.gulfVideos = all;
}
const before = JSON.parse(originalCatalog);
const after = JSON.parse(JSON.stringify(catalog));
delete before.updatedAt; delete after.updatedAt;
if (JSON.stringify(before) !== JSON.stringify(after)) catalog.updatedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
await fs.writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
console.log(`Catalog timestamp: ${catalog.updatedAt}; checked ${channels.length} manifest channels.`);
