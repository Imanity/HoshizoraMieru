import { mayHaveModels } from 'keshiki-engine/core/buildings/model-tiles';
import { airglowAt } from 'keshiki-engine/core/photometry/airglow';
import { bortleOf, toSqm } from 'keshiki-engine/core/photometry/light-pollution';
import { luminanceOf } from 'keshiki-engine/core/photometry/units';
import { CLEAR_COVER } from 'keshiki-engine/core/weather/climate';
import { weatherAround } from 'keshiki-engine/core/weather/cloud-layers';
import { downfall, type Weather } from 'keshiki-engine/core/weather/forecast';
import { thunderNear } from 'keshiki-engine/core/weather/thunder';
import { WEATHER_CREDIT } from 'keshiki-engine/data/credits';
import { artificialSky } from 'keshiki-engine/state/light-pollution';
import { siteOf } from 'keshiki-engine/state/scene';
import { solarFluxOf } from 'keshiki-engine/state/solar-flux';
import {
  CLIMATE,
  clearChanceOf,
  isBeyondForecast,
  isStale,
  weatherOf,
  wetnessOf,
} from 'keshiki-engine/state/weather';
import { changeOutlook, useScene } from '../state/store.ts';
import { AuroraReport } from './aurora-report.tsx';
import { BuildingReport } from './building-report.tsx';
import { Slider } from './controls.tsx';
import { ForestReport } from './forest-report.tsx';
import {
  formatMagnitude,
  formatMoment,
  formatPercent,
  formatPrecipitation,
  formatVisibility,
} from './format.ts';
import { LayerSwitch } from './layer-switch.tsx';
import { LowCloudReport } from './low-cloud-report.tsx';
import { MeteorReport } from './meteors.tsx';
import { SnowReport } from './snow-report.tsx';
import { useRelativeClock } from './wall-clock.ts';
import { WaterReport } from './water-report.tsx';

/** 可手动指定的天顶亮度：由市中心到没有光污染 */
const SKY_QUALITY = { min: 16, max: 22, step: 0.05 };

/** 机位处的雨雪不到这个稠密程度时，画面看不出变化 */
const SLIGHT_DOWNFALL = 0.05;
/** 潮湿的地面不到这个比例时，画面看不出变暗 */
const SLIGHT_WETNESS = 0.1;

/** 沙尘的光学厚度不到这么大时，天空的颜色看不出变化 */
const SLIGHT_DUST = 0.05;

/** 现场条件：光污染、建筑、树林、积雪、水面、天气、极光与流星雨 */
export function Conditions() {
  const lightPollution = useScene((s) => s.layers.lightPollution);
  const buildings = useScene((s) => s.layers.buildings);
  const modelled = useScene((s) => mayHaveModels(s.place));
  const forest = useScene((s) => s.layers.forest);
  const snow = useScene((s) => s.layers.snow);
  const water = useScene((s) => s.layers.water);
  const weather = useScene((s) => s.layers.weather);
  const aurora = useScene((s) => s.layers.aurora);
  const meteors = useScene((s) => s.layers.meteors);
  return (
    <div className="conditions">
      <LayerSwitch id="lightPollution" label="光污染" />
      {lightPollution && <SkyQuality />}
      <LayerSwitch id="buildings" label="建筑与道路" />
      {buildings && (
        <div className="condition">
          {modelled && <LayerSwitch id="models" label="实景外观" />}
          <BuildingReport />
        </div>
      )}
      <LayerSwitch id="forest" label="树林" />
      {forest && (
        <div className="condition">
          <ForestReport />
        </div>
      )}
      <LayerSwitch id="snow" label="积雪" />
      {snow && (
        <div className="condition">
          <SnowReport />
        </div>
      )}
      <LayerSwitch id="water" label="水面" />
      {water && (
        <div className="condition">
          <WaterReport />
        </div>
      )}
      <LayerSwitch id="weather" label="天气" />
      {weather && <WeatherReport />}
      <LayerSwitch id="aurora" label="极光" />
      {aurora && <AuroraReport />}
      <Refraction />
      <LayerSwitch id="meteors" label="流星雨" />
      {meteors && <MeteorReport />}
    </div>
  );
}

