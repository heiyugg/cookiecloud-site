import React from 'react';
import { CopyToClipboard } from 'react-copy-to-clipboard';
import { encodeShareCode } from '../../utils/functions';
import type { SiteProfile } from '../../utils/functions';
import { t, onCopySuccess, CopyButton, formatExpiry } from './shared';

// 某个网站的分享码；同时给出派生键和密码，用原版插件的人也能接收
export const ShareBox: React.FC<{ profile: SiteProfile; onClose: () => void }> = ({ profile, onClose }) => {
  const code = encodeShareCode([{
    h: profile.endpoint,
    u: profile.uuid,
    s: profile.site_id,
    d: profile.domains,
    p: profile.password,
    c: profile.crypto_type,
    n: profile.label,
    e: profile.expires_at,
    o: profile.logout_url,
  }]);
  return (
    <div className="share-box">
      <div className="text-sm font-medium mb-1">{t('smShareCode', '分享码')}</div>
      <textarea readOnly rows={5} className="share-code" value={code} />
      <div className="flex gap-2 mt-2">
        <CopyToClipboard text={code} onCopy={onCopySuccess}>
          <button className="btn btn-primary btn-sm">{t('smCopy', '复制')}</button>
        </CopyToClipboard>
        <button className="btn btn-primary btn-sm" onClick={onClose}>{t('smClose', '关闭')}</button>
      </div>
      <div className="text-xs text-gray-500 mt-2">
        {t('smShareCodeTip', '对方在「下载端」里点「导入分享码」并粘贴即可。分享码里含有密码，请通过安全渠道发送。')}
      </div>
      <div className="text-xs text-gray-500 mt-2">
        {t('smLegacyCompat', '用原版插件接收：UUID 填下面的派生键，密码填该网站的密码。')}
      </div>
      <div className="text-xs mt-1 break-all">
        {t('smDerivedKey', '派生键')}: <code>{profile.site_key}</code>
        <CopyButton text={profile.site_key} title={t('smCopy', '复制')} />
      </div>
      <div className="text-xs mt-1 break-all">
        {t('smSitePassword', '该网站的加密密码')}: <code>{profile.password}</code>
        <CopyButton text={profile.password} title={t('smCopy', '复制')} />
      </div>
      <div className="text-xs mt-1 break-all">
        {t('smExpiresAt', '到期：$1', [formatExpiry(profile.expires_at)])}
      </div>
    </div>
  );
};

export default ShareBox;
