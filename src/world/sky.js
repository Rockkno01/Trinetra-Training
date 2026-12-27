import * as THREE from 'three';
// The sky is drawn once into a cubemap, then reused as backdrop and image-based light. No per-frame sky cost in the headset.
export function buildSky(renderer, sunDir, size = 1024) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: { sun: { value: sunDir } },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun;
    float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
    float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
    void main(){ vec3 v=normalize(d); float y=v.y, c=max(dot(v,sun),0.);
      vec3 zen=vec3(.13,.27,.52), mid=vec3(.36,.52,.70), hor=vec3(.93,.76,.56);
      vec3 col=mix(mid,zen,smoothstep(.12,.75,y)); col=mix(hor,col,smoothstep(-.02,.30,y));
      col=mix(col,vec3(1.25,.86,.50),pow(c,6.)*.45*(1.-smoothstep(.1,.8,y)));
      if(y>.01){ vec2 q=v.xz/(y+.16); float k=fbm(q*1.15+3.7), w=fbm(q*3.1-1.3); float m=smoothstep(.50,.78,k*.8+w*.24)*smoothstep(.02,.22,y);
        float lit=smoothstep(.35,.8,fbm(q*1.15+3.7+sun.xz*.22)); col=mix(col,mix(vec3(1.12,.99,.84),vec3(.60,.62,.68),lit*.75)+pow(c,10.)*vec3(.7,.45,.2),m*.82); }
      col+=vec3(1.,.72,.42)*(pow(c,220.)*1.6+pow(c,24.)*.22); if(c>.99965) col+=vec3(26.,20.,13.);
      vec3 ground=mix(vec3(.52,.42,.30),vec3(.30,.24,.17),smoothstep(0.,-.5,y)); col=mix(ground,col,smoothstep(-.03,.0,y));
      gl_FragColor=vec4(col,1.); }`,
  });
  const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10, 8, 8, 8), mat));
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  new THREE.CubeCamera(.1, 100, rt).update(renderer, scene);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromCubemap(rt.texture).texture; pm.dispose(); mat.dispose();
  return { background: rt.texture, environment: env };
}
