import * as T from 'three';

function mesh(group, geometry, material) {
  const part = new T.Mesh(geometry, material);
  group.add(part);
  return part;
}

// Rings are described by x, center height, half-width, half-height.
function turned(group, material, rings, sides, phase = 0) {
  const positions = [];
  const uv = [];
  const indices = [];
  for (const [x, z, width, height] of rings) {
    for (let side = 0; side <= sides; side++) {
      const angle = phase + 2 * Math.PI * side / sides;
      positions.push(x, width * Math.cos(angle), z + height * Math.sin(angle));
      uv.push(x / 745, side / sides);
    }
  }
  const stride = sides + 1;
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const i = ring * stride + side;
      indices.push(i, i + 1, i + stride, i + 1, i + stride + 1, i + stride);
    }
  }
  for (let side = 2; side < sides; side++) {
    const end = (rings.length - 1) * stride;
    indices.push(0, side, side - 1, end, end + side - 1, end + side);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal;
  for (let ring = 0; ring < rings.length; ring++) {
    const start = ring * stride;
    const end = start + sides;
    const normal = new T.Vector3().fromBufferAttribute(normals, start);
    normal.add(new T.Vector3().fromBufferAttribute(normals, end)).normalize();
    normals.setXYZ(start, normal.x, normal.y, normal.z);
    normals.setXYZ(end, normal.x, normal.y, normal.z);
  }
  return mesh(group, geometry, material);
}

function profile(group, material, shape, width, bevel, curveSegments = 10) {
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    curveSegments,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
  });
  geometry.translate(0, 0, -(width - 2 * bevel) / 2);
  geometry.rotateX(Math.PI / 2);
  return mesh(group, geometry, material);
}

function disk(group, material, x, y, z, radius, depth) {
  const geometry = new T.CylinderGeometry(radius, radius, depth, 24, 1);
  geometry.translate(x, y, z);
  mesh(group, geometry, material);
}

