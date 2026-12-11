import * as THREE from "three";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const ui = {
  scene: document.querySelector("#scene"),
  loading: document.querySelector("#loading"),
  error: document.querySelector("#error-message"),
  startScreen: document.querySelector("#start-screen"),
  playButton: document.querySelector("#play-button"),
  pause: document.querySelector("#pause-indicator"),
  controlsHint: document.querySelector(".controls-hint"),
  speed: document.querySelector("#speed"),
  speedFill: document.querySelector("#speed-fill"),
  movement: document.querySelector("#movement-state"),
  stamina: document.querySelector("#stamina-value"),
  staminaFill: document.querySelector("#stamina-fill"),
  health: document.querySelector("#health-value"),
  healthFill: document.querySelector("#health-fill"),
  fps: document.querySelector("#fps-value"),
  coordinates: document.querySelector("#coordinates"),
  sound: document.querySelector("#sound-toggle"),
};

const settings = {
  walkSpeed: 5.2,
  sprintSpeed: 9.1,
  crouchSpeed: 2.2,
  acceleration: 25,
  gravity: 22,
  jumpSpeed: 8.2,
  sprintDrain: 27,
  staminaRecovery: 18,
};

const clock = new THREE.Clock();
const scene = new THREE.Scene();
scene.background = new THREE.Color("#b5d4dd");
scene.fog = new THREE.Fog("#c8d1c5", 72, 196);

const camera = new THREE.PerspectiveCamera(67, 1, 0.1, 240);
camera.position.set(0, 3.2, 8);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
  alpha: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.05));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
ui.scene.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight("#e5f1fb", "#70614a", 1.05));
const sunlight = new THREE.DirectionalLight("#ffe4bf", 2.35);
sunlight.position.set(-32, 54, 28);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(512, 512);
sunlight.shadow.camera.left = -40;
sunlight.shadow.camera.right = 40;
sunlight.shadow.camera.top = 40;
sunlight.shadow.camera.bottom = -40;
sunlight.shadow.camera.near = 1;
sunlight.shadow.camera.far = 120;
sunlight.shadow.bias = -0.00018;
sunlight.shadow.normalBias = 0.025;
sunlight.shadow.radius = 3;
scene.add(sunlight);
sunlight.target.position.set(0, 0, 0);
scene.add(sunlight.target);

const materials = {
  grass: new THREE.MeshStandardMaterial({ color: "#81916a", roughness: 1 }),
  path: new THREE.MeshStandardMaterial({ color: "#aa987b", roughness: 0.96 }),
  water: new THREE.MeshPhysicalMaterial({
    color: "#6d9691",
    roughness: 0.23,
    metalness: 0.04,
    clearcoat: 0.7,
    clearcoatRoughness: 0.22,
  }),
  bark: new THREE.MeshStandardMaterial({ color: "#614833", roughness: 1 }),
  leaf: new THREE.MeshStandardMaterial({ color: "#526c42", roughness: 0.94 }),
  leafLight: new THREE.MeshStandardMaterial({ color: "#708054", roughness: 0.94 }),
  stone: new THREE.MeshStandardMaterial({ color: "#8a8679", roughness: 0.96 }),
  flower: new THREE.MeshStandardMaterial({ color: "#e7dcb6", roughness: 0.92 }),
};

const keys = new Set();
const colliders = [];
const player = {
  position: new THREE.Vector3(0, 0, 0),
  velocity: new THREE.Vector3(),
  verticalVelocity: 0,
  yaw: 0,
  pitch: -0.08,
  health: 100,
  stamina: 100,
  grounded: true,
  crouched: false,
  sprinting: false,
  moving: false,
  jumpBuffer: 0,
  coyoteTime: 0.14,
  walkTime: 0,
};

let pointerLocked = false;
let gameStarted = false;
let audioContext = null;
let lastFpsUpdate = 0;
let frameCount = 0;
let seed = 0;
const instanceTransform = new THREE.Object3D();
const windUniforms = [];
const terrainGeometrySettings = {
  pondX: -26,
  pondZ: -18,
  pondWidth: 10.2,
  pondDepth: 7.1,
  pondLevel: -0.65,
};

function random() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

function terrainHeightAt(x, z) {
  const rolling =
    Math.sin(x * 0.079 + z * 0.033) * 0.28 +
    Math.cos(z * 0.105 - x * 0.047) * 0.17 +
    Math.sin((x + z) * 0.034 + 0.8) * 0.38;
  const pondDistance = Math.hypot(
    (x - terrainGeometrySettings.pondX) / terrainGeometrySettings.pondWidth,
    (z - terrainGeometrySettings.pondZ) / terrainGeometrySettings.pondDepth,
  );
  const pondBlend = THREE.MathUtils.smoothstep(pondDistance, 0.45, 1.15);
  return rolling + terrainGeometrySettings.pondLevel * (1 - pondBlend);
}

