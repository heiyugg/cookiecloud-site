import CryptoJS from 'crypto-js';
import { gzip } from 'pako';
import { Base64 } from 'js-base64';

interface CookieData {
  [domain: string]: any[];
}

interface LocalStorageData {
  [key: string]: any;
}

interface UploadPayload {
  uuid: string;
  password: string;
  endpoint: string;
  domains?: string;
  blacklist?: string;
  with_storage?: number;
  headers?: string;
  no_cache?: number;
  expire_minutes?: number;
  crypto_type?: string;
}

interface DownloadPayload {
  uuid: string;
  password: string;
  endpoint: string;
  expire_minutes?: number;
  crypto_type?: string;
}

function is_firefox(): boolean {
  return navigator.userAgent.toLowerCase().indexOf('firefox') > -1;
}


export async function browser_set(key: string, value: any): Promise<void> {
  return await browser.storage.local.set({ [key]: value });
}

export async function browser_get(key: string): Promise<any> {
  const result = await browser.storage.local.get(key);
  if (result[key] === undefined) return null;
  else return result[key];
}

export async function browser_remove(key: string): Promise<void> {
  return await browser.storage.local.remove(key);
}

export async function storage_set(key: string, value: any): Promise<boolean> {
  try {
    await browser.storage.local.set({ [key]: value });
    return true;
  } catch (error) {
    return false;
  }
}

export async function storage_get(key: string): Promise<any> {
  try {
    const result = await browser.storage.local.get([key]);
    return result[key] === undefined ? null : result[key];
  } catch (error) {
    return null;
  }
}

export async function storage_remove(key: string): Promise<any> {
  try {
    await browser.storage.local.remove([key]);
    return true;
  } catch (error) {
    return false;
  }
}

export async function browser_load_all(prefix: string | null = null): Promise<any> {
  const result = await browser.storage.local.get(null);
  let ret = result;
  // Only return properties with keys starting with prefix
  if (prefix) {
    ret = {};
    for (let key in result) {
      if (key.startsWith(prefix)) {
        // remove prefix from key
        ret[key.substring(prefix.length)] = JSON.parse(result[key] as string) ?? result[key];
      }
    }
  }
  return ret;
}

export async function load_all(prefix: string | null = null): Promise<any> {
  try {
    const result = await browser.storage.local.get(null);
    let ret = result;
    // Only return properties with keys starting with prefix
    if (prefix) {
      ret = {};
      for (let key in result) {
        if (key.startsWith(prefix)) {
           // remove prefix from key
           const value = result[key];
           ret[key.substring(prefix.length)] = typeof value === 'string' ? (JSON.parse(value) ?? value) : value;
         }
      }
    }
    return ret;
  } catch (error) {
    return {};
  }
}

export async function load_data(key: string): Promise<any> {
  const data = browser?.storage ? await browser_get(key) : window.localStorage.getItem(key);
  // console.log("load",key,data);
  try {
    return JSON.parse(data as string);
  } catch (error) {
    return data || [];
  }
}

export async function remove_data(key: string): Promise<any> {
  const ret = browser?.storage ? await browser_remove(key) : window.localStorage.removeItem(key);
  return ret;
}

export async function save_data(key: string, data: any): Promise<any> {
  // chrome.storage.local.set({key:JSON.stringify(data)});
  const ret = browser?.storage ? await browser_set(key, JSON.stringify(data)) : window.localStorage.setItem(key, JSON.stringify(data));
  return ret;
}

// ---------------------------------------------------------------------------
// 经典配置：上传端的「全部共享」和下载端的「全部接收」各一份，结构相同，靠 type 区分方向

// 上传端「全部共享」。键名沿用原版，所以老用户不用迁移
export const CLASSIC_UPLOAD_KEY = 'COOKIE_SYNC_SETTING';
// 下载端「全部接收」
export const CLASSIC_DOWNLOAD_KEY = 'COOKIE_DOWNLOAD_SETTING';

export interface ClassicConfig {
  endpoint: string;
  password: string;
  interval: number;
  // 一行一个域名关键词
  domains: string;
  uuid: string;
  // 上传端是 up 或 pause，下载端是 down 或 pause
  type: string;
  keep_live: string;
  with_storage: number;
  blacklist: string;
  headers: string;
  expire_minutes: number;
  crypto_type: string;
}

// 没有配置过时 load_data 返回 []，所以除了看是不是对象，还要看有没有 type
export const isClassicConfig = (value: any): value is ClassicConfig =>
  !!value && typeof value === 'object' && !Array.isArray(value) && !!value.type;

const isPlainObject = (value: any): boolean => !!value && typeof value === 'object' && !Array.isArray(value);

