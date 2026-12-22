uniform sampler2D map;
uniform float opacity;
uniform float exposure;
uniform float zeroPoint;

in vec2 texel;
in vec3 attenuation;
out vec4 color;

void main() {
  vec3 luminance = (exp(texture(map, texel).rgb * STRETCH) - 1.0) * zeroPoint;
  color = vec4(luminance * attenuation * exposure, opacity);
}
