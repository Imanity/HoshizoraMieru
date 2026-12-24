/** 几个面板共用的表单控件 */

import { useState } from 'react';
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

/** 数字框加滑杆。滑杆按对数变化，小数值与大数值的手感一致 */
export function LogField({
  round,
  ...props
}: Omit<Parameters<typeof NumberField>[0], 'step'> & {
  /** 拖动滑杆时取整到多细 */
  round(value: number): number;
}) {
  const { label, min, max, value, onChange } = props;
  // 滑杆记住取整之前的位置，否则用方向键时每一步都被取整拉回原处
  const [position, setPosition] = useState(Math.log(value));
  return (
    <div className="log-field">
      <NumberField {...props} step={0.1} value={Math.round(value * 10) / 10} />
      <input
        type="range"
        aria-label={label}
        min={Math.log(min)}
        max={Math.log(max)}
        step={0.005}
        value={round(Math.exp(position)) === value ? position : Math.log(value)}
        onChange={({ target: { valueAsNumber } }) => {
          setPosition(valueAsNumber);
          onChange(round(Math.exp(valueAsNumber)));
        }}
      />
    </div>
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
