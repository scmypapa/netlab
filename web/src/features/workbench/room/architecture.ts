import { bankSkin } from "./rack";
import * as T from "three";
import { art, Batch } from "./mesh";
import type { Layout, Zone } from "./model";
import type { Surface } from "./mesh";

const pi = Math.PI;
// Structural equipment is neutral. Only selectable equipment carries a network colour.
const louver = art(384, 768, (c, w, h) => {
  c.fillStyle = "#0a101a";
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) {
    const y = i * 192;
    const gradient = c.createLinearGradient(0, y, 0, y + 192);
    gradient.addColorStop(0, "#0a111c");
    gradient.addColorStop(0.23, "#202d3c");
    gradient.addColorStop(1, "#0e1823");
    c.fillStyle = gradient;
    c.fillRect(0, y, w, 188);
    for (let j = 0; j < 14; j++) {
      c.fillStyle = "#070d14";
      c.fillRect(9, y + 6 + j * 13, 366, 8);
      c.fillStyle = "#405268";
      c.fillRect(9, y + 13 + j * 13, 366, 1.5);
    }
    for (const x of [4, 184, 372]) {
      c.fillStyle = "#111e2c";
      c.fillRect(x, y, 8, 191);
      c.fillStyle = "#35495d";
      c.fillRect(x, y, 2, 191);
    }
    c.fillStyle = "#435060";
    c.fillRect(2, y + 1, w - 4, 2);
  }
});
const linen = art(512, 512, (c, w, h) => {
  c.fillStyle = "#101921";
  c.fillRect(0, 0, w, h);
  for (let y = 0; y < 512; y += 64) {
    const g = c.createLinearGradient(0, y, 0, y + 57);
    g.addColorStop(0, "#32455a");
    g.addColorStop(0.08, "#152130");
    g.addColorStop(0.8, "#1d2a39");
    g.addColorStop(1, "#121a26");
    c.fillStyle = g;
    c.fillRect(0, y, w, 60);
    for (let x = 4; x < 512; x += 65) {
      c.fillStyle = "#0a121c";
      c.fillRect(x, y, 3, 60);
    }
  }
});
const bloom = art(256, 128, (c, w, h) => {
  c.scale(w / 2, h / 2);
  const g = c.createRadialGradient(1, 1, 0, 1, 1, 1);
  g.addColorStop(0, "#ffffffbd");
  g.addColorStop(0.29, "#ffffff49");
  g.addColorStop(1, "#ffffff00");
  c.fillStyle = g;
  c.fillRect(0, 0, 2, 2);
});
function instances(parent: T.Group, batch: Batch, coords: [number, number, number?][]) {
  const kit = new T.Group();
  batch.finish(kit);
  const bounds = new T.Box3().setFromObject(kit);
  const matrices = coords.map(([x, z, a = 0]) => new T.Matrix4().makeRotationY(a).setPosition(x, 0, z));
  const boxes = matrices.map((m) => bounds.clone().applyMatrix4(m));
  const instances = new T.InstancedBufferAttribute(new Float32Array(coords.length * 16), 16).setUsage(
    T.DynamicDrawUsage,
  );
  const meshes = (kit.children as Surface[]).map(({ geometry, material }) => {
    const object = new T.InstancedMesh(geometry, material, coords.length);
    object.instanceMatrix = instances;
    object.frustumCulled = false;
    if (material.map === bloom) material.blending = T.AdditiveBlending;

    parent.add(object);
    return object;
  });
  // All materials of one kit have the same transforms. Pack them only when visibility changes.
  const indices: number[] = [];
  return (frustum: T.Frustum) => {
    let count = 0,
      changed = false;
    for (let i = 0; i < boxes.length; i++) {
      if (!frustum.intersectsBox(boxes[i])) continue;
      if (indices[count] !== i) {
        indices[count] = i;
        matrices[i].toArray(instances.array, count * 16);
        changed = true;
      }
      count++;
    }
    if (changed) instances.needsUpdate = true;
    for (const mesh of meshes) mesh.count = count;
  };
}
// Fade the repeating trusses into the background before the next tile enters view.
function ceilingHaze(shader: T.WebGLProgramParametersWithUniforms) {
  shader.vertexShader =
    "varying vec3 eyeToBeam;\n" +
    shader.vertexShader.replace(
      "#include <project_vertex>",
      "#include <project_vertex>\n eyeToBeam = mvPosition.xyz;",
    );
  shader.fragmentShader =
    "varying vec3 eyeToBeam;\n" +
    shader.fragmentShader.replace(
      "#include <fog_fragment>",
      `
  float distanceFade = smoothstep(10., 20., length(eyeToBeam));
  float heightFade = smoothstep(3.85, 5.08, abs(cameraPosition.y));
  float fade = 1. - (1. - heightFade) * (1. - distanceFade);
  #ifdef OPAQUE
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fade);
  #else
    gl_FragColor.a *= 1. - fade;
  #endif`,
    );
}
function trusses(scene: T.Group) {
  const b = new Batch(),
    box = b.box.bind(b),
    panel = b.panel.bind(b);
  // Structural grid, insulated pipework, suspended linear luminaires.
  const w = 7.8;
  panel(linen, 0, 6.06, 0, w, w, 0, pi / 2);
  for (const side of [-1, 1]) {
    for (const z of [-3.42, 0, 3.42]) {
      box(side * 2.05, 5.68, z, 0.044, 0.76, 0.043, 0x8e9fab);
      box(side * 3.5, 5.68, z, 0.044, 0.76, 0.043, 0x5c7385);
      box(side * 2.77, 5.29, z, 1.69, 0.082, 0.085, 0x455970);
      box(side * 2.77, 5.34, z, 1.69, 0.013, 0.096, 0x798796);
    }
    box(side * 2.36, 5.55, 0, 0.5, 0.35, w, 0x495865);
    box(side * 2.36, 5.365, 0, 0.44, 0.014, w, 0x192736);
    for (const x of [2.095, 2.62]) box(side * x, 5.53, 0, 0.019, 0.367, w, 0x6c7d89);
    for (let j = 0; j < 3; j++) {
      const x = side * (2.84 + j * 0.27),
        r = j === 0 ? 0.127 : 0.098;
      const cylinder = new T.CylinderGeometry(r, r, w, 10);
      cylinder.rotateX(pi / 2);
      cylinder.translate(x, 5.48, 0);
      b.add(cylinder, b.frame, [0x657d8f, 0x435d6a, 0x215496][j]);
      cylinder.dispose();
    }
    const x = side * 1.25;
    box(x, 5.63, 0, 0.42, 0.23, w, 0x223346);
    box(x, 5.47, 0, 0.31, 0.143, w, 0x060d19);
    for (const s of [-1, 1]) {
      box(x + s * 0.133, 5.384, 0, 0.027, 0.057, w, 0x617686);
      box(x + s * 0.116, 5.367, 0, 0.016, 0.016, w, 0x7da8cb, true);
    }
    for (let i = -1; i < 2; i++) {
      box(x, 5.365, i * 2.6, 0.182, 0.027, 2.34, 0xc7e3f1, true);
      panel(bloom, x, 5.34, i * 2.6, 1.27, 4.78, 0, pi / 2, 0x239dff, true);
    }
  }
  box(0, 5.875, 0, w, 0.32, 0.135, 0x364454);
  box(0, 5.708, 0, w, 0.04, 0.258, 0x21304a);
  box(0, 5.66, 0, 0.395, 0.28, w, 0x102031);
  for (const x of [-0.18, 0.18]) box(x, 5.5, 0, 0.052, 0.064, w, 0x53657a);
  for (let i = 0; i < 30; i++) box(0, 5.505, (i - 14.5) * 0.26, 0.34, 0.027, 0.062, 0x314157);
  const slots: [number, number][] = [];
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++) if (i * i + j * j <= 13) slots.push([i * w, j * w]);
  const visible = instances(scene, b, slots);
  for (const mesh of scene.children as Surface[]) mesh.material.onBeforeCompile = ceilingHaze;
  return visible;
}
// One radial curtain for the whole city. The emissive shafts rise from
// selected roofs only and dissolve into the atmosphere before a fly-through.
function skyline(scene: T.Scene, matrices: T.Matrix4[], seeds: number[], radius: number) {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const lights: number[] = [];
  for (const [i, m] of matrices.entries()) {
    if (seeds[i] < 0.79) continue;
    lights.push(m.elements[12], m.elements[13] * 2, m.elements[14], (seeds[i] - 0.79) / 0.21);
  }
  geometry.setAttribute("emitter", new T.InstancedBufferAttribute(new Float32Array(lights), 4));
  geometry.instanceCount = lights.length / 4;
  const shafts = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: { radius: { value: radius } },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `attribute vec4 emitter;uniform float radius;
      varying vec2 local;
      varying float fade;
      void main(){
        vec3 p=emitter.xyz;
        float side=dot(normalize(cameraPosition.xz+vec2(.0001)),normalize(p.xz));
        float rear=1.-smoothstep(-.18,.73,side);
        float scale=mix(1.,.18+.82*(1.-smoothstep(-.28,.83,side))+.18*(length(p.xz)/radius-1.),smoothstep(4.,13.,cameraPosition.y));
        p.y*=scale;
        fade=smoothstep(5.,14.,cameraPosition.y)*rear*emitter.w*(1.-smoothstep(1.8,2.39,length(p.xz)/radius));
        vec4 eye=viewMatrix*vec4(p,1.);
        eye.x+=position.x*radius*.17;
        eye.y+=position.y*radius*(.26+emitter.w*.73);
        gl_Position=projectionMatrix*eye;
        local=position.xy*2.;
      }`,
      fragmentShader: `varying vec2 local;varying float fade;
      void main(){
        vec2 v=abs(local);
        float ray=(.25*exp(-v.x*4.)+.56*exp(-v.x*69.))*exp(-v.y*3.7);
        float point=exp(-v.y*110.-v.x*16.)+exp(-v.y*300.-v.x*3.);
        vec3 tint=mix(vec3(.015,.36,1.),vec3(.52,1.,1.),min(1.,point));
        gl_FragColor=vec4(tint,fade*(ray+point)*(1.-v.y));
      }`,
    }),
  );
  shafts.frustumCulled = false;
  scene.add(shafts);
}

