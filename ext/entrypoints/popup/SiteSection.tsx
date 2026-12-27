import React, { useEffect, useState } from 'react';
import browser from 'webextension-polyfill';
import short_uid from 'short-uuid';
import { CopyToClipboard } from 'react-copy-to-clipboard';
import {
  load_data, save_data, normalizeDomains, deriveSiteKey, decodeShareCode,
  uploadSiteProfile, downloadSiteProfile, revokeSiteProfile, ensureRevoked, settleSiteSync,
} from '../../utils/functions';
import type { SiteProfile, SiteSyncSetting } from '../../utils/functions';
import { CopyIcon } from './icons';
import SiteForm from './SiteForm';
import ShareBox from './ShareBox';
import { ProfileRow } from './ProfileRow';
import { t, Field, Panel, FormPanel, Role, onCopySuccess, resultMessage, revokedAlert, expiredAlert } from './shared';

interface SiteSectionProps {
  role: Role;
  setting: SiteSyncSetting;
  updateSetting: (patch: Partial<SiteSyncSetting>) => void;
}

// 「单独网站」：上传端这里是共享出去的网站，下载端这里是接收进来的网站。
// 所有配置存在同一个列表里，按方向分别显示
export const SiteSection: React.FC<SiteSectionProps> = ({ role, setting, updateSetting }) => {
  const up = role === 'up';
  const [profiles, setProfiles] = useState<SiteProfile[]>([]);
  const [panel, setPanel] = useState<Panel>({ kind: 'none' });
  const [importText, setImportText] = useState('');
  const [busy, setBusy] = useState('');
  const [shareFor, setShareFor] = useState<SiteProfile | null>(null);
  // 每 30 秒重新渲染一次：「已到期」是按当前时间算出来的，弹窗开着的时候时间也会走
  const [, setClock] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setClock(n => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const init = async () => {
      const stored_profiles = await load_data('SITE_PROFILES');
      setProfiles(Array.isArray(stored_profiles) ? stored_profiles : []);
    };
    init();
  }, []);

  // 后台同步会更新上次同步时间、移除已被撤销的网站。
  // 跟着存储变化刷新列表，免得弹窗用旧状态把后台的结果覆盖掉
  useEffect(() => {
    const listener = (changes: Record<string, browser.Storage.StorageChange>, area: string) => {
      if (area !== 'local' || !changes.SITE_PROFILES) return;
      const value = changes.SITE_PROFILES.newValue;
      const next = typeof value === 'string' ? JSON.parse(value) : value;
      setProfiles(Array.isArray(next) ? next : []);
    };
    browser.storage.onChanged.addListener(listener);
    return () => browser.storage.onChanged.removeListener(listener);
  }, []);

  const mine = profiles.filter(profile => up ? profile.direction !== 'down' : profile.direction === 'down');
  const auto = up ? setting.up_enabled !== 0 : setting.down_enabled !== 0;

  const updateProfiles = async (next: SiteProfile[]) => {
    setProfiles(next);
    await save_data('SITE_PROFILES', next);
  };

  const run = async (key: string, job: () => Promise<void>) => {
    setBusy(key);
    try {
      await job();
    } catch (error) {
      console.error(error);
      alert(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy('');
    }
  };

  // 换公用 UUID 只影响之后新建的共享，已有的共享各自记着自己的
  const regenUuid = () => {
    if (confirm(t('smRegenUuidWarning', '更换后只影响之后新建的共享，已有的共享不受影响。确定更换吗？'))) {
      updateSetting({ uuid: String(short_uid.generate()) });
    }
  };

  // 立即同步后处理结果：到期和撤销的本地清理在 settleSiteSync 里统一执行
  const record = async (profile: SiteProfile, result: any) => {
    const settled = await settleSiteSync(profile, result);
    if (settled === null) {
      // 对方已撤销：本地该网站的数据已经清掉，这条配置不再保留
      await updateProfiles(profiles.filter(item => item.id !== profile.id));
      revokedAlert();
      return;
    }
    await updateProfiles(profiles.map(item => (item.id === profile.id ? settled : item)));
    if (result && result.action === 'expired') {
      expiredAlert(profile.direction);
      return;
    }
    alert(resultMessage(result));
  };

  const syncNow = (profile: SiteProfile) => run('sync:' + profile.id, async () => {
    const result = profile.direction === 'down'
      ? await downloadSiteProfile(profile)
      : await uploadSiteProfile(profile, undefined, undefined, true);
    await record(profile, result);
  });

  const createProfile = async (draft: SiteProfile) => {
    const result = draft.direction === 'down'
      ? await downloadSiteProfile(draft)
      : await uploadSiteProfile(draft, undefined, undefined, true);
    const settled = await settleSiteSync(draft, result);
    const action = result && result.action;
    if (settled === null) throw new Error(t('smImportRevoked', '该共享已被撤销'));
    if (action !== 'done' && action !== 'expired') throw new Error(resultMessage(result));
    if (draft.direction === 'down') {
      // 同一个网站重复导入时替换旧配置，不留两条
      await updateProfiles([
        ...profiles.filter(profile => !(profile.direction === 'down' && profile.site_key === draft.site_key)),
        settled,
      ]);
    } else {
      await updateProfiles([...profiles, settled]);
      setShareFor(settled);
    }
    setPanel({ kind: 'none' });
    // 已经到期的共享照样保存：对方续期后会自动恢复
    if (action === 'expired' && draft.direction === 'down') {
      alert(t('smImportExpired', '该共享已经到期，已保存配置。对方续期后会自动恢复。'));
    }
  };

  const saveEdit = async (next: SiteProfile) => {
    const result = next.direction === 'down'
      ? await downloadSiteProfile(next)
      : await uploadSiteProfile(next, undefined, undefined, true);
    const settled = await settleSiteSync(next, result);
    const action = result && result.action;
    if (settled === null) {
      // 对方已经撤销，这条配置不再保留
      await updateProfiles(profiles.filter(item => item.id !== next.id));
      setPanel({ kind: 'none' });
      revokedAlert();
      return;
    }
    if (action !== 'done' && action !== 'expired') throw new Error(resultMessage(result));
    await updateProfiles(profiles.map(item => (item.id === next.id ? settled : item)));
    setPanel({ kind: 'none' });
    if (action === 'expired') expiredAlert(next.direction);
  };

  const importCodes = async (code: string) => {
    let entries;
    try {
      entries = decodeShareCode(code);
    } catch (error) {
      throw new Error(t('smImportInvalid', '分享码格式不正确'));
    }
    const added: SiteProfile[] = [];
    const lines: string[] = [];
    for (const entry of entries) {
      const profile: SiteProfile = {
        id: String(short_uid.generate()),
        label: entry.n || entry.s,
        site_id: entry.s,
        domains: normalizeDomains(entry.d),
        direction: 'down',
        endpoint: entry.h,
        uuid: entry.u,
        password: entry.p,
        site_key: await deriveSiteKey(entry.u, entry.s, entry.p),
        crypto_type: entry.c || 'legacy',
        with_storage: setting.with_storage ? 1 : 0,
        expire_minutes: setting.expire_minutes,
        expires_at: entry.e || undefined,
        logout_url: entry.o || undefined,
      };
      const result = await downloadSiteProfile(profile);
      const settled = await settleSiteSync(profile, result);
      const action = result && result.action;
      if (settled !== null && (action === 'done' || action === 'expired')) {
        added.push(settled);
        if (action === 'expired') lines.push(`${entry.s}: ${t('smImportExpired', '该共享已经到期，已保存配置。对方续期后会自动恢复。')}`);
      } else {
        lines.push(`${entry.s}: ${resultMessage(result)}`);
      }
    }
    if (added.length > 0) {
      // 同一个网站重复导入时替换旧配置，不留两条
      const keys = new Set(added.map(profile => profile.site_key));
      await updateProfiles([
        ...profiles.filter(profile => !(profile.direction === 'down' && keys.has(profile.site_key))),
        ...added,
      ]);
      setPanel({ kind: 'none' });
    }
    const summary = t('smImportResult', '分享码里有 $1 个网站，成功导入 $2 个', [String(entries.length), String(added.length)]);
    alert(lines.length > 0 ? `${summary}\n${lines.join('\n')}` : summary);
  };

  const rotate = (profile: SiteProfile) => {
    if (!confirm(t('smConfirmRotate', '旧的分享码会作废，持旧码的人将无法再下载，然后生成新的分享码。确定？'))) return;
    run('rotate:' + profile.id, async () => {
      const patch = (data: Partial<SiteProfile>) => profiles.map(item => (item.id === profile.id ? { ...item, ...data } : item));
      // 先打上标记，让后台同步跳过这个网站，免得它把 Cookie 又传回旧键盖掉撤销标记
      await updateProfiles(patch({ revoking: true }));
      const password = String(short_uid.generate());
      const next: SiteProfile = { ...profile, revoking: undefined, password, site_key: await deriveSiteKey(profile.uuid, profile.site_id, password) };
      const revoked = await revokeSiteProfile(profile);
      if (!revoked || revoked.action !== 'done') {
        // 旧分享码还能用，恢复原样
        await updateProfiles(patch({ revoking: undefined }));
        throw new Error(resultMessage(revoked));
      }
      // 从这里起旧分享码已作废，无论新数据传没传上去都要换成新密码
      // 新密码对应新的键，强制上传一次
      const uploaded = await uploadSiteProfile(next, undefined, undefined, true);
      const server_expiry = uploaded && uploaded.server_expiry !== undefined ? uploaded.server_expiry : profile.server_expiry;
      await updateProfiles(patch({ password, site_key: next.site_key, revoking: undefined, server_expiry, last_sync: Date.now(), last_result: uploaded?.action || 'error' }));
      await ensureRevoked(profile);
      if (!uploaded || uploaded.action !== 'done') throw new Error(resultMessage(uploaded));
      setShareFor({ ...next });
    });
  };

  const remove = (profile: SiteProfile) => {
    const sharing = profile.direction !== 'down';
    const message = sharing
      ? t('smConfirmRemoveUp', '删除会上传"已撤销"标记，对方的插件会清除该网站的 Cookie 和登录信息。确定删除？')
      : t('smConfirmRemoveDown', '只是从本机移除这条配置，不会删除已经下载的 Cookie。确定？');
    if (!confirm(message)) return;
    run('remove:' + profile.id, async () => {
      if (sharing) {
        // 和换密码一样先打标记，避免后台同步盖掉撤销标记
        await updateProfiles(profiles.map(item => (item.id === profile.id ? { ...item, revoking: true } : item)));
        const revoked = await revokeSiteProfile(profile);
        const ok = (!revoked || revoked.action !== 'done') ? false : await ensureRevoked(profile);
        if (!ok) {
          if (!confirm(t('smConfirmRemoveAnyway', '撤销标记上传失败，对方浏览器里的 Cookie 不会被删除。仍然要从本机删除这条配置吗？'))) {
            await updateProfiles(profiles.map(item => (item.id === profile.id ? { ...profile } : item)));
            return;
          }
        }
      }
      await updateProfiles(profiles.filter(item => item.id !== profile.id));
      if (shareFor?.id === profile.id) setShareFor(null);
    });
  };

  const togglePanel = (target: Panel) => setPanel(panel.kind === target.kind ? { kind: 'none' } : target);

  const formPanel: FormPanel | null = panel.kind === 'share' || panel.kind === 'manual' || panel.kind === 'edit' ? panel : null;

  return (
    <div>
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <div className="section-title">② {t('secSite', '单独网站')}</div>
          <div className="text-xs text-gray-500">
            {up
              ? t('secSiteUpHint', '每个网站单独一个密码，可以单独设到期时间')
              : t('secSiteDownHint', '导入别人给的分享码，或手动填写')}
          </div>
        </div>
        <label className="flex items-center text-sm font-medium text-gray-600 whitespace-nowrap mt-0.5">
          <input
            type="checkbox"
            className="mr-2"
            checked={auto}
            onChange={e => updateSetting(up ? { up_enabled: e.target.checked ? 1 : 0 } : { down_enabled: e.target.checked ? 1 : 0 })}
          />
          {up ? t('autoUpShort', '自动上传') : t('autoDownShort', '自动下载')}
        </label>
      </div>

      {up && (
        <div className="mb-3">
          <Field label={t('smSharedUuid', '公用 UUID')} hint={t('smUuidTip', '更换只影响之后新建的共享')}>
            <div className="flex">
              <div className="relative flex-1">
                <input type="text" className="form-input pl-10 pr-3" value={setting.uuid} onChange={e => updateSetting({ uuid: e.target.value })} />
                <CopyToClipboard text={setting.uuid} onCopy={onCopySuccess}>
                  <button className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600" title={t('smCopy', '复制')}>
                    <CopyIcon />
                  </button>
                </CopyToClipboard>
              </div>
              <button className="ml-2 px-3 py-2 bg-gray-500 text-white rounded hover:bg-gray-600" onClick={regenUuid}>
                {t('reGenerate', '重新生成')}
              </button>
            </div>
          </Field>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        {up ? (
          <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => togglePanel({ kind: 'share' })}>
            {t('smAddShare', '共享一个网站')}
          </button>
        ) : (
          <>
            <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => togglePanel({ kind: 'import' })}>
              {t('smImport', '导入分享码')}
            </button>
            <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => togglePanel({ kind: 'manual' })}>
              {t('smManual', '手动添加接收')}
            </button>
          </>
        )}
      </div>

      {formPanel ? (
        <SiteForm setting={setting} panel={formPanel} onCancel={() => setPanel({ kind: 'none' })} onSubmit={formPanel.kind === 'edit' ? saveEdit : createProfile} />
      ) : panel.kind === 'import' ? (
        <div className="profile-card space-y-3">
          <div className="text-xs bg-red-600 text-white p-3 rounded">
            {t('smImportNotice', '导入后会按同步间隔用对方的 Cookie 覆盖本浏览器里该网站的登录态；对方撤销或分享到期时，本浏览器里这个网站的 Cookie 和登录信息会被清除。')}
          </div>
          <textarea
            className="form-textarea"
            rows={5}
            value={importText}
            onChange={e => setImportText(e.target.value)}
            placeholder={t('smImportPlaceholder', '粘贴 CCSITE1: 开头的分享码')}
          />
          <div className="flex gap-2">
            <button className="btn btn-success btn-sm" disabled={!!busy || !importText.trim()} onClick={() => run('import', () => importCodes(importText))}>
              {t('smImport', '导入分享码')}
            </button>
            <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => setPanel({ kind: 'none' })}>
              {t('smCancel', '取消')}
            </button>
          </div>
        </div>
      ) : null}

      {shareFor && <ShareBox profile={shareFor} onClose={() => setShareFor(null)} />}

      {mine.length === 0 ? (
        <div className="text-sm text-gray-500 mb-4">
          {up
            ? t('smNoProfilesUp', '还没有共享出去的网站。点「共享一个网站」把某个网站单独给别人。')
            : t('smNoProfilesDown', '还没有接收的网站。点「导入分享码」粘贴别人给你的分享码。')}
        </div>
      ) : (
        mine.map(profile => (
          <ProfileRow
            key={profile.id}
            profile={profile}
            busy={!!busy}
            onSync={() => syncNow(profile)}
            onShare={() => setShareFor(profile)}
            onEdit={() => togglePanel({ kind: 'edit', profile })}
            onRotate={() => rotate(profile)}
            onRemove={() => remove(profile)}
          />
        ))
      )}
    </div>
  );
};

export default SiteSection;
