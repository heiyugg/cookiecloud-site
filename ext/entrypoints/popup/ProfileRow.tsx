import React from 'react';
import { isSiteExpired } from '../../utils/functions';
import type { SiteProfile } from '../../utils/functions';
import { t, statusText, formatExpiry } from './shared';

interface ProfileRowProps {
  profile: SiteProfile;
  busy: boolean;
  onSync: () => void;
  onShare: () => void;
  onEdit: () => void;
  onRotate: () => void;
  onRemove: () => void;
}

export const ProfileRow: React.FC<ProfileRowProps> = ({ profile, busy, onSync, onShare, onEdit, onRotate, onRemove }) => {
  const up = profile.direction !== 'down';
  const expired = !!profile.expired || isSiteExpired(profile);
  return (
    <div className="profile-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-medium break-all">{profile.label || profile.site_id}</div>
          <div className="text-xs text-gray-500 break-all">
            {profile.site_id} · {t('smDomainCount', '$1 个域名', [String((profile.domains || []).length)])}
          </div>
        </div>
        <span className={`badge ${up ? 'badge-up' : 'badge-down'}`}>
          {up ? `↑ ${t('smDirectionUp', '共享中')}` : `↓ ${t('smDirectionDown', '接收中')}`}
        </span>
      </div>
      <div className="text-xs text-gray-500 mt-1">
        {t('smLastSync', '上次同步：$1 $2', [
          profile.last_sync ? new Date(profile.last_sync).toLocaleString() : t('smNever', '从未'),
          statusText(profile.last_result),
        ])}
      </div>
      {/* 没设到期时间的也显示一行，一眼能看出这个网站是不是永久有效 */}
      <div className="text-xs text-gray-500 mt-1">
        {profile.expires_at && expired
          ? (
            <>
              <span className="badge badge-expired">{t('smExpired', '已到期')}</span>
              {up && <span className="ml-2">{t('smExpiredUploadHint', '已停止上传，点「编辑」改成新的时间即可续期')}</span>}
            </>
          )
          : t('smExpiresAt', '到期：$1', [formatExpiry(profile.expires_at)])}
      </div>
      {profile.expires_at && profile.server_expiry === false && (
        <div className="text-xs text-red-600 mt-1">
          {t('smServerNoExpiry', '这台服务器版本太旧，不支持到期保护：你电脑关着的时候，到期后的数据仍然可以被下载。')}
        </div>
      )}
      <div className="flex flex-wrap gap-2 mt-2">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={onSync}>{t('smSyncNow', '立即同步')}</button>
        {up && (
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={onShare}>{t('smShareCodeBtn', '分享码')}</button>
        )}
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={onEdit}>{t('smEdit', '编辑')}</button>
        {up && (
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={onRotate}>{t('smRotate', '撤销并换密码')}</button>
        )}
        <button className="btn btn-danger btn-sm" disabled={busy} onClick={onRemove}>{t('smRemove', '删除')}</button>
      </div>
    </div>
  );
};
