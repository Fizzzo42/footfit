// Minimal three.js viewer (z-up, orbit). Shows foot / shoe meshes, optional per-vertex clearance colours.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function createViewer(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); el.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(35, 1, 1, 5000); cam.up.set(0, 0, 1);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6)); const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(200, -300, 500); scene.add(dl);
  const dl2 = new THREE.DirectionalLight(0xffffff, 0.6); dl2.position.set(-300, 200, 100); scene.add(dl2);
  const controls = new OrbitControls(cam, renderer.domElement); controls.enableDamping = true;
  const group = new THREE.Group(); scene.add(group);
  let raf = 0, alive = true;
  const resize = () => { const w = el.clientWidth || 300, h = el.clientHeight || 260; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(resize); ro.observe(el); resize();
  const loop = () => { if (!alive) return; controls.update(); renderer.render(scene, cam); raf = requestAnimationFrame(loop); }; loop();
  return {
    set(meshes, { view = 'iso' } = {}) {
      for (const c of [...group.children]) { c.geometry.dispose(); c.material.dispose(); group.remove(c); }
      const box = new THREE.Box3();
      for (const m of meshes) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setIndex(new THREE.BufferAttribute(m.idx, 1));
        if (m.vcol) g.setAttribute('color', new THREE.BufferAttribute(m.vcol, 3)); g.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({ color: m.vcol ? 0xffffff : (m.color ?? 0x5c9e94), vertexColors: !!m.vcol, roughness: 0.75, metalness: 0.02, transparent: (m.opacity ?? 1) < 1, opacity: m.opacity ?? 1, side: THREE.DoubleSide, depthWrite: (m.opacity ?? 1) >= 1 });
        const mesh = new THREE.Mesh(g, mat); group.add(mesh); g.computeBoundingBox(); box.union(g.boundingBox);
      }
      const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()).length() || 300;
      controls.target.copy(c); const dir = view === 'top' ? new THREE.Vector3(0.01, -0.2, 1) : view === 'side' ? new THREE.Vector3(0, -1, 0.15) : new THREE.Vector3(-0.8, -1.1, 0.7);
      const asp = Math.max(0.3, (el.clientWidth || 300) / (el.clientHeight || 260)); cam.position.copy(c.clone().add(dir.normalize().multiplyScalar(s * 1.15 * Math.max(1, 1.25 / asp)))); cam.near = s / 100; cam.far = s * 20; cam.updateProjectionMatrix();
    },
    dispose() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); for (const c of [...group.children]) { c.geometry.dispose(); c.material.dispose(); } renderer.dispose(); renderer.domElement.remove(); },
  };
}
