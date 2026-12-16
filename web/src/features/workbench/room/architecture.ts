import { bankSkin } from "./rack";
import * as T from "three";
import { art, Batch } from "./mesh";
import type { Layout, Zone } from "./model";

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
const bloom = art(256, 128, (c, w, h) => {
  c.scale(w / 2, h / 2);
  const g = c.createRadialGradient(1, 1, 0, 1, 1, 1);
  g.addColorStop(0, "#ffffffbd");
  g.addColorStop(0.29, "#ffffff49");
  g.addColorStop(1, "#ffffff00");
  c.fillStyle = g;
  c.fillRect(0, 0, 2, 2);
});
// Lower only the scenery between an outside camera and the rack floor.
const perimeterShader = `
  float bankHeight(vec2 origin, float side, float y) {
    float high = smoothstep(4., 13., cameraPosition.y);
    float front = smoothstep(-.28, .83, side);
    float scale = mix(1., 1. - .82 * front + .18 * (length(origin) / radius - 1.), high);
    vec2 back = vec2(viewMatrix[0][2], viewMatrix[2][2]);
    float outside = smoothstep(.88, 1.13, dot(cameraPosition.xz, back) / radius);
    float low = 1. - smoothstep(.12, .50, viewMatrix[1][2]);
    return mix(y * scale, -.2, outside * low * smoothstep(0., .5, side));
  }
`;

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
      ${perimeterShader}
      varying vec2 local;
      varying float fade;
      void main(){
        vec3 p=emitter.xyz;
        float side=dot(normalize(cameraPosition.xz+vec2(.0001)),normalize(p.xz));
        float rear=1.-smoothstep(-.18,.73,side);
        p.y=bankHeight(p.xz,side,p.y);
        fade=smoothstep(5.,14.,cameraPosition.y)*rear*emitter.w*(1.-smoothstep(1.8,2.39,length(p.xz)/radius))*smoothstep(0.,.5,p.y);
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
export function perimeter(scene: T.Scene, { radius: r, obstacles }: Layout) {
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
      ${perimeterShader}
      varying vec2 tex, face;
      varying vec4 block;
      varying float height,farSide;
      void main(){
        vec3 origin=instanceMatrix[3].xyz;
        vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
        farSide=dot(normalize(origin.xz),normalize(cameraPosition.xz+vec2(.0001)));
        float d=length(origin.xz)/radius;
        float tier=length(instanceMatrix[1].xyz)/radius;
        p.y=bankHeight(origin.xz,farSide,p.y);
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
