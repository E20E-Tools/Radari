// Adds Archy's extra moves to the rigged model. Run in a scratch folder with @gltf-transform/core@4 and
// @gltf-transform/extensions@4 installed: node archy-moves.mjs public/media/archy-rigged.glb public/media/archy-v2.glb
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [src, dst] = process.argv.slice(2);
const doc = await io.read(src);
const root = doc.getRoot();
const N = Object.fromEntries(root.listNodes().map((n) => [n.getName(), n]));
const JOINTS = [
  "root",
  "torso",
  "head",
  "glasses",
  "antenna",
  "upper_arm.R",
  "forearm.R",
  "hand.R",
  "upper_arm.L",
  "forearm.L",
  "hand.L",
  "leg.R",
  "leg.L",
];
const REST = Object.fromEntries(
  JOINTS.map((j) => [j, { r: N[j].getRotation(), t: N[j].getTranslation() }]),
);
// quaternion helpers [x,y,z,w]
const mul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const inv = (q) => [-q[0], -q[1], -q[2], q[3]];
const norm = (v) => {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
};
const ax = (axis, deg) => {
  const a = norm(axis),
    h = (deg * Math.PI) / 360,
    s = Math.sin(h);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(h)];
};
const rot = (q, v) => {
  const p = mul(mul(q, [...v, 0]), inv(q));
  return p.slice(0, 3);
};
const D = (r) => Math.round(r * 1000) / 1000;
// Body-frame deltas (torso/root frames are identity, so these are model axes).
// Elbow hinge: model X expressed in the upper arm's rest frame (forward curl when the arm hangs down).
const hinge = (side) => rot(inv(REST[`upper_arm.${side}`].r), [1, 0, 0]);
// Pose spec: degrees. arm: {out (sideways raise), fwd (forward raise), elbow}; head:{nod,tilt,turn}; leg:{fwd,out}; torso:{lean}; lift: root y
function pose(p) {
  const out = {};
  const arm = (side, a = {}) => {
    const sgn = side === "R" ? -1 : 1;
    let q = REST[`upper_arm.${side}`].r;
    q = mul(ax([0, 0, 1], sgn * (a.out ?? 0)), q);
    q = mul(ax([1, 0, 0], -(a.fwd ?? 0)), q);
    out[`upper_arm.${side}`] = q;
    out[`forearm.${side}`] = mul(ax(hinge(side), -(a.elbow ?? 0)), REST[`forearm.${side}`].r);
  };
  arm("R", p.armR);
  arm("L", p.armL);
  const h = p.head ?? {};
  out.head = mul(
    ax([0, 1, 0], h.turn ?? 0),
    mul(ax([0, 0, 1], h.tilt ?? 0), ax([1, 0, 0], h.nod ?? 0)),
  );
  out.torso = mul(ax([0, 1, 0], p.torso?.twist ?? 0), ax([1, 0, 0], p.torso?.lean ?? 0));
  const leg = (side, l = {}) => {
    const sgn = side === "R" ? -1 : 1;
    let q = REST[`leg.${side}`].r;
    q = mul(ax([0, 0, 1], sgn * (l.out ?? 0)), q);
    q = mul(ax([1, 0, 0], -(l.fwd ?? 0)), q);
    out[`leg.${side}`] = q;
  };
  leg("R", p.legR);
  leg("L", p.legL);
  out.antenna = mul(ax([0, 0, 1], p.antenna ?? 0), REST.antenna.r);
  out.rootY = p.lift ?? 0;
  return out;
}
// world direction of the right forearm (for sanity checks)
const foreDir = (P, side) =>
  rot(mul(P[`upper_arm.${side}`], P[`forearm.${side}`]), [0, 1, 0]).map(D);
const armDir = (P, side) => rot(P[`upper_arm.${side}`], [0, 1, 0]).map(D);
console.log("rest arm R dir", armDir(pose({}), "R"), "fore", foreDir(pose({}), "R"));
console.log("curl 90 fore R dir (expect +z)", foreDir(pose({ armR: { elbow: 90 } }), "R"));
console.log("raise fwd 90 arm R dir (expect +z)", armDir(pose({ armR: { fwd: 90 } }), "R"));
console.log(
  "raise out 90 arm R dir (expect -x)",
  armDir(pose({ armR: { out: 90 } }), "R"),
  "L (expect +x)",
  armDir(pose({ armL: { out: 90 } }), "L"),
);
console.log("leg fwd 30 R dir", rot(pose({ legR: { fwd: 30 } })["leg.R"], [0, 1, 0]).map(D));
if (!dst) process.exit(0);