async function loadNaturalAsset(modelPath, materialPath, height, foliage = false) {
  const [modelResponse, materialResponse] = await Promise.all([
    fetch(modelPath),
    fetch(materialPath),
  ]);
  if (!modelResponse.ok) throw new Error(`3D-Modell konnte nicht geladen werden: ${modelPath}`);
  if (!materialResponse.ok) throw new Error(`Oberfläche konnte nicht geladen werden: ${materialPath}`);

  const materialUrl = new URL(materialPath, window.location.href);
  const materialLoader = new MTLLoader();
  materialLoader.setResourcePath(new URL(".", materialUrl).href);
  const materialCreator = materialLoader.parse(await materialResponse.text(), new URL(".", materialUrl).href);
  materialCreator.preload();

  const root = new OBJLoader()
    .setMaterials(materialCreator)
    .parse(await modelResponse.text());
  root.updateMatrixWorld(true);

  const materialCache = new Map();
  const sourceParts = [];
  const bounds = new THREE.Box3();
  root.traverse((child) => {
    if (!child.isMesh) return;
    let geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
    if (foliage) {
      const smoothGeometry = geometry.clone();
      smoothGeometry.deleteAttribute("normal");
      smoothGeometry.deleteAttribute("uv");
      const uniqueVertices = mergeVertices(smoothGeometry, 1e-4);
      uniqueVertices.computeVertexNormals();
      const averagedNormals = new Map();
      const uniquePositions = uniqueVertices.getAttribute("position");
      const smoothNormals = uniqueVertices.getAttribute("normal");
      for (let i = 0; i < uniquePositions.count; i += 1) {
        const key = [
          uniquePositions.getX(i).toFixed(4),
          uniquePositions.getY(i).toFixed(4),
          uniquePositions.getZ(i).toFixed(4),
        ].join(",");
        averagedNormals.set(key, [smoothNormals.getX(i), smoothNormals.getY(i), smoothNormals.getZ(i)]);
      }
      uniqueVertices.dispose();
      smoothGeometry.dispose();

      const positions = geometry.getAttribute("position");
      const normals = new Float32Array(positions.count * 3);
      for (let i = 0; i < positions.count; i += 1) {
        const key = [
          positions.getX(i).toFixed(4),
          positions.getY(i).toFixed(4),
          positions.getZ(i).toFixed(4),
        ].join(",");
        const normal = averagedNormals.get(key);
        if (normal) normals.set(normal, i * 3);
      }
      geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    }
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox);

    const convertMaterial = (source) => {
      if (materialCache.has(source)) return materialCache.get(source);
      const standard = new THREE.MeshStandardMaterial({
        name: source.name,
        color: source.color?.clone() ?? new THREE.Color("#758466"),
        map: source.map ?? null,
        alphaMap: source.alphaMap ?? null,
        transparent: source.transparent ?? false,
        opacity: source.opacity ?? 1,
        alphaTest: source.alphaTest ?? 0,
        side: foliage ? THREE.DoubleSide : THREE.FrontSide,
        roughness: foliage ? 0.92 : 0.95,
        metalness: 0,
        flatShading: Boolean(child.geometry.attributes.normal?.count < 12),
      });
      if (foliage && /leaves/i.test(source.name)) {
        standard.color.set(source.name.startsWith("Cedar") ? "#87986a" : "#759151");
      }
      if (foliage && /wood|bark/i.test(source.name)) standard.map = naturalTextures.bark;
      if (foliage && /leaves/i.test(source.name)) {
        standard.onBeforeCompile = (shader) => {
          shader.uniforms.windTime = { value: 0 };
          windUniforms.push(shader.uniforms.windTime);
          shader.vertexShader = shader.vertexShader.replace(
            "#include <common>",
            "#include <common>\nuniform float windTime;",
          );
          shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            transformed.x += sin(windTime * 0.72 + transformed.y * 1.35) * smoothstep(0.7, 5.5, transformed.y) * 0.07;
            transformed.z += cos(windTime * 0.5 + transformed.y * 1.15) * smoothstep(1.2, 6.0, transformed.y) * 0.035;`,
          );
        };
        standard.customProgramCacheKey = () => "fieldrun-foliage-wind";
      }
      standard.needsUpdate = true;
      materialCache.set(source, standard);
      return standard;
    };

    const meshMaterials = Array.isArray(child.material)
      ? child.material.map(convertMaterial)
      : convertMaterial(child.material);
    sourceParts.push({ geometry, material: meshMaterials });
  });

  if (sourceParts.length === 0 || !Number.isFinite(bounds.min.y)) {
    throw new Error(`Das 3D-Modell enthält keine lesbare Geometrie: ${modelPath}`);
  }

  const modelHeight = bounds.max.y - bounds.min.y;
  if (modelHeight <= 0) throw new Error(`Das 3D-Modell hat keine gültige Höhe: ${modelPath}`);
  const scale = height / modelHeight;
  const normalization = new THREE.Matrix4()
    .makeTranslation(-((bounds.min.x + bounds.max.x) * scale) / 2, -bounds.min.y * scale, -((bounds.min.z + bounds.max.z) * scale) / 2)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  return {
    parts: sourceParts.map((part) => {
      part.geometry.applyMatrix4(normalization);
      part.geometry.computeBoundingSphere();
      return part;
    }),
  };
}

async function loadNaturalAssets() {
  const props = "./assets/models/props/";
  naturalTextures.bark = new THREE.CanvasTexture(createBarkTexture());
  naturalTextures.bark.colorSpace = THREE.SRGBColorSpace;
  const [cedar, pine, oak, ash, smallRock, broadRock] = await Promise.all([
    loadNaturalAsset(`${props}Prop_Decorative_Tree_Cedar_2%20(6).obj`, `${props}Prop_Decorative_Tree_Cedar_2%20(5).mtl`, 5.4, true),
    loadNaturalAsset(`${props}Prop_Decorative_Tree_Cedar_3%20(8).obj`, `${props}Prop_Decorative_Tree_Cedar_3%20(7).mtl`, 6.7, true),
    loadNaturalAsset(`${props}Prop_Decorative_Tree_Elm_5.obj`, `${props}Prop_Decorative_Tree_Elm_4.mtl`, 7.3, true),
    loadNaturalAsset(`${props}Prop_Decorative_Tree_Elm_7.obj`, `${props}Prop_Decorative_Tree_Elm_6.mtl`, 8.2, true),
    loadNaturalAsset(`${props}Prop_Decorative_Rock_2.obj`, `${props}Prop_Decorative_Rock_1.mtl`, 1.0),
    loadNaturalAsset(`${props}Prop_Decorative_Rock_3.obj`, `${props}Prop_Decorative_Rock_2.mtl`, 1.0),
  ]);
  return {
    trees: [
      createModelBatch(cedar, 100),
      createModelBatch(pine, 100),
      createModelBatch(oak, 100),
      createModelBatch(ash, 100),
    ],
    rocks: [createModelBatch(smallRock, 100), createModelBatch(broadRock, 100)],
  };
}

const naturalTextures = { bark: null };

function createModelBatch(model, capacity) {
  const batch = { meshes: [], index: 0 };
  for (const part of model.parts) {
    const partMaterials = Array.isArray(part.material) ? part.material : [part.material];
    const isFoliage =
      /leav/i.test(part.name ?? "") || partMaterials.some((material) => /leav/i.test(material.name ?? ""));
    const meshes = partMaterials.map((material, index) => {
      const geometry = part.geometry.clone();
      if (Array.isArray(part.material) && part.geometry.groups[index]) {
        geometry.clearGroups();
        const group = part.geometry.groups[index];
        geometry.addGroup(group.start, group.count, 0);
      }
      const instanceMaterial = isFoliage ? material.clone() : material;
      if (isFoliage) {
        addNaturalFoliageDetail(geometry);
        instanceMaterial.vertexColors = true;
      }
      const mesh = new THREE.InstancedMesh(geometry, instanceMaterial, capacity);
      mesh.castShadow = !isFoliage;
      mesh.receiveShadow = !isFoliage;
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      scene.add(mesh);
      return mesh;
    });
    batch.meshes.push(...meshes);
  }
  return batch;
}

function addNaturalFoliageDetail(geometry) {
  const positions = geometry.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  geometry.computeBoundingBox();
  const center = geometry.boundingBox.getCenter(new THREE.Vector3());
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const wave =
      Math.sin(x * 7.3 + y * 3.1 + z * 5.7) * 0.6 +
      Math.sin(x * 3.9 - y * 6.2 + z * 8.1) * 0.4;
    positions.setXYZ(
      i,
      center.x + (x - center.x) * (1 + wave * 0.11),
      y + wave * 0.05,
      center.z + (z - center.z) * (1 + wave * 0.12),
    );
    const shade = 0.9 + wave * 0.13;
    colors[i * 3] = shade * 0.94;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade * 0.82;
  }
  geometry.attributes.position.needsUpdate = true;
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

function addNaturalModel(batch, x, y, z, scale, tint) {
  const index = batch.index++;
  instanceTransform.position.set(x, y, z);
  instanceTransform.rotation.set(0, random() * Math.PI * 2, 0);
  instanceTransform.scale.setScalar(scale);
  instanceTransform.updateMatrix();
  const shade = new THREE.Color().setRGB(
    tint[0] * (0.89 + random() * 0.2),
    tint[1] * (0.89 + random() * 0.2),
    tint[2] * (0.89 + random() * 0.2),
  );
  for (const mesh of batch.meshes) {
    mesh.setMatrixAt(index, instanceTransform.matrix);
    mesh.setColorAt(index, shade);
  }
}

function finishModelBatch(batch) {
  for (const mesh of batch.meshes) {
    mesh.count = batch.index;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

function makeMesh(geometry, material, position, options = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(position);
  mesh.castShadow = options.castShadow ?? true;
  mesh.receiveShadow = options.receiveShadow ?? false;
  if (options.scale) mesh.scale.copy(options.scale);
  if (options.rotation) mesh.rotation.set(...options.rotation);
  scene.add(mesh);
  return mesh;
}

function addTree(x, z, scale, trees, groundHeight) {
  const treeRoll = random();
  const treeIndex = treeRoll < 0.14 ? 0 : treeRoll < 0.3 ? 1 : treeRoll < 0.65 ? 2 : 3;
  const tree = trees[treeIndex];
  addNaturalModel(tree, x, groundHeight, z, scale, [0.96, 1, 0.93]);
  if (Math.hypot(x - player.position.x, z - player.position.z) > 5.5) {
    colliders.push({ x, z, radius: 0.36 * scale });
  }
}

function addRock(x, z, scale, rocks, groundHeight) {
  const rock = rocks[Math.floor(random() * rocks.length)];
  const variation = 0.82 + random() * 0.34;
  addNaturalModel(rock, x, groundHeight - 0.08 * scale, z, scale * variation, [1, 0.99, 0.95]);
  colliders.push({ x, z, radius: 0.48 * scale * variation });
}

function addFlower(x, z, scale, flowers, groundHeight) {
  instanceTransform.position.set(x, groundHeight + 0.28 * scale, z);
  instanceTransform.rotation.set(0, random() * Math.PI, 0);
  instanceTransform.scale.set(scale, scale * 0.45, scale);
  instanceTransform.updateMatrix();
  flowers.mesh.setMatrixAt(flowers.index, instanceTransform.matrix);
  const color = new THREE.Color().setHSL(0.1 + random() * 0.16, 0.34 + random() * 0.32, 0.63 + random() * 0.14);
  flowers.mesh.setColorAt(flowers.index, color);
  flowers.index += 1;
}

function createMap(map, natural) {
  seed = map.seed >>> 0;
  scene.background.set(map.skyColor);
  scene.fog.color.set(map.fogColor);
  scene.fog.near = map.fogNear;
  scene.fog.far = map.fogFar;

  const skyTexture = createSkyTexture();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(190, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTexture, side: THREE.BackSide, depthWrite: false }),
  );
  sky.frustumCulled = false;
  scene.add(sky);

  const environmentTexture = skyTexture.clone();
  environmentTexture.mapping = THREE.EquirectangularReflectionMapping;
  environmentTexture.needsUpdate = true;
  const environmentGenerator = new THREE.PMREMGenerator(renderer);
  environmentGenerator.compileEquirectangularShader();
  scene.environment = environmentGenerator.fromEquirectangular(environmentTexture).texture;
  scene.environmentIntensity = 0.48;
  environmentGenerator.dispose();

  const groundGeometry = new THREE.PlaneGeometry(map.size, map.size, 160, 160);
  const groundPositions = groundGeometry.getAttribute("position");
  for (let i = 0; i < groundPositions.count; i += 1) {
    groundPositions.setZ(i, terrainHeightAt(groundPositions.getX(i), -groundPositions.getY(i)));
  }
  groundPositions.needsUpdate = true;
  groundGeometry.computeVertexNormals();
  const ground = makeMesh(
    groundGeometry,
    new THREE.MeshStandardMaterial({
      color: map.grassColor,
      roughness: 1,
      metalness: 0,
    }),
    new THREE.Vector3(0, -0.015, 0),
    { castShadow: false, receiveShadow: true },
  );
  ground.rotation.x = -Math.PI / 2;

  const meadowTexture = new THREE.CanvasTexture(createGrassTexture());
  meadowTexture.wrapS = THREE.RepeatWrapping;
  meadowTexture.wrapT = THREE.RepeatWrapping;
  meadowTexture.repeat.set(map.size / 5.5, map.size / 5.5);
  meadowTexture.colorSpace = THREE.SRGBColorSpace;
  ground.material.map = meadowTexture;
  ground.material.color.set("#ffffff");
  ground.material.needsUpdate = true;

  const pathPoints = [
    new THREE.Vector3(-39, 0, 12),
    new THREE.Vector3(-31, 0, 6),
    new THREE.Vector3(-18, 0, 3),
    new THREE.Vector3(-6, 0, 6),
    new THREE.Vector3(5, 0, 12),
    new THREE.Vector3(16, 0, 16),
    new THREE.Vector3(28, 0, 12),
    new THREE.Vector3(36, 0, 3),
  ];
  const path = new THREE.CatmullRomCurve3(pathPoints);
  const pathSegments = path.getPoints(120);
  const pathPositions = new Float32Array(pathSegments.length * 2 * 3);
  const pathIndices = [];
  for (let i = 0; i < pathSegments.length; i += 1) {
    const point = pathSegments[i];
    point.y = terrainHeightAt(point.x, point.z) + 0.025;
    const tangent = path.getTangentAt(i / (pathSegments.length - 1));
    const offsetX = -tangent.z * 1.9;
    const offsetZ = tangent.x * 1.9;
    pathPositions.set(
      [point.x + offsetX, terrainHeightAt(point.x + offsetX, point.z + offsetZ) + 0.03, point.z + offsetZ],
      i * 6,
    );
    pathPositions.set(
      [point.x - offsetX, terrainHeightAt(point.x - offsetX, point.z - offsetZ) + 0.03, point.z - offsetZ],
      i * 6 + 3,
    );
    if (i < pathSegments.length - 1) {
      const current = i * 2;
      pathIndices.push(current, current + 1, current + 2, current + 1, current + 3, current + 2);
    }
  }
  const pathGeometry = new THREE.BufferGeometry();
  pathGeometry.setAttribute("position", new THREE.BufferAttribute(pathPositions, 3));
  pathGeometry.setIndex(pathIndices);
  pathGeometry.computeVertexNormals();
  const trail = makeMesh(
    pathGeometry,
    materials.path,
    new THREE.Vector3(0, 0, 0),
    { castShadow: false, receiveShadow: true },
  );
  trail.material.side = THREE.DoubleSide;

  const pond = makeMesh(
    new THREE.CircleGeometry(7.7, 64),
    materials.water,
    new THREE.Vector3(
      terrainGeometrySettings.pondX,
      terrainHeightAt(terrainGeometrySettings.pondX, terrainGeometrySettings.pondZ) + 0.13,
      terrainGeometrySettings.pondZ,
    ),
    { castShadow: false },
  );
  pond.rotation.x = -Math.PI / 2;
  pond.scale.set(1.28, 0.85, 1);
  pond.material.normalMap = createWaterNormalTexture();
  pond.material.normalScale.set(0.16, 0.16);
  pond.material.needsUpdate = true;
  colliders.push({ x: -26, z: -18, radiusX: 9.9, radiusZ: 6.6 });

  const flowers = {
    index: 0,
    mesh: new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 7, 5),
      materials.flower,
      map.flowerCount,
    ),
  };
  flowers.mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  scene.add(flowers.mesh);

  const grassMaterial = new THREE.MeshStandardMaterial({
      color: "#b5c48c",
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.95,
      metalness: 0,
    });
  grassMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = { value: 0 };
    windUniforms.push(shader.uniforms.windTime);
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      "#include <common>\nuniform float windTime;",
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      transformed.x += sin(windTime * 0.75 + instanceMatrix[3][0] * 0.21 + position.x * 7.0) * position.y * 0.09;
      transformed.z += cos(windTime * 0.58 + instanceMatrix[3][2] * 0.18 + position.x * 5.0) * position.y * 0.06;`,
    );
  };
  grassMaterial.customProgramCacheKey = () => "fieldrun-grass-wind";
  const grass = new THREE.InstancedMesh(
    createGrassTuftGeometry(),
    grassMaterial,
    map.grassCount,
  );
  grass.castShadow = false;
  grass.receiveShadow = false;
  grass.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  scene.add(grass);

  for (let i = 0; i < natural.rocks.length; i += 1) {
    natural.rocks[i].index = 0;
  }
  for (let i = 0; i < 30; i += 1) {
    const angle = random() * Math.PI * 2;
    const radius = 8.4 + random() * 2.4;
    const x = terrainGeometrySettings.pondX + Math.cos(angle) * radius * 1.1;
    const z = terrainGeometrySettings.pondZ + Math.sin(angle) * radius * 0.77;
    addRock(x, z, 0.3 + random() * 0.64, natural.rocks, terrainHeightAt(x, z));
  }

  for (let i = 0; i < map.treeCount; i += 1) {
    const x = (random() - 0.5) * 106;
    const z = (random() - 0.5) * 106;
    if (Math.hypot(x, z) < 14 || (x > -23 && x < -5 && z > -26 && z < -10)) {
      i -= 1;
      continue;
    }
    addTree(x, z, 0.68 + random() * 0.82, natural.trees, terrainHeightAt(x, z));
  }

  for (let i = 0; i < map.rockCount; i += 1) {
    const x = (random() - 0.5) * 94;
    const z = (random() - 0.5) * 94;
    if (Math.hypot(x, z) < 11 || (x > -36 && x < -16 && z > -28 && z < -8)) {
      i -= 1;
      continue;
    }
    addRock(x, z, 0.34 + random() * 0.75, natural.rocks, terrainHeightAt(x, z));
  }

  addGrassTuftInstances(grass, map.grassCount);

  for (let i = 0; i < map.flowerCount; i += 1) {
    const x = (random() - 0.5) * 92;
    const z = (random() - 0.5) * 92;
    if (Math.hypot(x, z) < 7 || Math.hypot(x + 26, z + 18) < 9.2) {
      i -= 1;
      continue;
    }
    addFlower(x, z, 0.9 + random() * 0.8, flowers, terrainHeightAt(x, z));
  }

  for (const batch of [...natural.trees, ...natural.rocks]) finishModelBatch(batch);
  for (const mesh of [flowers.mesh, grass]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  addSignpost(-4, terrainHeightAt(-4, 6));
  addSignpost(19, terrainHeightAt(19, 13));
  addLantern(1.1, 8, terrainHeightAt(1.1, 8));
  addLantern(15, 17, terrainHeightAt(15, 17));
}

function createSkyTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  const gradient = context.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, "#7098ad");
  gradient.addColorStop(0.45, "#a9c5cc");
  gradient.addColorStop(0.79, "#e2d9bf");
  gradient.addColorStop(1, "#c8c3a6");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 1024, 512);

  for (let cloud = 0; cloud < 26; cloud += 1) {
    const centerX = random() * 1024;
    const centerY = 76 + random() * 128;
    const cloudWidth = 75 + random() * 210;
    context.globalAlpha = 0.025 + random() * 0.055;
    for (let puff = 0; puff < 10; puff += 1) {
      context.fillStyle = random() > 0.62 ? "#ffffff" : "#eef4ed";
      context.beginPath();
      context.ellipse(
        centerX + (random() - 0.5) * cloudWidth,
        centerY + (random() - 0.5) * 28,
        cloudWidth * (0.12 + random() * 0.14),
        9 + random() * 18,
        random() * 0.12,
        0,
        Math.PI * 2,
      );
      context.fill();
    }
  }

  const sunGlow = context.createRadialGradient(718, 114, 7, 718, 114, 86);
  sunGlow.addColorStop(0, "rgba(255,244,204,.96)");
  sunGlow.addColorStop(0.14, "rgba(255,236,190,.7)");
  sunGlow.addColorStop(0.48, "rgba(255,228,188,.18)");
  sunGlow.addColorStop(1, "rgba(255,228,188,0)");
  context.globalAlpha = 1;
  context.fillStyle = sunGlow;
  context.fillRect(620, 16, 196, 196);
  context.fillStyle = "rgba(255,244,215,.94)";
  context.beginPath();
  context.arc(718, 114, 13, 0, Math.PI * 2);
  context.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createGrassTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  context.fillStyle = "#74825d";
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 220; i += 1) {
    const shade = random() > 0.5 ? "#87926a" : "#697b57";
    context.globalAlpha = 0.045 + random() * 0.09;
    context.fillStyle = shade;
    context.beginPath();
    context.ellipse(random() * 512, random() * 512, 5 + random() * 26, 4 + random() * 15, random() * 6.3, 0, Math.PI * 2);
    context.fill();
  }
  for (let i = 0; i < 4200; i += 1) {
    const value = 93 + random() * 85;
    context.globalAlpha = 0.14 + random() * 0.25;
    context.strokeStyle = `rgb(${value * 0.7}, ${value * 0.83}, ${value * 0.59})`;
    context.lineWidth = 0.45 + random() * 1.05;
    const x = random() * 512;
    const y = random() * 512;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(x + (random() - 0.5) * 5, y - 3, x + (random() - 0.5) * 10, y - 3 - random() * 8);
    context.stroke();
  }
  context.globalAlpha = 1;
  return canvas;
}

function createBarkTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  context.fillStyle = "#e1c49b";
  context.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 210; i += 1) {
    context.globalAlpha = 0.08 + random() * 0.3;
    context.strokeStyle = random() > 0.55 ? "#704e36" : "#f1dfbf";
    context.lineWidth = 0.7 + random() * 3.2;
    const x = random() * 128;
    const y = random() * 256;
    context.beginPath();
    context.moveTo(x, y);
    context.bezierCurveTo(x + (random() - 0.5) * 11, y + 38, x + (random() - 0.5) * 8, y + 69, x + (random() - 0.5) * 12, y + 113);
    context.stroke();
  }
  context.globalAlpha = 1;
  return canvas;
}

function createGrassTuftGeometry() {
  const positions = [];
  const colors = [];
  const indices = [];
  const bladeCount = 5;

  for (let blade = 0; blade < bladeCount; blade += 1) {
    const angle = (blade / bladeCount) * Math.PI * 2 + random() * 0.6;
    const length = 0.2 + random() * 0.27;
    const width = 0.035 + random() * 0.025;
    const bend = 0.045 + random() * 0.1;
    const sideX = Math.cos(angle) * width;
    const sideZ = Math.sin(angle) * width;
    const leanX = Math.sin(angle) * bend;
    const leanZ = Math.cos(angle) * bend;
    const offsetX = Math.cos(angle) * 0.035;
    const offsetZ = Math.sin(angle) * 0.035;
    const start = positions.length / 3;
    positions.push(
      offsetX - sideX, 0, offsetZ - sideZ,
      offsetX + sideX, 0, offsetZ + sideZ,
      offsetX + leanX * 0.38, length * 0.55, offsetZ + leanZ * 0.38,
      offsetX + leanX, length, offsetZ + leanZ,
    );
    const shade = new THREE.Color().setHSL(0.2 + random() * 0.055, 0.22 + random() * 0.24, 0.32 + random() * 0.23);
    for (let vertex = 0; vertex < 4; vertex += 1) {
      const brightness = vertex < 2 ? 0.88 : 1.04;
      colors.push(shade.r * brightness, shade.g * brightness, shade.b * brightness);
    }
    indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createWaterNormalTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  const image = context.createImageData(128, 128);
  for (let y = 0; y < 128; y += 1) {
    for (let x = 0; x < 128; x += 1) {
      const offset = (y * 128 + x) * 4;
      const wave =
        Math.sin(x * 0.17 + Math.cos(y * 0.11) * 2.2) *
        Math.cos(y * 0.15 + Math.sin(x * 0.08) * 1.7);
      const strength = Math.round(112 + wave * 20);
      image.data[offset] = strength;
      image.data[offset + 1] = strength;
      image.data[offset + 2] = 255;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  return texture;
}

function addGrassTuftInstances(grass, count) {
  for (let i = 0; i < count; i += 1) {
    const x = (random() - 0.5) * 100;
    const z = (random() - 0.5) * 100;
    if (Math.hypot(x, z) < 6.5 || Math.hypot(x + 26, z + 18) < 10.5) {
      i -= 1;
      continue;
    }
    instanceTransform.position.set(x, terrainHeightAt(x, z), z);
    instanceTransform.rotation.set(0, random() * Math.PI * 2, 0);
    instanceTransform.scale.setScalar(0.65 + random() * 1.7);
    instanceTransform.updateMatrix();
    grass.setMatrixAt(i, instanceTransform.matrix);
    grass.setColorAt(
      i,
      new THREE.Color().setHSL(0.19 + random() * 0.075, 0.24 + random() * 0.24, 0.41 + random() * 0.23),
    );
  }
}

function addSignpost(x, z, groundHeight = terrainHeightAt(x, z)) {
  const postMaterial = new THREE.MeshStandardMaterial({ color: "#63472e", roughness: 1 });
  const boardMaterial = new THREE.MeshStandardMaterial({ color: "#8c6844", roughness: 1 });
  makeMesh(
    new THREE.BoxGeometry(0.12, 1.85, 0.12),
    postMaterial,
    new THREE.Vector3(x, groundHeight + 0.9, z),
  );
  const board = makeMesh(
    new THREE.BoxGeometry(1.18, 0.39, 0.12),
    boardMaterial,
    new THREE.Vector3(x, groundHeight + 1.48, z),
  );
  board.rotation.y = Math.PI * 0.25;
}

function addLantern(x, z, groundHeight = terrainHeightAt(x, z)) {
  const postMaterial = new THREE.MeshStandardMaterial({ color: "#51483a", roughness: 0.8 });
  const warmLight = new THREE.PointLight("#ffd99c", 1.15, 7, 2);
  warmLight.position.set(x, groundHeight + 1.7, z);
  scene.add(warmLight);
  makeMesh(
    new THREE.CylinderGeometry(0.035, 0.045, 1.5, 6),
    postMaterial,
    new THREE.Vector3(x, groundHeight + 0.72, z),
  );
  makeMesh(
    new THREE.BoxGeometry(0.19, 0.25, 0.19),
    new THREE.MeshStandardMaterial({
      color: "#ffe2aa",
      emissive: "#efb96c",
      emissiveIntensity: 1.1,
      roughness: 0.35,
    }),
    new THREE.Vector3(x, groundHeight + 1.62, z),
  );
}

function createPlayer() {
  const root = new THREE.Group();
  scene.add(root);
  const character = new THREE.Group();
  root.add(character);

  const fabric = new THREE.MeshStandardMaterial({ color: "#354b43", roughness: 0.86 });
  const fabricLight = new THREE.MeshStandardMaterial({ color: "#587268", roughness: 0.8 });
  const pantsMaterial = new THREE.MeshStandardMaterial({ color: "#333b35", roughness: 0.95 });
  const skin = new THREE.MeshStandardMaterial({ color: "#d7aa82", roughness: 0.86 });
  const hair = new THREE.MeshStandardMaterial({ color: "#38332a", roughness: 1 });
  const boot = new THREE.MeshStandardMaterial({ color: "#42352d", roughness: 0.95 });
  const leather = new THREE.MeshStandardMaterial({ color: "#493d32", roughness: 0.96 });
  const detail = new THREE.MeshStandardMaterial({ color: "#c5a16b", roughness: 0.72, metalness: 0.14 });
  const eyes = new THREE.MeshStandardMaterial({ color: "#e5dacc", roughness: 0.66 });
  const iris = new THREE.MeshStandardMaterial({ color: "#526450", roughness: 0.72 });
  const pupil = new THREE.MeshStandardMaterial({ color: "#262c25", roughness: 0.66 });

  function part(geometry, material, position, parent = character) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const torso = part(new THREE.CapsuleGeometry(0.3, 0.58, 4, 8), fabric, [0, 1.26, 0]);
  part(new THREE.CapsuleGeometry(0.115, 0.54, 3, 7), fabricLight, [0, 1.28, 0.246]);
  part(new THREE.BoxGeometry(0.32, 0.14, 0.06), detail, [0, 1.32, 0.293]);
  part(new THREE.SphereGeometry(0.075, 8, 6), fabric, [0, 1.58, 0.16]);
  part(new THREE.SphereGeometry(0.088, 8, 6), fabricLight, [0, 1.68, 0]);
  part(new THREE.BoxGeometry(0.31, 0.48, 0.18), leather, [0, 1.24, -0.285]);
  part(new THREE.BoxGeometry(0.35, 0.11, 0.05), detail, [0, 1.14, 0.246]);
  part(new THREE.CylinderGeometry(0.125, 0.14, 0.18, 9), skin, [0, 1.82, 0]);
  const head = part(new THREE.SphereGeometry(0.24, 12, 10), skin, [0, 2.04, 0]);
  part(new THREE.SphereGeometry(0.247, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.54), hair, [0, 2.085, -0.018]);
  part(new THREE.SphereGeometry(0.085, 8, 6), hair, [-0.19, 2.045, -0.006]);
  part(new THREE.SphereGeometry(0.085, 8, 6), hair, [0.19, 2.045, -0.006]);
  for (const side of [-1, 1]) {
    part(new THREE.SphereGeometry(0.038, 8, 6), skin, [side * 0.23, 2.025, 0]);
    part(new THREE.SphereGeometry(0.034, 7, 5), eyes, [side * 0.086, 2.055, 0.202]);
    part(new THREE.SphereGeometry(0.02, 7, 5), iris, [side * 0.086, 2.054, 0.23]);
    part(new THREE.SphereGeometry(0.011, 6, 4), pupil, [side * 0.086, 2.053, 0.245]);
    part(new THREE.SphereGeometry(0.009, 5, 4), eyes, [side * 0.092 - 0.004, 2.062, 0.252]);
  }
  part(new THREE.SphereGeometry(0.044, 7, 5), skin, [0, 1.998, 0.222]);
  part(new THREE.SphereGeometry(0.054, 8, 5), hair, [0, 2.218, -0.066]);
  part(new THREE.SphereGeometry(0.115, 8, 5), hair, [0, 2.198, -0.006]);
  part(new THREE.BoxGeometry(0.08, 0.1, 0.28), leather, [-0.205, 1.3, -0.155]);
  part(new THREE.BoxGeometry(0.08, 0.1, 0.28), leather, [0.205, 1.3, -0.155]);
  part(new THREE.BoxGeometry(0.26, 0.12, 0.05), detail, [0, 0.91, 0.08]);

  const armPivots = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.36, 1.56, 0);
    character.add(pivot);
    part(new THREE.CapsuleGeometry(0.125, 0.35, 4, 8), fabric, [0, -0.22, 0], pivot);
    part(new THREE.CapsuleGeometry(0.084, 0.17, 3, 7), fabricLight, [0, -0.4, 0], pivot);
    part(new THREE.SphereGeometry(0.084, 9, 7), skin, [0, -0.49, 0.01], pivot);
    armPivots.push(pivot);
  }

  const legPivots = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.15, 0.88, 0);
    character.add(pivot);
    part(new THREE.CapsuleGeometry(0.142, 0.36, 4, 8), pantsMaterial, [0, -0.22, 0], pivot);
    part(new THREE.SphereGeometry(0.138, 9, 7), pantsMaterial, [0, -0.41, 0.014], pivot);
    part(new THREE.BoxGeometry(0.235, 0.14, 0.375), boot, [0, -0.58, 0.082], pivot);
    part(new THREE.BoxGeometry(0.238, 0.052, 0.18), detail, [0, -0.532, 0.108], pivot);
    legPivots.push(pivot);
  }

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.58, 24),
    new THREE.MeshBasicMaterial({ color: "#20251d", transparent: true, opacity: 0.1, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  shadow.scale.set(0.9, 1.5, 1);
  root.add(shadow);

  return { root, character, torso, head, armPivots, legPivots, shadow };
}

function resolveCollisions(nextX, nextZ) {
  const radius = 0.38;
  const limit = 57;
  nextX = THREE.MathUtils.clamp(nextX, -limit, limit);
  nextZ = THREE.MathUtils.clamp(nextZ, -limit, limit);
  for (const obstacle of colliders) {
    const dx = nextX - obstacle.x;
    const dz = nextZ - obstacle.z;
    if (obstacle.radiusX && obstacle.radiusZ) {
      const normalizedDistance = Math.hypot(dx / (obstacle.radiusX + radius), dz / (obstacle.radiusZ + radius));
      if (normalizedDistance < 1) {
        nextX = obstacle.x + (dx / (normalizedDistance || 1)) * (obstacle.radiusX + radius);
        nextZ = obstacle.z + (dz / (normalizedDistance || 1)) * (obstacle.radiusZ + radius);
      }
    } else {
      const minDistance = radius + obstacle.radius;
      const distanceSquared = dx * dx + dz * dz;
      if (distanceSquared < minDistance * minDistance) {
        const distance = Math.sqrt(distanceSquared) || 0.001;
        const push = minDistance - distance;
        nextX += (dx / distance) * push;
        nextZ += (dz / distance) * push;
      }
    }
  }
  return {
    x: THREE.MathUtils.clamp(nextX, -limit, limit),
    z: THREE.MathUtils.clamp(nextZ, -limit, limit),
  };
}

const character = createPlayer();
character.root.rotation.y = player.yaw + Math.PI;

function movePlayer(delta) {
  const forwardInput = Number(keys.has("KeyW") || keys.has("ArrowUp")) - Number(keys.has("KeyS") || keys.has("ArrowDown"));
  const strafeInput = Number(keys.has("KeyD") || keys.has("ArrowRight")) - Number(keys.has("KeyA") || keys.has("ArrowLeft"));
  const inputLength = Math.hypot(forwardInput, strafeInput);
  player.moving = inputLength > 0;
  player.crouched = keys.has("KeyC") || keys.has("ControlLeft") || keys.has("ControlRight");
  player.sprinting =
    !player.crouched &&
    player.stamina > 0.5 &&
    (keys.has("ShiftLeft") || keys.has("ShiftRight")) &&
    forwardInput > 0 &&
    player.moving;
  player.coyoteTime = player.grounded ? 0.14 : Math.max(0, player.coyoteTime - delta);
  player.jumpBuffer = Math.max(0, player.jumpBuffer - delta);

  if (player.jumpBuffer > 0 && player.coyoteTime > 0 && !player.crouched) {
    player.verticalVelocity = settings.jumpSpeed;
    player.grounded = false;
    player.coyoteTime = 0;
    player.jumpBuffer = 0;
    playTone(235, 0.055, 0.035);
  }

  const normalizedForward = inputLength > 0 ? forwardInput / inputLength : 0;
  const normalizedStrafe = inputLength > 0 ? strafeInput / inputLength : 0;
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  const targetX = sin * normalizedForward + cos * normalizedStrafe;
  const targetZ = -cos * normalizedForward + sin * normalizedStrafe;
  const topSpeed = player.crouched
    ? settings.crouchSpeed
    : player.sprinting
      ? settings.sprintSpeed
      : settings.walkSpeed;
  const acceleration = player.moving ? settings.acceleration : settings.acceleration * 1.7;
  player.velocity.x = THREE.MathUtils.damp(player.velocity.x, targetX * topSpeed, acceleration, delta);
  player.velocity.z = THREE.MathUtils.damp(player.velocity.z, targetZ * topSpeed, acceleration, delta);

  if (player.sprinting) {
    player.stamina = Math.max(0, player.stamina - settings.sprintDrain * delta);
    if (player.stamina <= 0.5) player.sprinting = false;
  } else {
    player.stamina = Math.min(100, player.stamina + settings.staminaRecovery * delta);
  }

  const next = resolveCollisions(
    player.position.x + player.velocity.x * delta,
    player.position.z + player.velocity.z * delta,
  );
  player.position.x = next.x;
  player.position.z = next.z;
  const groundHeight = terrainHeightAt(player.position.x, player.position.z);

  if (!player.grounded) {
    player.verticalVelocity -= settings.gravity * delta;
    player.position.y += player.verticalVelocity * delta;
    if (player.position.y <= groundHeight) {
      player.position.y = groundHeight;
      if (player.verticalVelocity < -5) playTone(95, 0.08, 0.03);
      player.verticalVelocity = 0;
      player.grounded = true;
    }
  } else {
    player.position.y = groundHeight;
  }

  const horizontalSpeed = Math.hypot(player.velocity.x, player.velocity.z);
  player.walkTime += delta * (player.sprinting ? 12 : 8) * Math.min(horizontalSpeed / 4, 1.3);
  return horizontalSpeed;
}

function animateCharacter(speed, delta) {
  const gait = player.walkTime;
  const gaitStrength = player.grounded && player.moving ? Math.min(speed / 4.2, 1) : 0;
  const crouchBlend = THREE.MathUtils.damp(
    Number(character.character.userData.crouchBlend || 0),
    Number(player.crouched),
    13,
    delta,
  );
  character.character.userData.crouchBlend = crouchBlend;

  character.root.position.set(player.position.x, player.position.y, player.position.z);
  character.root.rotation.y = player.yaw + Math.PI;
  character.character.position.y = -0.34 * crouchBlend;
  character.character.scale.y = 1 - 0.19 * crouchBlend;
  character.torso.rotation.x = 0.12 + (player.sprinting ? 0.14 : 0) - 0.08 * crouchBlend;
  character.head.position.y = 2.04 - 0.22 * crouchBlend;

  character.legPivots[0].rotation.x = Math.sin(gait) * 0.68 * gaitStrength + 0.55 * crouchBlend;
  character.legPivots[1].rotation.x = -Math.sin(gait) * 0.68 * gaitStrength + 0.55 * crouchBlend;
  character.armPivots[0].rotation.x = -Math.sin(gait) * 0.52 * gaitStrength - 0.1;
  character.armPivots[1].rotation.x = Math.sin(gait) * 0.52 * gaitStrength - 0.1;

  const bob = Math.sin(gait * 2) * 0.035 * gaitStrength;
  const cameraTarget = new THREE.Vector3(
    player.position.x,
    player.position.y + (player.crouched ? 1.13 : 1.64) + bob,
    player.position.z,
  );
  const viewDistance = player.sprinting ? 5.7 : 6.3;
  const shoulder = new THREE.Vector3(
    cameraTarget.x - Math.sin(player.yaw) * viewDistance + Math.cos(player.yaw) * 0.42,
    cameraTarget.y + 2.1 + player.pitch * 2.6,
    cameraTarget.z + Math.cos(player.yaw) * viewDistance + Math.sin(player.yaw) * 0.42,
  );
  camera.position.copy(shoulder);
  const lookTarget = cameraTarget.clone();
  lookTarget.x += Math.sin(player.yaw) * 7;
  lookTarget.z -= Math.cos(player.yaw) * 7;
  lookTarget.y += player.pitch * 6;
  camera.lookAt(lookTarget);
  sunlight.position.x = player.position.x - 32;
  sunlight.position.z = player.position.z + 28;
  sunlight.target.position.x = player.position.x;
  sunlight.target.position.z = player.position.z;
  sunlight.target.updateMatrixWorld();
  camera.fov = THREE.MathUtils.damp(camera.fov, player.sprinting ? 73 : 67, 3, delta);
  camera.updateProjectionMatrix();
}

function updateHud(speed, delta) {
  const speedKmh = speed * 3.6;
  ui.speed.textContent = speedKmh.toFixed(1);
  ui.speedFill.style.width = `${Math.min(100, (speed / settings.sprintSpeed) * 100)}%`;
  ui.stamina.innerHTML = `${Math.round(player.stamina)}<span>%</span>`;
  ui.staminaFill.style.width = `${player.stamina}%`;
  ui.staminaFill.style.background = player.stamina < 20 ? "#ff8c70" : "";
  const health = THREE.MathUtils.clamp(player.health, 0, 100);
  ui.health.textContent = `${Math.round(health)}%`;
  ui.healthFill.style.width = `${health}%`;
  ui.healthFill.parentElement.setAttribute("aria-valuenow", health.toString());
  ui.healthFill.style.background = health <= 25 ? "#ff5e55" : "";
  ui.movement.textContent = !player.grounded
    ? "IN DER LUFT"
    : player.crouched
      ? "DUCKEN"
      : player.sprinting
        ? "SPRINT"
        : player.moving
          ? "GEHEN"
          : "BEREIT";
  ui.movement.style.color = player.sprinting ? "#bcff6a" : "";
  ui.coordinates.textContent = `${player.position.x.toFixed(1)} / ${player.position.z.toFixed(1)}`;

  frameCount += 1;
  lastFpsUpdate += delta;
  if (lastFpsUpdate >= 0.5) {
    const currentFps = Math.round(frameCount / lastFpsUpdate);
    ui.fps.textContent = currentFps.toString();
    const pixelRatio = renderer.getPixelRatio();
    if (currentFps < 48 && pixelRatio > 0.6) {
      renderer.setPixelRatio(Math.max(0.6, pixelRatio * 0.86));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    } else if (currentFps > 59 && pixelRatio < Math.min(window.devicePixelRatio || 1, 1.05)) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.05, pixelRatio * 1.08));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
    frameCount = 0;
    lastFpsUpdate = 0;
  }
}

