// Small additions to three's standard material. They replace full-strength sky light with light baked from the real surroundings,
// so rooms are lit by their lamps and doorways, shade picks up colour from the sunlit ground, and none of it costs a texture read.
import * as THREE from 'three';
const chunk = THREE.ShaderChunk, swap = (s, a, b) => { const out = s.replace(a, () => b); if (out === s) throw new Error(`shader text not found: ${String(a).slice(0, 60)}`); return out; };

// Four fixed shadow taps instead of five noisy ones: cheaper, and still in a headset, where per-pixel noise shimmers differently in each eye.
chunk.shadowmap_pars_fragment = swap(chunk.shadowmap_pars_fragment, /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \([\s\S]*?\) \* 0\.2;/, `
	shadow = .25 * ( texture( shadowMap, vec3( shadowCoord.xy + vec2( -.38, -.92 ) * radius, shadowCoord.z ) ) + texture( shadowMap, vec3( shadowCoord.xy + vec2( .92, -.38 ) * radius, shadowCoord.z ) )
		+ texture( shadowMap, vec3( shadowCoord.xy + vec2( .38, .92 ) * radius, shadowCoord.z ) ) + texture( shadowMap, vec3( shadowCoord.xy + vec2( -.92, .38 ) * radius, shadowCoord.z ) ) );`);

// past the edge of the live shadow map, fall back to the baked sun (kept in the vertex colour's alpha)
const lights = swap(chunk.lights_fragment_begin, /(directLight\.color \*= )\( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap\[ i \][^;]*?vDirectionalShadowCoord\[ i \] \)) : 1\.0;/,
  `directLight.color *= mix( $LIVE, vColor.a, smoothstep( .42, .49, max( abs( vDirectionalShadowCoord[ i ].x - .5 ), abs( vDirectionalShadowCoord[ i ].y - .5 ) ) ) );`)
  .replace('$LIVE', 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )');
const apply = (v, k = 1.25) => `#include <lights_fragment_maps>
	irradiance = irradiance * min( 1., ${v}.a * 1.5 ) + ${v}.rgb * ${k.toFixed(2)}; radiance = radiance * min( 1., ${v}.a * 1.3 ) + ${v}.rgb * .3;`;

// Fixed scenery. Reads the baked `bake` attribute (see mesher.js); geometry without one is treated as standing in the open.
export function baked(m, { leaf } = {}) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = swap(swap(s.vertexShader, '#include <common>', `#include <common>\nattribute vec4 bake; varying vec4 vBake;${leaf ? ' uniform float uTime;' : ''}`), '#include <begin_vertex>', `#include <begin_vertex>\nvBake = vec4( bake.rgb * bake.rgb * 4., bake.a );${leaf ? ' transformed += vec3( .035, .012, .025 ) * sin( uTime * 1.4 + position.x * .9 + position.z * 1.3 + position.y ) ;' : ''}`);
    s.fragmentShader = swap(swap(s.fragmentShader, '#include <common>', '#include <common>\nvarying vec4 vBake;'), '#include <lights_fragment_maps>', apply('vBake'));
    if (leaf) { s.uniforms.uTime = leaf; s.fragmentShader = swap(s.fragmentShader, '#include <normal_fragment_begin>', chunk.normal_fragment_begin.replace(/gl_FrontFacing \? 1\.0 : - ?1\.0/, '1.0')); } // foliage is shaded as one round crown, not card by card
    else s.fragmentShader = swap(s.fragmentShader, '#include <lights_fragment_begin>', lights);
  };
  m.customProgramCacheKey = () => (leaf ? 'leaf' : 'baked'); return m;
}

// Anything that moves: lit by the probe grid, sampled at its position into `light` (a Vector4 the caller keeps up to date).
// Bounced light counts for more here than on walls: a trainee has to be able to read hands in a dim room.
export function probed(m, light) {
  m.onBeforeCompile = (s) => { s.uniforms.uLight = { value: light }; s.fragmentShader = swap(swap(s.fragmentShader, '#include <common>', '#include <common>\nuniform vec4 uLight;'), '#include <lights_fragment_maps>', apply('uLight', 2)); };
  m.customProgramCacheKey = () => 'probed'; return m;
}
// the same for instanced things, each with its own light
export function probedEach(m) {
  m.onBeforeCompile = (s) => { s.vertexShader = swap(swap(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aLight; varying vec4 vLight;'), '#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight;'); s.fragmentShader = swap(swap(s.fragmentShader, '#include <common>', '#include <common>\nvarying vec4 vLight;'), '#include <lights_fragment_maps>', apply('vLight', 1.25)); };
  m.customProgramCacheKey = () => 'probedEach'; return m;
}
export const openLight = () => new THREE.Vector4(.35, .28, .2, .9);
