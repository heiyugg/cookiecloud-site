import React from 'react';
import browser from 'webextension-polyfill';
import short_uid from 'short-uuid';
import { CopyToClipboard } from 'react-copy-to-clipboard';
import { load_data, save_data, isClassicConfig, CLASSIC_UPLOAD_KEY, CLASSIC_DOWNLOAD_KEY } from '../../utils/functions';
import type { ClassicConfig, SiteProfile, SiteSyncSetting } from '../../utils/functions';
import { CopyIcon } from './icons';

// 优先用浏览器语言的文案，缺失时回退到中文。
// 占位符在回退文案里也要替换，否则会原样显示 $1
export const t = (key: string, fallback: string, substitutions: string[] = []): string => {
  return browser.i18n.getMessage(key, substitutions)
    || fallback.replace(/\$(\d+)/g, (_match, index: string) => substitutions[Number(index) - 1] ?? '');
};

// up 是上传端（我分享给别人），down 是下载端（我接收别人的）
export type Role = 'up' | 'down';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const EXPIRE_PRESET_DAYS = [1, 7, 30, 90];

export type FormPanel = { kind: 'share' } | { kind: 'manual' } | { kind: 'edit'; profile: SiteProfile };
export type Panel = { kind: 'none' } | { kind: 'import' } | FormPanel;

// 把同步结果翻译成给用户看的一句话
export function resultMessage(result: any): string {
  switch (result && result.action) {
    case 'done':
      return result.note === 'unchanged' ? t('smStatusUnchanged', '内容没有变化，未重复上传') : t('smStatusDone', '成功');
    case 'not_found':
      return t('smImportNotFound', '服务器上没有找到数据：分享码可能不完整，或者已经被撤销');
    case 'revoked':
      return t('smImportRevoked', '该共享已被撤销');
    case 'expired':
      return t('smExpired', '已到期');
    default:
      return t('failedCheckInfo', '失败，请检查填写的信息是否正确');
  }
}

export function statusText(result?: string): string {
  switch (result) {
    case 'done':
      return t('smStatusDone', '成功');
    case 'not_found':
      return t('smStatusNotFound', '未找到');
    case 'revoked':
      return t('smStatusRevoked', '已撤销');
    case 'expired':
      return t('smExpired', '已到期');
    default:
      return t('smStatusError', '失败');
  }
}

// 到期时间下拉框应该选中的选项
export function expiryChoiceFor(expires_at?: number): string {
  if (!expires_at) return 'never';
  const days = Math.round((expires_at - Date.now()) / DAY_MS);
  return EXPIRE_PRESET_DAYS.includes(days) ? String(days) : 'custom';
}

