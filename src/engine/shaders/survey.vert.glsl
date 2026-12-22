out vec2 texel;
out vec3 attenuation;

void main() {
  texel = uv;
  vec3 apparent = toApparent(position);
  attenuation = transmittance(abs(apparent.z));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(apparent, 1.0);
}
