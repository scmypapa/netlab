import { art, lettering, Batch } from "./mesh";
import type { Group } from "three";
import type { Cabinet, Device } from "./model";
const pi = Math.PI;
function metal(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  top: string,
  mid: string,
  low: string,
) {
  const g = c.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, top);
  g.addColorStop(0.1, mid);
  g.addColorStop(0.96, low);
  g.addColorStop(1, "#04090e");
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
}
function vent(w = 512, h = 512, pitch = 10) {
  return art(w, h, (c) => {
    metal(c, 0, 0, w, h, "#7b8996", "#243340", "#101924");
    c.fillStyle = "#060d16";
    for (let y = 5, i = 0; y < h - 5; y += pitch * 0.86, i++) {
      for (let x = 4 + (i % 2) * pitch * 0.5; x < w; x += pitch) {
        c.beginPath();
        c.arc(x, y, pitch * 0.38, 0, pi * 2);
        c.fill();
      }
    }
  });
}
const mesh = vent(512, 1024, 7),
  grille = vent(512, 96, 7);
function blade(k: string) {
  const isSwitch = k === "switch",
    light = k === "silver" || isSwitch;
  return art(768, 96, (c, w, h) => {
    const b = (x: number, y: number, w: number, h: number, f: string) => {
      c.fillStyle = f;
      c.fillRect(x, y, w, h);
    };
    const line = (x: number, y: number, x2: number, y2: number, f: string) => {
      c.strokeStyle = f;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x2, y2);
      c.stroke();
    };
    const shades: [string, string, string] = light
      ? ["#cdd9e1", "#92a8bb", "#4d6277"]
      : ["#8497a8", "#334458", "#1b2937"];
    metal(c, 0, 0, w, h, ...shades);
    for (const x of [0, 734]) {
      metal(c, x, 0, 34, 96, "#acc0d1", "#5d7084", "#17202c");
      for (const y of [22, 71]) {
        b(x + 11, y, 11, 10, "#131923");
        b(x + 12, y + 1, 8, 4, "#b0bdc9");
      }
    }
    if (k === "router") {
      for (let i = 0; i < 4; i++) {
        b(46 + i * 138, 9, 128, 77, "#111a20");
        for (let j = 0; j < 4; j++) {
          b(51 + i * 138 + j * 30, 32, 27, 22, "#bac5d1");
          b(55 + i * 138 + j * 30, 35, 20, 16, "#102133");
          b(56 + i * 138 + j * 30, 64, 7, 4, j % 3 ? "#8bfff1" : "#d8a042");
        }
      }
      b(600, 14, 73, 49, "#0a111a");
      b(605, 20, 63, 38, "#1e6987");
      b(611, 26, 35, 4, "#66dcfa");
      b(611, 35, 51, 3, "#62b5ca");
    } else if (isSwitch) {
      for (let x = 0; x < 24; x++) {
        let pos = 54 + x * 24 + Math.floor(x / 6) * 14;
        for (let j = 0; j < 2; j++) {
          let y = 18 + j * 31;
          b(pos, y, 23, 29, "#35414d");
          b(pos + 1, y + 1, 21, 25, "#bccad9");
          b(pos + 3, y + 4, 17, 17, "#07111a");
          b(pos + 8, y + 2, 7, 4, "#19232c");
          b(pos + 4, y + 19, 13, 2, "#cba773");
        }
        b(pos + 4, 9, 7, 4, x % 5 ? "#41ffbb" : "#354654");
        b(pos + 4, 83, 7, 4, x % 3 ? "#ffcb76" : "#3e4e61");
      }
    } else if (k === "silver") {
      b(47, 12, 575, 72, "#344556");
      for (let i = 0; i < 16; i++) {
        let x = 57 + i * 35;
        b(x, 15, 29, 64, "#151e26");
        b(x + 3, 16, 23, 43, "#354554");
        b(x + 4, 61, 22, 10, "#8393a2");
        for (let j = 0; j < 6; j++) b(x + 6, 22 + j * 5, 14, 3, "#0c151e");
        b(x + 10, 75, 7, 3, i % 4 ? "#4ffcb5" : "#228368");
      }
      b(640, 14, 38, 48, "#293843");
    } else {
      for (let i = 0; i < 8; i++) {
        let x = 48 + i * 76;
        b(x, 7, 74, 82, "#030914");
        metal(c, x + 4, 10, 66, 74, "#a3b5c3", "#374753", "#213042");
        b(x + 8, 15, 54, 49, "#0c121b");
        for (let j = 0; j < 6; j++) b(x + 13, 17 + j * 7, 44, 2, "#35404c");
        b(x + 10, 70, 36, 9, "#536174");
        b(x + 53, 70, 7, 7, i % 3 ? "#77fbc6" : "#273641");
      }
    }
    for (let j = 0; j < 3; j++) {
      b(696, 15 + j * 15, 9, 7, ["#87fbff", "#6ffff1", "#102325"][j]);
    }
    line(687, 70, 716, 70, "#adbdc9");
    b(687, 76, 28, 4, "#243547");
    c.font = "bold 7px monospace";
    c.fillStyle = "#e2effb";
    c.fillText("NL", 685, 62);
  });
}
const face = Object.fromEntries(["vm", "silver", "router", "switch"].map((k) => [k, blade(k)]));
const side = art(768, 1536, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#384654");
  g.addColorStop(0.65, "#172432");
  g.addColorStop(1, "#0d1820");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let y of [20, 772]) {
    c.strokeStyle = "#0c141e";
    c.lineWidth = 5;
    c.strokeRect(22, y, w - 44, 737);
    c.strokeStyle = "#475463";
    c.lineWidth = 2;
    c.strokeRect(26, y + 4, w - 53, 730);
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 14; j++) {
      let y = 64 + i * 408 + j * 10;
      c.fillStyle = "#0b111c";
      c.fillRect(75, y, 195, 6);
      c.fillRect(500, y, 195, 6);
    }
  c.fillStyle = "#101924";
  c.fillRect(348, 721, 72, 26);
  c.fillRect(348, 792, 72, 26);
});
const rail = art(48, 2048, (c, w, h) => {
  c.fillStyle = "#415366";
  c.fillRect(0, 0, w, h);
  for (let j = 0; j < 42; j++) {
    const y = (j * h) / 42;
    c.fillStyle = "#09131d";
    for (let i = 0; i < 3; i++) c.fillRect(5, y + 4 + i * 15, 11, 10);
    c.fillStyle = "#a0b2c5";
    c.font = "bold 17px monospace";
    c.fillText(String(42 - j), 20, y + 29);
  }
});
const fan = art(256, 256, (ctx) => {
  ctx.translate(128, 128);
  ctx.fillStyle = "#0c1420";
  ctx.beginPath();
  ctx.arc(0, 0, 125, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    ctx.rotate((Math.PI * 2) / 9);
    ctx.fillStyle = "#273441";
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.quadraticCurveTo(-30, 77, -13, 115);
    ctx.lineTo(37, 108);
    ctx.quadraticCurveTo(7, 81, 16, 0);
    ctx.fill();
  }
  for (let i = 1; i < 8; i++) {
    ctx.strokeStyle = i === 7 ? "#8797ab" : "#4b5e72";
    ctx.lineWidth = i === 7 ? 6 : 2;
    ctx.beginPath();
    ctx.arc(0, 0, i * 17, 0, Math.PI * 2);
    ctx.stroke();
  }
});
const badges = art(256, 96, (c, w, h) => {
  c.fillStyle = "#b6c2cf";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#2e3946";
  for (let j = 7; j < 245; j += 6) c.fillRect(j, 13, 2 + (j % 4), 39);
  c.font = "bold 21px monospace";
  c.fillText("NETLAB    RACK", 11, 80);
});
export const base = 0.245;
export const slotY = (d: Device) => 0.207 + (d.u - 1 + d.units / 2) * 0.058;
// Distant cabinets use the same fan, vents and blades baked into a single atlas.
export function bankSkin() {
  return art(768, 512, (c, w, h) => {
    metal(c, 0, 0, w, h, "#b9e5ff", "#32577c", "#041525");
    c.fillStyle = "#102638";
    c.fillRect(9, 12, 238, 480);
    for (let j = 0; j < 17; j++) {
      c.drawImage(face[j === 0 ? "switch" : j % 7 === 0 ? "silver" : "vm"].image, 18, 47 + j * 25, 220, 23);
    }
    c.fillStyle = "#a9eaff";
    c.fillRect(8, 9, 240, 6);
    c.fillRect(12, 27, 55, 5);
    c.fillRect(12, 32, 3, 435);
    for (const x of [7, 245]) {
      c.fillStyle = "#628fc2";
      c.fillRect(x, 21, 4, 458);
      c.fillStyle = "#365d83";
      c.fillRect(x + 2, 22, 3, 460);
    }
    c.fillStyle = "#07132c";
    c.fillRect(256, 0, 256, 512);
    c.drawImage(mesh.image, 266, 12, 236, 488);
    c.fillStyle = "#45668b";
    for (let j = 0; j < 4; j++) c.fillRect(262, 64 + j * 126, 244, 6);
    c.fillStyle = "#5791c7";
    c.fillRect(267, 22, 7, 472);
    c.fillRect(484, 22, 7, 472);
    c.fillRect(267, 14, 224, 5);
    c.drawImage(mesh.image, 522, 14, 236, 484);
    for (const y of [49, 283]) c.drawImage(fan.image, 556, y, 168, 168);
    c.fillStyle = "#79bced";
    c.fillRect(526, 480, 228, 8);
    c.fillStyle = "#3176ad54";
    c.fillRect(0, 0, w, h);
  });
}

