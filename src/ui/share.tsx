import { useEffect, useState } from 'react';
import { shareUrl } from '../state/url.ts';
import { Icon } from './icons.tsx';

const NOTICE_MS = 2500;

/** 手机上调出系统的分享菜单，其他设备复制链接。返回要告诉用户的话 */
async function share() {
  const url = shareUrl();
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: document.title, url });
      return '';
    }
    await navigator.clipboard.writeText(url);
    return '链接已复制';
  } catch (error) {
    const cancelled = error instanceof DOMException && error.name === 'AbortError';
    return cancelled ? '' : '未能分享，请复制地址栏中的网址';
  }
}

/** 分享机位、时间与视角；显示画框时连同拍摄计划 */
export function ShareButton() {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <div className="share">
      <button
        type="button"
        className="button"
        aria-label="分享"
        title="分享机位、时间与拍摄计划"
        onClick={async () => setNotice(await share())}
      >
        <Icon name="share" />
      </button>
      <span role="status">{notice}</span>
    </div>
  );
}
