import React from 'react';
import ClassicCard from './ClassicCard';
import SiteSection from './SiteSection';
import { t } from './shared';
import type { TabProps } from './Uploader';

// 下载端：我接收别人的
const Receiver: React.FC<TabProps> = ({ setting, updateSetting }) => (
  <div>
    <div className="text-xs text-gray-500 mb-3">
      {t('tabDownHint', '接收别人共享的 Cookie，写入本机浏览器')}
    </div>
    <ClassicCard role="down" setting={setting} />
    <SiteSection role="down" setting={setting} updateSetting={updateSetting} />
  </div>
);

export default Receiver;