function playTone(frequency, duration, volume) {
  if (!audioContext || ui.sound.dataset.muted === "true") return;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + duration);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start();
  oscillator.stop(audioContext.currentTime + duration);
}

function requestPointerLock() {
  if (gameStarted && document.pointerLockElement !== renderer.domElement) {
    try {
      const request = renderer.domElement.requestPointerLock();
      if (request && typeof request.catch === "function") {
        request.catch(activateMouseFallback);
      }
    } catch (error) {
      console.warn("Mausfang nicht verfügbar; verwende Maussteuerung ohne Pointer Lock.", error);
      activateMouseFallback();
    }
  }
}

function activateMouseFallback() {
  pointerLocked = true;
  ui.pause.hidden = true;
  document.body.style.cursor = "none";
}

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.05));
  renderer.setSize(width, height);
}

function animate() {
  const delta = Math.min(clock.getDelta(), 0.04);
  for (const uniform of windUniforms) uniform.value = clock.elapsedTime;
  if (materials.water.normalMap) {
    materials.water.normalMap.offset.x = (clock.elapsedTime * 0.012) % 1;
    materials.water.normalMap.offset.y = (clock.elapsedTime * -0.006) % 1;
  }
  if (gameStarted && pointerLocked) {
    const speed = movePlayer(delta);
    animateCharacter(speed, delta);
    updateHud(speed, delta);
  } else {
    character.root.rotation.y = player.yaw + Math.PI;
    const viewDistance = 6.3;
    camera.position.set(
      player.position.x - Math.sin(player.yaw) * viewDistance + Math.cos(player.yaw) * 0.42,
      player.position.y + 3.74 + player.pitch * 2.6,
      player.position.z + Math.cos(player.yaw) * viewDistance + Math.sin(player.yaw) * 0.42,
    );
    camera.lookAt(
      player.position.x + Math.sin(player.yaw) * 7,
      player.position.y + 1.64 + player.pitch * 6,
      player.position.z - Math.cos(player.yaw) * 7,
    );
    updateHud(0, delta);
  }
  renderer.render(scene, camera);
}

