import { upload_cookie, download_cookie, load_data, save_data, sleep, uploadSiteProfile, downloadSiteProfile, browser_load_all, isSiteExpired, settleSiteSync, migrateSettings, isClassicConfig, CLASSIC_UPLOAD_KEY, CLASSIC_DOWNLOAD_KEY } from '../utils/functions';
import type { SiteProfile, SiteSyncSetting } from '../utils/functions';
import browser from 'webextension-polyfill';

// 到点就该同步了：间隔小于 1 表示每分钟都同步
const isSyncMinute = (interval: number, minute_count: number): boolean => {
  const parsed = parseInt(String(interval));
  return parsed < 1 || minute_count % parsed == 0;
};

// 单独网站：每个配置各自上传或下载，互不影响
async function syncSiteProfiles(): Promise<void> {
  const setting: SiteSyncSetting = await load_data("SITE_SYNC_SETTING");
  const profiles: SiteProfile[] = await load_data("SITE_PROFILES");
  // 没配置时 load_data 返回 []，不是对象就当作没有开启
  if (!setting || typeof setting !== 'object' || Array.isArray(setting)) return;
  // 上传端、下载端各有自己的开关
  const list = (Array.isArray(profiles) ? profiles : []).filter(profile =>
    profile.direction == 'down' ? setting.down_enabled !== 0 : setting.up_enabled !== 0);
  if (list.length === 0) return;

  // Get current minute count
  const now = new Date();
  const minute_count = (now.getDate() * 24 + now.getHours()) * 60 + now.getMinutes();
  const interval = Number(setting.interval) || 10;

  // If current minute count is divisible by interval, execute sync
  const tick = interval < 1 || minute_count % interval == 0;

  // 到期的接收配置不等同步间隔：每一分钟都去向服务器确认一次，到期后大约一分钟内生效。
  // 以服务器的回答为准：上传方如果已经续期，这里拿到的是新数据，不会被误清
  const due = list.filter(profile =>
    profile.direction == 'down' && profile.expires_at && !profile.revoking &&
    Date.now() >= profile.expires_at && profile.wiped_for !== profile.expires_at);
  if (!tick && due.length === 0) return;
  console.log(`Execute site sync ${tick ? `${minute_count} ${interval}` : 'expiry check'}`);

  // 所有上传配置共用同一份快照，整轮只读一次；这一轮没有要上传的网站就不读
  const queue = tick ? list : due;
  let allCookies: any[] | undefined;
  let allLS: any = null;
  if (queue.some(profile => profile.direction != 'down')) {
    try {
      allCookies = await browser.cookies.getAll({ partitionKey: {} });
    } catch (error) {
      console.log("read cookies error", error);
      return;
    }
  }

  // 每个网站处理完后的状态；null 表示这条配置已被撤销、需要移除
  const settled: { [id: string]: SiteProfile | null } = {};
  for (const snapshot of queue) {
    // 处理每个网站前重新读一次：弹窗里可能正在撤销或换密码
    const stored: SiteProfile[] = await load_data("SITE_PROFILES");
    const profile = Array.isArray(stored) ? stored.find((item: SiteProfile) => item.id === snapshot.id) : undefined;
    if (!profile || profile.revoking) continue;
    // 已到期的共享不再上传，续期后自动恢复
    if (profile.direction != 'down' && isSiteExpired(profile)) continue;
    try {
      let result;
      if (profile.direction == 'down') {
        result = await downloadSiteProfile(profile);
      } else {
        if (profile.with_storage && allLS === null) allLS = await browser_load_all('LS-');
        result = await uploadSiteProfile(profile, allCookies, allLS);
      }
      // 到期或撤销时的本地清理在这里执行
      settled[profile.id] = await settleSiteSync(profile, result);
      console.log("site sync", profile.site_id, result && result.action);
    } catch (error) {
      console.log("site sync error", profile.site_id, error);
      settled[profile.id] = { ...profile, last_sync: Date.now(), last_result: 'error' };
    }
    await sleep(300);
  }

  // 回写状态前重新读一次，只更新同步产生的字段，避免覆盖这期间在弹窗里做的修改
  const fresh: SiteProfile[] = await load_data("SITE_PROFILES");
  if (!Array.isArray(fresh)) return;
  const merged = fresh
    .filter(profile => settled[profile.id] !== null)
    .map(profile => {
      const settled_profile = settled[profile.id];
      if (!settled_profile) return profile;
      return {
        ...profile,
        last_sync: settled_profile.last_sync,
        last_result: settled_profile.last_result,
        server_expiry: settled_profile.server_expiry,
        // 接收方的到期时间和退出网址以服务器返回的为准；上传方的这两项只由弹窗修改
        ...(profile.direction == 'down' ? {
          expires_at: settled_profile.expires_at,
          expired: settled_profile.expired,
          wiped_for: settled_profile.wiped_for,
          logout_url: settled_profile.logout_url,
        } : {}),
      };
    });
  await save_data("SITE_PROFILES", merged);
}