// 界面改成「上传端 / 下载端」之后，把旧的存储换成新的结构。每一步都可以重复执行
export async function migrateSettings(): Promise<void> {
  // 原版只有一份经典配置，下载方向的挪到下载端自己的键上，上传端这边先停着
  const upload = await load_data(CLASSIC_UPLOAD_KEY);
  let was_down = false;
  if (isClassicConfig(upload) && upload.type == 'down') {
    const download = await load_data(CLASSIC_DOWNLOAD_KEY);
    if (!isClassicConfig(download)) await save_data(CLASSIC_DOWNLOAD_KEY, upload);
    await save_data(CLASSIC_UPLOAD_KEY, { ...upload, type: 'pause' });
    was_down = true;
  }
  // 按网站同步的总开关拆成上传、下载两个
  const setting = await load_data("SITE_SYNC_SETTING");
  if (isPlainObject(setting) && setting.up_enabled === undefined) {
    await save_data("SITE_SYNC_SETTING", { ...setting, up_enabled: setting.enabled ? 1 : 0, down_enabled: setting.enabled ? 1 : 0 });
  }
  // 记住的页签：classic / site 换成 up / down
  const mode = await load_data("UI_MODE");
  if (mode === 'classic' || mode === 'site') {
    await save_data("UI_MODE", mode === 'classic' && was_down ? 'down' : 'up');
  }
}

export async function upload_cookie(payload: UploadPayload): Promise<any> {
  const { uuid, password } = payload;
  // console.log( payload );
  // none of the fields can be empty
  if (!password || !uuid) {
    // 后台环境里没有 alert，只记角标并返回失败
    showBadge("err");
    return false;
  }
  const domains = payload.domains?.trim().length ? payload.domains.trim().split("\n") : [];

  const blacklist = payload.blacklist?.trim().length ? payload.blacklist.trim().split("\n") : [];

  const cookies = await get_cookie_by_domains(domains, blacklist);
  const with_storage = payload['with_storage'] || 0;
  const local_storages = with_storage ? await get_local_storage_by_domains(domains) : {};

  let headers: any = { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }
  // Add authentication header
  try {
    if (payload.headers?.trim().length) {
      let extraHeaderPairs = payload.headers.trim().split("\n");
      extraHeaderPairs.forEach((extraHeaderPair, index) => {
        let extraHeaderPairKV = String(extraHeaderPair).split(":");
        if (extraHeaderPairKV?.length > 1) {
          headers[extraHeaderPairKV[0]] = extraHeaderPairKV[1];
        } else {
          console.log("error", "Header parsing error: ", extraHeaderPair);
          showBadge("fail", "orange");
        }
      })
    }
  } catch (error) {
    console.log("error", error);
    showBadge("err");
    return false;
  }
  // Encrypt cookie with AES
  const data_to_encrypt = JSON.stringify({ "cookie_data": cookies, "local_storage_data": local_storages, "update_time": new Date() });
  const crypto_type = payload.crypto_type || 'legacy';
  const encrypted = cookie_encrypt(payload.uuid, data_to_encrypt, payload.password, crypto_type);
  const endpoint = payload.endpoint.trim().replace(/\/+$/, '') + '/update';

  // get sha256 of the encrypted data
  const sha256 = CryptoJS.SHA256(uuid + "-" + password + "-" + endpoint + "-" + data_to_encrypt).toString();
  console.log("sha256", sha256);
  const last_uploaded_info = await load_data('LAST_UPLOADED_COOKIE');
  // If same content has been uploaded within 24 hours, don't upload again
  if ((!payload.no_cache || parseInt(payload.no_cache.toString()) < 1) && last_uploaded_info && last_uploaded_info.sha256 === sha256 && new Date().getTime() - last_uploaded_info.timestamp < 1000 * 60 * 60 * 24) {
    console.log("same data in 24 hours, skip1");
    return { action: 'done', note: 'Local Cookie data unchanged, not uploading' };
  }

  const payload2 = {
    uuid: payload.uuid,
    encrypted: encrypted,
    crypto_type: crypto_type
  };
  // console.log( endpoint, payload2 );
  try {
    showBadge("↑", "green");
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: headers,
      body: gzip(JSON.stringify(payload2)) as any
    });
    const result = await response.json();

    if (result && result.action === 'done')
      await save_data('LAST_UPLOADED_COOKIE', { "timestamp": new Date().getTime(), "sha256": sha256 });

    return result;
  } catch (error) {
    console.log("error", error);
    showBadge("err");
    return false;
  }
}

