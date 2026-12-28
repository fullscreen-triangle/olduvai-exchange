import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

/**
 * What every scene of the exchange is drawn with: the page's colours, the camera a reader
 * turns, a frame on demand, the pin of the profile's place, and a word that faces the reader.
 *
 * They were part of `ProfileScene.js`. They are here since the Terrain page draws the terrain
 * extension's record on a canvas of its own (`components/terrain/TerrainCells.js`), with the
 * same camera and the same colours.
 */

/** The page's colours, for a renderer that cannot read CSS variables. */
export function useTheme() {
  const read = () => {
    const style = getComputedStyle(document.documentElement);
    const colour = (name) => `rgb(${style.getPropertyValue(name).trim().split(/\s+/).join(",")})`;
    return {
      paper: colour("--paper-rgb"),
      raise: colour("--raise-rgb"),
      line: colour("--line-rgb"),
      muted: colour("--muted-rgb"),
      ink: colour("--ink-rgb"),
      accent: colour("--accent-rgb"),
      warn: colour("--warn-rgb"),
      hold: colour("--hold-rgb"),
    };
  };
  // Read once: the site has one theme, so the colours do not change under the page.
  const [theme] = useState(read);
  return theme;
}

export function Controls() {
  const { camera, gl, invalidate } = useThree();
  const narrow = useThree((s) => s.size.width < s.size.height);
  useEffect(() => {
    // The field of view is vertical, so a canvas taller than it is wide (a phone) sees less
    // to the sides. The camera stands further back there, and the whole ground is in view.
    camera.position.set(0, narrow ? 15 : 9.5, narrow ? 29 : 18.5);
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = false;
    controls.maxPolarAngle = Math.PI / 2 - 0.03; // never from under the ground
    controls.minDistance = 2;
    controls.maxDistance = 60;
    controls.target.set(0, 1, 0);
    controls.addEventListener("change", invalidate);
    controls.update();
    return () => {
      controls.removeEventListener("change", invalidate);
      controls.dispose();
    };
  }, [camera, gl, invalidate, narrow]);
  return null;
}

/** The canvas draws on demand; this asks for a frame when what is drawn changes. */
export function Redraw({ when }) {
  const invalidate = useThree((s) => s.invalidate);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => invalidate(), when);
  return null;
}

/** The profile's place: a pin standing on the origin. */
export function Pin({ theme }) {
  return (
    <group>
      <mesh position={[0, 0.3, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.09, 0.6, 12]} />
        <meshBasicMaterial color={theme.accent} />
      </mesh>
      <mesh position={[0, 0.62, 0]}>
        <sphereGeometry args={[0.1, 16, 12]} />
        <meshBasicMaterial color={theme.accent} />
      </mesh>
    </group>
  );
}

/** A word that always faces the reader. */
export function Label({ text, position, color, size = 0.4 }) {
  const { material, aspect } = useMemo(() => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const font = '600 44px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(text).width) + 16;
    canvas.height = 60;
    const draw = canvas.getContext("2d");
    draw.font = font;
    draw.fillStyle = color;
    draw.textBaseline = "middle";
    draw.fillText(text, 8, 32);
    const texture = new THREE.CanvasTexture(canvas);
    return { material: new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }), aspect: canvas.width / canvas.height };
  }, [text, color]);
  useEffect(
    () => () => {
      material.map.dispose();
      material.dispose();
    },
    [material]
  );
  return <sprite position={position} scale={[size * aspect, size, 1]} material={material} />;
}
