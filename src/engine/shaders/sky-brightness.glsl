// 与 core/photometry/sky-brightness.ts 的 skyLuminance 一致，由 atmosphere.gl.test.ts 校验
uniform float exposure;
uniform vec3 sunDirection;
uniform vec3 moonDirection;
uniform sampler2D sunSmooth;
uniform sampler2D sunAerosol;
uniform sampler2D moonSmooth;
uniform sampler2D moonAerosol;
uniform vec3 airglow;
uniform vec3 rayleighDepth;
uniform vec3 aerosolDepth;

// Cornette & Shanks 1992
float aerosolPhase(float cosAngle) {
  float g2 = ASYMMETRY * ASYMMETRY;
  return 3.0 / (8.0 * PI) * (1.0 - g2) * (1.0 + cosAngle * cosAngle)
    / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * ASYMMETRY * cosAngle, 1.5));
}

vec3 scatteredLight(vec3 direction, vec3 source, sampler2D smoothMap, sampler2D aerosolMap, float beam) {
  float relative = atan(abs(direction.x * source.y - direction.y * source.x), dot(direction.xy, source.xy));
  float elevation = atan(direction.z, length(direction.xy));
  vec2 cell = vec2(relative / PI, sqrt(elevation / (0.5 * PI)));
  vec2 uv = (cell * vec2(SKY_VIEW_SIZE - 1) + 0.5) / vec2(SKY_VIEW_SIZE);
  return textureLod(smoothMap, uv, 0.0).rgb
    + textureLod(aerosolMap, uv, 0.0).rgb * aerosolPhase(dot(direction, source)) * beam;
}

vec3 airglowLight(float sinAltitude) {
  float thickness = 1.0 / sqrt(1.0 - 0.972 * (1.0 - sinAltitude * sinAltitude));
  float growth = log(thickness) / log(10.0);
  vec3 depth = (1.669 * growth - 0.146) * rayleighDepth + (1.732 * growth - 0.318) * aerosolDepth;
  return airglow * thickness * exp(-depth * thickness);
}

// 晴空自身的亮度，已乘曝光。视线低于地平线时按对称处理。
// beams 为日、月直射光照到沿途空气的比例
vec3 exposedSky(vec3 direction, vec2 beams) {
  vec3 mirrored = vec3(direction.xy, abs(direction.z));
  vec3 scattered = scatteredLight(mirrored, sunDirection, sunSmooth, sunAerosol, beams.x)
    + scatteredLight(mirrored, moonDirection, moonSmooth, moonAerosol, beams.y);
  return max(vec3(0.0), scattered * TO_SRGB) + airglowLight(mirrored.z) * exposure;
}

vec3 exposedSky(vec3 direction) {
  return exposedSky(direction, vec2(1.0));
}
