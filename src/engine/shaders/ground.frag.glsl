uniform vec3 haze;
uniform vec2 clearance;
/** 天光在水平面上的照度，lx */
uniform vec3 skylight;
/** 日、月在大气外的照度，lx，以及穿过云层后剩余的比例 */
uniform vec2 beamIlluminance;
uniform vec2 beamPassed;
uniform float siteAltitude;
uniform float pixelAngle;
uniform vec2 viewport;
/** 有没有真实地形；没有时画成平地 */
uniform bool surveyed;
/** 被雪覆盖的比例，每格与同一级地形一样大；移动机位后会错开，因此另有机位在其中的位置 */
uniform sampler2DArray snow;
uniform vec2 snowCenters[LEVELS];
uniform bool snowKnown;
/** 卫星影像的瓦片，以及各处用哪一块的索引：层号、比所查的级别粗几级 */
uniform sampler2DArray imagery;
uniform highp usampler2DArray imageryIndex;
/** 机位在各级索引表中的位置 */
uniform vec2 imageryHomes[IMAGERY_ZOOMS];
/** 各级索引表左上角的瓦片编号，只留低位 */
uniform ivec2 imageryOrigins[IMAGERY_ZOOMS];
/** 影像像素期望的视角；最细一级的像素间距，米 */
uniform float imageryAngle;
uniform float imagerySpacing;
uniform sampler2D detail; // 见 core/terrain/surface-noise.ts

in vec2 cell;
out vec4 color;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
/** 日月的角半径都约为 16′ */
const float DISC_RADIUS = 0.00465;

/** 岩石、土壤与植被的典型反照率，没有影像时使用 */
const vec3 GROUND_ALBEDO = vec3(0.155, 0.15, 0.135);
/** 可见光反照率：融化的旧雪约 0.5，新雪可超过 0.95，多数在 0.70–0.85；Grenfell 与 Maykut 1977 */
const vec3 SNOW_ALBEDO = vec3(0.8);
/** EOxCloudless 的显示值 0–1 对应反射率 0–0.36，见 tools/calibrate-ground-imagery.ts */
const float REFLECTANCE_RANGE = 0.36;
/** 三个通道都接近上限的只有冰雪，实际反射率已超出影像能表示的范围 */
const vec2 SATURATED = vec2(0.85, 1.0);

// 以下为示意：影像每像素约 10 m，近看时补上更细的起伏与深浅。
// 强度按数据自身的粗糙程度取值，7 处山区的统计见 docs/rendering.md
/** 三层细节贴图各自的边长，米；互不成整倍数，看不出重复 */
const float DETAIL_TILES[3] = float[3](170.0, 23.0, 3.1);
const float DETAIL_SLOPE = 0.25;
const float DETAIL_SHADE = 0.22;
/** 视线贴着坡面时起伏互相遮挡，看上去更均匀：跨度超过像素这么多倍后逐渐减弱 */
const float GRAZING = 10.0;

// 积雪图每格 20 m 以上，雪缘的细节由影像的明暗与细节贴图推断，也是示意
/** 雪先从暗处（岩石、灌丛）露出地面；与此比较的是四周这么大范围的平均亮度，米 */
const float SURROUNDINGS_M = 120.0;
const float EDGE_BY_IMAGERY = 0.35;
const float EDGE_BY_DETAIL = 0.3;
/** 雪难以留在 40° 以上的陡坡，到 60° 时只剩零星；以法线的竖直分量表示 */
const vec2 STEEP = vec2(0.77, 0.5);
const float EDGE_BY_STEEPNESS = 0.4;

/** 相邻像素的落点在地面上的间隔，米：向右、向上各一个像素 */
struct Footprint {
  vec2 across;
  vec2 along;
};