function Refraction() {
  const refraction = useScene((s) => s.outlook.refraction);
  return (
    <>
      <label className="switch">
        大气折射
        <input
          type="checkbox"
          checked={refraction}
          onChange={() => changeOutlook({ refraction: !refraction })}
        />
      </label>
      {!refraction && (
        <p className="message">
          画面按几何位置显示，<strong>与实际所见不同</strong>
          ：地平附近的天体偏低约半度，升起较晚、落下较早。只供与不计折射的推算对照。
        </p>
      )}
    </>
  );
}

const ATLAS_NOTES = {
  loading: '正在载入光污染图集…',
  unavailable: '图集未能载入，暂按没有光污染显示。可拖动滑杆填入 SQM 读数。',
  ready: '由 2015 年的图集估计。可拖动滑杆填入现场的 SQM 读数。',
};

function SkyQuality() {
  const status = useScene((s) => s.atlas.status);
  const manual = useScene((s) => s.skyQuality !== null);
  const sqm = useScene((s) => toSqm(artificialSky(s)?.(s.place) ?? 0));
  const known = manual || status === 'ready';
  const setQuality = (skyQuality: number | null) => useScene.setState({ skyQuality });
  return (
    <div className="condition">
      <Slider
        label="天顶亮度"
        {...SKY_QUALITY}
        value={sqm}
        format={(value) => (known ? `${value.toFixed(2)} 等/角秒²` : '未知')}
        onChange={setQuality}
      />
      <p className="message">
        {known && `约相当于 Bortle ${bortleOf(sqm)} 级，`}
        {manual ? '按指定的数值显示。' : ATLAS_NOTES[status]}{' '}
        {manual && (
          <button type="button" className="text-button" onClick={() => setQuality(null)}>
            恢复估计值
          </button>
        )}
      </p>
      <Airglow />
    </div>
  );
}

/** 气辉是夜空自身的微光，随太阳活动变化；与光污染一同决定夜空有多暗 */
function Airglow() {
  /** 比活动低年亮多少等，取到 0.1 */
  const brighter = useScene((s) => {
    const [now, quiet] = [airglowAt(solarFluxOf(s)?.sfu), airglowAt()].map(luminanceOf);
    return Number((2.5 * Math.log10(now / quiet)).toFixed(1));
  });
  const predicted = useScene((s) => solarFluxOf(s)?.predicted);
  if (brighter === 0) return null;
  return (
    <p className="message">
      夜空自身的微光（气辉）按{predicted ? '预测' : '实测'}的太阳活动计，比活动低年
      {brighter > 0 ? '亮' : '暗'} {formatMagnitude(Math.abs(brighter))}。
      <strong>这是平均的亮度</strong>，每晚的起伏无法预报。
    </p>
  );
}

function WeatherReport() {
  const { status, items } = useScene((s) => s.forecast);
  const weather = useScene(weatherOf);
  const beyond = useScene(isBeyondForecast);
  return (
    <div className="condition">
      {status === 'loading' && <p className="message">载入预报…</p>}
      {status === 'unavailable' && <p className="message">天气预报未能载入，画面按晴空显示。</p>}
      {weather && <Forecast weather={weather} />}
      {items && isStale(items) && (
        <p className="message">
          <strong>预报下载于 {formatMoment(items.loadedAtMs)}</strong>，此后未能更新。
        </p>
      )}
      {beyond && <Climate />}
      <p className="message">
        天气数据来自 <a href={WEATHER_CREDIT.url}>Open-Meteo.com</a>
      </p>
    </div>
  );
}

