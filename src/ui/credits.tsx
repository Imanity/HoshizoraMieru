import type { Credit } from 'keshiki-engine/data/credits';
import { useState } from 'react';
import { CREDITS } from '../data/credits.ts';
import { Dialog } from './dialog.tsx';

const REPOSITORY = 'https://github.com/Imanity/HoshizoraMieru';
const ENGINE = 'https://github.com/Imanity/KeshikiEngine';
const ENGINE_LICENSE = 'https://polyformproject.org/licenses/noncommercial/1.0.0';
const DRACO = 'https://github.com/google/draco';

export function Credits() {
  const [open, setOpen] = useState(false);
  return (
    <footer className="credits">
      <button type="button" onClick={() => setOpen(true)}>
        <small>
          影像 DSS · 恒星 HYG · 地形 Mapterhorn · 地表 EOxCloudless · 地图 OpenStreetMap · 建筑
          Overture ·{' '}
        </small>
        数据来源与署名
      </button>
      {open && <CreditsDialog onClose={() => setOpen(false)} />}
    </footer>
  );
}

function CreditsDialog({ onClose }: { onClose(): void }) {
  return (
    <Dialog title="数据来源与署名" onClose={onClose}>
      <p className="message">
        本应用仅供非商业使用：DSS 影像、北天的 Hα
        图、地表影像与光污染图集禁止商用，绘制画面的渲染库也是如此。以下各项均依原许可证使用。
      </p>
      <p className="message" lang="en">
        Powered by <a href={ENGINE}>KeshikiEngine</a>, Copyright (C) 2026 Imanity,{' '}
        <a href={ENGINE_LICENSE}>PolyForm Noncommercial 1.0.0</a>
      </p>
      {CREDITS.map(({ title, credits }) => (
        <section key={title} className="credit-group">
          <h3>{title}</h3>
          {credits.map((credit) => (
            <CreditEntry key={credit.use} {...credit} />
          ))}
        </section>
      ))}
      <p className="message">
        应用自身的代码以 MIT 许可证<a href={REPOSITORY}>开源</a>，所用软件见
        <a href={`${import.meta.env.BASE_URL}licenses.txt`}>第三方软件的许可证</a>
        ；城市模型的解码器为 Google 的 <a href={DRACO}>Draco</a>，依 Apache License 2.0 使用。
        天空亮度、云的形状、流星与彗星的外观为模拟，仅供规划参考。
      </p>
    </Dialog>
  );
}

function CreditEntry({ use, name, url, terms, changes, statement, language = 'en' }: Credit) {
  return (
    <div className="credit">
      <strong>{use}</strong>
      <div>
        <a href={url}>{name}</a>
        <small>
          {terms}
          {changes && `。改动：${changes}`}
        </small>
        {statement && <small lang={language}>{statement}</small>}
      </div>
    </div>
  );
}
