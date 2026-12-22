// 大气外的弥散光：银河底图与黄道光，经大气消光
uniform float pixelAngle;
uniform float exposure;
uniform sampler2D milkyWay;
uniform float milkyWayWeight;

in vec2 screen;
out vec4 color;

vec3 milkyWayLight(vec3 j2000) {
  // 底图以赤经 0h 为中心，赤经向左增大
  vec2 uv = vec2(0.5 - atan(j2000.y, j2000.x) / (2.0 * PI), 0.5 - asin(clamp(j2000.z, -1.0, 1.0)) / PI);
  // 赤经在边界处跳变，不能用自动求导选取细节级别
  float level = log2(pixelAngle * float(textureSize(milkyWay, 0).y) / PI);
  return MILKY_WAY_FLOOR * (exp(textureLod(milkyWay, uv, level).rgb * MILKY_WAY_STRETCH) - 1.0);
}

void main() {
  vec3 direction = normalize(pixelDirection(screen));
  vec3 j2000 = removeRefraction(direction) * celestial; // 左乘行向量即乘以逆矩阵
  vec3 light = milkyWayWeight * milkyWayLight(j2000) + zodiacalLight(j2000);
  color = vec4(light * transmittance(abs(direction.z)) * exposure, 0.0);
}
