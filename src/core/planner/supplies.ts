import type { Span } from 'keshiki-engine/core/astro/passage';

/** 连拍时相邻两张的间隔，秒 */
const GAP_S = 1;
/**
 * 每百万像素的 RAW 大小，MB。取自 Nikon Z 6II 与 Z 7II 手册的 14 位无损压缩：
 * 24.3 与 45.4 百万像素分别为 26.4 与 47.3 MB，
 * 见 https://onlinemanual.nikonimglib.com/z7II_z6II/en/15_technical_notes_11.html
 */
const MB_PER_MEGAPIXEL = 1.1;
/**
 * 一块电池连续工作的时间，小时。整晚连拍没有统一的测试标准，借用录像续航作为保守估计：
 * Nikon Z 6II 与 Z6III 在 23 °C 下均约 100 分钟，
 * 见 https://onlinemanual.nikonimglib.com/z6III/en/battery_endurance_389.html
 */
const HOURS_PER_BATTERY = 100 / 60;

/** 一段时间内连拍的张数 */
export const framesIn = ([from, to]: Span, shutterS: number) =>
  Math.floor((to - from) / 1000 / (shutterS + GAP_S));

/** 所需的存储（GB）与电池块数 */
export const suppliesFor = (frames: number, megapixels: number, hours: number) => ({
  gigabytes: (frames * megapixels * MB_PER_MEGAPIXEL) / 1000,
  batteries: Math.ceil(hours / HOURS_PER_BATTERY),
});