export async function download_cookie(payload: DownloadPayload): Promise<any> {
  const { uuid, password, expire_minutes, crypto_type } = payload;
  let endpoint = payload.endpoint.trim().replace(/\/+$/, '') + '/get/' + uuid;
  // 如果指定了加密算法，添加查询参数
  if (crypto_type) {
    endpoint += `?crypto_type=${crypto_type}`;
  }
  try {
    showBadge("↓", "blue");
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json'
      }
    });
    const result = await response.json();
    if (result && result.encrypted) {
      const useCryptoType = crypto_type || result.crypto_type || 'legacy';
      const { cookie_data, local_storage_data } = cookie_decrypt(uuid, result.encrypted, password, useCryptoType);
      let action = 'done';
      if (cookie_data) {
        await applyCookieData(cookie_data, expire_minutes);
      } else {
        action = 'false';
      }

      console.log("local_storage_data", local_storage_data);
      await writeLocalStorageData(local_storage_data);

      return { action };
    }
  } catch (error) {
    console.log("error", error);
    showBadge("err");
    return false;
  }
}

// 把云端解出的 Cookie 写回浏览器，返回成功写入的条数
export async function applyCookieData(cookie_data: CookieData | undefined, expire_minutes?: number): Promise<number> {
  let applied = 0;
  if (!cookie_data) return applied;
  for (let domain in cookie_data) {
    // console.log( "domain" , cookies[domain] );
    if (Array.isArray(cookie_data[domain])) {
      for (let cookie of cookie_data[domain]) {
        let new_cookie: any = {};
        ['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite'].forEach(key => {
          if (key == 'sameSite' && cookie[key].toLowerCase() == 'unspecified' && is_firefox()) {
            // In Firefox, unspecified will cause cookie setting to fail
            // https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/cookies/SameSiteStatus
            new_cookie['sameSite'] = 'no_restriction';
          } else {
            new_cookie[key] = cookie[key];
          }
        });
        if (expire_minutes) {
          // Current timestamp (seconds)
          const now = parseInt((new Date().getTime() / 1000).toString());
          new_cookie.expirationDate = now + parseInt(expire_minutes.toString()) * 60;
        }
        new_cookie.url = buildUrl(cookie.secure, cookie.domain, cookie.path);
        try {
          await browser.cookies.set(new_cookie);
          applied++;
        } catch (error) {
          showBadge("err");
          console.log("set cookie error", error);
        }
      }
    }
  }
  return applied;
}

// 把云端解出的 Local Storage 暂存到 LS-<域名>，由 content script 在对应页面上写入
export async function writeLocalStorageData(local_storage_data: LocalStorageData | undefined): Promise<void> {
  if (!local_storage_data) return;
  for (let domain in local_storage_data) {
    const key = 'LS-' + domain;
    await save_data(key, local_storage_data[domain]);
    console.log("save local storage", key);
  }
}

function cookie_decrypt(uuid: string, encrypted: string, password: string, crypto_type: string = 'legacy'): any {
  const hash = CryptoJS.MD5(uuid + '-' + password).toString();
  const the_key = hash.substring(0, 16);
  
  if (crypto_type === 'aes-128-cbc-fixed') {
    // 新的标准 AES-128-CBC 算法，使用固定 IV
    const fixedIv = CryptoJS.enc.Hex.parse('00000000000000000000000000000000'); // 16字节的0
    const options = {
      iv: fixedIv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7
    };
    // 直接解密原始加密数据
    const decrypted = CryptoJS.AES.decrypt(encrypted, CryptoJS.enc.Utf8.parse(the_key), options).toString(CryptoJS.enc.Utf8);
    const parsed = JSON.parse(decrypted);
    return parsed;
  } else {
    // 原有的 legacy 算法
    const decrypted = CryptoJS.AES.decrypt(encrypted, the_key).toString(CryptoJS.enc.Utf8);
    const parsed = JSON.parse(decrypted);
    return parsed;
  }
}

function cookie_encrypt(uuid: string, data: string, password: string, crypto_type: string = 'legacy'): string {
  const hash = CryptoJS.MD5(uuid + '-' + password).toString();
  const the_key = hash.substring(0, 16);
  
  if (crypto_type === 'aes-128-cbc-fixed') {
    // 新的标准 AES-128-CBC 算法，使用固定 IV
    const fixedIv = CryptoJS.enc.Hex.parse('00000000000000000000000000000000'); // 16字节的0
    const options = {
      iv: fixedIv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7
    };
    // 使用原始加密数据，不包含 CryptoJS 格式包装
    const encrypted = CryptoJS.AES.encrypt(data, CryptoJS.enc.Utf8.parse(the_key), options);
    return encrypted.ciphertext.toString(CryptoJS.enc.Base64);
  } else {
    // 原有的 legacy 算法
    const encrypted = CryptoJS.AES.encrypt(data, the_key).toString();
    return encrypted;
  }
}

