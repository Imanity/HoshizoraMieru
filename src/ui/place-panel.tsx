import { RAD } from 'keshiki-engine/core/math/vec3';
import { EYE_HEIGHT_RANGE_M, STANDING } from 'keshiki-engine/core/terrain/skyline';
import { type FormEvent, lazy, Suspense, useState } from 'react';
import { type FoundPlace, searchPlaces } from '../data/geocoding.ts';
import { changeOutlook, setPlace, useScene } from '../state/store.ts';
import { LogField } from './controls.tsx';
import { formatCoordinates, formatEyeHeight, parseCoordinates } from './format.ts';
import { Icon } from './icons.tsx';
import { SavedPlaces } from './saved-places.tsx';
import { SeasonNote } from './season-note.tsx';
import { SnowReport } from './snow-report.tsx';

// 地图库体积较大，打开面板时才载入
const PlaceMap = lazy(() => import('./place-map.tsx'));

const choose = (name: string, latitudeDeg: number, longitudeDeg: number) =>
  setPlace({ name, latitude: latitudeDeg * RAD, longitude: longitudeDeg * RAD });

export function PlacePanel() {
  const [open, setOpen] = useState(false);
  const place = useScene((s) => s.place);
  const eyeHeightM = useScene((s) => s.outlook.eyeHeightM);
  return (
    <div className="place">
      <button
        type="button"
        className="place-card"
        aria-expanded={open}
        aria-controls="place-panel"
        onClick={() => setOpen(!open)}
      >
        <Icon name="pin" />
        <span>
          <strong>{place.name}</strong>
          <small>
            {formatCoordinates(place.latitude, place.longitude)} · <Elevation />
            {eyeHeightM !== STANDING.eyeHeightM && ` · ${formatEyeHeight(eyeHeightM)}`}
          </small>
        </span>
      </button>
      {open && (
        <section id="place-panel" className="panel" aria-label="选择机位">
          <PlaceSearch />
          <SavedPlaces />
          <Suspense fallback={<div className="map map-loading">载入地图…</div>}>
            <PlaceMap />
          </Suspense>
          <EyeHeight value={eyeHeightM} />
          <GroundNote />
          <SnowNote />
          <button
            type="button"
            className="icon-button close"
            aria-label="关闭"
            onClick={() => setOpen(false)}
          >
            <Icon name="close" />
          </button>
        </section>
      )}
    </div>
  );
}

function Elevation() {
  const { status, elevationM } = useScene((s) => s.terrain);
  if (status === 'loading') return '载入地形…';
  if (status === 'unavailable') return '无地形数据，按平地显示';
  return `海拔 ${Math.round(elevationM).toLocaleString('zh-CN')} m`;
}

/** 站在地上、架在矮处，或在楼顶、观景台上 */
function EyeHeight({ value }: { value: number }) {
  const [lowest, highest] = EYE_HEIGHT_RANGE_M;
  return (
    <LogField
      label="离地高度"
      unit="m"
      min={lowest}
      max={highest}
      value={value}
      round={(metres) => (metres < 10 ? Math.round(metres * 10) / 10 : Math.round(metres))}
      onChange={(eyeHeightM) => changeOutlook({ eyeHeightM })}
    />
  );
}

/** 哪些是推测与示意，必须让用户知道。 */
function GroundNote() {
  const { status, raisedPeaks } = useScene((s) => s.terrain);
  if (status !== 'ready') return null;
  return (
    <p className="message">
      <SeasonNote />
      近处的纹理与雪缘的细节为示意。
      {raisedPeaks === null
        ? '山峰海拔未能载入，陡峭的峰顶可能偏低。'
        : raisedPeaks > 0 &&
          `四周 ${raisedPeaks} 座峰顶已按 OpenStreetMap 的海拔抬高，峰顶形状为推测。`}
    </p>
  );
}

function SnowNote() {
  return useScene((s) => s.layers.snow) && <SnowReport />;
}

function PlaceSearch() {
  const [results, setResults] = useState<FoundPlace[]>([]);
  const [message, setMessage] = useState('');

  const search = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('query')).trim();
    if (!query) return;
    setResults([]);
    const coordinates = parseCoordinates(query);
    if (coordinates) {
      setMessage('');
      choose('自定坐标', coordinates.latitudeDeg, coordinates.longitudeDeg);
      return;
    }
    setMessage('搜索中…');
    try {
      const found = await searchPlaces(query);
      setResults(found);
      setMessage(found.length ? '' : '没有找到，可直接在地图上点选');
    } catch {
      setMessage(
        navigator.onLine
          ? '搜索服务暂时不可用，可直接在地图上点选'
          : '搜索地名需要网络，可以输入坐标',
      );
    }
  };

  const locate = () => {
    setMessage('定位中…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setMessage('');
        choose('当前位置', coords.latitude, coords.longitude);
      },
      () => setMessage('无法获取位置，请检查浏览器的定位权限'),
      // 没有网络时手机只能依靠 GPS，刚开机时要等较久
      { enableHighAccuracy: true, timeout: 30_000 },
    );
  };

  return (
    <>
      <form className="search" onSubmit={search}>
        <input
          name="query"
          type="search"
          placeholder="地名，或 纬度, 经度"
          aria-label="搜索地名或输入坐标"
          autoComplete="off"
        />
        <button type="submit" className="button">
          搜索
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="使用当前位置"
          title="使用当前位置"
          onClick={locate}
        >
          <Icon name="locate" />
        </button>
      </form>
      <p className="message" role="status">
        {message}
      </p>
      {results.length > 0 && (
        <ul className="results">
          {results.map(({ id, name, detail, latitudeDeg, longitudeDeg }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => {
                  choose(name, latitudeDeg, longitudeDeg);
                  setResults([]);
                }}
              >
                {name}
                <small>{detail}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
