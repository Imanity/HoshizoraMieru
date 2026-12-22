// 与 core/photometry/light-path.ts 的 scatterAlong 一致；常数由 sky-uniforms.ts 注入
uniform sampler2D transmittanceTable;
uniform sampler2D multipleTable;

// 手动双线性插值：浮点纹理的硬件插值并非所有设备都支持
vec3 sampleTable(sampler2D table, vec2 uv) {
  ivec2 size = textureSize(table, 0);
  vec2 position = clamp(uv, 0.0, 1.0) * vec2(size - 1);
  ivec2 cell = min(ivec2(position), size - 2);
  vec2 f = position - vec2(cell);
  vec3 low = mix(texelFetch(table, cell, 0).rgb, texelFetch(table, cell + ivec2(1, 0), 0).rgb, f.x);
  vec3 high = mix(texelFetch(table, cell + ivec2(0, 1), 0).rgb, texelFetch(table, cell + ivec2(1, 1), 0).rgb, f.x);
  return mix(low, high, f.y);
}

float distanceToTop(float r, float mu) {
  // 改写成差的形式，避免大数相减损失精度
  float top = EARTH + TOP;
  return -r * mu + sqrt(max(0.0, r * r * mu * mu + (top - r) * (top + r)));
}

vec3 directLight(float r, float muSource) {
  float rho = sqrt(max(0.0, (r - EARTH) * (r + EARTH)));
  float reach = sqrt(TOP * (TOP + 2.0 * EARTH));
  float visible = clamp((muSource + rho / r) * r / (2.0 * EARTH * SUN_RADIUS) + 0.5, 0.0, 1.0);
  float near = EARTH + TOP - r;
  float u = (distanceToTop(r, muSource) - near) / (rho + reach - near);
  return sampleTable(transmittanceTable, vec2(u, rho / reach)) * visible * visible * (3.0 - 2.0 * visible);
}

vec3 multipleLight(float altitude, float muSource) {
  float turn = asin(clamp(muSource, -1.0, 1.0)) / (0.5 * PI);
  float root = sign(turn) * sqrt(abs(turn));
  vec2 uv = vec2((root - LOWEST_ROOT) / (1.0 - LOWEST_ROOT), sqrt(max(0.0, altitude) / TOP));
  return exp(sampleTable(multipleTable, uv));
}

// 视线不低于地平线；光源照度取 1
void scatterAlong(float altitude, float sinView, float sinSource, float cosAngle, out vec3 smoothLight, out vec3 aerosolLight) {
  float r = EARTH + altitude;
  float pathLength = distanceToTop(r, sinView);
  float phase = 3.0 / (16.0 * PI) * (1.0 + cosAngle * cosAngle);
  vec3 through = vec3(1.0);
  smoothLight = vec3(0.0);
  aerosolLight = vec3(0.0);
  float start = 0.0;
  for (int i = 1; i <= VIEW_STEPS; i++) {
    float t = float(i) / float(VIEW_STEPS);
    float end = pathLength * t * t;
    float s = 0.5 * (start + end);
    float ds = end - start;
    start = end;
    // 高度由平方差求得，单精度下才足够准确
    float gain = s * s + 2.0 * r * s * sinView;
    float radius = sqrt(r * r + gain);
    float height = altitude + gain / (radius + r);
    float muSource = (r * sinSource + s * cosAngle) / radius;
    vec3 byRayleigh = RAYLEIGH * exp(-height / RAYLEIGH_SCALE);
    vec3 aerosolExtinction = AEROSOL * exp(-height / AEROSOL_SCALE);
    vec3 byAerosol = aerosolExtinction * AEROSOL_ALBEDO;
    vec3 extinction = byRayleigh + aerosolExtinction
      + OZONE * max(0.0, 1.0 - abs(height - OZONE_CENTER) / OZONE_HALF_WIDTH);
    vec3 passed = exp(-extinction * ds);
    // 稀薄处 1 − e^(−x) 会丢失精度，改用级数
    vec3 depth = extinction * ds;
    vec3 weight = through * ds * mix((1.0 - passed) / max(depth, 1e-9), 1.0 - 0.5 * depth, lessThan(depth, vec3(1e-3)));
    vec3 light = directLight(radius, muSource);
    smoothLight += weight * (light * byRayleigh * phase + multipleLight(height, muSource) * (byRayleigh + byAerosol));
    aerosolLight += weight * light * byAerosol;
    through *= passed;
  }
}