export async function get_local_storage_by_domains(domains: string[] = []): Promise<LocalStorageData> {
  let ret_storage: LocalStorageData = {};
  const local_storages = await browser_load_all('LS-');
  if (Array.isArray(domains) && domains.length > 0) {
    for (const domain of domains) {
      for (const key in local_storages) {
        if (key.indexOf(domain) >= 0) {
          console.log("domain matched", domain, key);
          ret_storage[key] = local_storages[key];
        }
      }
    }
  }
  return ret_storage;
}

async function get_cookie_by_domains(domains: string[] = [], blacklist: string[] = []): Promise<CookieData> {
  let ret_cookies: CookieData = {};
  // Get cookies
  if (browser.cookies) {
    const cookies = await browser.cookies.getAll({ partitionKey: {} });
    // console.log("cookies", cookies);
    if (Array.isArray(domains) && domains.length > 0) {
      console.log("domains", domains);
      for (const domain of domains) {
        ret_cookies[domain] = [];
        for (const cookie of cookies) {
          if (cookie.domain?.includes(domain)) {
            ret_cookies[domain].push(cookie);
          }
        }
      }
    }
    else {
      console.log("domains is empty");
      for (const cookie of cookies) {
        // console.log("the cookie", cookie);
        if (cookie.domain) {

          let in_blacklist = false;
          for (const black of blacklist) {
            if (cookie.domain.includes(black)) {
              console.log("blacklist matched", cookie.domain, black);
              in_blacklist = true;
            }
          }

          if (!in_blacklist) {
            if (!ret_cookies[cookie.domain]) {
              ret_cookies[cookie.domain] = [];
            }
            ret_cookies[cookie.domain].push(cookie);
          }
        }

      }
    }

  }
  // console.log( "ret_cookies", ret_cookies );
  return ret_cookies;
}

function buildUrl(secure: boolean, domain: string, path: string): string {
  if (domain.startsWith('.')) {
    domain = domain.substr(1);
  }
  return `http${secure ? 's' : ''}://${domain}${path}`;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function showBadge(text: string, color: string = "red", delay: number = 5000): void {
  (browser.action ?? browser.browserAction).setBadgeText({ text: text });
  (browser.action ?? browser.browserAction).setBadgeBackgroundColor({ color: color });
    setTimeout(() => {
      (browser.action ?? browser.browserAction).setBadgeText({ text: '' });
    }, delay);
}

// ---------------------------------------------------------------------------
// 按网站分发：每个网站有独立的端到端密码
//
// 服务器只看到一个由「公用 UUID + 网站标识 + 网站密码」派生出来的存储键（当作 UUID 使用），
// 看不到 UUID、网址和密码；密文格式与经典模式完全一致，原版插件和现有工具
// 用「派生键 + 网站密码」照样能解。
// ---------------------------------------------------------------------------

export interface SiteProfile {
  id: string;
  label: string;
  // 参与派生存储键的规范主域名，两端必须一致
  site_id: string;
  // 域名组，包含全部子域名；只决定带哪些 Cookie，不参与派生
  domains: string[];
  direction: 'up' | 'down';
  endpoint: string;
  uuid: string;
  password: string;
  // 派生后缓存的存储键，服务器把它当作 UUID
  site_key: string;
  crypto_type: string;
  with_storage: number;
  expire_minutes?: number;
  last_sync?: number;
  last_result?: string;
  // 正在撤销：后台同步看到这个标记会跳过，免得把 Cookie 又传回旧键盖掉撤销标记
  revoking?: boolean;
  // 到期时间（毫秒时间戳），不填表示永不到期
  expires_at?: number;
  // 已到期：上传方停止上传，接收方已清理本地数据；续期后清除
  expired?: boolean;
  // 已经为哪一次到期（expires_at 的值）清理过本地，避免同一次到期反复清理
  wiped_for?: number;
  // 退出登录网址：到期或撤销时先访问它，让网站把会话作废
  logout_url?: string;
  // 服务器是否支持到期保护（/update 的返回里带 expires_at）
  server_expiry?: boolean;
}

export interface SiteSyncSetting {
  // 旧版的总开关。迁移后不再使用，留着只是为了读出旧数据
  enabled?: number;
  // 上传端、下载端里「单独网站」各自的自动同步开关
  up_enabled: number;
  down_enabled: number;
  endpoint: string;
  uuid: string;
  interval: number;
  crypto_type: string;
  with_storage: number;
  expire_minutes: number;
}

export interface ShareSiteEntry {
  // 服务器地址
  h: string;
  // 公用 UUID
  u: string;
  // 网站标识
  s: string;
  // 域名组
  d: string[];
  // 网站密码
  p: string;
  // 加密算法
  c: string;
  // 名称
  n?: string;
  // 到期时间（毫秒时间戳）
  e?: number;
  // 退出登录网址
  o?: string;
}

const SITE_KEY_VERSION = 'cookiecloud-site-v1';
// PBKDF2 迭代次数，对应 OWASP 对 PBKDF2-SHA256 的建议值；只在新建或修改配置时计算一次
const SITE_KEY_ITERATIONS = 600000;
const SHARE_CODE_PREFIX = 'CCSITE1:';

// 这些后缀本身不是可注册域名，其下的主域名要取三段，如 example.com.cn
const MULTI_PART_SUFFIXES = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.hk', 'com.tw', 'com.au', 'net.au', 'org.au', 'com.sg', 'com.my', 'com.tr', 'com.br', 'com.ar', 'com.mx',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'co.jp', 'ne.jp', 'or.jp', 'ac.jp',
  'co.kr', 'co.nz', 'co.in', 'co.za', 'co.id', 'com.ua',
]);

