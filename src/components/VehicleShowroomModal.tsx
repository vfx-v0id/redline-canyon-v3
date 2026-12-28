import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createBuggyRig, type BuggyRig } from '../game/buggy';
import { createShowroomTextures, type ProceduralTextureSet } from '../game/textures';
import {
  CUSTOM_LIVERY_ID,
  PLAYER_LIVERIES,
  resolvePlayerLivery,
  type BuggyModelTier,
} from '../game/types';
import { VEHICLE_CATALOG } from '../game/vehicles';
import { CustomPaintPicker } from './CustomPaintPicker';

interface VehicleShowroomModalProps {
  liveryId: string;
  customColor: string;
  modelTier: BuggyModelTier;
  onSelectLivery: (id: string) => void;
  onSelectCustomColor: (hex: string) => void;
  onSelectVehicle: (modelTier: BuggyModelTier) => void;
  onClose: () => void;
}

const PLATE_TOP_Y = 0.24;
const DEFAULT_CAM_POS = new THREE.Vector3(4.85, 2.35, -5.25);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0, 1.02, 0);

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createTurntableDeckTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size / 2;

  // Base dark brushed slate-graphite radial finish
  const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, maxR);
  bg.addColorStop(0, '#2a2725');
  bg.addColorStop(0.58, '#1e1b19');
  bg.addColorStop(0.88, '#171412');
  bg.addColorStop(1, '#100d0b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric machined lathe grooves
  for (let r = 36; r < maxR - 8; r += 3) {
    const alpha = (r % 9 === 0 ? 0.055 : 0.025) * (0.65 + 0.35 * (r / maxR));
    ctx.strokeStyle = `rgba(255, 240, 220, ${alpha.toFixed(4)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Fine alignment crosshairs inside center bay
  ctx.save();
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 90, cy + Math.sin(ang) * 90);
    ctx.lineTo(cx + Math.cos(ang) * 355, cy + Math.sin(ang) * 355);
    ctx.stroke();
  }
  ctx.restore();

  // Inner chamfered accent circle
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 378, 0, Math.PI * 2);
  ctx.stroke();

  // Degree tick marks around outer perimeter
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const isMajor = deg % 90 === 0;
    const isMid = deg % 30 === 0;
    const rOuter = 472;
    const rInner = isMajor ? 430 : isMid ? 446 : 458;
    ctx.strokeStyle = isMajor
      ? 'rgba(251, 191, 36, 0.78)'
      : isMid
        ? 'rgba(255, 232, 196, 0.38)'
        : 'rgba(255, 232, 196, 0.18)';
    ctx.lineWidth = isMajor ? 4 : isMid ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * rInner, cy + Math.sin(rad) * rInner);
    ctx.lineTo(cx + Math.cos(rad) * rOuter, cy + Math.sin(rad) * rOuter);
    ctx.stroke();
  }

  // Outer thin rim pinstripe
  ctx.strokeStyle = 'rgba(255, 224, 184, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 486, 0, Math.PI * 2);
  ctx.stroke();

  // Clean stenciled car index & title along opposite edges of the turntable rim
  const drawRimText = (text: string, angleRad: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.font = '700 22px "Chakra Petch", sans-serif';
    ctx.fillStyle = 'rgba(253, 230, 138, 0.62)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, -408);
    ctx.restore();
  };
  drawRimText('01  ·  REDLINE BUGGY', 0);
  drawRimText('01  ·  REDLINE BUGGY', Math.PI);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createFloorRadialShadowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.49
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.46)');
  grad.addColorStop(0.78, 'rgba(0, 0, 0, 0.16)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export function VehicleShowroomModal({
  liveryId,
  customColor,
  modelTier,
  onSelectLivery,
  onSelectCustomColor,
  onSelectVehicle,
  onClose,
}: VehicleShowroomModalProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [autoSpin, setAutoSpin] = useState(true);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const customPickerWrapRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<BuggyRig | null>(null);
  const autoSpinRef = useRef(autoSpin);
  const resetCamRef = useRef(false);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const liveryRef = useRef({ liveryId, customColor });

  const activeVehicle = VEHICLE_CATALOG[selectedIndex] ?? VEHICLE_CATALOG[0];
  const isEquipped = modelTier === activeVehicle.modelTier;

  // Keep refs fresh so React state updates never tear down the WebGL canvas
  useEffect(() => {
    autoSpinRef.current = autoSpin;
    requestRenderRef.current?.();
  }, [autoSpin]);

  useEffect(() => {
    liveryRef.current = { liveryId, customColor };
    if (rigRef.current) {
      const next = resolvePlayerLivery(liveryId, customColor);
      rigRef.current.setLivery(next);
      requestRenderRef.current?.();
    }
  }, [liveryId, customColor]);

  // Escape closes showroom (unless custom picker is open first)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showCustomPicker) {
          setShowCustomPicker(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, showCustomPicker]);

  useEffect(() => {
    if (!showCustomPicker) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        customPickerWrapRef.current &&
        !customPickerWrapRef.current.contains(e.target as Node)
      ) {
        setShowCustomPicker(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [showCustomPicker]);

  const handleResetView = useCallback(() => {
    resetCamRef.current = true;
    requestRenderRef.current?.();
  }, []);

  // Mount isolated 3D showroom once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    if (isSoftwareGl) {
      setAutoSpin(false);
      autoSpinRef.current = false;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setInitError('3D preview is unavailable because WebGL could not initialize.');
      return;
    }

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const bgHex = 0x130f0c;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 16, 46);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 90);
    camera.position.copy(DEFAULT_CAM_POS);

    // Procedural studio reflections via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Studio 3-point warm/cool lighting rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x2f1e14, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe7c2, 2.8);
    keyLight.position.set(7.5, 11.0, -6.5);
    keyLight.castShadow = !isSoftwareGl;
    if (!isSoftwareGl) {
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 28;
      keyLight.shadow.camera.left = -5.5;
      keyLight.shadow.camera.right = 5.5;
      keyLight.shadow.camera.top = 5.5;
      keyLight.shadow.camera.bottom = -5.5;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.normalBias = 0.025;
      keyLight.shadow.radius = 2.4;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xbfd8f5, 1.15);
    fillLight.position.set(-8.0, 5.0, -2.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xf59e0b, 1.9);
    rimLight.position.set(-3.0, 6.2, 8.5);
    scene.add(rimLight);

    const frontBounce = new THREE.DirectionalLight(0xfff1dc, 0.65);
    frontBounce.position.set(2.5, 2.2, -9.0);
    scene.add(frontBounce);

    // Showroom studio floor fading smoothly into warm-charcoal fog
    const showroomFloorGeo = new THREE.CircleGeometry(42, 72);
    showroomFloorGeo.rotateX(-Math.PI / 2);
    const showroomFloorMat = new THREE.MeshStandardMaterial({
      color: 0x16120f,
      roughness: 0.78,
      metalness: 0.18,
    });
    const showroomFloor = new THREE.Mesh(showroomFloorGeo, showroomFloorMat);
    showroomFloor.receiveShadow = true;
    scene.add(showroomFloor);

    // Architectural concentric ring accent etched flush on studio floor around turntable
    const outerFloorRingGeo = new THREE.RingGeometry(4.15, 4.21, 96);
    outerFloorRingGeo.rotateX(-Math.PI / 2);
    const outerFloorRingMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const outerFloorRing = new THREE.Mesh(outerFloorRingGeo, outerFloorRingMat);
    outerFloorRing.position.y = 0.004;
    scene.add(outerFloorRing);

    const floorShadowTex = createFloorRadialShadowTexture();
    const turntableShadowGeo = new THREE.PlaneGeometry(9.4, 9.4);
    turntableShadowGeo.rotateX(-Math.PI / 2);
    const turntableShadowMat = new THREE.MeshBasicMaterial({
      map: floorShadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const pedestalShadow = new THREE.Mesh(turntableShadowGeo, turntableShadowMat);
    pedestalShadow.position.y = 0.008;
    scene.add(pedestalShadow);

    // Static stepped pedestal collar sitting on the studio floor
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x1c1815,
      roughness: 0.42,
      metalness: 0.72,
    });
    const staticBaseGeo = new THREE.CylinderGeometry(3.62, 3.84, 0.11, 72);
    const staticBase = new THREE.Mesh(staticBaseGeo, pedestalMat);
    staticBase.position.y = 0.055;
    staticBase.receiveShadow = true;
    scene.add(staticBase);

    // Warm recessed amber glow ring between fixed collar and revolving deck plate
    const glowRingGeo = new THREE.TorusGeometry(3.46, 0.022, 12, 96);
    glowRingGeo.rotateX(Math.PI / 2);
    const glowRingMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.85,
      roughness: 0.25,
      metalness: 0.3,
    });
    const glowRing = new THREE.Mesh(glowRingGeo, glowRingMat);
    glowRing.position.y = 0.118;
    scene.add(glowRing);

    // Revolving plate group (rotates deck plate + buggy together as one precision turntable)
    const turntableGroup = new THREE.Group();
    turntableGroup.rotation.y = 0.32;
    scene.add(turntableGroup);

    const deckTex = createTurntableDeckTexture(renderer.capabilities.getMaxAnisotropy());
    const plateSideMat = new THREE.MeshStandardMaterial({
      color: 0x26221f,
      roughness: 0.34,
      metalness: 0.84,
    });
    const plateTopMat = new THREE.MeshStandardMaterial({
      map: deckTex,
      roughness: 0.38,
      metalness: 0.62,
    });
    const plateGeo = new THREE.CylinderGeometry(3.38, 3.45, 0.125, 72);
    const plateMesh = new THREE.Mesh(plateGeo, [plateSideMat, plateTopMat, plateSideMat]);
    plateMesh.position.y = PLATE_TOP_Y - 0.0625;
    plateMesh.receiveShadow = true;
    plateMesh.castShadow = !isSoftwareGl;
    turntableGroup.add(plateMesh);

    // Brushed aluminum outer chamfered rim around the revolving deck
    const rimBevelGeo = new THREE.TorusGeometry(3.37, 0.036, 16, 96);
    rimBevelGeo.rotateX(Math.PI / 2);
    const rimBevelMat = new THREE.MeshStandardMaterial({
      color: 0xc2b8ae,
      roughness: 0.22,
      metalness: 0.94,
    });
    const rimBevel = new THREE.Mesh(rimBevelGeo, rimBevelMat);
    rimBevel.position.y = PLATE_TOP_Y - 0.008;
    turntableGroup.add(rimBevel);

    // Load lightweight buggy textures and mount the EXACT Redline Buggy model
    const textures: ProceduralTextureSet = createShowroomTextures(renderer);
    const initialLivery = resolvePlayerLivery(
      liveryRef.current.liveryId,
      liveryRef.current.customColor
    );
    const rig = createBuggyRig(initialLivery, textures, true);
    rigRef.current = rig;
    rig.shadowPlane.visible = false; // Use our crisp turntable contact shadow right on the plate

    // Measure exact tire bottom & visible body center (excluding hidden shadow plane & flame cards)
    rig.root.updateMatrixWorld(true);
    const bbox = new THREE.Box3();
    const meshBox = new THREE.Box3();
    rig.root.traverse((obj) => {
      if (obj === rig.shadowPlane) return;
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      let ancestor: THREE.Object3D | null = obj.parent;
      while (ancestor && ancestor !== rig.root) {
        if (!ancestor.visible) return;
        ancestor = ancestor.parent;
      }
      meshBox.setFromObject(obj);
      if (!meshBox.isEmpty()) bbox.union(meshBox);
    });
    const center = new THREE.Vector3();
    if (!bbox.isEmpty()) {
      bbox.getCenter(center);
      rig.root.position.set(-center.x, PLATE_TOP_Y - bbox.min.y, -center.z);
    } else {
      rig.root.position.set(0, PLATE_TOP_Y, 0);
    }
    turntableGroup.add(rig.root);

    // Crisp contact shadow directly beneath the buggy tires on the turntable surface
    const buggyContactGeo = new THREE.PlaneGeometry(4.2, 5.8);
    buggyContactGeo.rotateX(-Math.PI / 2);
    const buggyContactMat = new THREE.MeshBasicMaterial({
      map: floorShadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const buggyContactShadow = new THREE.Mesh(buggyContactGeo, buggyContactMat);
    buggyContactShadow.position.y = PLATE_TOP_Y + 0.009;
    turntableGroup.add(buggyContactShadow);

    // OrbitControls for full 360° drag rotation & zoom inspection
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 11.8;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.482;
    controls.update();

    let isDragging = false;
    const onControlStart = () => {
      isDragging = true;
      resetCamRef.current = false;
      requestRender();
    };
    const onControlEnd = () => {
      isDragging = false;
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('end', onControlEnd);

    // Pre-compile shaders once on GPU devices
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let renderBusy = false;
    let renderDirty = false;
    let loopRunning = false;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const advanceScene = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let keepGoing = false;
      if (autoSpinRef.current && !isDragging) {
        turntableGroup.rotation.y += 0.34 * dt;
        keepGoing = true;
      }

      if (resetCamRef.current) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, DEFAULT_CAM_POS.x, 7.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, DEFAULT_CAM_POS.y, 7.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, DEFAULT_CAM_POS.z, 7.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, DEFAULT_CAM_TARGET.x, 7.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, DEFAULT_CAM_TARGET.y, 7.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, DEFAULT_CAM_TARGET.z, 7.5, dt);
        const dist = camera.position.distanceTo(DEFAULT_CAM_POS);
        const tDist = controls.target.distanceTo(DEFAULT_CAM_TARGET);
        if (dist < 0.015 && tDist < 0.015) {
          camera.position.copy(DEFAULT_CAM_POS);
          controls.target.copy(DEFAULT_CAM_TARGET);
          resetCamRef.current = false;
        } else {
          keepGoing = true;
        }
      }

      rig.updateVisuals({
        dt,
        speed: 0,
        steerAngle: 0,
        pitch: 0,
        roll: 0,
        bounce: 0,
        isBraking: false,
        isBoosting: false,
        groundClearance: 0,
        time: now * 0.001,
      });

      const changed = controls.update();
      return keepGoing || changed || isDragging;
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const shouldContinue = advanceScene(now);
      renderer.render(scene, camera);

      if (shouldContinue) {
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      } else {
        loopRunning = false;
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (autoSpinRef.current || resetCamRef.current || isDragging) {
        if (!loopRunning) {
          loopRunning = true;
          lastTime = performance.now();
          if (isSoftwareGl) {
            afterDraw(tick);
          } else {
            frameId = requestAnimationFrame(tick);
          }
        }
        return;
      }
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const stillMoving = advanceScene(performance.now());
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty || stillMoving || autoSpinRef.current || resetCamRef.current) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };
    requestRenderRef.current = requestRender;

    const onControlsChange = () => {
      if (!loopRunning) requestRender();
    };
    controls.addEventListener('change', onControlsChange);

    // Resize observer keeps viewport crisp across window resizes
    const handleResize = () => {
      if (disposed) return;
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    // Initial frame draw
    lastTime = performance.now();
    requestRender();

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      rigRef.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      rig.dispose();
      textures.dispose();
      deckTex.dispose();
      floorShadowTex.dispose();
      showroomFloorGeo.dispose();
      showroomFloorMat.dispose();
      outerFloorRingGeo.dispose();
      outerFloorRingMat.dispose();
      turntableShadowGeo.dispose();
      turntableShadowMat.dispose();
      staticBaseGeo.dispose();
      pedestalMat.dispose();
      glowRingGeo.dispose();
      glowRingMat.dispose();
      plateGeo.dispose();
      plateSideMat.dispose();
      plateTopMat.dispose();
      rimBevelGeo.dispose();
      rimBevelMat.dispose();
      buggyContactGeo.dispose();
      buggyContactMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      className="safe-overlay-pad pointer-events-auto fixed inset-0 z-40 flex flex-col justify-between bg-[#130f0c]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ride-showroom-heading"
    >
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Fallback message if WebGL fails or loses context */}
      {(initError || webglLost) && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6 text-center">
          <div
            className="max-w-sm rounded-2xl border p-6"
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.94)',
              borderColor: 'rgba(255, 224, 184, 0.24)',
            }}
          >
            <h3 className="font-display text-xl font-bold text-amber-50">
              {activeVehicle.name}
            </h3>
            <p className="mt-2 text-sm text-amber-100/75">
              {initError || 'WebGL context was interrupted. Waiting to restore the 3D showroom.'}
            </p>
          </div>
        </div>
      )}

      {/* Subtle top & bottom gradient scrims keeping the center buggy 100% clear */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-32"
        style={{
          background: 'linear-gradient(to bottom, rgba(16, 11, 8, 0.85), rgba(16, 11, 8, 0))',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44"
        style={{
          background: 'linear-gradient(to top, rgba(16, 11, 8, 0.92), rgba(16, 11, 8, 0))',
        }}
      />

      {/* Top Bar */}
      <div className="relative z-10 flex items-start justify-between gap-3 sm:gap-4">
        <div className="pointer-events-none min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium tracking-wide text-amber-200/75 sm:text-xs">
            <span>Ride / Vehicles</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Car #{activeVehicle.number}</span>
            <span aria-hidden="true">·</span>
            <span>{activeVehicle.category}</span>
          </div>
          <h2
            id="ride-showroom-heading"
            className="mt-0.5 font-display text-[clamp(1.25rem,4vw,2.25rem)] font-bold tracking-tight text-amber-50 sm:mt-1"
          >
            <span className="mr-2 text-amber-400 tabular-nums sm:mr-2.5">#{activeVehicle.number}</span>
            {activeVehicle.name}
          </h2>
          <p className="mt-0.5 max-w-md text-[11px] text-amber-100/70 sm:mt-1.5 sm:text-sm [@media(max-height:520px)]:hidden">
            {activeVehicle.description}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rally-btn-secondary flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl px-4 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          <ArrowLeft className="h-4 w-4 text-amber-300" />
          <span>Back</span>
        </button>
      </div>

      {/* Unified Bottom Control Dock */}
      <div className="relative z-10 flex flex-col items-center gap-1.5 sm:gap-2.5">
        <div className="pointer-events-none text-[10px] font-medium tracking-wide text-amber-100/60 sm:text-xs [@media(max-height:430px)]:hidden">
          Drag to rotate 360° · Scroll to zoom
        </div>

        <div
          className="flex w-full max-w-4xl flex-col gap-3 rounded-2xl border p-3.5 shadow-[0_20px_60px_rgba(0,0,0,0.68)] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-4"
          style={{
            backgroundColor: 'rgba(18, 12, 8, 0.9)',
            borderColor: 'rgba(255, 224, 184, 0.22)',
          }}
        >
          {/* Vehicle Slot Selector (#1 Redline Buggy) */}
          <div className="flex items-center gap-2.5 overflow-x-auto sm:shrink-0">
            {VEHICLE_CATALOG.map((car, idx) => {
              const selected = idx === selectedIndex;
              return (
                <button
                  key={car.id}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  aria-pressed={selected}
                  className="flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 text-left transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
                  style={{
                    backgroundColor: selected
                      ? 'rgba(245, 158, 11, 0.16)'
                      : 'rgba(255, 255, 255, 0.04)',
                    borderColor: selected
                      ? 'rgba(251, 191, 36, 0.65)'
                      : 'rgba(255, 224, 184, 0.16)',
                  }}
                >
                  <span className="font-display text-lg font-bold text-amber-400 tabular-nums">
                    0{car.number}
                  </span>
                  <span className="flex flex-col leading-tight">
                    <span className="font-display text-sm font-bold text-amber-50">
                      {car.name}
                    </span>
                    <span className="text-[11px] text-amber-100/65">
                      {modelTier === car.modelTier ? 'Selected' : 'Available'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Paint Swatches */}
          {activeVehicle.supportsCustomPaint && (
            <div
              ref={customPickerWrapRef}
              className="relative flex items-center gap-2 border-t border-amber-200/10 pt-2.5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4"
            >
              {PLAYER_LIVERIES.map((livery) => {
                const active = livery.id === liveryId;
                return (
                  <button
                    key={livery.id}
                    type="button"
                    onClick={() => {
                      setShowCustomPicker(false);
                      onSelectLivery(livery.id);
                    }}
                    title={livery.name}
                    aria-label={`Select ${livery.name} paint`}
                    aria-pressed={active}
                    className="h-7 w-7 shrink-0 cursor-pointer rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-400"
                    style={{
                      backgroundColor: livery.body,
                      borderColor: active ? '#fef3c7' : 'rgba(255,255,255,0.28)',
                      transform: active ? 'scale(1.12)' : 'scale(1)',
                    }}
                  />
                );
              })}
              <button
                type="button"
                onClick={() => {
                  onSelectLivery(CUSTOM_LIVERY_ID);
                  setShowCustomPicker((prev) =>
                    liveryId === CUSTOM_LIVERY_ID ? !prev : true
                  );
                }}
                title="Custom Paint"
                aria-label="Select Custom paint"
                aria-pressed={liveryId === CUSTOM_LIVERY_ID}
                className="h-7 w-7 shrink-0 cursor-pointer rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-400"
                style={{
                  background:
                    liveryId === CUSTOM_LIVERY_ID
                      ? customColor
                      : 'conic-gradient(#ff3b30, #ff9500, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff3b30)',
                  borderColor:
                    liveryId === CUSTOM_LIVERY_ID ? '#fef3c7' : 'rgba(255,255,255,0.28)',
                  transform: liveryId === CUSTOM_LIVERY_ID ? 'scale(1.12)' : 'scale(1)',
                }}
              />
              {showCustomPicker && (
                <div className="absolute bottom-11 left-0 z-50 sm:left-auto sm:right-0">
                  <CustomPaintPicker
                    color={customColor}
                    onChange={onSelectCustomColor}
                  />
                </div>
              )}
            </div>
          )}

          {/* Turntable & Select Actions */}
          <div className="flex items-center justify-end gap-2 border-t border-amber-200/10 pt-2.5 sm:shrink-0 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
            <button
              type="button"
              onClick={() => setAutoSpin((prev) => !prev)}
              aria-pressed={autoSpin}
              aria-label={autoSpin ? 'Pause turntable spin' : 'Resume turntable spin'}
              className="rally-btn-secondary flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              {autoSpin ? (
                <Pause className="h-3.5 w-3.5 text-amber-300" />
              ) : (
                <Play className="h-3.5 w-3.5 text-amber-300" />
              )}
              <span>{autoSpin ? 'Pause' : 'Spin'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset camera view"
              className="rally-btn-secondary flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-amber-400"
              title="Reset view"
            >
              <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectVehicle(activeVehicle.modelTier);
                onClose();
              }}
              className="rally-btn-primary flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-4 font-display text-xs font-bold tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-200"
            >
              <Check className="h-4 w-4" />
              <span>{isEquipped ? 'Selected' : 'Select Ride'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