// Keyframed clips: list of [time, poseSpec]; channels for every joint so clips never inherit stale poses.
function clip(name, keys) {
  const anim = doc.createAnimation(name);
  const buf = root.listBuffers()[0];
  const times = new Float32Array(keys.map((k) => k[0]));
  const poses = keys.map((k) => pose(k[1]));
  const input = doc.createAccessor().setArray(times).setType("SCALAR").setBuffer(buf);
  const add = (node, path, arr, type) => {
    const s = doc
      .createAnimationSampler()
      .setInput(input)
      .setOutput(doc.createAccessor().setArray(arr).setType(type).setBuffer(buf))
      .setInterpolation("LINEAR");
    anim
      .addSampler(s)
      .addChannel(
        doc.createAnimationChannel().setTargetNode(N[node]).setTargetPath(path).setSampler(s),
      );
  };
  for (const j of JOINTS) {
    if (j === "root") continue;
    const arr = new Float32Array(poses.flatMap((p) => p[j] ?? REST[j].r));
    add(j, "rotation", arr, "VEC4");
  }
  add("root", "translation", new Float32Array(poses.flatMap((p) => [0, p.rootY, 0])), "VEC3");
  add("root", "rotation", new Float32Array(poses.flatMap(() => [0, 0, 0, 1])), "VEC4");
}
const loop = (period, frames, f) =>
  Array.from({ length: frames + 1 }, (_, i) => [
    +((i * period) / frames).toFixed(4),
    f((i / frames) * 2 * Math.PI),
  ]);
// THINK: hand to chin, head tilted, slow sway, antenna wiggle
clip(
  "Think",
  loop(3.2, 32, (t) => ({
    armR: { fwd: 62, out: -8, elbow: 118 + 4 * Math.sin(t) },
    armL: { fwd: 28, out: -10, elbow: 70 },
    head: { tilt: 11 + 3 * Math.sin(t), nod: -6, turn: 6 * Math.sin(t) },
    torso: { lean: 3 },
    antenna: 6 * Math.sin(2 * t),
    lift: 0.01 * Math.sin(t),
  })),
);
// STUDY: both hands forward holding a book, head down, a page turn mid-cycle
clip(
  "Study",
  loop(4, 40, (t) => {
    const turn = Math.max(0, Math.sin(t)) ** 3;
    return {
      armR: { fwd: 48 + 22 * turn, out: -6 - 18 * turn, elbow: 62 - 20 * turn },
      armL: { fwd: 48, out: -6, elbow: 62 },
      head: { nod: 18 + 3 * Math.sin(2 * t), turn: 8 * turn },
      torso: { lean: 4 },
      lift: 0.008 * Math.sin(t),
    };
  }),
);
// EXERCISE: jumping jacks
clip(
  "Exercise",
  loop(1.2, 24, (t) => {
    const k = (1 - Math.cos(t)) / 2; // 0 → 1 → 0
    return {
      armR: { out: 10 + 100 * k, elbow: 10 },
      armL: { out: 10 + 100 * k, elbow: 10 },
      legR: { out: 4 + 14 * k },
      legL: { out: 4 + 14 * k },
      head: { nod: -4 * k },
      lift: 0.12 * Math.sin(t / 2) ** 2,
    };
  }),
);
// SPORT: jogging in place
clip(
  "Sport",
  loop(0.8, 20, (t) => ({
    armR: { fwd: 30 * Math.sin(t), out: 8, elbow: 85 },
    armL: { fwd: -30 * Math.sin(t), out: 8, elbow: 85 },
    legR: { fwd: -28 * Math.sin(t) },
    legL: { fwd: 28 * Math.sin(t) },
    torso: { lean: 8, twist: 6 * Math.sin(t) },
    head: { nod: -3, turn: -4 * Math.sin(t) },
    lift: 0.06 * Math.abs(Math.sin(t)),
  })),
);
await io.write(dst, doc);
console.log(
  "written",
  dst,
  root.listAnimations().map((a) => a.getName()),
);