// 把网址或域名规范化为小写主机名
export function normalizeHost(input: string): string {
  let text = input.trim().toLowerCase();
  if (!text) throw new Error('empty host');
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = 'http://' + text;
  let host: string;
  try {
    host = new URL(text).hostname;
  } catch (error) {
    throw new Error('invalid host');
  }
  host = host.replace(/\.+$/, '');
  if (!host) throw new Error('empty host');
  return host;
}

// 取可注册的主域名：a.b.example.com -> example.com
export function registrableDomain(host: string): string {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return parts.join('.');
  const last_two = parts.slice(-2).join('.');
  return MULTI_PART_SUFFIXES.has(last_two) ? parts.slice(-3).join('.') : last_two;
}

export function normalizeSiteId(input: string): string {
  return registrableDomain(normalizeHost(input));
}

// 域名组统一成小写、去掉开头的点和结尾的斜杠，并按长度降序，匹配时先命中更具体的域名
export function normalizeDomains(input: string | string[] | undefined): string[] {
  const list = Array.isArray(input) ? input : String(input || '').split(/[\n,]+/);
  const seen = new Set<string>();
  for (const raw of list) {
    const domain = raw.trim().toLowerCase().replace(/^\.+/, '').replace(/\/+$/, '');
    if (domain) seen.add(domain);
  }
  return [...seen].sort((a, b) => b.length - a.length);
}

// 严格的后缀匹配：原版的子串匹配会让 qq.com 带走 xqq.com 的 Cookie，
// 分给不同的人时会变成跨站泄露
export function domainMatches(host: string | null | undefined, siteDomain: string): boolean {
  if (!host) return false;
  const h = host.replace(/^\./, '').toLowerCase();
  const s = siteDomain.trim().replace(/^\./, '').toLowerCase();
  return !!s && (h === s || h.endsWith('.' + s));
}

