import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

/**
 * Many boxes in one draw: every box an instance of one cube.
 *
 * A terrain record is thousands of cells and each is a box (`lib/gdt/scene.js`). A mesh for
 * each would be thousands of draws; an instanced mesh is one.
 *
 * `boxes` is a list of `{ x, y, z, w, h, d, color }` in scene units: the centre of the box,
 * its size, and its colour as `[r, g, b]` between 0 and 1 (`linear: true` when the three
 * numbers are already linear). `opacity` below 1 draws the boxes
 * translucent and lets what is behind them show. `onHover(index)` and `onPick(index)` name the
 * box under the pointer by its place in the list, or −1 when the pointer leaves.
 */
export default function Boxes({ boxes, opacity = 1, lit = true, onHover = null, onPick = null }) {
  const ref = useRef(null);
  const geometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const material = useMemo(() => {
    const options = { transparent: opacity < 1, opacity, depthWrite: opacity >= 1 };
    return lit ? new THREE.MeshStandardMaterial({ ...options, roughness: 1, metalness: 0 }) : new THREE.MeshBasicMaterial(options);
  }, [opacity, lit]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    const colour = new THREE.Color();
    boxes.forEach((box, index) => {
      // A box of no height would be a degenerate matrix, which a ray cannot be tested against.
      matrix.makeScale(box.w, Math.max(box.h, 1e-4), box.d);
      matrix.setPosition(box.x, box.y, box.z);
      mesh.setMatrixAt(index, matrix);
      // A colour read off a page is sRGB; one taken from a three.js colour is already linear.
      mesh.setColorAt(index, colour.setRGB(box.color[0], box.color[1], box.color[2], box.linear ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace));
    });
    mesh.count = boxes.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.computeBoundingBox();
  }, [boxes]);

  if (!boxes.length) return null;
  return (
    <instancedMesh
      // The buffers are as long as the list they were made for, so a longer list is a new mesh.
      key={boxes.length}
      ref={ref}
      args={[geometry, material, boxes.length]}
      onPointerMove={onHover ? (e) => { e.stopPropagation(); onHover(e.instanceId ?? -1, e); } : undefined}
      onPointerOut={onHover ? () => onHover(-1, null) : undefined}
      onClick={onPick ? (e) => { e.stopPropagation(); onPick(e.instanceId ?? -1); } : undefined}
    />
  );
}