// Follow the curvature of the platform. At eye level the outer banks are physical
// enclosures. At altitude their silhouettes and LEDs form a relief of the perimeter.
function perimeter(scene: T.Scene, { radius: r, obstacles }: Layout) {
  const geo = new T.BoxGeometry();
  const transforms: T.Matrix4[] = [],
    seeds: number[] = [];
  let seed = 17433;
  const rand = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  const scale = r / 16;
  for (let i = 0; i < 10; i++) {
    const radius = r * (1.215 + i * 0.123),
      count = Math.round((2 * pi * radius) / (1.34 * scale));
    for (let j = 0; j < count; j++) {
      const a = ((j + 0.25 * (i % 3)) * 2 * pi) / count;
      const group = 0.55 + 0.26 * Math.cos(a * 6 - 0.42) + 0.19 * Math.sin(a * 13 + i * 0.44);
      if (rand() > 0.44 + group * 0.5 || Math.abs(Math.sin(4 * a + 0.1)) < 0.073) continue;
      const width = scale * (0.57 + 0.62 * rand()),
        depth = scale * (0.89 + 0.75 * rand());
      const height = scale * (0.86 + (0.33 + i * 0.146) * group * (1.5 + rand() ** 2.45 * 6.7));
      const x = radius * Math.sin(a),
        z = radius * Math.cos(a);
      const m = new T.Matrix4().makeRotationY(a);
      m.scale(new T.Vector3(width, height, depth)).setPosition(x, height / 2, z);
      transforms.push(m);
      seeds.push(rand());
      obstacles.push({ x, z, rx: width * 0.55, rz: depth * 0.55 });
    }
  }
  geo.setAttribute("seed", new T.InstancedBufferAttribute(new Float32Array(seeds), 1));
  const material = new T.ShaderMaterial({
    uniforms: { radius: { value: r }, skin: { value: bankSkin() } },
    vertexShader: `attribute float seed; uniform float radius;
      varying vec2 tex, face;
      varying vec4 block;
      varying float height,farSide;
      void main(){
        vec3 origin=instanceMatrix[3].xyz;
        vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
        float high=smoothstep(4.,13.,cameraPosition.y);
        farSide=dot(normalize(origin.xz),normalize(cameraPosition.xz+vec2(.0001)));
        float d=length(origin.xz)/radius;
        float front=smoothstep(-.28,.83,farSide);
        float tier=length(instanceMatrix[1].xyz)/radius;
        p.y*=mix(1.,.18+.82*(1.-front)+.18*(d-1.),high);
        height=p.y/radius;
        tex=vec2(((normal.y>.5?2.:abs(normal.z)>.5?0.:1.)+.01+uv.x*.98)/3.,uv.y);
        face=uv;
        block=vec4(seed,d,normal.y>.5?2.:.58+.32*normal.x+.12*normal.z,tier);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `uniform float radius;uniform sampler2D skin;
      varying vec2 tex, face; varying vec4 block; varying float height,farSide;
      void main(){
        float high=smoothstep(4.,13.,cameraPosition.y);
        vec2 border=min(face,1.-face);
        float line=min(border.x/max(fwidth(face.x),.001),border.y/max(fwidth(face.y),.001));
        float rim=1.-smoothstep(.08,1.1,line);
        float roof=step(1.,block.z);
        float y=face.y*(block.w*115.);
        float lamp=step(.74,fract(.17*floor(y)+block.x*5.));
        float windowLight=step(.45,fract(face.x*5.))*step(.51,fract(y))*lamp*(1.-smoothstep(.4,1.2,fwidth(y)));
        float shine=pow(block.x,4.);
        float light=height*1.8+.23*roof+.16;
        float fade=1.-smoothstep(1.7,2.42,block.y);
        vec3 dir=mix(vec3(.015,.098,1.),vec3(.012,.5,1.),block.x);
        vec3 col=vec3(.001,.008,.039)+texture2D(skin,tex).rgb*vec3(.02,.27,.68)*mix(1.3,.33,high);
        float contour=(.058+rim*.51+windowLight*1.28*(1.-roof))*(.28+shine*1.5);
        float stripe=step(.92,fract(face.y*6.))*step(.52,block.x);
        float horizon=exp(-height*13.)*pow(.5-.5*farSide,2.);
        col+=high*(vec3(.006,.22,1.)*horizon*.43+dir*.11*stripe*(1.-roof));
        col+=dir*(.34+.17*rim)*smoothstep(.04,.48,height)*high;
        col+=dir*high*(light*contour*block.z+.048*exp(-height*35.));
        col+=vec3(.09,.76,1.)*step(.92,block.x)*step(.96,face.y)*(1.-roof)*high*.69;
        col+=dir*high*pow(max(0.,farSide),2.)*(.018+rim*.052)*(.34+block.x);
        col=mix(vec3(.001,.005,.029),col,fade*(1.-smoothstep(.17,.95,farSide)*.45));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
  const banks = new T.InstancedMesh(geo, material, seeds.length);
  transforms.forEach((m, i) => banks.setMatrixAt(i, m));
  scene.add(banks);
  skyline(scene, transforms, seeds, r);
  return material.uniforms.skin.value;
}
export function infrastructure(scene: T.Scene, layout: Layout) {
  const overhead = new T.Group();
  const skin = perimeter(scene, layout);
  const ceiling = trusses(overhead);
  const view = new T.Frustum(),
    clip = new T.Matrix4();

  scene.add(overhead);
  const update = (cam: T.PerspectiveCamera) => {
    overhead.visible = cam.position.y < 5.08;
    cam.updateMatrixWorld();
    clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    view.setFromProjectionMatrix(clip);

    if (overhead.visible) {
      overhead.position.set(Math.round(cam.position.x / 7.8) * 7.8, 0, Math.round(cam.position.z / 7.8) * 7.8);
      overhead.updateMatrix();
      ceiling(view.setFromProjectionMatrix(clip.multiply(overhead.matrix)));
    }
  };
  return { update, skin };
}

// A soft backlight and narrow shafts share one texture for the whole hall.
const wash = art(512, 256, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#fff0");
  g.addColorStop(0.67, "#fff7");
  g.addColorStop(1, "#fff0");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 32; i++) {
    c.fillStyle = i % 5 ? "#ffffff13" : "#ffffff34";
    c.fillRect((i * 73) % w, 0, 2 + ((i * 23) % 11), h);
    c.fillStyle = "#ffffffcd";
    c.fillRect((i * 73) % w, (i * 23) % 140, 2, 2.6);
  }
  c.globalCompositeOperation = "destination-in";
  c.translate(w / 2, h / 2);
  c.scale(w / 2, h / 2);
  const fade = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(0, "#fff");
  fade.addColorStop(1, "#fff0");
  c.fillStyle = fade;
  c.fillRect(-1, -1, 2, 2);
});
export function bayTrim(b: Batch, z: Zone) {
  const w = z.width + 1.13,
    color = z.color;
  const box = b.box.bind(b),
    panel = b.panel.bind(b);
  b.at(z.x, 0, z.z);
  panel(wash, 0, 3.24, -0.84, w * 1.82, 8.48, 0, 0, color, true);
  panel(bloom, 0, 3.12, 0.82, w * 1.27, 0.78, 0, 0, color, true);
  panel(bloom, 0, 0.14, 1.31, w * 1.4, 0.52, 0, 0, color, true);
  for (const dir of [-1, 1]) {
    const sideX = dir * (z.width / 2 + 0.051);
    box(sideX, 1.694, 0, 0.128, 2.886, 1.42, 0x101c29);
    box(sideX, 1.52, 0.744, 0.111, 2.48, 0.067, 0x304557);
    box(sideX, 1.63, 0.783, 0.062, 2.395, 0.011, color, true);
    for (const y of [0.55, 2.72]) box(sideX, y, 0.796, 0.031, 0.148, 0.015, 0xf7feff, true);
    panel(bloom, sideX, 1.625, 0.82, 1.02, 3.75, 0, 0, color, true);
    panel(louver, sideX + dir * 0.074, 1.655, 0, 1.16, 2.47, (dir * pi) / 2, 0, 0x87caff);
    for (let j = 0; j < 3; j++) {
      box(sideX + dir * 0.081, 0.52 + j * 0.795, 0, 0.029, 0.027, 1.19, 0x536678);
      box(sideX + dir * 0.093, 0.52 + j * 0.795, -0.482, 0.012, 0.021, 0.151, 0x93a7b8);
    }
    for (const k of [-1, 1]) {
      box(sideX + dir * 0.069, 1.68, k * 0.618, 0.035, 2.684, 0.043, 0x576779);
    }
    box(sideX + dir * 0.082, 2.901, 0, 0.026, 0.033, 1.145, color, true);
  }
  const air = w - 0.91;
  box(0, 3.119, 0.693, air, 0.102, 0.174, 0x1a283c);
  box(0, 3.127, 0.79, air - 0.056, 0.045, 0.014, color, true);
  for (const c of z.cabinets) {
    const dx = c.x - z.x;
    for (const sign of [-1, 1]) box(dx + 0.53 * sign, 3.117, 0, 0.027, 0.022, 1.38, color, true);
    box(dx, 3.084, 0.79, 0.859, 0.037, 0.023, 0xd1f3ff, true);
    panel(bloom, dx, 3.04, 0.816, 1.48, 0.256, 0, 0, color, true);
  }
}