// datetime-local 输入框要的本地时间格式：YYYY-MM-DDTHH:mm
export function toLocalInput(expires_at: number): string {
  const d = new Date(expires_at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const formatExpiry = (expires_at?: number) =>
  expires_at ? new Date(expires_at).toLocaleString() : t('smExpiresNever', '永不到期');

export const revokedAlert = () => alert(t('smStatusRevokedAlert', '对方已撤销该共享，本浏览器里这个网站的 Cookie 和登录信息已被清除'));

// 到期提示：接收方是本地数据被清掉了，上传方是停止上传了
export const expiredAlert = (direction: 'up' | 'down') => alert(direction === 'down'
  ? t('smExpiredAlert', '该共享已到期，本浏览器里这个网站的 Cookie 和登录信息已被清除。对方续期后会自动恢复。')
  : t('smExpiredUploadAlert', '该共享已到期，已停止上传。点「编辑」改成新的到期时间即可续期。'));

export const onCopySuccess = () => alert(t('copySuccess', '已复制到剪贴板'));

export const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
  <div>
    <label className="block text-sm font-medium text-gray-600 mb-1">{label}</label>
    {children}
    {hint && <div className="text-xs text-gray-500 mt-1">{hint}</div>}
  </div>
);

export const CopyButton: React.FC<{ text: string; title: string }> = ({ text, title }) => (
  <CopyToClipboard text={text} onCopy={onCopySuccess}>
    <button className="text-gray-400 hover:text-gray-600 ml-1 align-middle" title={title}>
      <CopyIcon className="w-3.5 h-3.5" />
    </button>
  </CopyToClipboard>
);

// 输入框左边带复制按钮、右边带一个灰色按钮，UUID 和密码都用这个样子
export const KeyInput: React.FC<{ value: string; onChange: (value: string) => void; copyTitle: string; secret?: boolean; placeholder?: string; buttonLabel: string; onButton: () => void }> =
  ({ value, onChange, copyTitle, secret, placeholder, buttonLabel, onButton }) => (
    <div className="flex">
      <div className="relative flex-1">
        <input
          type={secret ? "password" : "text"}
          className="form-input pl-10 pr-3"
          placeholder={placeholder}
          value={value}
          onChange={e => onChange(e.target.value)}
        />
        <CopyToClipboard text={value} onCopy={onCopySuccess}>
          <button
            className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
            title={copyTitle}
          >
            <CopyIcon />
          </button>
        </CopyToClipboard>
      </div>
      <button className="ml-2 px-3 py-2 bg-gray-500 text-white rounded hover:bg-gray-600 whitespace-nowrap" onClick={onButton}>
        {buttonLabel}
      </button>
    </div>
  );

export const CryptoSelect: React.FC<{ value: string; onChange: (value: string) => void }> = ({ value, onChange }) => (
  <Field
    label={t('cryptoAlgorithm', '加密算法')}
    hint={value === 'legacy'
      ? t('cryptoLegacyDesc', '使用CryptoJS加密算法，会动态生成IV')
      : t('cryptoAesCbcFixedDesc', '使用标准 AES-128-CBC 算法，IV固定为 0x0')}
  >
    <select className="form-select" value={value} onChange={e => onChange(e.target.value)}>
      <option value="legacy">{t('cryptoLegacy', 'CryptoJS(动态IV)')}</option>
      <option value="aes-128-cbc-fixed">{t('cryptoAesCbcFixed', 'AES-128-CBC(固定IV)')}</option>
    </select>
  </Field>
);

// 顶部的服务器地址、同步间隔，以及单独网站的默认值
export const DEFAULT_SETTING: SiteSyncSetting = {
  up_enabled: 1,
  down_enabled: 1,
  endpoint: 'https://ccc.ft07.com',
  uuid: '',
  interval: 10,
  crypto_type: 'legacy',
  with_storage: 1,
  expire_minutes: 60 * 24 * 365,
};

// 一份经典配置刚建出来时的样子。两端各一份，刚开始都是停着的；uuid 由调用方生成
export const DEFAULT_CLASSIC: Omit<ClassicConfig, 'uuid'> = {
  endpoint: 'https://ccc.ft07.com',
  password: '',
  interval: 10,
  domains: '',
  type: 'pause',
  keep_live: '',
  with_storage: 1,
  blacklist: 'google.com',
  headers: '',
  expire_minutes: 60 * 24 * 365,
  crypto_type: 'legacy',
};

// 读一份经典配置。旧版本把数字存成过字符串，这里归一化成数字，
// 否则 with_storage === 1 之类的严格比较会让控件显示成未选中
export async function loadClassic(key: string): Promise<ClassicConfig> {
  const stored = await load_data(key);
  const next: ClassicConfig = { ...DEFAULT_CLASSIC, uuid: String(short_uid.generate()) };
  if (isClassicConfig(stored)) {
    const numberOr = (value: any, fallback: number) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    Object.assign(next, stored, {
      with_storage: numberOr(stored.with_storage, next.with_storage),
      interval: numberOr(stored.interval, next.interval) || next.interval,
      expire_minutes: numberOr(stored.expire_minutes, next.expire_minutes),
    });
  }
  return next;
}

export const isPlainObject = (value: any): boolean => !!value && typeof value === 'object' && !Array.isArray(value);

// 顶部改了服务器地址：沿用旧地址的共享、接收和两份经典配置一起换过去。
// 在表单里单独指定过服务器的不动
export async function applyServerAddress(previous: string, next: string): Promise<void> {
  const profiles: SiteProfile[] = await load_data('SITE_PROFILES');
  if (Array.isArray(profiles)) {
    await save_data('SITE_PROFILES', profiles.map(profile =>
      profile.endpoint === previous ? { ...profile, endpoint: next } : profile));
  }
  for (const key of [CLASSIC_UPLOAD_KEY, CLASSIC_DOWNLOAD_KEY]) {
    const config = await load_data(key);
    if (isClassicConfig(config) && config.endpoint === previous) {
      await save_data(key, { ...config, endpoint: next });
    }
  }
}

// 顶部的同步间隔对所有同步生效，两份经典配置跟着改
export async function applyInterval(interval: number): Promise<void> {
  for (const key of [CLASSIC_UPLOAD_KEY, CLASSIC_DOWNLOAD_KEY]) {
    const config = await load_data(key);
    if (isClassicConfig(config)) await save_data(key, { ...config, interval });
  }
}
