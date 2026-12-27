import { load_data, save_data, remove_data, domainMatches, WIPE_LS_KEY, isClassicConfig, CLASSIC_UPLOAD_KEY, CLASSIC_DOWNLOAD_KEY } from '../utils/functions';
import type { ClassicConfig, SiteProfile } from '../utils/functions';

// 到期或撤销后，这个网站的 localStorage 要清空：很多网站把登录凭证放在这里，只清 Cookie 退不干净。
// 每个页面地址只清一次；清理任务保留期内，这个网站的其他页面地址第一次打开时也会被清
async function wipeLocalStorageIfNeeded(host: string, reload: boolean): Promise<boolean> {
  const marked = await load_data(WIPE_LS_KEY);
  if (!Array.isArray(marked)) return false;
  const entry = marked.find((item: any) =>
    item && Array.isArray(item.domains) && !(item.done || []).includes(host) && item.domains.some((domain: string) => domainMatches(host, domain)));
  if (!entry) return false;
  try {
    localStorage.clear();
  } catch (error) {
    console.log('clear localStorage error', error);
  }
  // 记下这个页面地址已经清过，避免每次打开都清
  entry.done = [...(entry.done || []), host];
  await save_data(WIPE_LS_KEY, marked);
  if (reload) location.reload();
  return true;
}

export default defineContentScript({
  matches: ['<all_urls>'],
  main() {
    console.log('CookieCloud Content Script Loaded');

    // 已经打开的页面：清理任务一出现就立即清空并刷新
    browser.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local' || !changes[WIPE_LS_KEY]) return;
      await wipeLocalStorageIfNeeded(window.location.hostname, true);
    });

    window.addEventListener("load", async () => {
      // Get current domain
      const host = window.location.hostname;
      // 之前登记过的清理任务：这个页面地址还没清过的话现在清，清完就不做同步
      if (await wipeLocalStorageIfNeeded(host, false)) return false;
      const upload = await load_data(CLASSIC_UPLOAD_KEY);
      const download = await load_data(CLASSIC_DOWNLOAD_KEY);
      const site_profiles: SiteProfile[] = await load_data("SITE_PROFILES");
      const profiles = Array.isArray(site_profiles) ? site_profiles : [];

      // 经典模式的判断，逻辑保持不变：子串匹配，没填关键词就是所有站点
      const classicMatched = (config: ClassicConfig) =>
        !config.domains || config.domains.trim().split("\n").some((domain: string) => host.includes(domain));
      // 两份经典配置都没有时保持原版行为
      const has_classic = isClassicConfig(upload) || isClassicConfig(download);
      // 下载端「全部接收」开着时，往页面里写入 Local Storage
      const classic_down = isClassicConfig(download) && download.type == 'down' && classicMatched(download);
      // 上传端这边采集页面的 Local Storage，暂停时也采集，手动上传要用
      const classic_capture = isClassicConfig(upload) && upload.type != 'down' && classicMatched(upload);

      // 按网站模式只处理域名组里的站点，用严格匹配
      const in_profiles = (direction: string) =>
        profiles.some(profile => profile.direction == direction && (profile.domains || []).some(domain => domainMatches(host, domain)));
      const site_down = in_profiles('down');
      const site_up = in_profiles('up');

      const apply = classic_down || site_down;
      // 完全没有配置时保持原版行为
      const capture = classic_capture || site_up || (!has_classic && profiles.length == 0);
      if (!apply && !capture) return false;

      if (apply) {
        const the_data = await load_data("LS-" + host);
        // console.log( "the_data" , the_data );
        if (the_data) {
          // Override local localStorage
          for (const key in the_data) {
            localStorage.setItem(key, the_data[key]);
          }
          // Clear browser storage to avoid multiple overwrites
          await remove_data("LS-" + host);
        }
      }
      if (capture) {
        // Get all localStorage of current page
        const all = localStorage;
        const keys = Object.keys(all);
        const values = Object.values(all);
        const result: any = {};
        for (let i = 0; i < keys.length; i++) {
          result[keys[i]] = values[i];
        }
        // Store it in browser storage
        if (Object.keys(result).length > 0) {
          await save_data("LS-" + host, result);
        }
      }
    });
  },
});
