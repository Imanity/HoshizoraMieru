uniform sampler2D map;
uniform float opacity;
uniform float exposure;
uniform float zeroPoint;
uniform float pixelAngle;
/** 底片底色，以 PLATE_LIMIT 为 1 */
uniform sampler2D plate;
/** 影像中的恒星占银河底图亮度的比例 */
uniform sampler2D resolvedShare;
uniform sampler2D milkyWay;
uniform float milkyWayWeight;
uniform vec3 haloCenters[MAX_HALOS];
uniform vec3 haloStrengths[MAX_HALOS];
uniform int haloCount;

in vec2 texel;
in vec3 j2000;
in vec3 attenuation;
out vec4 color;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
/** 光晕中心的软化半径 1′，避免数值溢出；中心由星点图层表现 */
const float HALO_CORE = 8.46e-8;

vec3 starHalos(vec3 direction) {
  vec3 halo = vec3(0.0);
  for (int i = 0; i < haloCount; i++) {
    vec3 offset = direction - haloCenters[i];
    halo += haloStrengths[i] / (dot(offset, offset) + HALO_CORE);
  }
  return halo;
}

void main() {
  vec3 direction = normalize(j2000);
  vec3 luminance = (exp(texture(map, texel).rgb * STRETCH) - 1.0) * zeroPoint;
  luminance -= PLATE_LIMIT * skyMapValue(plate, direction, pixelAngle);
  // 影像中已有的星光从随后叠加的银河底图中扣除；此处可以为负，叠加后不会
  luminance -= milkyWayWeight * skyMapValue(resolvedShare, direction, pixelAngle)
    * skyMapLuminance(milkyWay, direction, pixelAngle);
  // 亮星周围的底片已经饱和，只剩灰斑，改按光晕的规律续画
  vec3 halo = starHalos(direction);
  luminance = mix(luminance, halo, smoothstep(HALO_START, HALO_END, dot(LUMA, halo) / zeroPoint));
  color = vec4(luminance * attenuation * exposure, opacity);
}