async function loadGame() {
  try {
    const response = await fetch("./assets/maps/meadow.json");
    if (!response.ok) throw new Error(`Map konnte nicht geladen werden (HTTP ${response.status}).`);
    const map = await response.json();
    if (
      !Number.isFinite(map.seed) ||
      !Number.isFinite(map.size) ||
      map.size < 40 ||
      !Number.isInteger(map.treeCount) ||
      map.treeCount < 0 ||
      map.treeCount > 300 ||
      !Number.isInteger(map.rockCount) ||
      map.rockCount < 0 ||
      map.rockCount > 300 ||
      !Number.isInteger(map.flowerCount) ||
      map.flowerCount < 0 ||
      map.flowerCount > 2000 ||
      !Number.isInteger(map.grassCount) ||
      map.grassCount < 0 ||
      map.grassCount > 6000 ||
      !Array.isArray(map.spawn) ||
      map.spawn.length !== 3 ||
      !map.spawn.every(Number.isFinite)
    ) {
      throw new Error("Die Map-Datei hat ungültige Einstellungen.");
    }
    const natural = await loadNaturalAssets();
    createMap(map, natural);
    player.position.set(map.spawn[0], terrainHeightAt(map.spawn[0], map.spawn[2]), map.spawn[2]);
    character.root.position.copy(player.position);
    ui.loading.classList.add("is-hidden");
  } catch (error) {
    ui.loading.classList.add("is-hidden");
    ui.error.hidden = false;
    ui.error.textContent = `Die Spielwelt konnte nicht geladen werden: ${error.message} Starte das Spiel mit scripts/start-game.ps1 und lade die Seite erneut.`;
    console.error(error);
  }
}