export default defineBackground(() => {
  console.log('CookieCloud Background Script Started', { id: browser.runtime.id });

  browser.runtime.onInstalled.addListener(function (details) {
    if (details.reason == "install") {
      browser.alarms.create('bg_1_minute', {
        when: Date.now(),
        periodInMinutes: 1
      });
    }
    else if (details.reason == "update") {
      browser.alarms.create('bg_1_minute', {
        when: Date.now(),
        periodInMinutes: 1
      });
    }
  });

  browser.alarms.onAlarm.addListener(async a => {
    if (a.name == 'bg_1_minute') {
      // 界面改成上传端 / 下载端之后的存储迁移，可以重复执行
      await migrateSettings();

      await syncSiteProfiles();

      // Get current minute count
      const now = new Date();
      const minute_count = (now.getDate() * 24 + now.getHours()) * 60 + now.getMinutes();

      // 全部接收：下载端自己的配置，按自己的间隔
      const download = await load_data(CLASSIC_DOWNLOAD_KEY);
      if (isClassicConfig(download) && download.type == 'down' && download.uuid && isSyncMinute(download.interval, minute_count)) {
        console.log(`Execute download ${minute_count} ${download.interval}`);
        // Download cookies from server and write to local
        const result = await download_cookie(download);
        if (result && result['action'] == 'done')
          console.log("Download success");
        else
          console.log(result);
      }

      // 全部共享：上传端自己的配置，按自己的间隔
      const upload = await load_data(CLASSIC_UPLOAD_KEY);
      if (isClassicConfig(upload) && upload.type == 'up' && upload.uuid && isSyncMinute(upload.interval, minute_count)) {
        console.log(`Execute upload ${minute_count} ${upload.interval}`);
        const result = await upload_cookie(upload);
        if (result && result['action'] == 'done')
          console.log("Upload success");
        else
          console.log(result);
      }

      // 保活只跟上传端的配置；暂停自动上传时保活也停，和原版一致
      if (isClassicConfig(upload) && upload.type == 'up' && upload.keep_live) {
        // Split by lines, each line format: url|interval
        const keep_live = upload.keep_live.trim().split("\n");
        for (let i = 0; i < keep_live.length; i++) {
          const line = keep_live[i];
          // 如果 line 以 #开头，则跳过
          if (line.trim().startsWith("#")) continue;
          const parts = line.split("|");
          const url = parts[0];
          const interval = parts[1] ? parseInt(parts[1]) : 60;
          if (interval > 0 && minute_count % interval == 0) {
            // Start visit
            console.log(`keep live ${url} ${minute_count} ${interval}`);

            // Check if target page is already open, if so, don't open again
            // Besides being unnecessary, it also avoids duplicate opening due to network delays
            const [exists_tab] = await browser.tabs.query({"url": `${url.trim().replace(/\/+$/, '')}/*`});
            if (exists_tab && exists_tab.id) {
              console.log(`tab exists ${exists_tab.id}`, exists_tab);
              if (!exists_tab.active) {
                // refresh tab
                console.log(`Background status, refresh page`);
                await browser.tabs.reload(exists_tab.id);
              } else {
                console.log(`Foreground status, skip`);
              }
              // 这个网址已经开着，接着看下一行
              continue;
            } else {
              console.log(`tab not exists, open in background`);
            }

            // chrome tab create
            const tab = await browser.tabs.create({"url": url, "active": false, "pinned": true});
            // Wait 5 seconds then close
            await sleep(5000);
            if (tab.id) {
              await browser.tabs.remove(tab.id);
            }
          }
        }
      }
    }
  });
});