// 存储键只由这三项决定，所以拿到 A 网站密码的人算不出 B 网站的键
export async function deriveSiteKey(uuid: string, siteId: string, password: string): Promise<string> {
  const encoder = new TextEncoder();
  const material = encoder.encode(`${SITE_KEY_VERSION}\n${uuid.trim()}\n${siteId.trim()}\n${password}`);
  const key = await crypto.subtle.importKey('raw', material, { name: 'PBKDF2', hash: 'SHA-256' }, false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(SITE_KEY_VERSION), iterations: SITE_KEY_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function ensureSiteKey(profile: SiteProfile): Promise<string> {
  return profile.site_key || deriveSiteKey(profile.uuid, profile.site_id, profile.password);
}

export function encodeShareCode(entries: ShareSiteEntry[]): string {
  // URL 安全的 base64，去掉填充，方便直接粘贴
  const body = Base64.encode(JSON.stringify({ v: 1, sites: entries }))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return SHARE_CODE_PREFIX + body;
}

export function decodeShareCode(code: string): ShareSiteEntry[] {
  const text = code.trim();
  if (!text.startsWith(SHARE_CODE_PREFIX)) throw new Error('invalid share code');
  const body = text.slice(SHARE_CODE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
  let parsed: any;
  try {
    parsed = JSON.parse(Base64.decode(body));
  } catch (error) {
    throw new Error('invalid share code');
  }
  const sites = parsed?.sites;
  if (!Array.isArray(sites) || sites.length === 0) throw new Error('invalid share code');
  return sites.map((item: any) => {
    if (!item?.h || !item?.u || !item?.s || !item?.p) throw new Error('invalid share code');
    return {
      h: String(item.h),
      u: String(item.u),
      s: String(item.s),
      d: Array.isArray(item.d) ? item.d.map(String) : [String(item.s)],
      p: String(item.p),
      c: item.c || 'legacy',
      n: item.n ? String(item.n) : undefined,
      e: item.e ? Number(item.e) : undefined,
      o: item.o ? String(item.o) : undefined,
    };
  });
}

// 收集某个网站要同步的数据；预览和上传共用，保证看到的就是会带上的
export async function collectSiteData(
  profile: Pick<SiteProfile, 'domains' | 'with_storage'>,
  allCookies?: any[],
  allLS?: any
): Promise<{ cookie_data: CookieData; local_storage_data: LocalStorageData; cookie_count: number }> {
  const domains = normalizeDomains(profile.domains);
  const cookie_data: CookieData = {};
  for (const domain of domains) cookie_data[domain] = [];
  const cookies = allCookies || await browser.cookies.getAll({ partitionKey: {} });
  let cookie_count = 0;
  // 每条 Cookie 只归入最具体的那个域名，不会重复出现
  for (const cookie of cookies) {
    const owner = domains.find(domain => domainMatches(cookie.domain, domain));
    if (owner) {
      cookie_data[owner].push(cookie);
      cookie_count++;
    }
  }
  const local_storage_data: LocalStorageData = {};
  if (profile.with_storage) {
    const storages = allLS || await browser_load_all('LS-');
    for (const host in storages) {
      if (domains.some(domain => domainMatches(host, domain))) local_storage_data[host] = storages[host];
    }
  }
  return { cookie_data, local_storage_data, cookie_count };
}

// 把明文加密后写到服务器；服务器把派生键当作 UUID 存成文件
async function postSiteBlob(profile: SiteProfile, data: string): Promise<any> {
  const crypto_type = profile.crypto_type || 'legacy';
  const site_key = await ensureSiteKey(profile);
  const encrypted = cookie_encrypt(site_key, data, profile.password, crypto_type);
  const endpoint = profile.endpoint.trim().replace(/\/+$/, '') + '/update';
  const payload: any = { uuid: site_key, encrypted, crypto_type };
  // 到期时间明文交给服务器：到期后服务器拒绝提供数据，数据本身保留，续期即恢复。
  // 旧版服务器会忽略这个字段
  if (profile.expires_at) payload.expires_at = profile.expires_at;
  try {
    showBadge("↑", "green");
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
      body: gzip(JSON.stringify(payload)) as any
    });
    if (!response.ok) return { action: 'error', note: `HTTP ${response.status}` };
    const result = await response.json();
    if (!result || result.action !== 'done') return { action: 'error', note: 'server rejected' };
    // 旧版服务器的返回里没有 expires_at 字段
    return { action: 'done', server_expiry: Object.prototype.hasOwnProperty.call(result, 'expires_at') };
  } catch (error) {
    console.log("error", error);
    showBadge("err");
    return { action: 'error', note: String(error) };
  }
}

export function isSiteExpired(profile: SiteProfile, now: number = Date.now()): boolean {
  return !!profile.expires_at && now >= profile.expires_at;
}

export async function uploadSiteProfile(profile: SiteProfile, allCookies?: any[], allLS?: any, noCache = false): Promise<any> {
  if (!profile.uuid || !profile.password || !profile.site_key) {
    showBadge("err");
    return { action: 'error', note: 'profile not ready' };
  }
  // 已到期的共享不再上传，续期（改成未来的时间）后自动恢复
  if (profile.direction === 'up' && isSiteExpired(profile)) {
    return { action: 'expired', expires_at: profile.expires_at };
  }
  const { cookie_data, local_storage_data, cookie_count } = await collectSiteData(profile, allCookies, allLS);
  // 域名组和退出登录网址随密文一起带上，接收方清理本地数据时要用
  const site = { "id": profile.site_id, "domains": normalizeDomains(profile.domains), "logout_url": profile.logout_url || '' };
  const expires_at = profile.expires_at || null;
  const endpoint = profile.endpoint.trim().replace(/\/+$/, '') + '/update';
  // 内容没变就不重复上传，省下服务器的限流额度；update_time 不参与摘要
  const sha256 = CryptoJS.SHA256(profile.site_key + "-" + endpoint + "-" + JSON.stringify({ cookie_data, local_storage_data, site, expires_at })).toString();
  const cache_key = 'LAST_UPLOADED_SITE_' + profile.id;
  if (!noCache) {
    // If same content has been uploaded within 24 hours, don't upload again
    const last_uploaded_info = await load_data(cache_key);
    if (last_uploaded_info && last_uploaded_info.sha256 === sha256 && new Date().getTime() - last_uploaded_info.timestamp < 1000 * 60 * 60 * 24) {
      return { action: 'done', note: 'unchanged', cookie_count, server_expiry: profile.server_expiry, expires_at: profile.expires_at || null };
    }
  }

  const data_to_encrypt = JSON.stringify({ "cookie_data": cookie_data, "local_storage_data": local_storage_data, "update_time": new Date(), expires_at, site });
  const result = await postSiteBlob(profile, data_to_encrypt);
  if (result.action === 'done')
    await save_data(cache_key, { "timestamp": new Date().getTime(), "sha256": sha256 });

  return { ...result, cookie_count, expires_at: profile.expires_at || null };
}

// 下载并解密某个网站的数据。只负责拿到结果，到期和撤销的本地清理统一由 settleSiteSync 处理
export async function downloadSiteProfile(profile: SiteProfile): Promise<any> {
  if (!profile.site_key || !profile.password) {
    showBadge("err");
    return { action: 'error', note: 'profile not ready' };
  }
  const site_key = profile.site_key;
  // 密码不对时派生键不同，服务器直接 404，密文根本拿不到
  const endpoint = profile.endpoint.trim().replace(/\/+$/, '') + '/get/' + site_key;
  try {
    showBadge("↓", "blue");
    // 必须绕过浏览器缓存：到期时的 410 响应会被浏览器缓存下来，续期后就会一直读到旧的「已到期」
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store'
    });
    if (response.status === 404) return { action: 'not_found' };
    // 服务器判定已到期：数据还在服务器上，只是不再提供
    if (response.status === 410) {
      const body = await response.json().catch(() => null);
      return { action: 'expired', expires_at: body && body.expires_at ? Number(body.expires_at) : profile.expires_at };
    }
    if (!response.ok) return { action: 'error', note: `HTTP ${response.status}` };
    const result = await response.json();
    if (!result || !result.encrypted) return { action: 'error', note: 'empty response' };

    const useCryptoType = profile.crypto_type || result.crypto_type || 'legacy';
    const parsed = cookie_decrypt(site_key, result.encrypted, profile.password, useCryptoType);
    const logout_url = parsed && parsed.site ? (parsed.site.logout_url || '') : undefined;

    // 上传方已撤销
    if (parsed && parsed.revoked) {
      return { action: 'revoked', logout_url: parsed.logout_url || logout_url };
    }

    // 旧版服务器不会拦截，这里按数据里的到期时间再判断一次
    if (parsed && parsed.expires_at && Date.now() >= Number(parsed.expires_at)) {
      return { action: 'expired', expires_at: Number(parsed.expires_at), logout_url };
    }

    const cookie_count = await applyCookieData(parsed.cookie_data, profile.expire_minutes);
    await writeLocalStorageData(parsed.local_storage_data);
    return {
      action: 'done',
      cookie_count,
      expires_at: parsed.expires_at ? Number(parsed.expires_at) : undefined,
      logout_url,
    };
  } catch (error) {
    console.log("error", error);
    showBadge("err");
    return { action: 'error', note: String(error) };
  }
}

