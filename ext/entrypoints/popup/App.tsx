import React, { useEffect, useState } from 'react';
import short_uid from 'short-uuid';
import { load_data, save_data, migrateSettings, isClassicConfig, CLASSIC_UPLOAD_KEY } from '../../utils/functions';
import type { SiteSyncSetting } from '../../utils/functions';
import Uploader from './Uploader';
import Receiver from './Receiver';
import { t, Field, Role, DEFAULT_SETTING, isPlainObject, applyServerAddress, applyInterval } from './shared';

const CookieCloudPopup: React.FC = () => {
  // 上传端（我分享给别人）还是下载端（我接收别人的），记住上次打开的那个
  const [role, setRole] = useState<Role>('up');
  // 顶部的服务器地址、同步间隔，以及单独网站的默认值
  const [setting, setSetting] = useState<SiteSyncSetting>(DEFAULT_SETTING);
  // 服务器地址改完（失焦或回车）才生效，否则每敲一个字符都会去改已有的共享
  const [endpointDraft, setEndpointDraft] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const init = async () => {
      try {
        await migrateSettings();
        const stored_mode = await load_data("UI_MODE");
        if (stored_mode === 'up' || stored_mode === 'down') setRole(stored_mode);

        const stored = await load_data("SITE_SYNC_SETTING");
        const upload = await load_data(CLASSIC_UPLOAD_KEY);
        const classic = isClassicConfig(upload) ? upload : null;
        let next: SiteSyncSetting = { ...DEFAULT_SETTING };
        if (isPlainObject(stored)) {
          next = { ...next, ...stored };
        } else if (classic?.endpoint) {
          // 第一次使用时沿用「全部共享」填过的服务器地址
          next.endpoint = classic.endpoint;
        }
        // 公用 UUID 先放到界面上，用户改了才会保存
        if (!next.uuid) next.uuid = classic?.uuid || String(short_uid.generate());
        setSetting(next);
        setEndpointDraft(next.endpoint);
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setReady(true);
      }
    };
    init();
  }, []);

  const switchRole = async (next: Role) => {
    setRole(next);
    await save_data("UI_MODE", next);
  };

  const updateSetting = async (patch: Partial<SiteSyncSetting>) => {
    const next = { ...setting, ...patch };
    setSetting(next);
    await save_data("SITE_SYNC_SETTING", next);
  };

  const commitEndpoint = async () => {
    const next = endpointDraft.trim();
    // 清空了就恢复成原来的地址
    if (!next) {
      setEndpointDraft(setting.endpoint);
      return;
    }
    if (next === setting.endpoint) return;
    const previous = setting.endpoint;
    await updateSetting({ endpoint: next });
    await applyServerAddress(previous, next);
  };

  const updateInterval = async (value: number) => {
    const interval = value >= 1 ? value : 10;
    await updateSetting({ interval });
    await applyInterval(interval);
  };

  return (
    <div className="w-96 overflow-x-hidden bg-white rounded-lg shadow-lg flex flex-col h-[600px]">
      <div className="flex-1 overflow-y-auto p-5">
        <div className="text-center mb-5 pb-4 border-b border-gray-200">
          <h2 className="text-xl font-semibold text-gray-800">CookieCloud</h2>
        </div>

        {/* 上传端 / 下载端 */}
        <div className="mode-tabs">
          <button
            className={`mode-tab ${role === 'up' ? 'mode-tab-active' : ''}`}
            onClick={() => switchRole('up')}
          >
            {t('tabUp', '上传端')}
          </button>
          <button
            className={`mode-tab ${role === 'down' ? 'mode-tab-active' : ''}`}
            onClick={() => switchRole('down')}
          >
            {t('tabDown', '下载端')}
          </button>
        </div>

        {/* 两端共用的服务器地址和同步间隔 */}
        <div className="topbar space-y-3 mb-4">
          <Field label={t('serverHost', '服务器地址')} hint={t('serverHostTip', '对所有共享和接收生效，改了会一起换过去')}>
            <input
              type="text"
              className="form-input"
              placeholder={t('serverHostPlaceholder', '请输入服务器地址')}
              value={endpointDraft}
              onChange={e => setEndpointDraft(e.target.value)}
              onBlur={commitEndpoint}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
          </Field>
          <div className="grid grid-cols-[11rem_1fr] gap-3">
            <Field label={t('syncTimeInterval', '同步时间间隔·分钟')}>
              <input
                type="number"
                min={1}
                className="form-input"
                placeholder={t('syncTimeIntervalPlaceholder', '最少10分钟')}
                value={setting.interval}
                onChange={e => updateInterval(parseInt(e.target.value))}
              />
            </Field>
          </div>
        </div>

        {ready && (role === 'up'
          ? <Uploader setting={setting} updateSetting={updateSetting} />
          : <Receiver setting={setting} updateSetting={updateSetting} />)}
      </div>
    </div>
  );
};

export default CookieCloudPopup;
