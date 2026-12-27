import React, { useState } from 'react';
import short_uid from 'short-uuid';
import { normalizeHost, registrableDomain, normalizeSiteId, normalizeDomains, deriveSiteKey, collectSiteData } from '../../utils/functions';
import type { SiteProfile, SiteSyncSetting } from '../../utils/functions';
import { t, Field, CryptoSelect, FormPanel, DAY_MS, EXPIRE_PRESET_DAYS, expiryChoiceFor, toLocalInput } from './shared';

interface SiteFormProps {
  setting: SiteSyncSetting;
  panel: FormPanel;
  onSubmit: (profile: SiteProfile) => Promise<void>;
  onCancel: () => void;
}

// 新建共享、手动添加接收、编辑已有配置共用一个表单。
// 常用的放前面（网址、密码、到期时间），技术性的收在「高级设置」里
export const SiteForm: React.FC<SiteFormProps> = ({ setting, panel, onSubmit, onCancel }) => {
  const editing = panel.kind === 'edit' ? panel.profile : null;
  const direction: 'up' | 'down' = editing ? editing.direction : panel.kind === 'manual' ? 'down' : 'up';
  // 已在共享的网站：网站标识和密码一改，服务器上的键就变了，旧数据会留在服务器上。
  // 所以编辑时锁住这两项，要换密码走「撤销并换密码」
  const locked = !!editing && direction === 'up';
  // 到期时间和退出登录网址由上传方设置；接收方以服务器返回的为准
  const owns_expiry = direction === 'up';
  // 手动添加接收时，服务器和公用 UUID 是对方给的，必须能直接填；
  // 新建共享时用顶部的默认值就行，收在高级设置里
  const server_on_top = !editing && direction === 'down';
  const [label, setLabel] = useState(editing?.label || '');
  const [endpoint, setEndpoint] = useState(editing?.endpoint || setting.endpoint);
  const [uuid, setUuid] = useState(editing?.uuid || setting.uuid);
  const [url, setUrl] = useState('');
  const [siteId, setSiteId] = useState(editing?.site_id || '');
  const [domains, setDomains] = useState((editing?.domains || []).join('\n'));
  const [password, setPassword] = useState(editing?.password || '');
  const [withStorage, setWithStorage] = useState(!!(editing ? editing.with_storage : setting.with_storage));
  // 加密算法只能在新建时选：接收方按导入时的算法解密，中途改了会对不上
  const [cryptoType, setCryptoType] = useState(editing?.crypto_type || setting.crypto_type);
  const [expiryChoice, setExpiryChoice] = useState(expiryChoiceFor(editing?.expires_at));
  const [expiryCustom, setExpiryCustom] = useState(editing?.expires_at ? toLocalInput(editing.expires_at) : '');
  // 用户没动过到期时间时保留原来的绝对时间，免得每次保存都被悄悄往后推
  const [expiryTouched, setExpiryTouched] = useState(false);
  const [logoutUrl, setLogoutUrl] = useState(editing?.logout_url || '');
  const [preview, setPreview] = useState<{ rows: { domain: string; count: number }[]; total: number; hosts: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const domain_list = normalizeDomains(domains);
  const site_id_missing = !!siteId.trim() && !domain_list.includes(siteId.trim().toLowerCase());

  const applyUrl = () => {
    if (!url.trim()) return;
    try {
      const id = normalizeSiteId(url);
      setSiteId(id);
      // 域名组还是空的时候才自动填，用户改过的不覆盖
      if (!domains.trim()) setDomains(id);
      setPreview(null);
    } catch (error) {
      alert(t('smInvalidUrl', '网址格式不正确'));
    }
  };

  // 预览和上传走同一个收集函数，看到的就是会带上的
  const doPreview = async () => {
    setBusy(true);
    try {
      const data = await collectSiteData({ domains: domain_list, with_storage: withStorage ? 1 : 0 });
      const counts: { [domain: string]: number } = {};
      for (const group in data.cookie_data) {
        for (const cookie of data.cookie_data[group]) {
          counts[cookie.domain] = (counts[cookie.domain] || 0) + 1;
        }
      }
      const rows = Object.keys(counts).sort().map(domain => ({ domain, count: counts[domain] || 0 }));
      setPreview({ rows, total: data.cookie_count, hosts: Object.keys(data.local_storage_data) });
    } catch (error) {
      console.error(error);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    let site_id = '';
    try {
      site_id = registrableDomain(normalizeHost(siteId));
    } catch (error) {
      alert(t('smInvalidUrl', '网址格式不正确'));
      return;
    }
    let site_password = password.trim();
    if (!editing && direction === 'up' && !site_password) {
      // 默认用随机密码：原版的密钥只经过一次 MD5，人记住的密码扛不住穷举
      site_password = String(short_uid.generate());
    }
    if (!endpoint.trim() || !uuid.trim() || !site_id || domain_list.length === 0 || !site_password) {
      alert(t('fullMessagePlease', '请填写完整的信息'));
      return;
    }

    // 到期时间：下拉框选几天后，或者自己挑一个具体时间
    let expires_at: number | undefined = editing?.expires_at;
    const site_logout_url = (owns_expiry ? logoutUrl.trim() : editing?.logout_url || '').trim();
    if (owns_expiry) {
      if (!expiryTouched && editing) {
        expires_at = editing.expires_at;
      } else if (expiryChoice !== 'never') {
        const days = Number(expiryChoice);
        if (expiryChoice !== 'custom' && days > 0) {
          expires_at = Date.now() + days * DAY_MS;
        } else {
          expires_at = new Date(expiryCustom).getTime();
          if (!Number.isFinite(expires_at)) {
            alert(t('smExpiresInvalid', '请选择一个具体的到期时间'));
            return;
          }
        }
        if (expires_at <= Date.now()) {
          alert(t('smExpiresPast', '到期时间已经过去。想让对方立刻失效，请用「撤销并换密码」。'));
          return;
        }
      } else {
        expires_at = undefined;
      }
      if (site_logout_url && !/^https?:\/\//i.test(site_logout_url)) {
        alert(t('smInvalidUrl', '网址格式不正确'));
        return;
      }
    }

    setBusy(true);
    try {
      const site_key = locked && editing ? editing.site_key : await deriveSiteKey(uuid.trim(), site_id, site_password);
      const common = {
        label: label.trim() || site_id,
        site_id,
        domains: domain_list,
        with_storage: withStorage ? 1 : 0,
        expires_at,
        logout_url: site_logout_url || undefined,
      };
      let next: SiteProfile;
      if (editing) {
        next = { ...editing, ...common };
        // 续期后重新开始上传
        if (direction === 'up') next.expired = false;
        // 接收方改了密码要重新派生
        if (direction === 'down') {
          next = { ...next, password: site_password, site_key };
        }
      } else {
        next = {
          id: String(short_uid.generate()),
          ...common,
          direction,
          endpoint: endpoint.trim(),
          uuid: uuid.trim(),
          password: site_password,
          site_key,
          crypto_type: cryptoType,
          expire_minutes: setting.expire_minutes,
        };
      }
      await onSubmit(next);
    } catch (error) {
      console.error(error);
      alert(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const submitLabel = editing
    ? t('smSaveEdit', '保存')
    : direction === 'up' ? t('smSaveShare', '保存并上传') : t('smSaveManual', '保存并测试下载');

  const serverFields = (
    <>
      <Field label={t('serverHost', '服务器地址')}>
        <input type="text" className="form-input" value={endpoint} onChange={e => setEndpoint(e.target.value)} />
      </Field>
      <Field label={t('smSharedUuid', '公用 UUID')}>
        <input type="text" className="form-input" value={uuid} onChange={e => setUuid(e.target.value)} />
      </Field>
    </>
  );

  return (
    <div className="profile-card space-y-3">
      {server_on_top && serverFields}
      {!editing && (
        <Field label={t('smSiteUrl', '网站网址')} hint={t('smSiteUrlHint', '回车或点别处后，会自动填好网站标识和域名组')}>
          <input
            type="text"
            className="form-input"
            placeholder={t('smSiteUrlPlaceholder', '粘贴网址或输入域名，如 www.example.com')}
            value={url}
            onChange={e => { setUrl(e.target.value); setPreview(null); }}
            onBlur={applyUrl}
            onKeyDown={e => { if (e.key === 'Enter') applyUrl(); }}
          />
        </Field>
      )}
      <Field
        label={t('smSitePassword', '该网站的加密密码')}
        hint={locked ? undefined : direction === 'up' ? t('smPasswordHint', '留空则自动生成随机密码') : undefined}
      >
        <input
          type="text"
          className="form-input"
          disabled={locked}
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
      </Field>

      {owns_expiry && (
        <>
          <Field
            label={t('smExpires', '到期时间')}
            hint={t('smExpiresTip', '到期后服务器不再向对方提供数据，对方插件会清理本地的登录信息并停止同步。改成新的时间就是续期，对方会自动恢复。')}
          >
            <select
              className="form-select"
              value={expiryChoice}
              onChange={e => { setExpiryChoice(e.target.value); setExpiryTouched(true); }}
            >
              <option value="never">{t('smExpiresNever', '永不到期')}</option>
              {EXPIRE_PRESET_DAYS.map(days => (
                <option key={days} value={String(days)}>{t('smExpiresIn', '$1 天后', [String(days)])}</option>
              ))}
              <option value="custom">{t('smExpiresCustom', '自定义日期时间')}</option>
            </select>
          </Field>
          {expiryChoice === 'custom' && (
            <Field label={t('smExpiresCustomAt', '具体到期时间')}>
              <input
                type="datetime-local"
                className="form-input"
                value={expiryCustom}
                onChange={e => { setExpiryCustom(e.target.value); setExpiryTouched(true); }}
              />
            </Field>
          )}
          <Field
            label={t('smLogoutUrl', '退出登录网址·选填')}
            hint={t('smLogoutUrlWarning', '到期或撤销时，对方插件会先在后台打开这个网址再清理。它会让这个登录在所有设备上失效，包括你自己的浏览器，你需要重新登录。')}
          >
            <input
              type="text"
              className="form-input"
              placeholder="https://www.example.com/logout"
              value={logoutUrl}
              onChange={e => setLogoutUrl(e.target.value)}
            />
          </Field>
        </>
      )}

      <details className="advanced">
        <summary>{t('advanced', '高级设置')}</summary>
        <div className="space-y-3 mt-3">
          <Field label={t('smSiteLabel', '名称·选填')}>
            <input type="text" className="form-input" value={label} onChange={e => setLabel(e.target.value)} />
          </Field>
          <Field
            label={t('smSiteId', '网站标识')}
            hint={locked
              ? t('smLockedHint', '共享中的网站不能改标识和密码，需要更换请用「撤销并换密码」')
              : t('smSiteIdPlaceholder', '规范化的主域名，参与派生存储键，两边必须一致')}
          >
            <input
              type="text"
              className="form-input"
              disabled={locked}
              value={siteId}
              onChange={e => { setSiteId(e.target.value.trim().toLowerCase()); setPreview(null); }}
            />
          </Field>
          <Field
            label={t('smDomains', '域名组')}
            hint={site_id_missing
              ? t('smSiteIdMissing', '网站标识不在域名组里，该主域名下的 Cookie 不会被带上')
              : t('smDomainsPlaceholder', '一行一个，自动包含子域名。登录态跨多个域名时都写在这里，如 taobao.com 和 tmall.com')}
          >
            <textarea className="form-textarea" rows={3} value={domains} onChange={e => { setDomains(e.target.value); setPreview(null); }} />
          </Field>
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-2">{t('syncLocalStorageOrNot', '是否同步Local Storage')}</label>
            <div className="flex items-center space-x-4">
              <label className="flex items-center">
                <input type="radio" name="site_with_storage" checked={withStorage} onChange={() => { setWithStorage(true); setPreview(null); }} className="mr-2" />
                {t('yes', '是')}
              </label>
              <label className="flex items-center">
                <input type="radio" name="site_with_storage" checked={!withStorage} onChange={() => { setWithStorage(false); setPreview(null); }} className="mr-2" />
                {t('no', '否')}
              </label>
            </div>
          </div>
          {!server_on_top && !editing && serverFields}
          {!editing && <CryptoSelect value={cryptoType} onChange={setCryptoType} />}
        </div>
      </details>

      {preview && (
        <div className="text-xs text-gray-600">
          <div className="font-medium">
            {preview.total > 0
              ? t('smPreviewSummary', '将带上 $1 条 Cookie，来自 $2 个域名', [String(preview.total), String(preview.rows.length)])
              : t('smPreviewEmpty', '没有匹配到 Cookie。请确认域名组，或先在浏览器里登录该网站')}
          </div>
          {preview.rows.map(row => (
            <div key={row.domain}>· {row.domain}（{row.count}）</div>
          ))}
          {preview.hosts.length > 0 && (
            <div className="mt-1">{t('smPreviewStorage', 'Local Storage：$1', [preview.hosts.join(', ')])}</div>
          )}
          <div className="text-gray-500 mt-1">{t('smPreviewExcluded', '只包含域名组及其子域名，不会按子串匹配带上不相干的域名')}</div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={doPreview}>{t('smPreview', '预览')}</button>
        <button className="btn btn-success btn-sm" disabled={busy} onClick={submit}>{submitLabel}</button>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={onCancel}>{t('smCancel', '取消')}</button>
      </div>
    </div>
  );
};

export default SiteForm;