// 撤销：用旧键上传一个空的「已撤销」标记，覆盖掉服务器上的 Cookie。
// 原版客户端收到后不会写入任何东西，按网站模式的接收方则会清理本地该网站的数据
export async function revokeSiteProfile(profile: SiteProfile): Promise<any> {
  const data_to_encrypt = JSON.stringify({
    "cookie_data": {},
    "local_storage_data": {},
    "revoked": true,
    "revoked_domains": normalizeDomains(profile.domains),
    "logout_url": profile.logout_url || '',
    "update_time": new Date()
  });
  // 撤销标记不带到期时间，保证服务器总是把它返回给接收方
  const result = await postSiteBlob({ ...profile, expires_at: undefined }, data_to_encrypt);
  if (result.action === 'done') await remove_data('LAST_UPLOADED_SITE_' + profile.id);
  return result;
}

// 确认旧键上确实是撤销标记。撤销和后台上传之间有个很短的竞争窗口，
// 如果标记被并发上传盖掉了，这里再写一次
export async function ensureRevoked(profile: SiteProfile): Promise<boolean> {
  const site_key = await ensureSiteKey(profile);
  const endpoint = profile.endpoint.trim().replace(/\/+$/, '') + '/get/' + site_key;
  try {
    // 必须绕过浏览器缓存：到期时的 410 响应会被浏览器缓存下来，续期后就会一直读到旧的「已到期」
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store'
    });
    const result = response.ok ? await response.json() : null;
    if (result && result.encrypted) {
      const parsed = cookie_decrypt(site_key, result.encrypted, profile.password, profile.crypto_type || 'legacy');
      if (parsed && parsed.revoked) return true;
    }
  } catch (error) {
    console.log("error", error);
  }
  const again = await revokeSiteProfile(profile);
  return again && again.action === 'done';
}