function Forecast({ weather }: { weather: Weather }) {
  const { cover, visibilityM, aerosolDepth, dustShare, rainMmH, snowCmH } = weather;
  const [low, mid, high] = cover.map(formatPercent);
  const elevationM = useScene((s) => siteOf(s).elevationM);
  return (
    <>
      <dl>
        <div>
          <dt>低云</dt>
          <dd>{low}</dd>
        </div>
        <div>
          <dt>中云</dt>
          <dd>{mid}</dd>
        </div>
        <div>
          <dt>高云</dt>
          <dd>{high}</dd>
        </div>
        <div>
          <dt>能见度</dt>
          <dd>{visibilityM === null ? '—' : formatVisibility(visibilityM)}</dd>
        </div>
        <div className="whole-row">
          <dt>降水</dt>
          <dd>{formatPrecipitation(rainMmH, snowCmH) ?? '—'}</dd>
        </div>
      </dl>
      <Thunder />
      <LowCloudReport weather={weather} elevationM={elevationM} />
      <p className="message">
        云量来自预报，<strong>云的形状和位置是示意</strong>。
        {aerosolDepth === null
          ? '通透度没有这一时刻的预报，按标准大气计。'
          : `气溶胶光学厚度 ${aerosolDepth.toFixed(2)}，已计入通透度。`}
      </p>
      {aerosolDepth !== null && aerosolDepth * dustShare > SLIGHT_DUST && (
        <p className="message">
          其中约 {formatPercent(dustShare)} 是沙尘，使天空发黄、日轮变暗。
          <strong>份额由近地面的浓度推算</strong>，误差约三成；高空飘来的沙尘会被低估。
        </p>
      )}
      {downfall(weatherAround(weather, elevationM)) > SLIGHT_DOWNFALL && (
        <p className="message">
          雨雪使远处变淡、云层变暗，浓淡是推算的。
          <strong>每一滴的位置与雪片的大小是示意</strong>；曝光约半秒以上时抹匀，看不见。
        </p>
      )}
      <WetGround />
    </>
  );
}

/**
 * 雷电的时间与位置都无法预报，只用文字提示。对照五处机场的报文，
 * 预报有雷暴的日子八成确有雷暴，但有雷暴的日子只报出三成，因此必须写明会漏报。
 */
function Thunder() {
  const span = useScene((s) => s.forecast.items && thunderNear(s.forecast.items.thunder, s.timeMs));
  const clock = useRelativeClock();
  if (!span) return null;
  return (
    <p className="message">
      <strong>
        预报 {clock(span[0])}—{clock(span[1])} 可能有雷暴
      </strong>
      ，画面不画闪电。时刻可能相差几小时，没有这条提示时也可能有雷暴；听到雷声应立即到室内或车内躲避。
    </p>
  );
}

/** 地面的干湿不是实况，必须注明 */
function WetGround() {
  const wetness = useScene((s) => Number(wetnessOf(s).toFixed(2)));
  if (wetness < SLIGHT_WETNESS) return null;
  return (
    <p className="message">
      露出的地面约 {formatPercent(wetness)} 潮湿，画得较暗。
      <strong>干湿由雨量与蒸发推算，是示意</strong>：路面干得更快，泥土更慢。
    </p>
  );
}

function Climate() {
  const status = useScene((s) => s.climate.status);
  const chance = useScene(clearChanceOf);
  const loaded = useScene((s) => s.forecast.status === 'ready');
  return (
    <p className="message">
      {loaded && '所选时间不在预报范围内，画面不画云。'}
      {status === 'loading' && '载入往年云量…'}
      {status === 'unavailable' && '往年云量未能载入。'}
      {status === 'ready' && chance === null && '这一带没有往年云量。'}
      {chance !== null &&
        `过去 ${CLIMATE.years} 年同一时刻（日期前后 ${CLIMATE.days} 天），晴朗的比例为 ${formatPercent(chance)}，以云量不超过 ${formatPercent(CLEAR_COVER)} 计。`}
    </p>
  );
}