export function makeBow(group, m) {
  const stick = [];
  for (let i = 0; i <= 76; i++) {
    const t = i / 76;
    const x = -68 + 713 * t;
    const z = 19.1 - 12.7 * Math.sin(Math.PI * t) ** 1.45 + 2.8 * t ** 7;
    const radius = 4.25 - 1.91 * t ** 1.17;
    stick.push([x, z, radius, radius]);
  }
  turned(group, m.pernambuco, stick, 16, Math.PI / 16);

  // The hair ribbon has a flat contact face with a slightly rounded upper face.
  const hair = new T.Shape();
  hair.moveTo(-4.65, 0);
  hair.lineTo(4.65, 0);
  hair.quadraticCurveTo(5.02, 0.06, 4.94, 0.22);
  hair.quadraticCurveTo(4.88, 0.39, 4.66, 0.40);
  hair.lineTo(-4.66, 0.40);
  hair.quadraticCurveTo(-4.88, 0.39, -4.94, 0.22);
  hair.quadraticCurveTo(-5.02, 0.06, -4.65, 0);
  const ribbon = new T.ExtrudeGeometry(hair, {
    depth: 650, bevelEnabled: false, curveSegments: 4,
  });
  ribbon.rotateY(Math.PI / 2);
  ribbon.rotateX(Math.PI / 2);
  const ribbonUV = ribbon.attributes.uv;
  const ribbonPositions = ribbon.attributes.position;
  for (let i = 0; i < ribbonUV.count; i++) {
    ribbonUV.setXY(i, (ribbonPositions.getY(i) + 5) / 10, ribbonPositions.getX(i) / 650);
  }
  mesh(group, ribbon, m.hair);
  for (let strand = 0; strand < 34; strand++) {
    const y = -4.66 + strand * 9.32 / 33 + 0.026 * Math.sin(strand * 14.1);
    const radius = 0.047 + 0.013 * Math.sin(strand * 7.11);
    const z = 0.399 + 0.016 * Math.sin(strand * 10.44);
    const fiber = turned(group, m.hair, [[0, z, radius, radius], [650, z, radius, radius]], 6);
    fiber.position.y = y;
  }

  const frog = new T.Shape();
  frog.moveTo(-62, 16.9);
  frog.quadraticCurveTo(-61, 18.6, -57, 18.4);
  frog.lineTo(-9.8, 17.3);
  frog.quadraticCurveTo(-9.6, 15.7, -13.3, 12.1);
  frog.bezierCurveTo(-18.3, 7.8, -16.9, 3.3, -8.9, 2.9);
  frog.lineTo(-8.9, 0.8);
  frog.lineTo(-57.2, 0.8);
  frog.quadraticCurveTo(-61.7, 1.3, -62.1, 5);
  frog.closePath();
  profile(group, m.ebony, frog, 13.1, 0.62);

  const ferrule = new T.Shape();
  ferrule.moveTo(-4.81, 0.32);
  ferrule.lineTo(4.81, 0.32);
  ferrule.quadraticCurveTo(5.35, 2.74, 4.61, 3.85);
  ferrule.quadraticCurveTo(0, 6.08, -4.61, 3.85);
  ferrule.quadraticCurveTo(-5.35, 2.74, -4.81, 0.32);
  const ferruleGeometry = new T.ExtrudeGeometry(ferrule, {
    depth: 10.2, curveSegments: 12, bevelThickness: 0.23, bevelSize: 0.23, bevelSegments: 2,
  });
  ferruleGeometry.rotateY(Math.PI / 2);
  ferruleGeometry.rotateX(Math.PI / 2);
  ferruleGeometry.translate(-10.45, 0, 0);
  mesh(group, ferruleGeometry, m.silver);

  const slide = new T.Shape();
  slide.moveTo(-57.0, 0.88);
  slide.lineTo(-9.2, 0.88);
  slide.lineTo(-9.2, 1.40);
  slide.lineTo(-57.0, 1.40);
  slide.closePath();
  profile(group, m.silver, slide, 9.3, 0.10);
  const pearlSlide = new T.BoxGeometry(39.2, 7.4, 0.42);
  pearlSlide.translate(-33.1, 0, 0.73);
  mesh(group, pearlSlide, m.ivory);
  for (const sign of [-1, 1]) {
    disk(group, m.silver, -43.0, sign * 6.57, 9.2, 3.35, 0.35);
    disk(group, m.ebony, -43.0, sign * 6.77, 9.2, 2.89, 0.13);
    disk(group, m.ivory, -43.0, sign * 6.86, 9.2, 2.45, 0.12);
  }

  const heel = new T.Shape();
  heel.moveTo(-61.8, 15.2);
  heel.quadraticCurveTo(-62.9, 13.2, -62.82, 5.4);
  heel.quadraticCurveTo(-62.81, 0.9, -57.2, 0.57);
  heel.lineTo(-54.3, 0.57);
  heel.lineTo(-54.3, 1.45);
  heel.lineTo(-57.2, 1.45);
  heel.quadraticCurveTo(-61.4, 1.6, -61.55, 5.4);
  heel.lineTo(-61.8, 15.2);
  profile(group, m.silver, heel, 13.0, 0.12);

  const buttonRings = (start, end, cap, outer) => [
    [start, 19.4, cap, cap],
    [start + 0.58, 19.4, outer, outer],
    [end - 0.58, 19.4, outer, outer],
    [end, 19.4, cap, cap],
  ];
  turned(group, m.silver, buttonRings(-88, -83.1, 4.25, 4.96), 8, Math.PI / 8);
  turned(group, m.ebony, buttonRings(-83.15, -72.7, 4.55, 4.91), 8, Math.PI / 8);
  turned(group, m.silver, buttonRings(-72.75, -67.5, 4.36, 4.99), 8, Math.PI / 8);
  turned(group, m.ivory, [
    [-88.09, 19.4, 2.10, 2.10],
    [-88.02, 19.4, 2.17, 2.17],
    [-87.89, 19.4, 2.17, 2.17],
  ], 18);
  turned(group, m.black, [
    [-10.5, 18.0, 4.37, 4.41], [-9.0, 17.9, 5.0, 5.1],
    [-6.4, 17.65, 5.16, 5.25], [20.7, 16.6, 5.05, 5.1],
    [22.0, 16.54, 4.8, 4.86], [23.5, 16.45, 4.43, 4.51],
  ], 24);
  for (let turn = 0; turn < 53; turn++) {
    const x = 23.2 + turn * 0.45;
    const z = 19.1 - 12.7 * Math.sin(Math.PI * (x + 68) / 713) ** 1.45;
    const radius = 4.49 - 0.0028 * (x - 23.2);
    turned(group, m.silver, [
      [x - 0.24, z, radius - 0.17, radius - 0.17],
      [x - 0.11, z, radius, radius],
      [x + 0.12, z, radius, radius],
    ], 14);
  }

  const head = new T.Shape();
  head.moveTo(622, 16.9);
  head.bezierCurveTo(634.4, 18.5, 643.4, 25.0, 650.2, 21.4);
  head.bezierCurveTo(655.2, 18.7, 655.0, 8.9, 656.0, 6.1);
  head.quadraticCurveTo(656.3, 4.3, 656.5, 2.2);
  head.quadraticCurveTo(650.1, 1.7, 643.9, 2.2);
  head.bezierCurveTo(641.5, 8.2, 633.9, 12.6, 622, 14.2);
  head.closePath();
  const headMesh = profile(group, m.pernambuco, head, 10.2, 0.49);
  const headPositions = headMesh.geometry.attributes.position;
  for (let i = 0; i < headPositions.count; i++) {
    const x = headPositions.getX(i);
    const z = headPositions.getZ(i);
    const taper = T.MathUtils.smoothstep(x - 0.36 * (z - 4), 623, 647);
    headPositions.setY(i, headPositions.getY(i) * (0.44 + 0.56 * taper));
  }
  headMesh.geometry.computeVertexNormals();

  for (const [z, thickness, material] of [[1.59, 0.36, m.dark], [0.72, 0.88, m.ivory]]) {
    const plate = new T.Shape();
    plate.moveTo(643.45, z + thickness);
    plate.quadraticCurveTo(649.7, z + thickness - 0.2, 656.44, z + thickness);
    plate.lineTo(656.44, z);
    plate.quadraticCurveTo(650.0, z - 0.2, 643.45, z);
    plate.closePath();
    profile(group, material, plate, 10.07, 0.09);
  }
}

