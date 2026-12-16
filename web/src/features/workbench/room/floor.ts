import * as T from "three";
import { art, Batch } from "./mesh";
import type { Zone } from "./model";
import type { Surface } from "./mesh";

// The pitch of most of the vents is smaller than one pixel in the overview.
// Rasterize the steelwork once so filtering integrates the slats at any angle.
function grate(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, pitch: number) {
  c.fillStyle = "#172331";
  c.fillRect(x, y, w, h);
  const strip = c.createLinearGradient(0, y, 0, y + h);
  strip.addColorStop(0, "#293443");
  strip.addColorStop(0.14, "#46586a");
  strip.addColorStop(0.82, "#334458");
  strip.addColorStop(1, "#1c2938");
  c.fillStyle = strip;
  for (let i = x + pitch * 0.5; i < x + w - pitch; i += pitch) c.fillRect(i, y, pitch * 0.43, h);
  for (const edge of [y, y + h - 1.4]) {
    c.fillStyle = "#42566b";
    c.fillRect(x, edge, w, 1.4);
  }
}

// Keep sub-pixel circuitry in a mipmapped texture, on the same surface as the glass.
function circuit() {
  const map = art(1024, 1024, (c, w, h) => {
    c.fillStyle = "#04132e";
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 1024; i += 32)
      for (let j = 0; j < 1024; j += 32) {
        c.fillStyle = "#27608c";
        c.fillRect(i, j, 2.4, 2.4);
      }
    for (let i = 0; i < 1024; i += 128) {
      c.fillStyle = i % 512 ? "#103564" : "#165890";
      c.fillRect(i, 0, 2, 1024);
      c.fillRect(0, i, 1024, 2);
      for (let j = 0; j < 1024; j += 128) {
        const major = !(i % 256 || j % 256),
          d = major ? 9 : 4;
        c.fillStyle = major ? "#43bdff" : "#377bb0";
        c.fillRect(i - d, j, 2 * d + 2, 2);
        c.fillRect(i, j - d, 2, 2 * d + 2);
      }
    }
    for (let i = 0; i < 4; i++) {
      c.translate(w, 0);
      c.rotate(Math.PI / 2);
      c.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const x = 22 + k * 10,
          y = 116 + k * 9;
        c.strokeStyle = k === 1 ? "#1970bd" : "#0d406e";
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, y);
        c.lineTo(x + 86, y + 86);
        c.lineTo(x + 86, 284 + k * 5);
        c.lineTo(x + 158, y + 240);
        c.stroke();
        c.fillStyle = "#2898d7";
        c.fillRect(x + 155, y + 237, 6, 6);
      }
      for (let k = 0; k < 24; k++) {
        c.fillStyle = k % 6 ? "#104476" : "#2b78be";
        c.fillRect(256 + k * 10, 8, 3, k % 6 ? 6 : 13);
      }
    }
  });
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export function floor(scene: T.Scene, radius: number) {
  const material = new T.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      tiles: { value: circuit() },
      dial: {
        value: new T.Vector3(0, 0, radius),
      },
    },
    vertexShader: `varying vec3 pos;
    void main(){pos=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
    fragmentShader: `uniform sampler2D tiles;
   uniform vec3 dial;
   varying vec3 pos;
   float stripe(float x,float w,float aa){return 1.-smoothstep(w-aa,w+aa,abs(x));}
   void main(){
    vec2 p=pos.xz-dial.xy;
    float dist=length(pos.xz-cameraPosition.xz);
    float radius=length(p)/dial.z;
    float px=max(.0005,fwidth(radius));
    vec3 tile=texture2D(tiles,p/8.).rgb;
    float lamp=abs(abs(fract(p.x/7.8+.5)-.5)*7.8-1.25);
    float fresnel=1.-smoothstep(.02,.65,cameraPosition.y/max(.01,dist));
    float high=smoothstep(3.5,12.,cameraPosition.y);
    float a=atan(p.y,p.x)/6.2831853;
    float sector=abs(fract(a*12.+.5)-.5);
    vec2 eye=normalize(cameraPosition.xz-dial.xy+vec2(.00001));
    float shine=dot(normalize(p+vec2(.00001)),eye);
    vec3 blue=vec3(.008,.25,1.), ice=vec3(.12,.81,1.);
    float gleam=pow(abs(shine),27.);
    // A recessed dark core, a glass track and a segmented outer steel bezel.
    vec3 col=tile*.61+vec3(.001,.006,.021);
    col+=vec3(.003,.038,.14)*exp(-1.65*lamp)*(.16+fresnel);
    float horizon=(1.-smoothstep(-.99,.1,shine));
    float power=.37+.4*horizon+gleam*.38;
    float radial=exp(-abs(radius-.95)*6.);
    col+=blue*high*(radial*.032+.024*horizon+.004);
    float r=radius;
    float ticks=abs(fract(a*240.+.5)-.5);
    float major=abs(fract(a*60.+.5)-.5);
    float cut=smoothstep(.011,.022,sector);
    float tick=stripe(ticks,.091,min(.38,px*39.));
    float mark=stripe(major,.077,min(.24,px*10.));
    float band=stripe(r-.987,.038,px);
    float seal=stripe(r-1.068,.054,px);
    col=mix(col,vec3(.002,.018,.063)+blue*.048*cut,band*.77);
    col*=1.-.65*smoothstep(1.,1.04,r);
    float ring=stripe(r-1.,.0019,px)+.31*stripe(r-.936,.00095,px);
    ring+=stripe(r-.986,.005,px)*smoothstep(.26,.27,sector);
    ring+=stripe(r-.96,.009,px)*(tick*.62+mark);
    ring+=stripe(r-1.017,.002,px)*cut+stripe(r-1.096,.0015,px)*cut*.5;
    ring+=stripe(r-1.078,.01,px)*mark*.48;
    col+=ice*power*ring+blue*exp(-abs(r-1.)*45.)*.56;
    col+=mix(blue,ice,gleam)*cut*(.03+.22*pow(fract(r*17.+.1),2.))*seal;
    col+=vec3(.74,.97,1.)*stripe(r-.998,.003,px)*smoothstep(.44,.49,sector);
    col+=vec3(.005,.059,.19)*exp(-abs(r-.86)*9.)*high*horizon;
    float core=exp(-r*r*7.);
    float contour=abs(fract(r*12.-.55)-.5);
    col+=ice*core*(.13*exp(-contour*26.)+.068*mark*r);
    col+=blue*core*(.04+.15*exp(-abs(r-.204)*98.));
    col+=ice*stripe(r-.207,.003,px)*cut*.23;
    // The inner orbits read through gaps between network islands.
    float sub=stripe(r-.38,.0009,px)+stripe(r-.73,.001,px)+stripe(r-.68,.0008,px)*mark;
    col+=ice*sub*.14*power;
    float under=abs(fract(r*78.-.5)-.5);
    float rib=abs(fract(a*192.)-.5);
    col+=blue*smoothstep(1.02,1.11,r)*(.03+.086*exp(-under*24.)+.033*exp(-rib*19.));
    col+=ice*exp(-abs(r-1.18)*30.)*.15;
    col=mix(col,vec3(.0003,.001,.013),smoothstep(1.35,2.52,r));
    float haze=exp(-abs(r-1.62)*2.3)*horizon;
    col+=vec3(.005,.26,.94)*haze*.46;
    float track=stripe(r-1.147,.00156,px)*.62+stripe(r-1.135,.0013,px)*.41+stripe(r-2.36,.002,px)*.27;
    col+=ice*track*cut+ice*exp(-abs(r-1.145)*42.)*.088;
    // Glints on the concentric etched tracks beyond the enclosure.
    vec2 cell=vec2(r*22.,a*240.);
    vec2 f=fract(cell)-.5;
    float seed=fract(dot(sin(floor(cell)),vec2(147.7,121.3)));
    col+=ice*step(.8,seed)*exp(-dot(f, f*vec2(135.,353.)))*smoothstep(1.58,2.54,r)*.45;
    float coast=abs(fract(a*16.+.36)-.5);
    float ribs=stripe(abs(fract(a*390.)-.5),.14,min(.48,px*57.));
    vec3 edgeLight=mix(blue,ice,smoothstep(.32,.49,coast));
    col+=edgeLight*stripe(r-1.116,.014,px)*ribs*smoothstep(.18,.29,coast)*.44;
    float relay=pow(max(0.,cos((a+.052)*50.265)),28.);
    col+=vec3(.25,.76,1.)*relay*exp(-abs(r-1.)*29.)*.58;
    col+=vec3(.38,.84,1.)*stripe(r-1.075,.004,px)*smoothstep(.42,.48,coast);
    col+=edgeLight*stripe(r-2.46,.002,px)*(.28+ribs)*.28;
    col+=blue*exp(-abs(r-2.45)*13.)*.063;
    float rimLight=.32+.68*pow(max(0.,cos((a+.013)*37.699)),6.);
    col+=rimLight*(ice*(stripe(r-2.393,.004,px)+stripe(r-2.52,.002,px)*.35+stripe(r-2.436,.016,px)*mark)+blue*exp(-abs(r-2.397)*49.)*.55);
    col+=vec3(.003,.14,.45)*exp(-abs(r-1.68)*5.)*(1.-horizon)*.57;
    col+=blue*pow(.5+.5*cos(a*62.83185+.28),5.)*exp(-abs(r-2.38)*2.1)*.077;
    col+=vec3(.001,.032,.12)*fresnel*exp(-.08*abs(dist-18.));
    gl_FragColor=vec4(col,0.);
    #include <colorspace_fragment>
   }`,
  });
  const ground = new T.Mesh(new T.PlaneGeometry(720, 720, 24, 24), material);
  ground.rotation.x = -Math.PI / 2;
  // Opaque equipment populates depth first. Reflections can only reach uncovered floor.
  ground.renderOrder = 1;
  scene.add(ground);
  return ground;
}

// One closed plinth. The rim, inset light and slats share its UVs, never overlapping geometry.
export function plinth(b: Batch, z: Zone) {
  const width = z.width + 0.92,
    half = width / 2,
    r = 0.145,
    h = 0.245;
  const map = art(Math.ceil(width * 136), 416, (c, w) => {
    const rim = c.createLinearGradient(0, 0, 0, 64);
    for (const [stop, tint] of [
      [0, z.color],
      [0.12, "#284165"],
      [0.33, "#081734"],
      [0.38, z.color],
      [0.5, "#efffff"],
      [0.62, z.color],
      [0.69, "#101c38"],
      [0.82, "#020815"],
      [1, z.color],
    ] as const)
      rim.addColorStop(stop, tint);
    c.fillStyle = rim;
    c.fillRect(0, 0, w, 64);
    c.fillStyle = "#5086ad";
    c.fillRect(0, 64, w, 352);
    c.translate(w * 0.5, 240);
    c.scale(w / width, 136);
    c.fillStyle = "#193253";
    c.fillRect(-half + 0.026, -1.22, width - 0.052, 2.44);
    c.fillStyle = "#233248";
    c.fillRect(-half + 0.28, -0.825, width - 0.56, 1.65);
    for (const side of [1, -1]) {
      c.save();
      c.scale(1, side);
      c.fillStyle = z.color;
      c.fillRect(-half + 0.22, 1.16, width - 0.44, 0.032);
      c.fillRect(half - 0.1, -1, 0.028, 2);
      c.fillStyle = "#1e3042";
      c.fillRect(-half + 0.24, 0.893, width - 0.48, 0.257);
      c.save();
      c.scale(0.01, 0.01);
      grate(c, (-half + 0.29) * 100, 91, (width - 0.58) * 100, 22, 7.6);
      c.restore();
      for (const x of [-half + 0.17, half - 0.17]) {
        c.fillStyle = "#172635";
        c.fillRect(x - 0.054, 0.966, 0.108, 0.108);
        c.fillStyle = "#91aabb";
        c.fillRect(x - 0.024, 0.996, 0.048, 0.048);
      }
      c.restore();
    }
  });
  map.anisotropy = 2;
  const path = new T.Shape();
  path.moveTo(-half + r, -1.25);
  path.lineTo(half - r, -1.25);
  path.quadraticCurveTo(half, -1.25, half, -1.25 + r);
  path.lineTo(half, 1.25 - r);
  path.quadraticCurveTo(half, 1.25, half - r, 1.25);
  path.lineTo(-half + r, 1.25);
  path.quadraticCurveTo(-half, 1.25, -half, 1.25 - r);
  path.lineTo(-half, -1.25 + r);
  path.quadraticCurveTo(-half, -1.25, -half + r, -1.25);
  const g = new T.ExtrudeGeometry(path, { depth: h, bevelEnabled: false, curveSegments: 4 });
  g.rotateX(-Math.PI / 2);
  const { uv, position: p, normal: n } = g.attributes;
  for (let i = 0; i < p.count; i++) {
    const top = Math.abs(n.getY(i)) > 0.5;
    const y = top ? 240 + p.getZ(i) * 136 : 60 - (p.getY(i) * 56) / h;
    uv.setXY(i, 0.5 + p.getX(i) / width, 1 - y / 416);
  }
  b.at(z.x, 0, z.z);
  b.add(g, b.frame, 0xffffff, map, true);
  g.dispose();
}

// One world-space surface per bank instead of competing shadows, grates and lamps.
function apron(z: Zone) {
  const w = z.width + 1.13,
    edge = w * 0.5;
  const pad = art(Math.round((w + 2.4) * 88), 528, (c, width, height) => {
    c.translate(width / 2, height / 2);
    c.scale(88, 88);
    for (let i = 42; i >= 0; i--) {
      const d = i * 0.026;
      c.fillStyle = z.color + (i > 20 ? "02" : i > 10 ? "06" : i > 6 ? "12" : "35");
      c.beginPath();
      c.roundRect(-edge + 0.16 - d, -1.14 - d, w - 0.32 + d * 2, 2.28 + d * 2, 0.12 + d);
      c.fill();
    }
    for (const side of [-1, 1]) {
      c.save();
      c.scale(1, side);
      c.save();
      c.scale(0.01, 0.01);
      const span = (w - 0.42) * 100;
      for (let j = 0; j < 7; j++) grate(c, span * (j / 7 - 0.5), 154, span / 7 - 1.2, 46, 7.5);
      c.restore();
      for (const dir of [-1, 1]) {
        c.save();
        c.scale(dir, 1);

        c.strokeStyle = z.color;
        c.lineWidth = 0.046;
        c.shadowColor = z.color;
        c.shadowBlur = 8;
        c.beginPath();
        c.moveTo(edge - 0.84, 2.26);
        c.lineTo(edge - 0.13, 2.26);
        c.lineTo(edge + 0.12, 2.01);
        c.lineTo(edge + 0.12, 1.63);
        c.stroke();
        c.fillStyle = z.color;
        c.fillRect(0, 2.205, edge - 0.94, 0.019);
        c.shadowBlur = 0;
        for (let i = 1; i < (edge - 0.98) * 8; i++) c.fillRect(i / 8, 2.22, 0.022, i % 4 ? 0.048 : 0.095);
        c.fillRect(0, 1.32, edge - 0.24, 0.055);
        const x = edge - 0.41;
        const light = c.createRadialGradient(x, 1.405, 0, x, 1.405, 0.49);
        light.addColorStop(0, z.color + "bc");
        light.addColorStop(1, z.color + "00");
        c.fillStyle = light;
        c.fillRect(x - 0.5, 1, 0.99, 0.9);
        const led = c.createLinearGradient(0, 1.34, 0, 1.47);
        led.addColorStop(0, z.color + "00");
        led.addColorStop(0.5, "#ebfbff");
        led.addColorStop(1, z.color + "00");
        c.fillStyle = led;
        c.fillRect(x - 0.28, 1.34, 0.56, 0.13);
        c.translate(edge - 0.93, 2.08);
        c.transform(1, 0, -0.46, 1, 0, 0);
        c.fillStyle = z.color;
        for (let j = 0; j < 4; j++) c.fillRect(-j * 0.095, 0, 0.043, 0.15);
        c.restore();
      }
      c.restore();
    }
  });
  pad.anisotropy = 2;
  return pad;
}

// Rough metal only reflects broad contours. Mirror the cabinet faces below the floor
// for perspective-correct parallax, without another render of the entire hall.
export function floorDetails(scene: T.Scene, zones: Zone[]) {
  const reflection = art(144, 320, (c, w, h) => {
    c.filter = "blur(5px)";
    c.fillStyle = "#627fa1";
    c.fillRect(7, 6, 130, 306);
    c.fillStyle = "#142236";
    c.fillRect(14, 9, 116, 298);
    c.fillStyle = "#a6c1e3";
    for (let y = 15; y < 300; y += 14) c.fillRect(21, y, 102, y % 4 === 1 ? 4 : 2);
    c.fillStyle = "#bad1ec";
    c.fillRect(8, 298, 128, 5);
    c.filter = "none";
    c.globalCompositeOperation = "destination-in";
    const fade = c.createLinearGradient(0, 0, 0, h);
    fade.addColorStop(0, "#000b");
    fade.addColorStop(0.72, "#0004");
    fade.addColorStop(1, "#0002");
    c.fillStyle = fade;
    c.fillRect(0, 0, w, h);
  });
  const light = art(80, 256, (c) => {
    c.filter = "blur(10px)";
    c.fillStyle = "#ffffffbb";
    c.fillRect(32, 9, 16, 239);
  });
  const mirror = new Batch(),
    pads = new Batch();
  for (const z of zones) {
    pads.panel(apron(z), z.x, 0, z.z, z.width + 3.53, 6, 0, -Math.PI / 2, 0xffffff, true);
    for (const cab of z.cabinets) {
      mirror.panel(reflection, cab.x, -1.71, z.z + 0.76, 1.2, 2.93, 0, 0, 0xffffff, true);
      mirror.panel(reflection, cab.x, -1.71, z.z - 0.69, 1.2, 2.93, Math.PI, 0, 0x57718f, true);
    }
    for (const s of [-1, 1]) {
      mirror.panel(light, z.x + s * (z.width / 2 + 0.05), -1.65, z.z + 0.78, 0.64, 3.07, 0, 0, z.color, true);
      mirror.panel(
        reflection,
        z.x + s * (z.width / 2 + 0.113),
        -1.71,
        z.z,
        1.48,
        2.93,
        (s * Math.PI) / 2,
        0,
        0x67839e,
        true,
      );
    }
  }
  const faces = new T.Group(),
    trim = new T.Group();
  mirror.finish(faces);
  pads.finish(trim);
  for (const mesh of faces.children as Surface[]) {
    mesh.material.blending = T.AdditiveBlending;
    mesh.material.fog = false;
    mesh.renderOrder = -3;
  }
  for (const mesh of trim.children) mesh.renderOrder = -2;
  scene.add(faces, trim);
  return faces;
}

// Cache the opaque equipment and floor together. The alpha channel marks exposed
// glass, so an idle sweep needs only one screen draw, with no geometry pass.
export function hologram(ground: ReturnType<typeof floor>) {
  const frame = new T.FramebufferTexture(1, 1);
  const ray = new T.Matrix4();
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: { value: frame },
      ray: { value: ray },
      dial: ground.material.uniforms.dial,
      time: { value: 0 },
    },
    vertexShader: `uniform mat4 ray;
     varying vec3 dir;
     void main(){
       dir=(ray*vec4(position.xy,0.,1.)).xyz;
       gl_Position=vec4(position.xy,0.,1.);
     }`,
    fragmentShader: `uniform sampler2D image;
     uniform vec3 dial;
     uniform float time;
     varying vec3 dir;
     float streak(vec2 p,float speed) {
       float seed=fract(floor(p.y/4.)*.618+.271);
       float y=mod(p.y,4.)-2.;
       float phase=fract((p.x*(seed<.5?-1.:1.)+seed*35.-time*speed*(1.4+seed*1.7))/16.);
       float trail=smoothstep(.60,.985,phase)*(1.-smoothstep(.985,1.,phase));
       float line=abs(y+.34-clamp(fract(p.x/8.)*8.-3.5,0.,.68));
       float aa=clamp(fwidth(p.y),.012,.21);
       float core=max(0.,1.-line/(.021+aa))*.032/(.028+aa);
       float echo=max(0.,1.-abs(line-.14)/(.017+aa))*.008/(.028+aa);
       return (core+echo+exp(-line*6.)*.21)*trail*trail;
     }
     void main(){
       vec4 scene=texelFetch(image,ivec2(gl_FragCoord.xy),0);
       vec2 p=cameraPosition.xz-dir.xz*cameraPosition.y/min(-.001,dir.y)-dial.xy;
       float r=length(p)/dial.z;
       float arcs=fract(atan(p.y,p.x)*.477465-time*.115+.27);
       float flare=smoothstep(.62,.98,arcs)*(1.-smoothstep(.98,1.,arcs));
       float wave=abs(fract(r*.94-time*.083)-.5);
       float light=flare*exp(-abs(r-.976)*35.)*.4+exp(-wave*40.)*.17;
       float orbit=fract(atan(p.y,p.x)*.79577+time*.16);
       float spark=smoothstep(.59,.991,orbit)*(1.-smoothstep(.991,1.,orbit));
       light+=spark*(exp(-abs(r-1.02)*170.)+.3*exp(-abs(r-1.02)*25.));
       light+=(streak(p,1.)+streak(p.yx+vec2(1.5,2.),.72))*(1.-smoothstep(.89,1.,r));
       light*= (1.-smoothstep(1.05,1.6,r));
       float sweep=fract(atan(p.y,p.x)*.31831-time*.066);
       float wisps=exp(-abs(r-1.143)*141.)+.45*exp(-abs(r-1.149)*520.);
       light+=wisps*pow(sweep,6.)+exp(-abs(r-2.46)*145.)*pow(sweep,4.)*.65;
       light+=exp(-sweep*28.)*smoothstep(.05,.3,r)*(1.-smoothstep(.65,.97,r))*.082;
       light*=1.-scene.a;
       gl_FragColor=vec4(scene.rgb+light*vec3(.045,.58,.86),1.);
     }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  return {
    draw(renderer: T.WebGLRenderer, cam: T.PerspectiveCamera, refresh: boolean, time: number) {
      if (refresh) {
        const { width, height } = renderer.domElement;
        if (frame.image.width !== width || frame.image.height !== height) {
          frame.dispose();
          frame.image = { width, height };
          frame.needsUpdate = true;
        }
        renderer.copyFramebufferToTexture(frame);
        ray.copy(cam.matrixWorld).setPosition(0, 0, 0).multiply(cam.projectionMatrixInverse);
      }
      material.uniforms.time.value = time;
      renderer.render(quad, cam);
    },
    dispose() {
      frame.dispose();
      quad.geometry.dispose();
      material.dispose();
    },
  };
}
