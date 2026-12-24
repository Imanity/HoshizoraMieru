import { timeZoneAt } from 'keshiki-engine/core/time/zone';
import { useMemo, useState } from 'react';
import { baseMapOf, cameraOf, labelsOf, planEstimate, segmentsOf } from '../state/meteor-plan.ts';
import { meteorNightOf } from '../state/night.ts';
import { type AppState, useScene } from '../state/store.ts';
import { shareUrl } from '../state/url.ts';
import { Dialog } from './dialog.tsx';
import { buildShotList, shotListText } from './shot-list.ts';

function listOf(state: AppState) {
  const night = meteorNightOf(state);
  const estimate = planEstimate(state);
  if (!night || !estimate) return null;
  const { place, terrain, plan, cameraSettings } = state;
  const segments = segmentsOf(state);
  const base = segments.find(({ purpose }) => purpose === 'panorama');
  return buildShotList({
    place,
    timeZone: timeZoneAt(place.latitude, place.longitude),
    night,
    eyeHeightM: terrain.outlook.eyeHeightM,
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
  const list = useMemo(() => listOf(useScene.getState()), []);
  const [status, setStatus] = useState('');
  if (!list) return null;
  const text = `${shotListText(list)}\n在线查看：${shareUrl()}\n`;
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setStatus('已复制'),
      () => setStatus('浏览器不允许复制，请改用下载'),
    );
  return (
    <Dialog
      title={list.title}
      onClose={onClose}
      actions={
        <>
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
        </>
      }
    >
      <div className="shot-list">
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
    </Dialog>
  );
}