// Map the chamfered bridge to its varying thickness and the arch of the plate.
export function makeBridge(group, m, arch) {
  const crown = new T.Shape();
  const bevel = 0.18;
  const seat = x => 51.5 - x * x / 84 - 0.31;
  const strings = [-17.25, -5.75, 5.75, 17.25];
  const radii = [0.45, 0.42, 0.38, 0.19];
  const seats = new Map(strings.map((x, i) => [
    x, 51.5 - x * x / 84 - (radii[i] + bevel) * Math.hypot(1, x / 42) + 0.035,
  ]));
  const sole = 17.18;
  crown.moveTo(-21.0, seat(-21.0));
  const samples = Array.from({ length: 20 }, (_, i) => 2 * i - 19)
    .filter(x => strings.every(stringX => Math.abs(x - stringX) > 0.55));
  samples.push(0, 21, ...strings.flatMap(x => [x - 0.55, x, x + 0.55]));
  for (const x of samples.sort((a, b) => a - b)) {
    crown.lineTo(x, seats.get(x) ?? seat(x));
  }
  crown.bezierCurveTo(21.2, 44.5, 20.5, 42.1, 18.9, 40);
  crown.bezierCurveTo(18.1, 39.3, 17.85, 38.1, 18.5, 37.2);
  crown.bezierCurveTo(19.15, 36.35, 18.8, 35.6, 17.9, 35.7);
  crown.bezierCurveTo(15.5, 36.6, 13.85, 35.8, 13.8, 33.95);
  crown.bezierCurveTo(13.75, 32.0, 16.18, 31.5, 17.45, 32.85);
  crown.bezierCurveTo(18.5, 33.95, 19.3, 33.2, 18.65, 32.15);
  crown.bezierCurveTo(17.5, 30.2, 16.3, 29.1, 16.5, 26.8);
  crown.quadraticCurveTo(14.15, 21.95, 19.25, 20.8);
  crown.quadraticCurveTo(21.3, 20.45, 21.1, sole);
  for (let x = 20; x > 8; x--) crown.lineTo(x, sole);
  crown.lineTo(8.0, sole);
  crown.quadraticCurveTo(7.45, 20.3, 10.6, 21.50);
  crown.bezierCurveTo(13.45, 22.9, 13.5, 27.95, 7.1, 29.06);
  crown.bezierCurveTo(3.2, 29.8, 1.85, 28.4, 0, 28.2);
  crown.bezierCurveTo(-1.85, 28.4, -3.2, 29.8, -7.1, 29.06);
  crown.bezierCurveTo(-13.5, 27.95, -13.45, 22.9, -10.6, 21.50);
  crown.quadraticCurveTo(-7.45, 20.3, -8.0, sole);
  for (let x = -9; x >= -21; x--) crown.lineTo(x, sole);
  crown.lineTo(-21.1, sole);
  crown.quadraticCurveTo(-21.3, 20.45, -19.25, 20.8);
  crown.quadraticCurveTo(-14.15, 21.95, -16.5, 26.8);
  crown.bezierCurveTo(-16.3, 29.1, -17.5, 30.2, -18.65, 32.15);
  crown.bezierCurveTo(-19.3, 33.2, -18.5, 33.95, -17.45, 32.85);
  crown.bezierCurveTo(-16.18, 31.5, -13.75, 32.0, -13.8, 33.95);
  crown.bezierCurveTo(-13.85, 35.8, -15.5, 36.6, -17.9, 35.7);
  crown.bezierCurveTo(-18.8, 35.6, -19.15, 36.35, -18.5, 37.2);
  crown.bezierCurveTo(-17.85, 38.1, -18.1, 39.3, -18.9, 40);
  crown.bezierCurveTo(-20.5, 42.1, -21.2, 44.5, -21.0, seat(-21.0));
  crown.closePath();

  const heart = new T.Path();
  heart.moveTo(0, 42.5);
  heart.bezierCurveTo(1.6, 45.2, 5.0, 44.9, 5.1, 42.35);
  heart.bezierCurveTo(5.25, 40.85, 3.52, 39.8, 1.69, 39.2);
  heart.quadraticCurveTo(0.5, 38.67, 0, 37.85);
  heart.quadraticCurveTo(-0.5, 38.67, -1.69, 39.2);
  heart.bezierCurveTo(-3.52, 39.8, -5.25, 40.85, -5.1, 42.35);
  heart.bezierCurveTo(-5.0, 44.9, -1.6, 45.2, 0, 42.5);
  crown.holes.push(heart);
  for (const sign of [-1, 1]) {
    const eye = new T.Path();
    eye.moveTo(sign * 12.4, 37.6);
    eye.bezierCurveTo(sign * 14.2, 38.7, sign * 13.7, 40.65, sign * 12.25, 40.93);
    eye.bezierCurveTo(sign * 10.42, 41.3, sign * 8.74, 39.05, sign * 9.32, 37.34);
    eye.bezierCurveTo(sign * 9.7, 36.04, sign * 12.0, 35.48, sign * 12.1, 34.24);
    eye.bezierCurveTo(sign * 12.26, 33.14, sign * 10.8, 32.95, sign * 10.93, 32.46);
    eye.bezierCurveTo(sign * 13.45, 32.18, sign * 13.83, 35.29, sign * 12.28, 36.27);
    eye.quadraticCurveTo(sign * 11.25, 37.08, sign * 12.4, 37.6);
    crown.holes.push(eye);
  }

  // Fit the outline before triangulation so the face and rim share every foot edge.
  const fittedCrown = new T.Shape(crown.getPoints(9).map(({ x, y: z }) => {
    const footBlend = 1 - T.MathUtils.smoothstep(z, sole, 27);
    return new T.Vector2(x, z + footBlend * (arch(x) - 17));
  }));
  fittedCrown.holes = crown.holes;
  const bridge = profile(group, m.bridge, fittedCrown, 1.3, bevel, 9);
  const positions = bridge.geometry.attributes.position;
  const uv = bridge.geometry.attributes.uv;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const t = T.MathUtils.clamp((z - 21) / 25.5, 0, 1);
    const width = T.MathUtils.lerp(4.0, 1.3, t);
    const center = (4.0 - width) * 0.29;
    positions.setY(i, y * width / 1.3 + center);
    uv.setXY(i, (x + 22) / 44, (z - 16) / 36);
  }
  bridge.geometry.computeVertexNormals();
}
