import * as THREE from 'three';
// A photographed sky (see tools/fetch-scans.py) is drawn once into a cubemap, then reused as backdrop and image-based light,
// so it costs nothing per frame in the headset. The sun is added here, where the shadows say it is.
const SUN_U = .595; // where the sun sits across the photograph
export function buildSky(renderer, sunDir, photo, size = 1024) {
  photo.colorSpace = THREE.NoColorSpace; photo.wrapS = THREE.RepeatWrapping; photo.generateMipmaps = false; photo.minFilter = THREE.LinearFilter; photo.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: { sun: { value: sunDir }, photo: { value: photo } },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun; uniform sampler2D photo;
    void main(){ vec3 v=normalize(d); float y=v.y, c=max(dot(v,sun),0.);
      float u=${SUN_U}+(atan(v.z,v.x)-atan(sun.z,sun.x))/6.2831853, e=asin(clamp(y,0.,1.))/1.5707963;
      vec3 t=pow(texture2D(photo,vec2(u,clamp(e,.002,.998))).rgb,vec3(2.2)); vec3 col=t/max(1.-t,vec3(.05)); // undo the range compression
      col=pow(col,vec3(1.08))*vec3(.50,.52,.54);
      col=mix(col,vec3(.86,.77,.64),(1.-smoothstep(0.,.17,y))*.62); // dust haze, matched to the fog
      col+=vec3(1.,.86,.66)*(pow(c,300.)*1.4+pow(c,20.)*.14); if(c>.99965) col+=vec3(26.,21.,15.);
      vec3 ground=mix(vec3(.52,.42,.30),vec3(.30,.24,.17),smoothstep(0.,-.5,y)); col=mix(ground,col,smoothstep(-.03,.0,y));
      gl_FragColor=vec4(col,1.); }`,
  });
  const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10, 8, 8, 8), mat));
  // the backdrop is packed to 32 bits a pixel; reflections come from a much smaller copy, since the filtered map made from it is many times its size
  const draw = (n, o) => { const rt = new THREE.WebGLCubeRenderTarget(n, o); new THREE.CubeCamera(.1, 100, rt).update(renderer, scene); return rt; }, packed = renderer.extensions.has('EXT_color_buffer_float');
  const rt = draw(size, packed ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F', depthBuffer: false } : { type: THREE.HalfFloatType, depthBuffer: false }), small = draw(Math.min(size, 256), { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false });
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromCubemap(small.texture).texture; small.dispose(); pm.dispose(); mat.dispose(); photo.dispose();
  return { background: rt.texture, environment: env };
}
