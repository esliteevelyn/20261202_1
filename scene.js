export function createPurpleTree(THREE, x, z, scale = 1) {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);
  tree.scale.setScalar(scale);

  const trunkMaterial = new THREE.MeshLambertMaterial({ color: 0x795b54, flatShading: true });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 1.2, 6), trunkMaterial);
  trunk.position.y = 0.6;
  trunk.castShadow = trunk.receiveShadow = true;
  tree.add(trunk);

  const colors = [0xc6a8e8, 0xb894dc, 0xd9c2f0, 0xa784d0];
  const crown = [
    [0, 1.8, 0, 0.78, 0],
    [0.47, 1.62, 0.18, 0.5, 1],
    [-0.42, 1.58, -0.22, 0.48, 2],
    [0.05, 2.25, -0.12, 0.45, 3],
  ];

  crown.forEach(([xOffset, y, zOffset, radius, colorIndex]) => {
    const material = new THREE.MeshLambertMaterial({
      color: colors[colorIndex],
      flatShading: true,
    });
    const sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 0), material);
    sphere.position.set(xOffset, y, zOffset);
    sphere.castShadow = sphere.receiveShadow = true;
    tree.add(sphere);
  });

  return tree;
}
