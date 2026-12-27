import React, { useEffect, useState } from 'react';
import short_uid from 'short-uuid';
import { save_data, CLASSIC_UPLOAD_KEY, CLASSIC_DOWNLOAD_KEY } from '../../utils/functions';
import type { ClassicConfig, SiteSyncSetting } from '../../utils/functions';
import { handleConfigMessage } from '../../utils/messaging';
import { t, Field, KeyInput, CryptoSelect, Role, loadClassic } from './shared';

interface ClassicCardProps {
  role: Role;
  // 顶部的服务器地址和同步间隔，这份配置始终跟着它们走
  setting: SiteSyncSetting;
}

// 上传端的「全部共享」和下载端的「全部接收」：一份经典配置，对方凭 UUID 和密码就能读写
export const ClassicCard: React.FC<ClassicCardProps> = ({ role, setting }) => {
  const key = role === 'up' ? CLASSIC_UPLOAD_KEY : CLASSIC_DOWNLOAD_KEY;
  const up = role === 'up';
  const [config, setConfig] = useState<ClassicConfig | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadClassic(key).then(setConfig);
  }, [key]);

  // 填写的内容自动保存；服务器地址和间隔取顶部的
  const update = (patch: Partial<ClassicConfig>): ClassicConfig | null => {
    if (!config) return null;
    const next = { ...config, endpoint: setting.endpoint, interval: setting.interval, ...patch };
    setConfig(next);
    save_data(key, next);
    return next;
  };

  const active = !!config && config.type === role;

  const title = up ? t('secAllUp', '全部共享') : t('secAllDown', '全部接收');
  const startLabel = up ? t('startAutoUp', '开始自动上传') : t('startAutoDown', '开始自动下载');
  const pauseLabel = up ? t('pauseAutoUp', '暂停自动上传') : t('pauseAutoDown', '暂停自动下载');
  const manualLabel = up ? t('manualUp', '手动上传') : t('manualDown', '手动下载');
  const needKey = () => alert(t('classicNeedKey', '请先填写 UUID 和端对端加密密码'));

  const start = () => {
    if (!config?.uuid.trim() || !config.password) {
      needKey();
      return;
    }
    update({ type: role });
    alert(up ? t('classicStartedUp', '已开启自动上传，之后填写的内容会自动保存') : t('classicStartedDown', '已开启自动下载，之后填写的内容会自动保存'));
  };

  // 手动上传或下载一次：用当前填的内容，不管自动同步开没开
  const manual = async () => {
    if (!config?.uuid.trim() || !config.password) {
      needKey();
      return;
    }
    const current = update({});
    if (!current) return;
    setBusy(true);
    try {
      const ret = await handleConfigMessage({ ...current, type: role, no_cache: 1 });
      if (ret && ret.message === 'done') {
        alert(ret.note || manualLabel + t('success', '成功'));
      } else {
        alert(manualLabel + t('failedCheckInfo', '失败，请检查填写的信息是否正确'));
      }
    } catch (error) {
      console.error(error);
      alert(manualLabel + t('failedCheckInfo', '失败，请检查填写的信息是否正确'));
    } finally {
      setBusy(false);
    }
  };

  const storageRadios = (
    <div>
      <label className="block text-sm font-medium text-gray-600 mb-2">{t('syncLocalStorageOrNot', '是否同步Local Storage')}</label>
      <div className="flex items-center space-x-4">
        <label className="flex items-center">
          <input type="radio" name="with_storage" checked={config?.with_storage === 1} onChange={() => update({ with_storage: 1 })} className="mr-2" />
          {t('yes', '是')}
        </label>
        <label className="flex items-center">
          <input type="radio" name="with_storage" checked={config?.with_storage !== 1} onChange={() => update({ with_storage: 0 })} className="mr-2" />
          {t('no', '否')}
        </label>
      </div>
    </div>
  );

  return (
    <div className="profile-card classic-card">
      {/* 标题行点开或收起，收着的时候只占一行，把空间留给下面的网站列表 */}
      <button type="button" className="card-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="min-w-0">
          <span className="section-title">① {title}</span>
          <span className="block text-xs text-gray-500 mt-0.5">
            {up
              ? t('secAllUpHint', '上传本机所有网站的 Cookie。对方凭 UUID 和密码即可读取，用原版扩展也可以')
              : t('secAllDownHint', '按 UUID 和密码读取服务器上的全部 Cookie，覆盖到本机浏览器')}
          </span>
        </span>
        <span className="flex items-center gap-2 whitespace-nowrap ml-2">
          {active
            ? <span className={`badge ${up ? 'badge-up' : 'badge-down'}`}>{up ? t('classicOnUp', '自动上传已开启') : t('classicOnDown', '自动下载已开启')}</span>
            : <span className="text-xs text-gray-500">{t('classicOff', '未开启')}</span>}
          <span className="text-gray-400 text-xs">{open ? '▴' : '▾'}</span>
        </span>
      </button>

      {open && config && (
        <div className="space-y-3 mt-3">
          <Field label={t('uuid', '用户KEY · UUID')} hint={up ? t('uuidRegenTip', '换了 UUID，读取的人也要跟着改') : undefined}>
            <KeyInput
              value={config.uuid}
              onChange={value => update({ uuid: value })}
              copyTitle={t('copyUuid', '复制 UUID')}
              buttonLabel={t('reGenerate', '重新生成')}
              onButton={() => update({ uuid: String(short_uid.generate()) })}
            />
          </Field>
          <Field label={t('syncPassword', '端对端加密密码')}>
            <KeyInput
              secret
              value={config.password}
              onChange={value => update({ password: value })}
              copyTitle={t('copyPassword', '复制密码')}
              placeholder={t('syncPasswordPlaceholder', '丢失后数据失效，请妥善保管')}
              buttonLabel={t('generate', '自动生成')}
              onButton={() => update({ password: String(short_uid.generate()) })}
            />
          </Field>

          {!up && (
            <div className="bg-red-600 text-white p-3 rounded text-xs">
              {t('overwriteModeDesp', '覆盖模式主要用于云端和只读用的浏览器，Cookie和Local Storage覆盖可能导致当前浏览器的登录和修改操作失效；另外部分网站不允许同一个cookie在多个浏览器同时登录，可能导致其他浏览器上账号退出。')}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {active
              ? <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => update({ type: 'pause' })}>{pauseLabel}</button>
              : <button className="btn btn-success btn-sm" disabled={busy} onClick={start}>{startLabel}</button>}
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={manual}>{manualLabel}</button>
          </div>
          <div className="text-xs text-gray-500">{t('classicAutoSave', '填写的内容会自动保存，不需要点保存')}</div>

          <details className="advanced">
            <summary>{t('advanced', '高级设置')}</summary>
            <div className="space-y-3 mt-3">
              {storageRadios}
              <CryptoSelect value={config.crypto_type} onChange={value => update({ crypto_type: value })} />
              {!up && (
                <Field label={t('cookieExpireMinutes', 'Cookie过期时间·分钟')}>
                  <input
                    type="number"
                    className="form-input"
                    placeholder={t('cookieExpireMinutesPlaceholder', '0为关闭浏览器后立刻过期')}
                    value={config.expire_minutes}
                    onChange={e => update({ expire_minutes: parseInt(e.target.value) || 0 })}
                  />
                </Field>
              )}
              {up && (
                <>
                  <Field label={t('requestHeader', '请求Header·选填')}>
                    <textarea
                      className="form-textarea"
                      placeholder={t('requestHeaderPlaceholder', '在请求时追加Header，用于服务端鉴权等场景，一行一个，格式为\'Key:Value\'，不能有空格')}
                      value={config.headers}
                      onChange={e => update({ headers: e.target.value })}
                    />
                  </Field>
                  <Field label={t('syncDomainKeyword', '同步域名关键词·选填')}>
                    <textarea
                      className="form-textarea"
                      placeholder={t('syncDomainKeywordPlaceholder', '一行一个，同步包含关键词的全部域名，如qq.com,jd.com会包含全部子域名，留空默认同步全部')}
                      value={config.domains}
                      onChange={e => update({ domains: e.target.value })}
                    />
                  </Field>
                  <Field label={t('syncDomainBlacklist', '同步域名黑名单·选填')}>
                    <textarea
                      className="form-textarea"
                      placeholder={t('syncDomainBlacklistPlaceholder', '黑名单仅在同步域名关键词为空时生效。一行一个域名，匹配则不参与同步')}
                      value={config.blacklist}
                      onChange={e => update({ blacklist: e.target.value })}
                    />
                  </Field>
                  <Field label={t('cookieKeepLive', 'Cookie保活·选填')} hint={t('keepLiveNote', '暂停自动上传时，保活也会停止')}>
                    <textarea
                      className="form-textarea"
                      style={{ height: "60px" }}
                      placeholder={t('cookieKeepLivePlaceholder', '定期刷新URL在后台模拟用户活动。一行一个URL，默认60分钟，可以指定刷新时间与间隔')}
                      value={config.keep_live}
                      onChange={e => update({ keep_live: e.target.value })}
                    />
                  </Field>
                </>
              )}
            </div>
          </details>
        </div>
      )}
    </div>
  );
};

export default ClassicCard;