ui.playButton.addEventListener("click", () => {
  gameStarted = true;
  ui.startScreen.classList.add("is-hidden");
  audioContext ??= new AudioContext();
  audioContext.resume();
  requestPointerLock();
});

renderer.domElement.addEventListener("click", requestPointerLock);
document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === renderer.domElement;
  ui.pause.hidden = !gameStarted || pointerLocked;
  document.body.style.cursor = pointerLocked ? "none" : "";
  if (!pointerLocked) keys.clear();
});

document.addEventListener("mousemove", (event) => {
  if (!pointerLocked) return;
  player.yaw -= event.movementX * 0.0025;
  player.pitch = THREE.MathUtils.clamp(player.pitch - event.movementY * 0.0017, -0.48, 0.35);
});

document.addEventListener("keydown", (event) => {
  if (event.code === "Tab") {
    event.preventDefault();
    if (!event.repeat) {
      ui.controlsHint.hidden = !ui.controlsHint.hidden;
      ui.controlsHint.setAttribute("aria-hidden", String(ui.controlsHint.hidden));
    }
    return;
  }
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
    event.preventDefault();
  }
  keys.add(event.code);
  if (event.code === "Space" && !event.repeat) player.jumpBuffer = 0.14;
});

document.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("blur", () => keys.clear());
window.addEventListener("resize", onResize);
document.addEventListener("contextmenu", (event) => event.preventDefault());

ui.sound.addEventListener("click", () => {
  const muted = ui.sound.dataset.muted !== "true";
  ui.sound.dataset.muted = String(muted);
  ui.sound.setAttribute("aria-label", muted ? "Sound einschalten" : "Sound ausschalten");
  ui.sound.style.opacity = muted ? "0.5" : "1";
});

document.addEventListener("keydown", (event) => {
  if (event.code === "Escape" && gameStarted && pointerLocked) {
    if (document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock();
    } else {
      pointerLocked = false;
      ui.pause.hidden = false;
      document.body.style.cursor = "";
      keys.clear();
    }
    return;
  }
  if (event.code === "Enter" && !gameStarted) {
    ui.playButton.click();
    return;
  }
  if (event.code === "Enter" && gameStarted && !pointerLocked) requestPointerLock();
});

onResize();
renderer.setAnimationLoop(animate);
loadGame();
