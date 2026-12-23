/** 几个面板共用的表单控件 */

import { Icon } from './icons.tsx';

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange(id: T): void;
}) {
  return (
    <fieldset className="segmented" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

/** 当前值不在选项中时，也列出来 */
export function Choice({
  label,
  options,
  value,
  format,
  onChange,
}: {
  label: string;
  options: number[];
  value: number;
  format(value: number): string;
  onChange(value: number): void;
}) {
  const listed = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  return (
    <label className="choice">
      {label}
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {listed.map((option) => (
          <option key={option} value={option}>
            {format(option)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Slider(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format(value: number): string;
  onChange(value: number): void;
}) {
  const { label, format, onChange, ...range } = props;
  return (
    <label className="slider">
      <span>{label}</span>
      <output>{format(range.value)}</output>
      <input type="range" {...range} onChange={(event) => onChange(event.target.valueAsNumber)} />
    </label>
  );
}

export function NumberField(props: {
  label: string;
  unit: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange(value: number): void;
}) {
  const { label, unit, onChange, ...range } = props;
  return (
    <label className="choice">
      {label}
      <span>
        <input
          type="number"
          {...range}
          onChange={({ target: { valueAsNumber } }) => {
            // 输入途中可能为空或越界，等到成为有效值再采用
            if (valueAsNumber >= range.min && valueAsNumber <= range.max) onChange(valueAsNumber);
          }}
        />
        {unit}
      </span>
    </label>
  );
}

/** 已保存的一项：点击换用，可删除 */
export function SavedItem({
  label,
  active,
  onChoose,
  onRemove,
}: {
  label: string;
  active: boolean;
  onChoose(): void;
  onRemove(): void;
}) {
  return (
    <span className="saved">
      <button type="button" className="toggle" aria-pressed={active} onClick={onChoose}>
        {label}
      </button>
      <button type="button" className="remove" aria-label={`删除 ${label}`} onClick={onRemove}>
        <Icon name="close" />
      </button>
    </span>
  );
}