export function racks(group: Group, details: Group, cabs: Cabinet[]) {
  const b = new Batch(),
    fine = new Batch(),
    box = b.box.bind(b),
    panel = b.panel.bind(b);
  for (const [id, cab] of cabs.entries()) {
    const { devices: items } = cab;
    b.at(cab.x, base, cab.z);
    fine.frame.copy(b.frame);
    const col = items.length ? cab.zone.color : "#8393a3";
    box(0, 0.075, 0, 1.12, 0.15, 1.27, 0x101621);
    box(0, 1.47, 0, 1.175, 2.7, 1.31, 0x25374a);
    box(0, 1.45, 0.658, 1.1, 2.53, 0.02, 0x060c16);
    box(0, 2.824, 0, 1.178, 0.028, 1.32, 0x525f70);
    panel(mesh, 0, 2.841, 0, 0.957, 1.12, 0, -pi / 2);
    for (const sideX of [-0.48, 0.48]) {
      box(sideX, 2.853, 0, 0.026, 0.032, 1.16, 0x7e94a6);
      box(0.562 * Math.sign(sideX), 1.49, -0.644, 0.052, 2.66, 0.052, 0x56667a);
      for (const z of [-0.57, 0.57]) box(sideX, 2.864, z, 0.045, 0.019, 0.045, 0xa3becb);
    }
    for (const z of [-0.57, 0.57]) box(0, 2.853, z, 0.96, 0.026, 0.022, 0x8da1b1);
    for (const z of [-0.269, 0.269]) panel(fan, 0, 2.859, z, 0.49, 0.49, 0, -pi / 2);
    for (const sign of [-1, 1]) {
      box(0.594 * sign, 2.79, 0.02, 0.015, 0.026, 1.27, col, true);
      box(0.594 * sign, 0.245, 0.02, 0.012, 0.016, 1.26, 0x465668);
    }
    for (const sign of [-1, 1]) {
      const x = sign * 0.565;
      panel(side, sign * 0.589, 1.475, 0, 1.29, 2.64, (sign * pi) / 2);
      box(x, 1.47, 0.696, 0.048, 2.69, 0.1, 0x425265);
      box(x + 0.014 * sign, 1.47, 0.75, 0.008, 2.63, 0.009, 0x84919d);
      panel(rail, sign * 0.477, 1.425, 0.684, 0.053, 2.436, 0, 0, 0xffffff, false, sign === 1 ? pi : 0);
      box(sign * 0.525, 1.441, 0.684, 0.04, 2.47, 0.038, 0x182331);
      box(sign * 0.542, 0.183, 0.727, 0.025, 0.036, 0.03, 0x677589);
    }
    box(0, 2.734, 0.705, 1.08, 0.163, 0.094, 0x182634);
    box(0, 2.809, 0.756, 1.075, 0.014, 0.015, col, true);
    for (let j = 0; j < 9; j++) fine.box(-0.46 + j * 0.021, 2.724, 0.754, 0.011, 0.063, 0.008, 0x0a131d);
    fine.panel(badges, 0.383, 2.729, 0.754, 0.164, 0.058);
    box(0.216, 2.735, 0.758, 0.036, 0.012, 0.012, 0x68ffd1, true);
    box(0, 0.157, 0.684, 1.085, 0.067, 0.079, 0x293747);
    box(0, 0.168, 0.727, 0.94, 0.008, 0.006, 0x5a6e83);
    panel(mesh, 0, 1.45, -0.658, 1.056, 2.49, pi);
    if (!items.length) {
      panel(mesh, 0, 1.4, 0.701, 0.91, 2.38);
      continue;
    }
    for (let j = 0; j < 21; j++) {
      const cy = 0.265 + j * 0.116;
      if (items.some((d) => Math.abs(cy - slotY(d)) < d.units * 0.029 + 0.043)) continue;
      let k = "vm";
      if (j === 18 || j === 20) k = "switch";
      else if (j === 19 || j <= 1 || (j + id * 3) % 9 === 1) k = "blank";
      else if ((j + id * 2) % 7 < 2) k = "silver";
      else if (j < 5 && id % 2 === 0) k = "router";
      fine.box(0, cy, 0.684, 0.911, 0.111, 0.055, 0x111923);
      panel(
        k === "blank" ? grille : face[k],
        0,
        cy,
        0.715,
        0.909,
        0.104,
        0,
        0,
        k === "silver" ? 0x95a2b7 : 0xa9b9cf,
      );
      if (k !== "blank") {
        fine.box(-0.438, cy, 0.731, 0.02, 0.08, 0.03, 0x79899b);
        fine.box(0.437, cy, 0.731, 0.02, 0.08, 0.03, 0x718292);
        fine.box(0.396, cy + 0.019, 0.722, 0.012, 0.011, 0.008, (id + j) % 7 ? 0x78ffbf : 0xffbd56, true);
      }
    }
    for (const d of items) {
      const y = slotY(d),
        hh = d.units * 0.058;
      box(0, y, 0.704, 0.928, hh - 0.004, 0.115, 0x4a6582);
      if (d.units === 4) {
        panel(face.vm, 0, y - 0.049, 0.764, 0.913, 0.119);
        panel(grille, 0, y + 0.061, 0.764, 0.913, 0.085);
      } else panel(face[d.type === "network" ? "switch" : d.type], 0, y, 0.764, 0.91, 0.108);
      for (let s of [-1, 1]) {
        box(s * 0.45, y, 0.785, 0.028, hh - 0.014, 0.037, col, true);
        box(s * 0.42, y, 0.789, 0.034, hh * 0.68, 0.028, 0x354758);
      }
      box(0, y - hh / 2 + 0.009, 0.768, 0.88, 0.009, 0.01, col, true);
      fine.panel(
        lettering(d.name, "#ebf5ff", "#0d1c2d", 512, 86, 'bold 56px "Microsoft YaHei"'),
        -0.027,
        y + (d.units === 4 ? 0.058 : 0),
        0.773,
        0.424,
        0.071,
      );
      for (const j of [0, 1]) {
        const x = 0.319 - j * 0.036;
        fine.tube(
          [
            [x, 2.58, 0.735],
            [x, 2.579, 0.817],
            [0.4, 2.42 - j * 0.028, 0.87],
            [0.511, 2.31 - j * 0.034, 0.831],
            [0.503, y + 0.11 + j * 0.055, 0.843],
            [0.47, y + 0.045 + j * 0.02, 0.868],
            [x, y + 0.037, 0.836],
            [x, y + 0.035, 0.779],
          ],
          0.006,
          [0x5cabd3, 0xc29352][j],
          18,
        );
        fine.box(x, y + 0.035, 0.785, 0.03, 0.025, 0.046, 0x304252);
      }
    }
    for (let j = 0; j < 6; j++) {
      const yy = 2.591 - 0.006 * (j % 2),
        sign = j < 3 ? -1 : 1,
        x = sign * (0.35 - (j % 3) * 0.063),
        x2 = x - sign * 0.08;
      const hue = [0x5490bf, 0x329bb7, 0xe2a348, 0x1f628c, 0x96a6b0, 0x31598d][(j + id) % 6];
      fine.tube(
        [
          [x, yy, 0.724],
          [x, yy - 0.015, 0.84],
          [x + sign * 0.028, yy - 0.12, 0.837],
          [x2, yy - 0.22, 0.81],
          [x2, yy - 0.228, 0.728],
        ],
        0.007,
        hue,
      );
      fine.box(x, yy, 0.749, 0.028, 0.024, 0.052, hue);
    }
  }
  b.finish(group);
  fine.finish(details);
}
