import * as THREE from "three";

const boxGeometry = new THREE.BoxGeometry();
const cylinderGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32).rotateX(Math.PI / 2);
const terrainMaterial = new THREE.MeshStandardMaterial({ color: 0x9c876d, roughness: 0.8 });
function quat(w, x, y, z) {
  const q = new THREE.Quaternion(x, y, z, w);
  return q.lengthSq() > 0 ? q.normalize() : new THREE.Quaternion();
}

function buildRobot(spec, buffer, parent, transparent) {
  const bodies = spec.bodies.map((body) => {
    const group = new THREE.Group();
    group.name = body.name;
    group.position.set(...body.pos);
    group.quaternion.copy(quat(...body.quat));
    return group;
  });
  bodies.forEach((group, index) => {
    const parentIndex = spec.bodies[index].parent;
    (parentIndex < 0 ? parent : bodies[parentIndex]).add(group);
  });
  const bytes = new Uint8Array(buffer);
  let cursor = 0;
  for (const part of spec.parts) {
    const vertBytes = part.nvert * 12;
    const faceBytes = part.nface * 12;
    if (cursor + vertBytes + faceBytes > bytes.length) throw new Error(`${part.name} exceeds mesh bounds`);
    const positions = new Float32Array(bytes.slice(cursor, cursor + vertBytes).buffer);
    cursor += vertBytes;
    const indices = new Uint32Array(bytes.slice(cursor, cursor + faceBytes).buffer);
    cursor += faceBytes;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    const color = new THREE.Color(...part.rgba.slice(0, 3));
    if (transparent) color.offsetHSL(0.55, 0.2, 0.05);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color,
        roughness: transparent ? 0.35 : 0.62,
        metalness: 0.04,
        transparent,
        opacity: transparent ? 0.28 : 1,
        depthWrite: !transparent,
      }),
    );
    bodies[part.body].add(mesh);
  }
  return {
    bodies,
    hinges: spec.joints.filter((joint) => joint.type === "hinge"),
    rest: bodies.map((body) => body.quaternion.clone()),
  };
}

function poseBody(q, index, bodies, hinges, rest, width) {
  const row = index * width;
  const root = bodies[0];
  root.position.set(q[row], q[row + 1], q[row + 2]);
  root.quaternion.copy(quat(q[row + 3], q[row + 4], q[row + 5], q[row + 6]));
  for (const joint of hinges) {
    bodies[joint.body].quaternion.copy(rest[joint.body]).multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...joint.axis), q[row + joint.qadr]),
    );
  }
  return row;
}

function showTerrain(terrain, primitives) {
  terrain.clear();
  for (const [x, y, z, w, qx, qy, qz, sx, sy, sz, kind = 0] of primitives) {
    if (sx <= 0 || sy <= 0 || sz <= 0) continue;
    const geometry = kind === 1 ? cylinderGeometry : boxGeometry;
    const mesh = new THREE.Mesh(geometry, terrainMaterial);
    mesh.position.set(x, y, z);
    mesh.quaternion.copy(quat(w, qx, qy, qz));
    mesh.scale.set(sx, sy, sz);
    terrain.add(mesh);
  }
}

export { buildRobot, poseBody, showTerrain };
