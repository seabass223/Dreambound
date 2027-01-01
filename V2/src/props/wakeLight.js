import * as THREE from 'three';

// Keep the same number of lights as every other room. The three
// shoulders of the beam illuminate the bevels from slightly different
// angles. The hottest reflector is below the lip, in the lined well.
export function apertureLamps(ctx, center, shaft) {
  const lamps = [];
  for (let i = 0; i < 3; i++) {
    const a = (2 * Math.PI * i) / 3 + 0.21;
    const pos = center.clone().add(new THREE.Vector3(Math.sin(a) * 0.98, 0.96 + i * 0.45, Math.cos(a) * 0.98));
    const color = new THREE.Color(1, 0.52 + i * 0.09, 0.23 + i * 0.08);
    lamps.push({
      pos,
      color,
      distance: 6.7 + i * 0.65,
      intensity: () => {
        const t = shaft.uBeamTime.value;
        return shaft.uLevel.value * (1.15 + 0.095 * Math.sin(t * 2.7 + a) + 0.065 * Math.sin(t * 4.4 - a));
      },
    });
  }
  lamps.push({
    pos: center.clone().add(new THREE.Vector3(0, -0.47, 0)),
    color: new THREE.Color(1, 0.59, 0.32),
    distance: 3.1,
    intensity: () => 5.6 * Math.sqrt(shaft.uLevel.value),
  });
  return ctx.lightPool?.add({ center, radius: 8, claim: () => shaft.uLevel.value > 0.0001, lights: lamps });
}

// Refracted spray rising from the rim. World positions and velocities
// come from the age of a parcel in the updraft, with outward momentum
// and gravity. A soft edge and a short tail keep the drops distinct
// from the descending rain.
export function updraft(parent, shaft) {
  const count = 590;
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  geometry.deleteAttribute('normal');
  let seed = 714;
  const rng = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rng();
  geometry.setAttribute('drop', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    name: 'aperture:spray',
    uniforms: { uBeamTime: shaft.uBeamTime, uLevel: shaft.uLevel },
    vertexShader: `
    attribute vec4 drop;
    uniform float uBeamTime;
    uniform float uLevel;
    varying vec2 vUv;
    varying vec3 vLight;
    void main() {
       float age=fract(uBeamTime/(.86+1.1*drop.z)+drop.y);
       float angle=6.283*drop.x+age*(.47*drop.w-.2);
       float r=mix(.48,1.43,drop.w)+age*(.64+drop.z*.66);
       float h=age*(4.+9.4*drop.z*drop.z)-age*age*(3.9+3.7*drop.z)-.21;
       float k=smoothstep(.0,.15,age)*(1.-smoothstep(.49,1.,age));
       float reach=1.-smoothstep(uLevel*11.-.65,uLevel*11.+.09,h);
       float narrow=pow(max(0.,sin(6.*age+angle*21.)),12.);
       vec3 center=vec3(r*sin(angle),h,r*cos(angle));
       vec4 eye=modelViewMatrix*vec4(center,1.);
       float fade=smoothstep(1.7,3.4,-eye.z);
       float size=(.006+.009*drop.w+.009*narrow)*fade;
       vec2 tail=position.xy*vec2(.74,2.+2.*drop.z);
       eye.xy+=size*vec2(tail.x+tail.y*.12*sin(angle),tail.y);
       gl_Position=projectionMatrix*eye;
       vUv=position.xy*2.;
       vLight=vec3(1.,.74,.43)*(.23+1.15*narrow+.27*drop.z)*reach*k*uLevel*fade;
    }`,
    fragmentShader: `
    varying vec2 vUv;
    varying vec3 vLight;
    void main() {
       float amount=max(0.,1.-dot(vUv,vUv));
       gl_FragColor=vec4(vLight*amount*amount,1.);
    }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = material.name;
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  parent.add(mesh);
  return mesh;
}
