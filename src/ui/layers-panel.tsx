import { LANGUAGES, type Language } from 'keshiki-engine/core/astro/language';
import type { AnnotationId, GridId, SceneryId } from 'keshiki-engine/state/scene';
import { setLanguage } from '../state/language.ts';
import { toggleLayer, useScene } from '../state/store.ts';
import { Conditions } from './conditions.tsx';
import { ExposurePanel } from './exposure-panel.tsx';
import { LayerSwitch } from './layer-switch.tsx';
import { SkyArcsNote } from './sky-arcs-note.tsx';

const SCENERY: { id: SceneryId; label: string }[] = [
  { id: 'stars', label: '恒星与行星' },
  { id: 'milkyWay', label: '银河' },
  { id: 'survey', label: '深空影像' },
  { id: 'comets', label: '彗星' },
  { id: 'ground', label: '地景' },
];
const ANNOTATIONS: { id: AnnotationId; label: string }[] = [
  { id: 'compass', label: '方位' },
  { id: 'constellations', label: '星座' },
  { id: 'starNames', label: '恒星' },
  { id: 'solarSystem', label: '日月行星' },
  { id: 'deepSky', label: '深空天体' },
  { id: 'radiants', label: '流星雨辐射点' },
  { id: 'galacticPlane', label: '银道银心' },
  { id: 'sunPath', label: '太阳轨迹' },
  { id: 'moonPath', label: '月亮轨迹' },
  { id: 'stations', label: '空间站' },
  { id: 'rainbow', label: '彩虹' },
  { id: 'halo', label: '日晕月晕' },
];
const LANGUAGE_NAMES: Record<Language, string> = { zh: '中文', en: 'English', ja: '日本語' };
const GRIDS: { id: GridId; label: string }[] = [
  { id: 'horizontalGrid', label: '地平' },
  { id: 'equatorialGrid', label: '赤道' },
  { id: 'eclipticGrid', label: '黄道' },
];

export function LayersPanel() {
  return (
    <section id="layers-panel" className="panel" aria-label="图层与曝光">
      {SCENERY.map((layer) => (
        <LayerSwitch key={layer.id} {...layer} />
      ))}
      <CometsNote />
      <Conditions />
      <Annotations />
      <fieldset className="toggles">
        <legend>坐标网格</legend>
        {GRIDS.map((layer) => (
          <LayerToggle key={layer.id} {...layer} />
        ))}
      </fieldset>
      <ExposurePanel />
    </section>
  );
}

function LayerToggle(props: { id: AnnotationId | GridId; label: string; disabled?: boolean }) {
  const pressed = useScene((s) => s.layers[props.id]);
  return (
    <button
      type="button"
      className="toggle"
      aria-pressed={pressed}
      disabled={props.disabled}
      onClick={() => toggleLayer(props.id)}
    >
      {props.label}
    </button>
  );
}

/** 总开关之下逐类开关 */
function Annotations() {
  const enabled = useScene((s) => s.layers.labels);
  return (
    <div className="annotations">
      <LayerSwitch id="labels" label="标注" />
      <fieldset className="toggles" aria-label="标注的类别">
        {ANNOTATIONS.map((layer) => (
          <LayerToggle key={layer.id} {...layer} disabled={!enabled} />
        ))}
      </fieldset>
      <LanguagePicker disabled={!enabled} />
      <StationsNote />
      <SkyArcsNote />
    </div>
  );
}

/** 只换画面中的标注，界面仍为中文 */
function LanguagePicker({ disabled }: { disabled: boolean }) {
  const current = useScene((s) => s.language);
  return (
    <fieldset className="toggles">
      <legend>标注的语言</legend>
      {LANGUAGES.map((language) => (
        <button
          key={language}
          type="button"
          className="toggle"
          lang={language}
          aria-pressed={language === current}
          disabled={disabled}
          onClick={() => setLanguage(language)}
        >
          {LANGUAGE_NAMES[language]}
        </button>
      ))}
    </fieldset>
  );
}

function StationsNote() {
  const { status } = useScene((s) => s.stations);
  const shown = useScene((s) => s.layers.labels && s.layers.stations);
  if (!shown || status !== 'unavailable') return null;
  return <p className="message">空间站轨道根数未能载入，暂不显示空间站。</p>;
}

function CometsNote() {
  const { status } = useScene((s) => s.comets);
  const shown = useScene((s) => s.layers.comets);
  if (!shown || status !== 'unavailable') return null;
  return <p className="message">彗星轨道根数未能载入，暂不显示彗星。</p>;
}