/** 影像的反射率，第四通道为 1；没有影像处为 0 */
vec4 imageryAt(vec2 mercator, float range, Footprint footprint) {
  int zoom = clamp(int(floor(log2(range * imageryAngle / imagerySpacing))), 0, IMAGERY_ZOOMS - 1);
  vec2 tile = imageryHomes[zoom] + mercator * vec2(1.0, -1.0) * IMAGERY_TILES_PER_RADIAN * exp2(-float(zoom));
  ivec2 whole = ivec2(floor(tile));
  if (any(lessThan(whole, ivec2(0))) || any(greaterThanEqual(whole, ivec2(INDEX_SIZE)))) return vec4(0.0);
  uvec2 entry = texelFetch(imageryIndex, ivec3(whole, zoom), 0).rg;
  if (entry.r == NO_TILE) return vec4(0.0);
  int up = int(entry.g);
  vec2 uv = (vec2((imageryOrigins[zoom] + whole) & ((1 << up) - 1)) + fract(tile)) * exp2(-float(up));
  float size = imagerySpacing * IMAGERY_TILE_SIZE * exp2(float(zoom + up));
  vec3 shown = textureGrad(imagery, vec3(uv, float(entry.r)), footprint.across / size, footprint.along / size).rgb;
  float icy = smoothstep(SATURATED.x, SATURATED.y, min(shown.r, min(shown.g, shown.b)));
  return vec4(mix(shown * REFLECTANCE_RANGE, SNOW_ALBEDO, icy), 1.0);
}

/** 比影像与高程更细的起伏：红、绿为坡度，蓝为深浅，均为 −1 到 1。远处自然趋于 0 */
vec3 roughness(vec2 offset, float pixel, Footprint footprint) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float size = DETAIL_TILES[i];
    sum += textureGrad(detail, offset / size, footprint.across / size, footprint.along / size).rgb * 2.0 - 1.0;
  }
  return sum * min(1.0, GRAZING * pixel / max(length(footprint.across), length(footprint.along)));
}

/** 地面被雪覆盖的比例；cover 取自积雪图 */
float snowCover(float cover, float contrast, float rough, float up) {
  float steep = smoothstep(STEEP.x, STEEP.y, up);
  // 只在有雪与无雪交界处、雪挂不住的陡坡上起作用，不凭空添上或抹去成片的雪
  float edge = 4.0 * cover * (1.0 - cover);
  cover += max(edge, steep) * EDGE_BY_IMAGERY * clamp(contrast, -1.0, 1.0)
    + edge * EDGE_BY_DETAIL * rough - EDGE_BY_STEEPNESS * steep;
  return smoothstep(0.35, 0.65, cover);
}

vec3 decodeSigned(vec3 code) {
  return code * (255.0 / 127.0) - (128.0 / 127.0);
}

/** 日或月直射到坡面的照度 */
vec3 beamOn(vec3 normal, vec3 direction, float illuminance, vec2 offset, float height) {
  float facing = dot(normal, direction);
  // 白天的月光可以忽略，不必计算投影
  if (facing <= 0.0 || illuminance < 1e-3 * skylight.g) return vec3(0.0);
  // 高处的空气稀薄，地平线也更低：日出前、日落后山顶仍被照亮
  vec3 up = normalize(vec3(offset / EARTH_RADIUS_M, 1.0));
  vec3 light = max(vec3(0.0), directLight(EARTH + siteAltitude + height / 1000.0, dot(up, direction)) * TO_SRGB);
  if (light.r <= 0.0) return vec3(0.0);
  float lit = surveyed ? sunlit(offset, height, direction, DISC_RADIUS) : 1.0;
  return light * illuminance * facing * lit;
}

/** 某处的地面 */
struct Ground {
  vec3 normal;
  float height;
  /** 天空光照到坡面的比例 */
  float open;
  vec3 albedo;
};

