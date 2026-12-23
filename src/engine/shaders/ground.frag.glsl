uniform vec3 haze;
uniform vec2 clearance;
/** 天光、直射日光与月光在受光面上的照度，lx */
uniform vec3 skylight;
uniform vec3 sunlight;
uniform vec3 moonlight;
uniform sampler2D relief; // 编码见 core/terrain/skyline.ts
uniform sampler2D snow; // 被雪覆盖的比例

in vec3 direction;
in vec2 cell;
out vec4 color;

/** 岩石、土壤与植被的典型反照率 */
const vec3 GROUND_ALBEDO = vec3(0.155, 0.15, 0.135);
/** 可见光反照率：融化的旧雪约 0.5，新雪可超过 0.95，多数在 0.70–0.85；Grenfell 与 Maykut 1977 */
const vec3 SNOW_ALBEDO = vec3(0.8);

void main() {
  vec4 texel = texture(relief, cell);
  vec2 slope = texel.rg * 2.0 - 1.0;
  vec3 normal = vec3(slope, sqrt(max(0.0, 1.0 - dot(slope, slope))));
  float range = NEAREST_M * exp(texel.b * LOG_RANGE);

  vec3 illuminance = skylight * (0.5 + 0.5 * normal.z)
    + sunlight * max(0.0, dot(normal, sunDirection))
    + moonlight * max(0.0, dot(normal, moonDirection));
  vec3 surface = mix(GROUND_ALBEDO, SNOW_ALBEDO, texture(snow, cell).r) * illuminance / PI;

  // 空气透视：远山逐渐融入同方位地平线附近的天空；日月被山挡住时，其间的空气也在阴影里
  vec3 airlight = exposedSky(normalize(vec3(direction.xy, 0.02)), clearance);
  color = vec4(min(vec3(6e4), mix(airlight, surface * exposure, exp(-haze * range))), 1.0);
}
