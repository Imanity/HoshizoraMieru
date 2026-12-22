out vec3 direction;
out vec2 cell;

void main() {
  direction = position;
  cell = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
