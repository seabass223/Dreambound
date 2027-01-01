import { erode } from './erode.js';
import { rockField } from './rockField.js';
import { cliffShadows } from '../render/cliffShadows.js';
import { rimPrefix } from '../render/rimView.js';
import * as THREE from 'three';
import { Rng, noise2 } from '../core/rng.js';
import { materials, patchMaterial, thinLeaf } from '../render/materials.js';
import { scans } from '../render/scans.js';
import { mergeParts, mat4 } from './builders.js';

// Volcanic ribs with abrupt changes in width at bedding planes. A
// split vertex normal along the strike preserves hard cleavage planes.
// Most of the silhouette comes from the same six arrises in both tiers.
// The flat, broken cap carries moss. Downward facing ledges stay dark.
function column(seed, far = false) {
  const rng = new Rng(seed);
  const pos = [], uv = [], col = [], idx = [];
  const count = 6;
  const ribs = Array.from({length:count},(_,k)=>{
    const a = ((k+rng.float(-.143,.143))*Math.PI*2)/count;
    const d = rng.float(.74,1.16);
    return [Math.cos(a)*d,Math.sin(a)*d,rng.float(-.012,.012)];
  });
  const bands = far ? [
    [0,.05,.21],[.26,.88,.64],[.948,1.,1],[.996,0,1.68]
  ] : [
    [0,.05,.22],[.18,.76,.41],[.36,.89,.69],
    [.56,1.04,.85],[.578,.78,.48],
    [.72,.901,.74],[.739,1.065,.38],
    [.954,1.,1.04],[.979,.87,1.23],[.994,.72,1.43],[.996,0,1.6]
  ];
  for(let j=0;j<count;j++) {
    const off=pos.length/3;
    const tint=rng.float(.67,1.16);
    const bandTint = .92+.14*Math.cos(j*2.45);
    for(let k=0;k<bands.length;k++) {
      const [t,width,light]=bands[k];
      for(let side=0;side<(width===0 ? 1 : 2);side++) {
        const joint=(j+side)%count;
        const [x,z,dy]=ribs[joint];
        const f=Math.sin(15.28*t + joint*3.24);
        const jut=width*(.996+.104*f+.061*Math.cos(18.1*t-joint));
        const y=t+width*(dy*(.58+.55*t)+.0056*f+.004*z);
        const xx=x*jut+.093*(1-t)+.071*Math.sin(9.2*t)*width;
        const zz=z*jut+.053*Math.sin(t*7.31)*width;
        pos.push(xx,y,zz);
        uv.push((j+side+(width===0?.5:0))*.26,y+(width===0?.043:0));
        const l=light*tint*(.78+.24*Math.cos(joint*2.58))*(1+.22*f);
        const upper=t>=.994;
        if(upper) col.push(l*.48,l*.806,l*.27);
        else col.push(l*.46*bandTint,l*.72,l*1.03);
      }
      if(k) {
        const i=off+k*2;
        idx.push(i-2,i,i-1);
        if(k!==bands.length-1)idx.push(i,i+1,i-1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  for(const [name,arr] of Object.entries({position:pos,uv,color:col}))
    geo.setAttribute(name,new THREE.Float32BufferAttribute(arr,name==='uv'?2:3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Compensate for the different heights and cross sections, keeping
// photographed cracks at roughly the same scale across all the ranks.
function ribMaterial(stack) {
  const mat=materials().cliff.clone();
  mat.name='basalt';
  mat.color.setRGB(1.,.975,.96);
  mat.onBeforeCompile=(shader)=>{
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      #ifdef USE_INSTANCING
        vec2 s=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz)*.235);
        vec2 base=instanceMatrix[3].xz*.0781;
        #ifdef USE_MAP
          vMapUv=vMapUv*s+base;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv=vNormalMapUv*s+base;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv=vRoughnessMapUv*s+base;
        #endif
      #endif
    `);
  };
  patchMaterial(mat);
  mat.customProgramCacheKey=()=> 'db:basalt';
  return mat;
}


// Seat the root in the actual stack and lean a displaced crown out
// over it. Rotation is outside the local yaw, so the fracture pattern
// can turn independently. The normal matrix stays orthogonal.
function seat(st, dummy, x, z, a, r, y, drop, width, thickness, yaw) {
  const wall=st.wallRadius(a, y-drop) ?? r;
  const foot=Math.max(st.r*.32,Math.min(r-1.24*width,wall-1.44*width-.98));
  const reach=r-foot;
  const axis=new THREE.Vector3(-z,0,x);
  dummy.quaternion.setFromAxisAngle(axis,-Math.atan2(reach,drop));
  dummy.rotateY(yaw);
  dummy.position.set(st.cx+x*foot,y-drop,st.cz+z*foot);
  dummy.scale.set(width,Math.hypot(reach,drop),thickness);
  dummy.updateMatrix();
}

// Only below the depth where wind takes over a step into the void.
// The clusters run obliquely up the stack. Alter the breaks in each
// rank (including where they peter out) without shifting any of the
// existing spawn points, openings or vegetation seeds.
function ridge(stack, a, rim, top, high, cut, granule, safe) {
  const x=Math.cos(a), z=Math.sin(a);
  const grain=noise2(x*8,z*8,stack.seed+541);
  const lower=noise2(x*3.6,z*3.6,stack.seed+768);
  const shoulder=10*(1.04-grain)+17*(.7+lower);
  const b=(.17+.68*granule);
  const height=high ? Math.min(rim-20.5-granule*6,stack.top-21.5,rim-shoulder*b-cut-8)
                     : Math.min(top, rim-26.4-shoulder*b);
  return !safe || stack.r<24 ? top : height;
}


// Angular bins of actual vertex bounds. Only the dream-fall queries these
// envelopes, so distant buttresses add no work to ordinary movement.
function clearance(stack, shapes) {
  const n = 512,
    k = n / (Math.PI * 2);
  const bins = Array.from({ length: n }, () => []);
  stack.pillarReach = 0;
  stack.pillarBounds = new THREE.Box3();
  stack.buttressAt = (angle, y) => {
    let radius = -Infinity;
    for (const part of bins[Math.floor(angle * k) & (n - 1)])
      if (y <= part.top && y >= part.bottom) radius = Math.max(radius, part.r);
    return radius;
  };
  const pt = new THREE.Vector3();
  return (matrix, angle) => {
    const box = { top: -Infinity, bottom: Infinity, r: 0 };
    const extent = new THREE.Box3();
    let da = 0;
    for (const {
      attributes: { position },
    } of shapes) {
      for (let j = 0; j < position.count; j++) {
        pt.fromBufferAttribute(position, j).applyMatrix4(matrix);
        extent.expandByPoint(pt);
        const x = pt.x - stack.cx,
          z = pt.z - stack.cz;
        box.r = Math.max(box.r, Math.hypot(x, z));
        box.top = Math.max(box.top, pt.y);
        box.bottom = Math.min(box.bottom, pt.y);
        const phi = Math.atan2(z, x) - angle;
        da = Math.max(da, Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi))));
      }
    }
    // The visible instance is float32 even when the authoring matrix
    // uses doubles. Cover the cast at the top, foot and angular seam.
    box.r+=.002;
    box.top+=.002;
    box.bottom-=.002;
    da+=.00008;
    for (let j = Math.floor((angle - da) * k); j <= Math.floor((angle + da) * k); j++) bins[j & (n - 1)].push(box);
    stack.pillarReach = Math.max(stack.pillarReach, box.r);
    stack.pillarBounds.union(extent);
    return extent.expandByScalar(.025);
  };
}

export function dressRims(ctx) {
  if (!scans.rock) return;
  const stone = column(239),
    far = column(239, true);
  // Coarse leaf sprays take over from the high detail shrub at 31–46 m.
  const sprays = [];
  const leaf = new THREE.PlaneGeometry(1.42, 1.59);
  const vine = new Rng(418);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4;
    const x = 0.21 + Math.sin(a) * 0.37,
      z = Math.cos(a) * 0.54;
    sprays.push({
      geo: leaf,
      matrix: mat4(
        x,
        vine.float(-0.33, 0.2),
        z,
        Math.PI * 0.5 + vine.float(-1.19, 1.19),
        1,
        vine.float(0.81, 1.18),
        1,
        vine.float(-0.63, 0.84),
        vine.float(-0.58, 0.58)
      ),
    });
  }
  const crown = mergeParts(sprays);
  const { position, normal, uv } = crown.attributes;
  const shade = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < normal.count; i++) {
    uv.setX(i, (uv.getX(i) + (i % 12 < 4 ? 1 : 0)) * 0.5);
    normal.setXYZ(i, 0.73, 0.88 + position.getY(i) * 0.45, position.getZ(i) * 0.35);
    const s = THREE.MathUtils.clamp(0.54 + 0.45 * position.getX(i) + 0.23 * position.getY(i), 0.15, 1.08);
    shade.setXYZ(i, s, s, s);
  }
  crown.setAttribute('color', shade);
  const foliage = thinLeaf(
    patchMaterial(
      new THREE.MeshLambertMaterial({
        map: scans.leaves,
        vertexColors: true,
        alphaTest: 0.32,
        side: THREE.DoubleSide,
      })
    )
  );
  // The sun shadow map covers the camera's island only. For distant
  // plants the cliff face itself blocks light from the opposite side.
  // The local X axis points away from the wall, including on the seam.
  const compile = foliage.onBeforeCompile;
  foliage.onBeforeCompile = (sh, r) => {
    compile(sh, r);
    sh.vertexShader =
      'uniform vec3 uSunDir;\n' +
      sh.vertexShader.replace(
        '#include <color_vertex>',
        `
      #include <color_vertex>
      #ifdef USE_INSTANCING
        vec2 outwards=normalize(instanceMatrix[0].xz);
        float sky=dot(outwards,uSunDir.xz)+.48*max(0.,uSunDir.y);
        vColor.rgb *= .24+.76*smoothstep(-.28,.42,sky);
      #endif
    `
      );
  };
  foliage.customProgramCacheKey = () => 'db:cliff-vines';
  const dummy = new THREE.Object3D();
  for (const stack of Object.values(ctx.stacks)) {
    const wall = erode(stack);
    const bound = clearance(stack, [stone, far]);
    const boxes=[];
    const rng = new Rng(883 + stack.seed);
    const growth = new Rng(941 + stack.seed);
    const count = Math.ceil(stack.r * 2.7);
    const stripe = new Rng(2357+stack.seed);
    const columns = new THREE.InstancedMesh(stone, ribMaterial(stack), count * 2 + 20);
    const wet = stack.fallAzimuth != null;
    const ivy = new THREE.InstancedMesh(crown, foliage, count * 5 + (wet ? 144 : 0));
    ivy.name = 'rim-ivy';
    let leaves = 0;
    columns.name = 'basalt:' + stack.seed;
    columns.receiveShadow = true;
    let n = 0;
    for (let i = 0; i < count; i++) {
      const a = ((i + rng.float(0.1, 0.9)) * 2 * Math.PI) / count;
      const dx = Math.cos(a),
        dz = Math.sin(a);
      const cluster = noise2(dx * 5, dz * 5, stack.seed);
      const edge = stack.edgeR(a);
      const y = stack.heightAtAnalytic(stack.cx + dx * edge, stack.cz + dz * edge);
      // Surveyed paths and sealed mouths remain untouched. The lower
      // wall can have large buttresses even under a calm stretch of rim.
      const safe = [-0.075, 0, 0.075].every((da) => stack.protectAt(a + da, 0).inward > 0.99);
      const depth = safe
        ? Math.max(1.7, stack.top - y + 1.8) + rng.float(0.4, 9) + Math.max(0, 0.21 - cluster) * 36
        : 35 + rng.float(0, 25) + 23 * Math.abs(cluster);
      if (stack.protectAt(a, depth - 3).inward < 0.99) continue;
      // The first nine metres of a walk-off are still under player
      // control. Allow the cinematic wind time to pick up before the fins.
      const top = Math.min(
        y - 13.6 - Math.abs(cluster) * 18 - 12 * noise2(dx * 19, dz * 19, 421) ** 2,
        stack.top - depth
      );
      const radius = wall.wallRadius(a, top);
      if (radius == null) continue;
      const wide = rng.float(1.3, 4.6) * Math.min(1, (y - top - 9) * 0.125);
      const h = rng.float(24, 87);
      function place(r, base, sz, tall, high=false) {
        const updated=ridge(stack, a, y, base, high, stripe.float(-3.1,9.5),stripe.next(),safe);
        const w=high ? (safe ? stripe.float(1.4,4.3) : sz) : sz;
        const d=wall.wallRadius(a,updated);
        const bumped=safe && high ? (d??r)+(.33+.62*cluster+stripe.float(-.33,.43))*w : r;
        const reach=high ? tall*stripe.float(.95,1.72)+23 : tall;
        seat(wall,dummy,dx,dz,a,bumped,updated,reach,w,w*rng.float(.76,1.37),
          -a+rng.float(-.31,.31)+stripe.int(0,5)*Math.PI/3);
        columns.setMatrixAt(n, dummy.matrix);
        boxes.push(bound(dummy.matrix, a));
        const v = rng.float(0.62, 1.35);
        columns.setColorAt(n++, new THREE.Color(v * stripe.float(.73,1.22), v, v * stripe.float(.94,1.19)));
      }
      place(radius + wide * (0.1 + cluster * 0.4), top, wide, h, true);
      if (cluster > -0.26 && i % 2 === 0) {
        const lower = top - 7 - rng.float(3, 33);
        // Extend the silhouette in broad broken spurs. Do not reach
        // around a protected waterfall or into the endgame approach.
        const bulge = rng.float(3.5, 7.5);
        const halo = (bulge * 1.65) / stack.r;
        if (stack.protectAt(a - halo, 50).all > 0.99 && stack.protectAt(a + halo, 50).all > 0.99)
          place(radius + bulge * (0.22 + cluster), lower, bulge, rng.float(67, 153));
      }
      // Hanging vegetation uses a separate random stream, preserving
      // all seeds for walkable scatter and the original save state.
      if (!safe || cluster < -0.32 || stack.r < 24 || stack.cfg.name === 'mountain') continue;
      // Leave the view from the Dome's deck open.
      if (stack.cfg.name === 'dome' && Math.hypot(dx * edge + 16.46, dz * edge - 48.99) < 12) continue;
      if (growth.next() > 0.86) continue;
      const tint = cluster > growth.float(0.36, 0.79) ? [1.14, 0.34, 0.16] : [0.48, 0.72, 0.43];
      const fall = rng.int(4, 10);
      for (let j = 0; j < fall; j++) {
        const ty = y + growth.float(-0.5, 0.45) - j * growth.float(0.78, 1.14);
        const d = wall.wallRadius(a, ty) ?? edge;
        const w = growth.float(1.26, 2.85) * (1 - (0.68 * j) / fall);
        if (j % 2 === 0) {
          dummy.position.set(stack.cx + dx * d, ty, stack.cz + dz * d);
          dummy.scale.set(w * 0.92, w * 1.28, w * growth.float(0.68, 1.18));
          dummy.rotation.set(0, -a, 0);
          dummy.updateMatrix();
          ivy.setMatrixAt(leaves, dummy.matrix);
          const l = growth.float(0.55, 1.04);
          ivy.setColorAt(leaves++, new THREE.Color(tint[0] * 1.23 * l, tint[1] * 1.09 * l, tint[2] * l));
        }
        ctx.forest.add(
          'shrub',
          stack.cx + dx * d,
          ty - 0.62,
          stack.cz + dz * d,
          w * 0.72,
          rng.float(0, 6.28),
          tint
        );
      }
    }
    // The waterfall protects a wide run of wall on both flanks. Run
    // smaller, abraded ribs along its sides, well off the wet ribbon.
    // The full water path and its spray are untouched.
    if(wet) {
      const wetStone=new Rng(15432+stack.seed);
      for(const sign of [-1,1])for(let j=0;j<10;j++) {
        const a=stack.fallAzimuth+sign*(.174+(.024*j)+wetStone.float(-.014,.014));
        const x=Math.cos(a),z=Math.sin(a);
        const depth = 19.8+Math.abs(j-4.4)*2.25+wetStone.float(-1.4,13.2)+(sign===-1 ? 2.7 : 0)+(j%3===1 ? 11 : 0);
        const y=stack.top-depth;
        const d=wall.wallRadius(a,y);
        if(!d)continue;
        const w=wetStone.float(1.13,2.62)*Math.min(1,.76+j*.09);
        const r=d+w*wetStone.float(-.3,1.38);
        const h=wetStone.float(78,136);
        seat(wall,dummy,x,z,a,r,y,h,w,w*wetStone.float(.72,1.28),wetStone.float(-Math.PI,Math.PI));
        columns.setMatrixAt(n,dummy.matrix);
        boxes.push(bound(dummy.matrix,a));
        const v=wetStone.float(.73,1.28);
        columns.setColorAt(n++,new THREE.Color(.83*v,1.02*v,1.15*v));
      }
    }
    // Spray supports trailing vines on both shoulders of the waterfall.
    // Follow the built wall at every knot. Keep the water, walkway, and
    // the first-person fall clear. All trails share the existing batches.
    if (wet) {
      const wetGrowth = new Rng(stack.seed + 845);
      for (const [offset, length, rust] of [
        [-0.74, 3],
        [-0.58, 8],
        [-0.535, 6],
        [-0.49, 3],
        [-0.45, 8, true],
        [-0.4, 5, true],
        [-0.32, 2],
        [-0.26, 4],
        [0.16, 3],
        [0.21, 4],
        [0.27, 5],
        [0.305, 10],
        [0.33, 7],
        [0.37, 4],
        [0.44, 3],
        [0.7, 6, true],
        [0.76, 5],
        [0.82, 3],
      ]) {
        const tint = rust ? [1.65, 0.36, 0.23] : [0.53, 0.83, 0.44];
        const start = stack.fallAzimuth + offset;
        const edge = stack.edgeR(start);
        const rim = stack.heightAtAnalytic(stack.cx + Math.cos(start) * edge, stack.cz + Math.sin(start) * edge);
        const lean = wetGrowth.float(-0.011, 0.014);
        for (let i = 0; i < length; i++) {
          const u = i / length;
          const a = start + i * lean + Math.sin(i * 0.73 + offset * 15) * 0.019;
          const y = rim - 1.22 - 1.28 * i + wetGrowth.float(-0.27, 0.27);
          const d = wall.wallRadius(a, y);
          if (d == null) continue;
          const x = stack.cx + Math.cos(a) * (d - 0.14),
            z = stack.cz + Math.sin(a) * (d - 0.14);
          const size = wetGrowth.float(1.34, 2.63) * (1 - 0.59 * u);
          const light = wetGrowth.float(0.58, 1.19) * (1.11 - 0.4 * u);
          dummy.position.set(x, y, z);
          dummy.rotation.set(0, -a, wetGrowth.float(-0.28, 0.31));
          dummy.scale.set(0.55 * size, 1.34 * size, 0.91 * size);
          dummy.updateMatrix();
          ivy.setMatrixAt(leaves, dummy.matrix);
          ivy.setColorAt(leaves++, new THREE.Color(...tint).multiplyScalar(light));
          if (i % 3 === 0)
            ctx.forest.add('shrub', x, y - 0.56, z, 0.75 * size, wetGrowth.float(0, Math.PI * 2), tint);
        }
      }
    }
    dummy.rotation.set(0, 0, 0);
    ivy.count = leaves;
    if (leaves) {
      stack.group.add(ivy);
      ctx.lod.add(ivy, { in: [31, 46], name: ivy.name });
    }
    columns.count = n;
    if(stack.wallMaterial.userData.wall && n){
      const field=rockField(stack,columns);
      cliffShadows(columns.material,field);
      cliffShadows(stack.wallMaterial,field);
    }
    stack.group.add(columns);
    // These instances are authored in world space.
    // The two meshes have different contours. Bounds used for rejection
    // and distance selection cover the union, including rounding error.
    columns.boundingBox = stack.pillarBounds.expandByScalar(0.02);
    columns.boundingSphere = columns.boundingBox.getBoundingSphere(new THREE.Sphere());
    ctx.lod.terrain.push({
      mesh: columns,
      full: stone,
      proxy: far,
      sphere: columns.boundingSphere,
      below: columns.boundingBox,
      owner: stack,
      rim: n ? rimPrefix(columns,boxes,ctx.camera) : null,
    });
  }
}
