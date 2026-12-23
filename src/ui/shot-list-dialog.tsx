import { useEffect, useMemo, useRef, useState } from 'react';
import { timeZoneAt } from '../core/time/zone.ts';
import { baseMapOf, cameraOf, labelsOf, planEstimate, segmentsOf } from '../state/meteor-plan.ts';
import { meteorNightOf } from '../state/night.ts';
import { type SceneState, useScene } from '../state/scene.ts';
import { shareUrl } from '../state/url.ts';
import { Icon } from './icons.tsx';
import { buildShotList, shotListText } from './shot-list.ts';

function listOf(state: SceneState) {
  const night = meteorNightOf(state);
  const estimate = planEstimate(state);
  if (!night || !estimate) return null;
  const { place, plan, cameraSettings } = state;
  const segments = segmentsOf(state);
  const base = segments.find(({ purpose }) => purpose === 'panorama');
  return buildShotList({
    place,
    timeZone: timeZoneAt(place.latitude, place.longitude),
    night,
    scheme: plan.scheme,
    camera: cameraOf(plan),
    settings: cameraSettings,
    segments,
    labels: labelsOf(segments),
    estimate,
    panorama: base ? baseMapOf(state, base) : null,
  });
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** 可以带到现场的拍摄清单，按打开时的计划生成 */
export function ShotListDialog({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useMemo(() => listOf(useScene.getState()), []);
  const [status, setStatus] = useState('');
  useEffect(() => dialog.current?.showModal(), []);
  if (!list) return null;
  const text = `${shotListText(list)}\n在线查看：${shareUrl()}\n`;
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setStatus('已复制'),
      () => setStatus('浏览器不允许复制，请改用下载'),
    );
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 点击空白处关闭，键盘用户可按 Esc
    <dialog
      ref={dialog}
      className="shot-list"
      aria-label={list.title}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
    >
      <div className="shot-list-body">
        <h2>{list.title}</h2>
        <dl>
          {list.facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <ol>
          {list.entries.map(({ label, title, time, lines }) => (
            <li key={label}>
              <strong>{time}</strong>
              <div>
                {title}
                {!Number.isNaN(Number(label)) && ` ${label}`}
                {lines.map((line) => (
                  <small key={line}>{line}</small>
                ))}
              </div>
            </li>
          ))}
        </ol>
        <ul className="message">
          {list.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
      <div className="shot-list-actions">
        <button
          type="button"
          className="button primary"
          onClick={() => download(`${list.title}.txt`, text)}
        >
          下载文本
        </button>
        <button type="button" className="button" onClick={copy}>
          复制
        </button>
        <span className="message" role="status">
          {status}
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭"
          onClick={() => dialog.current?.close()}
        >
          <Icon name="close" />
        </button>
      </div>
    </dialog>
  );
}