Ground groundAt(vec3 direction, vec2 heading, float range, Footprint footprint) {
  vec2 offset = heading * range;
  vec2 mercator = mercatorOffset(offset);
  int level = levelAt(range);
  vec3 at = levelCell(mercator, level);
  vec2 slope = decodeSigned(textureLod(normals, at, 0.0).rgr).xy;
  vec3 normal = vec3(slope, sqrt(max(0.0, 1.0 - dot(slope, slope))));
  float pixel = range * pixelAngle;
  if (range > NEAREST_M) {
    vec3 rightward = vec3(heading.y, -heading.x, 0.0);
    vec3 upward = cross(rightward, direction);
    // 几乎与坡面平行时不再拉长
    vec3 stretched = direction / min(-0.05, dot(normal, direction));
    footprint.across = pixel * (rightward - stretched * dot(normal, rightward)).xy;
    footprint.along = pixel * (upward - stretched * dot(normal, upward)).xy;
  } else {
    // 坡顶的相邻像素已落到远处，间隔以平坡上的两倍为限
    float longest = 2.0 * pixelAngle * (EYE_HEIGHT_M + range * range / EYE_HEIGHT_M);
    footprint.across *= min(1.0, longest / max(length(footprint.across), 1e-6));
    footprint.along *= min(1.0, longest / max(length(footprint.along), 1e-6));
  }

  vec4 seen = imageryAt(mercator, range, footprint);
  vec3 rough = roughness(offset, pixel, footprint);
  vec3 albedo = mix(GROUND_ALBEDO, seen.rgb, seen.a) * (1.0 + DETAIL_SHADE * rough.b);
  if (snowKnown) {
    float wide = max(1.0, SURROUNDINGS_M / pixel);
    vec4 around = imageryAt(mercator, range, Footprint(footprint.across * wide, footprint.along * wide));
    float contrast = seen.a * log((dot(seen.rgb, LUMA) + 0.01) / (dot(around.rgb, LUMA) + 0.01));
    float cover = textureLod(snow, cellFrom(snowCenters[level], mercator, level), 0.0).r;
    albedo = mix(albedo, SNOW_ALBEDO, snowCover(cover, contrast, rough.b, normal.z));
  }
  normal = normalize(normal - vec3(rough.rg * DETAIL_SLOPE, 0.0));
  float open = clamp(dot(normal, decodeSigned(textureLod(sky, at, 0.0).rgb)), 0.0, 1.0);
  return Ground(normal, textureLod(heights, at, 0.0).r, open, albedo);
}

/** 某处地面到达眼睛的亮度，已乘曝光。footprint 只用于脚边 */
vec3 shade(vec3 direction, vec2 heading, float range, Footprint footprint) {
  Ground ground = Ground(vec3(0.0, 0.0, 1.0), 0.0, 1.0, GROUND_ALBEDO);
  if (surveyed) ground = groundAt(direction, heading, range, footprint);
  vec2 offset = heading * range;
  vec2 beams = beamIlluminance * beamPassed;
  vec3 illuminance = skylight * ground.open
    + beamOn(ground.normal, sunDirection, beams.x, offset, ground.height)
    + beamOn(ground.normal, moonDirection, beams.y, offset, ground.height);
  // 空气透视：远山逐渐融入同方位地平线附近的天空；日月被山挡住时，其间的空气也在阴影里
  vec3 airlight = exposedSky(normalize(vec3(direction.xy, 0.02)), clearance);
  return min(vec3(6e4), mix(airlight, ground.albedo * illuminance / PI * exposure, exp(-haze * range)));
}

void main() {
  vec3 direction = normalize(pixelDirection(gl_FragCoord.xy / viewport));
  float horizontal = length(direction.xy);
  vec2 heading = direction.xy / max(horizontal, 1e-6);
  Sight sight = Sight(rangeBounds(cell).x, 0.0, 0.0);
  if (surveyed) sight = findGround(heading, atan(direction.z, horizontal), cell, pixelAngle);
  // 脚边的坡面并非取自高程数据，落点的间隔只能由相邻像素求得；山脊处相邻像素相距太远，不能用于别处
  vec2 spot = heading * sight.range;
  Footprint footprint = Footprint(dFdx(spot), dFdy(spot));
  vec3 ground = shade(direction, heading, sight.range, footprint);
  if (sight.share > 0.0) {
    // 取山脊朝向机位的一侧；脊顶处的法线已混入背面，会描出一道暗边
    float front = max(NEAREST_M, sight.ridge - spacingAt(sight.ridge));
    ground = mix(ground, shade(direction, heading, front, footprint), sight.share);
  }
  color = vec4(ground, 1.0);
}