// 删除本浏览器里属于这些域名（含子域名）的 Cookie 和暂存的 Local Storage
export async function wipeSiteData(domains: string[] | undefined): Promise<number> {
  const list = normalizeDomains(domains);
  let removed = 0;
  for (const domain of list) {
    const cookies = await browser.cookies.getAll({ domain });
    for (const cookie of cookies) {
      // getAll 的 domain 只是模糊过滤，删除前再严格匹配一次
      if (!domainMatches(cookie.domain, domain)) continue;
      try {
        await browser.cookies.remove({ url: buildUrl(cookie.secure, cookie.domain, cookie.path), name: cookie.name });
        removed++;
      } catch (error) {
        console.log("remove cookie error", error);
      }
    }
  }
  const storages = await browser_load_all('LS-');
  for (const host in storages) {
    if (list.some(domain => domainMatches(host, domain))) await remove_data('LS-' + host);
  }
  return removed;
}

// ---------------------------------------------------------------------------
// 到期与撤销时的本地清理
// ---------------------------------------------------------------------------

export const WIPE_LS_KEY = 'WIPE_LS';
// 清理任务保留 7 天：期间这个网站的其他页面地址第一次打开时也会被清一次
const WIPE_LS_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// 在后台标签页打开退出登录网址，等它加载完（最多 8 秒）后关掉。
// 网站如果支持「访问即退出」，会话会在网站那边作废
async function visitAndClose(url: string, timeout_ms = 8000): Promise<void> {
  try {
    const tab = await browser.tabs.create({ url, active: false });
    if (!tab.id) return;
    const tab_id = tab.id;
    await new Promise<void>((resolve) => {
      let timer: any;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        browser.tabs.onUpdated.removeListener(listener);
        resolve();
      };
      const listener = (tabId: number, changeInfo: { status?: string }) => {
        if (tabId === tab_id && changeInfo.status === 'complete') finish();
      };
      timer = setTimeout(finish, timeout_ms);
      browser.tabs.onUpdated.addListener(listener);
    });
    await browser.tabs.remove(tab_id);
  } catch (error) {
    console.log("logout url error", error);
  }
}

// 登记一个 Local Storage 清理任务：content script 会在该网站的页面上清空 localStorage
export async function markLocalStorageWipe(domains: string[] | undefined): Promise<void> {
  const list = normalizeDomains(domains);
  if (list.length === 0) return;
  const stored = await load_data(WIPE_LS_KEY);
  const now = Date.now();
  const kept = (Array.isArray(stored) ? stored : []).filter((item: any) =>
    item && Array.isArray(item.domains) && now - item.created < WIPE_LS_RETENTION_MS && !item.domains.some((domain: string) => list.includes(domain)));
  kept.push({ domains: list, created: now, done: [] });
  await save_data(WIPE_LS_KEY, kept);
}

// 到期或撤销时的本地清理：先访问退出登录网址（如果配置了），再清 Cookie 和 Local Storage
export async function purgeSite(profile: SiteProfile, logoutUrl?: string): Promise<number> {
  const url = (logoutUrl || profile.logout_url || '').trim();
  if (/^https?:\/\//i.test(url)) await visitAndClose(url);
  const removed = await wipeSiteData(profile.domains);
  await markLocalStorageWipe(profile.domains);
  return removed;
}

// 处理一次同步结果，返回更新后的配置；返回 null 表示这条配置应被移除（对方已撤销）。
// 上传方和接收方、后台和弹窗都走这里，本地清理只在这一处执行
export async function settleSiteSync(profile: SiteProfile, result: any): Promise<SiteProfile | null> {
  const action = result && result.action;
  const next: SiteProfile = { ...profile, last_sync: Date.now(), last_result: action || 'error' };
  if (action === 'revoked') {
    await purgeSite(profile, result.logout_url);
    return null;
  }
  if (action === 'expired') {
    const expires_at = Number(result.expires_at) || profile.expires_at;
    next.expires_at = expires_at;
    next.expired = true;
    // 上传方只是停止上传，不能动自己浏览器里的数据
    if (profile.direction !== 'down') return next;
    // 同一次到期只清理一次：之后对方登录自己的账号，不能再被清掉
    const already_wiped = expires_at ? profile.wiped_for === expires_at : !!profile.expired;
    if (!already_wiped) {
      await purgeSite({ ...profile, expires_at }, result.logout_url);
      next.wiped_for = expires_at || profile.wiped_for;
    }
    return next;
  }
  if (action === 'done') {
    // 续期后服务器恢复提供数据，这里自动回到正常状态
    next.expires_at = result.expires_at ? Number(result.expires_at) : undefined;
    next.expired = false;
    if (result.logout_url !== undefined) next.logout_url = result.logout_url || undefined;
    if (result.server_expiry !== undefined) next.server_expiry = result.server_expiry;
  }
  return next;
}