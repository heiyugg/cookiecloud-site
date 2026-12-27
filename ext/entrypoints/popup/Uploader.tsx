import React from 'react';
import type { SiteSyncSetting } from '../../utils/functions';
import ClassicCard from './ClassicCard';
import SiteSection from './SiteSection';
import { t } from './shared';

export interface TabProps {
  setting: SiteSyncSetting;
  updateSetting: (patch: Partial<SiteSyncSetting>) => void;
}

// 上传端：我分享给别人
const Uploader: React.FC<TabProps> = ({ setting, updateSetting }) => (
  <div>
    <div className="text-xs text-gray-500 mb-3">
      {t('tabUpHint', '把本机的 Cookie 加密上传到服务器，分享给别人或自己的其他设备')}
    </div>
    <ClassicCard role="up" setting={setting} />
    <SiteSection role="up" setting={setting} updateSetting={updateSetting} />
    <div className="text-xs text-gray-500 mt-4 pt-3 border-t border-gray-200">
      <div className="font-medium mb-1">{t('smLimitsTitle', '已知限制')}</div>
      <ul className="list-disc pl-4 space-y-1">
        <li>{t('smLimitRevoke', '撤销、换密码或到期只能切断对方以后的下载，收不回已经复制走的 Cookie。要让会话真正失效，可以在网站上改密码、退出所有设备，或者给网站填「退出登录网址」。')}</li>
        <li>{t('smLimitPlaintext', '所有密码和原版一样，以明文保存在本浏览器的存储里。')}</li>
        <li>{t('smLimitOwner', '拿到某个网站密码的人也能往这个网站的数据里写。请只共享自己拥有或已获授权的账号。')}</li>
      </ul>
    </div>
  </div>
);

export default Uploader;
