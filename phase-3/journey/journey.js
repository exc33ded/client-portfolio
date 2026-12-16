/* Designed and built by Mohammed Sarim, https://github.com/exc33ded */
/* The walk down the mountain. One scroll, swipe or key press = one stop: he travels there, then the view holds still.
   World files in data/ come from Blender and blender/world/*.py. Blender axes (x, y forward, z up) become three's (x, z, -y).
   The text lives in index.html; here each <section> is stood up in the valley as a board. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { opening } from './opening.js';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';

const DATA = new URL('data/', import.meta.url).href, root = document.documentElement, $ = id => document.getElementById(id);
initForm();
if (root.classList.contains('live')) start().catch(e => { console.error(e); location.replace('?text' + location.hash); });   // no 3D: same content, plain page

function initForm() {
  const form = $('form'), said = $('said'), to = form.getAttribute('action').replace('mailto:', '');      // the address is set in index.html
  form.addEventListener('submit', e => {                       // no server behind this site: hand the finished message to the visitor's own email app
    e.preventDefault();
    const d = new FormData(form);
    location.href = `mailto:${to}?subject=${encodeURIComponent('Message from ' + d.get('name'))}&body=${encodeURIComponent(`${d.get('message')}\n\n${d.get('name')}\n${d.get('email')}`)}`;
    said.textContent = `Press send in your email app. If nothing opened, write to ${to}.`;
  });
}

async function start() {
  const direct = location.hash.length > 1; let intro = direct ? null : opening(); if (intro) await intro.settled;      // links to a stop go straight there; the opening is made when they climb up to it
  const { clamp, lerp, smoothstep } = THREE.MathUtils, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const coarse = matchMedia('(pointer: coarse)').matches;
  const light = coarse || (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
  const STEP = 60, PX = 1 / 240;                               // wheel travel for one stop; metres per CSS pixel on a board
  const SHARP = [0.55, 0.67, 0.8, 1, 1.25, 1.5];              // canvas pixels per CSS pixel; the machine is timed while loading and gets the best it can hold
  let tier = 4, dawn = 0, at = 0, ready = false;

  // ─── Renderer ───────────────────────────────────────────────────
  const renderer = new THREE.WebGLRenderer({ canvas: $('scene'), antialias: true, powerPreference: 'high-performance' });
  const info = renderer.getContext().getExtension('WEBGL_debug_renderer_info'), chip = info ? renderer.getContext().getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  const strong = !light && /NVIDIA|GeForce|RTX|Radeon.*(RX|Pro)|Apple M/i.test(chip);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const css = new CSS3DRenderer({ element: $('boards') });
  const scene = new THREE.Scene(), signs = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);
  scene.fog = new THREE.FogExp2(0xffffff, 0.004);
  const lost = () => { if (Date.now() - (sessionStorage.lost || 0) > 60000) { sessionStorage.lost = Date.now(); location.reload(); } else location.replace('?text' + location.hash); }; $('scene').addEventListener('webglcontextlost', lost);

  // ─── Load ───────────────────────────────────────────────────────
  const cue = $('cue'), total = 19; let got = 0;
  const count = p => p.then(r => { cue.textContent = `Getting the mountain ready, ${Math.round(++got / total * 100)}%`; return r; });
  const need = async (url, tries = 3) => { try { const a = await fetch(url); if (!a.ok) throw new Error(url + ' ' + a.status); return a; } catch (e) { if (!tries) throw e; await new Promise(r => setTimeout(r, 400)); return need(url, tries - 1); } };
  const bin = (n, T) => count(need(`${DATA}${n}.bin`).then(r => r.arrayBuffer()).then(b => new T(b)));
  const tex = (n, f) => count(need(`${DATA}${n}.webp`).then(a => a.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then(i => { const t = new THREE.Texture(i); t.flipY = false; t.needsUpdate = true; t.onUpdate = () => i.close(); f(t); return t; }));      // once on the graphics card, the copy in memory goes
  const tiled = t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = light ? 2 : 8; }, flat = () => {};
  const [world, raw, treeD, rockD, iceD, grassD, mask, shade, detail, rockN, snowN, bough, pano, glb, ridgeD, plate, run, suit, suitN, suitS] = await Promise.all([
    need(DATA + 'world.json').then(r => r.json()), bin('height', Uint16Array), bin('trees', Float32Array), bin('rocks', Float32Array), bin('ices', Float32Array), bin('grass', Float32Array),
    tex('mask', flat), tex('shade', flat), tex('detail', tiled), tex('rock', tiled), tex('snow', tiled), tex('bough', t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }),
    tex(light || renderer.capabilities.maxTextureSize < 8192 ? 'pano-small' : 'pano', t => { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }),
    count(new GLTFLoader().loadAsync(DATA + 'models.glb')), bin('ridge', Uint16Array), tex(light ? 'plate-small' : 'plate', t => { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }), tex(light ? 'run-small' : 'run', t => { t.anisotropy = light ? 2 : 8; }), tex('suit', t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }), tex('suit-n', t => { t.anisotropy = 4; }), tex('suit-s', flat),
  ]);
    // ─── Sky: the Blender ranges all the way round ──────────────────
  const tint = { value: new THREE.Color(1, 1, 1) }; let PLATE;                                                  // plate: the opening's middle still without him, projected from where it was taken
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: false, uniforms: { P: { value: pano }, tint, ...(PLATE = { plate: { value: plate }, taken: { value: new THREE.Matrix4() }, worn: { value: 0 } }) },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform sampler2D P, plate; uniform vec3 tint; uniform mat4 taken; uniform float worn;
      void main(){ vec3 n=normalize(d); float lat=degrees(asin(n.y)); vec2 uv=vec2(.5+atan(n.x,-n.z)/6.2831853, clamp((50.-lat)/80.,.002,.998)); vec3 c=texture2D(P,uv).rgb;
        if(worn>0.){ vec3 q=(taken*vec4(d,0.)).xyz; if(q.z<0.){ vec2 k=vec2(q.x/-q.z/1.2,q.y/-q.z/.9)+.5, e=min(k,1.-k); float w=smoothstep(0.,.04,min(e.x,e.y))*worn; if(w>0.) c=mix(c,texture2D(plate,vec2(k.x,1.-k.y)).rgb,w); } }
        gl_FragColor=vec4(c*tint,1.); }` }));
  sky.frustumCulled = false; sky.renderOrder = 1000; scene.add(sky);

  // ─── Ground ─────────────────────────────────────────────────────
  const { w: GW, h: GH, x0, y0, cell, lo, hi } = world, H = Float32Array.from(raw, v => lo + v / 65535 * (hi - lo));
  const RG = world.ridge, RH = Float32Array.from(ridgeD, v => RG.lo + v / 65535 * (RG.hi - RG.lo));
  function ledge(x, z) {
    const u = (x - RG.x0) / RG.cell, v = (-z - RG.y0) / RG.cell; if (u < 0 || v < 0 || u > RG.w - 1.001 || v > RG.h - 1.001) return -1e3;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * RG.w + i; return (RH[k] * (1 - a) + RH[k + 1] * a) * (1 - b) + (RH[k + RG.w] * (1 - a) + RH[k + RG.w + 1] * a) * b;
  }
  const ground = (x, z) => -z < 12 ? Math.max(slope(x, z), ledge(x, z)) : slope(x, z);
  function slope(x, z) {
    const u = clamp((x - x0) / cell, 0, GW - 1.001), v = clamp((-z - y0) / cell, 0, GH - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * GW + i;
    return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + GW] * (1 - a) + H[k + GW + 1] * a) * b;
  }
  // add code to a built-in material: declarations, vertex body, colour, and other chunks by name
  // Everything on the mountain wears the opening's Blender picture, projected from where it was taken, and changes to live light as he leaves
  const WEAR = `#include <project_vertex>
      { vec4 g=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        g=instanceMatrix*g;
      #endif
      pq=taken*modelMatrix*g; }`, WORN = `#include <dithering_fragment>
      if(worn>0.&&pq.z<0.){ vec2 k=vec2(pq.x/-pq.z/1.2,pq.y/-pq.z/.9)+.5, e=min(k,1.-k); vec4 s=texture2D(plate,vec2(k.x,1.-k.y)); gl_FragColor.rgb=mix(gl_FragColor.rgb,s.rgb,smoothstep(0.,.03,min(e.x,e.y))*worn*s.a); }      // its alpha leaves out what the ridge hid`;
  function patch(mat, { vary = '', vert = '', uni = '', vuni = '', uniforms = {}, color = '', more = {} }) {
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, uniforms, PLATE);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform mat4 taken; varying vec4 pq;\n${vuni}\n${vary}`).replace('#include <project_vertex>', WEAR).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vert}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D plate; uniform float worn; varying vec4 pq;\n${uni}\n${vary}`).replace('#include <dithering_fragment>', WORN).replace('#include <color_fragment>', `#include <color_fragment>\n${color}`);
      for (const k in more) s.fragmentShader = s.fragmentShader.replace(`#include <${k}>`, more[k]);
    };
    mat.customProgramCacheKey = () => 'p' + vert + color;
    return mat;
  }
  performance.mark('files ready'); const model = n => glb.scene.getObjectByName(n), plain = new Map();
  glb.scene.traverse(o => { if (!o.isMesh) return; const m = o.material;         // simple lighting is several times cheaper and looks the same on cloth, wood and stone
    if (!plain.has(m)) { const simple = new THREE.MeshLambertMaterial({ name: m.name, color: m.color, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, vertexColors: m.vertexColors, side: m.side }); plain.set(m, ['Suit', 'SuitGear', 'Ski'].includes(m.name) ? simple : patch(simple, {})); } o.material = plain.get(m); });
  const D = { value: detail }, SKY = { D, P: { value: pano }, tint };
  // the sky picture seen in a smooth surface; `shine` is how much of a mirror it is
  const MIRROR = `{ vec3 N=normalize((vec4(normal,0.)*viewMatrix).xyz), E=normalize(wp-cameraPosition), R=reflect(E,N); float f=pow(1.-max(0.,-dot(E,N)),4.), lat=degrees(asin(clamp(R.y,-1.,1.)));
    vec3 sky=texture2D(P,vec2(.5+atan(R.x,-R.z)/6.2831853,clamp((50.-lat)/80.,.01,.99))).rgb*tint; totalEmissiveRadiance+=sky*sky*shine*mix(.10,1.,f); }`;
  const WORLD = `mat4 place=modelMatrix;
    #ifdef USE_INSTANCING
      place=place*instanceMatrix;
    #endif
    wp=(place*vec4(position,1.)).xyz; wn=normalize(mat3(place)*normal);`;
  const LIFT = { value: 1 }, FIRE = { value: V() }, BLAZE = { value: 0 };
  const sun = new THREE.DirectionalLight(0xffd2a0, 4), sunDir = V(0.93, 0.34, 0.20).normalize();
  // The surface is Blender's: colour, light and shadow baked from the same scene as the opening. Added here: close-up grain, his shadow, the hour of the day and the camp fire
  const earth = patch(new THREE.MeshLambertMaterial(), {
    vary: 'varying vec3 wp, wn; varying vec2 wu;', uniforms: { M: { value: mask }, B: { value: run }, RN: { value: rockN }, SN: { value: snowN }, tint, LIFT, FIRE, BLAZE, SUN: { value: sunDir } },
    vert: `wp=position; wn=normal; wu=vec2((position.x-(${x0.toFixed(1)})+.5)/${GW.toFixed(1)},(-position.z-(${y0.toFixed(1)})+.5)/${GH.toFixed(1)});`,
    uni: 'uniform sampler2D M,B,RN,SN; uniform vec3 tint,FIRE,SUN; uniform float LIFT,BLAZE;',
    more: {
      shadowmap_pars_fragment: '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>',
      colorspace_fragment: `#include <colorspace_fragment>
        { vec3 un=normalize(wn), c=texture2D(B,wu).rgb; float side=smoothstep(.45,.75,1.-un.y), alongX=step(abs(un.z),abs(un.x)), rock=1.-smoothstep(.38,.60,texture2D(M,wu).r);
          vec3 top=texture2D(RN,wp.xz*.17).rgb, wall=texture2D(RN,mix(wp.xy,wp.zy,alongX)*.17).rgb, d1=texture2D(SN,wp.xz*.085).rgb, d2=texture2D(SN,wp.xz*.31).rgb;
          vec2 t=top.rg-.5, w=wall.rg-.5, dune=d1.rg-.5+.45*(d2.rg-.5);
          vec3 lean=mix(-1.1*vec3(dune.x,0.,dune.y),-2.4*mix(vec3(t.x,0.,t.y),mix(vec3(w.x,w.y,0.),vec3(0.,w.y,w.x),alongX),side),rock);
          c*=(1.+(.16+.40*smoothstep(.35,.75,c.r))*dot(lean,SUN))*mix(1.,.72+.56*mix(top.b,wall.b,side),rock*.8);
          c=pow(c,vec3(LIFT)); c=mix(c,vec3(dot(c,vec3(.3,.5,.2)))*vec3(.93,.98,1.10),(1.-LIFT)*.9); c*=mix(vec3(.58,.64,.78),vec3(1.),getShadowMask())*tint;
          vec3 f=FIRE-wp; c+=vec3(1.,.50,.17)*BLAZE*max(.15,dot(un,normalize(f)))/(1.+dot(f,f)*.55)*(.35+c);
          gl_FragColor.rgb=c; }`,
    },
  });
  {
    const all = new Float32Array(GW * GH * 3), nor = new Float32Array(GW * GH * 3), n = V();
    for (let j = 0, k = 0; j < GH; j++) for (let i = 0; i < GW; i++, k++) {
      all.set([x0 + i * cell, H[k], -(y0 + j * cell)], k * 3);
      n.set(H[j * GW + Math.max(0, i - 1)] - H[j * GW + Math.min(GW - 1, i + 1)], 2 * cell, H[Math.min(GH - 1, j + 1) * GW + i] - H[Math.max(0, j - 1) * GW + i]).normalize().toArray(nor, k * 3);
    }
    const pos = new THREE.BufferAttribute(all, 3), nrm = new THREE.BufferAttribute(nor, 3);
    for (let j0 = 0; j0 < GH - 1; j0 += 34) for (const [a, b] of [[0, GW >> 1], [GW >> 1, GW - 1]]) {         // tiles, so what is behind the camera is skipped
      const idx = [], box = new THREE.Box3(), p = V(), g = new THREE.BufferGeometry();
      for (let j = j0; j < Math.min(j0 + 34, GH - 1); j++) for (let i = a; i < b; i++) { const k = j * GW + i; idx.push(k, k + 1, k + GW, k + 1, k + GW + 1, k + GW); }
      g.setAttribute('position', pos); g.setAttribute('normal', nrm); g.setIndex(idx);
      for (const k of idx) box.expandByPoint(p.fromArray(all, k * 3)); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const o = new THREE.Mesh(g, earth); o.receiveShadow = true; scene.add(o);
    }
  }
  {                                                            // the ridge itself, from the Blender scene, wearing the opening's picture
    const n = RG.w * RG.h, a = new Float32Array(n * 3), idx = [];
    for (let j = 0, k = 0; j < RG.h; j++) for (let i = 0; i < RG.w; i++, k++) { a.set([RG.x0 + i * RG.cell, RH[k], -(RG.y0 + j * RG.cell)], k * 3); if (i < RG.w - 1 && j < RG.h - 1) idx.push(k, k + 1, k + RG.w, k + 1, k + RG.w + 1, k + RG.w); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setIndex(idx); g.computeBoundingSphere();
    const shot = new THREE.Object3D(); shot.position.set(0.43, 1.82, 7.2); shot.rotation.set(0.0620, -0.0279, 0, 'YXZ'); shot.updateMatrixWorld(); PLATE.taken.value.copy(shot.matrixWorld).invert();
    const o = new THREE.Mesh(g, new THREE.ShaderMaterial({ toneMapped: false, fog: false, uniforms: { ...PLATE, tint, D }, vertexShader: 'varying vec3 w; varying vec4 q; uniform mat4 taken; void main(){ w=position; q=taken*vec4(position,1.); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 w; varying vec4 q; uniform sampler2D plate, D; uniform vec3 tint;
        void main(){ vec3 n=texture2D(D,w.xz*.31).rgb, c=mix(vec3(.16,.13,.11),vec3(.42,.36,.31),n.r); c=mix(c,vec3(.78,.80,.86),smoothstep(.45,.6,n.b));          // outside the picture: plain ground and snow
          if(q.z<0.){ vec2 k=vec2(q.x/-q.z/1.2,q.y/-q.z/.9)+.5, e=min(k,1.-k); c=mix(c,texture2D(plate,vec2(k.x,1.-k.y)).rgb,smoothstep(0.,.03,min(e.x,e.y))); } gl_FragColor=vec4(c*tint,1.); }` }));
    scene.add(o);
  }
  {                                                            // frozen lake
    const [x, y, z, rx, ry] = world.lake;
    const m = patch(new THREE.MeshLambertMaterial(), { vary: 'varying vec3 wp, wn;', vert: WORLD, uniforms: SKY, uni: 'uniform sampler2D D,P; uniform vec3 tint; float dust;',
      color: 'vec3 a=texture2D(D,wp.xz*.045).rgb,b=texture2D(D,wp.xz*.19).rgb; float crack=smoothstep(.70,.86,a.r)+.5*smoothstep(.74,.9,b.r); dust=smoothstep(.5,.8,a.b*.6+b.g*.45); diffuseColor.rgb=mix(mix(vec3(.10,.24,.31),vec3(.23,.43,.50),a.g),vec3(.80,.88,.94),clamp(crack*.45+dust*.8,0.,1.));',
      more: { emissivemap_fragment: 'float shine=.95*(1.-dust*.85);' + MIRROR } });
    const lake = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), m); lake.scale.set(rx, 1, ry); lake.position.set(x, z, -y); lake.receiveShadow = true; scene.add(lake);
  }

  sun.castShadow = true; sun.shadow.mapSize.setScalar(1024); Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 90 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  const heaven = new THREE.HemisphereLight(0xa9c4ee, 0x8b8078, 2); scene.add(sun, sun.target, heaven);

  // ─── Trail ──────────────────────────────────────────────────────
  const P = world.path, T0 = P[0][1];
  for (let k = 0; k < 10; k++) { const z = P.map(p => p[2]); P.forEach((p, i) => { p[2] = (z[Math.max(0, i - 1)] + 2 * z[i] + z[Math.min(z.length - 1, i + 1)]) / 4; }); }      // the camera rides this line, so no bumps
  const curve = (a, b, c, d, t) => b + t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))) / 2;
  function trail(y, out = V()) { const t = clamp(y - T0, 0, P.length - 1.001), i = t | 0, f = t - i, a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; return out.set(curve(a[0], b[0], c[0], d[0], f), curve(a[2], b[2], c[2], d[2], f), -(T0 + t)); }
  const beside = q => Math.abs(q[0] - trail(q[1]).x);

  // ─── Pines, stones, ice, grass ──────────────────────────────────
  const time = { value: 0 }, m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), eu = new THREE.Euler();
  const sway = k => `
    #ifdef USE_INSTANCING
      { vec3 o=instanceMatrix[3].xyz; float g=sin(time*1.3+o.x*.31+o.z*.23)+.5*sin(time*3.1+o.x+position.y*1.7); transformed.xz+=g*${k}*position.y*position.y; }
    #endif
`;
  const needles = patch(new THREE.MeshLambertMaterial({ map: bough, alphaTest: 0.3, side: THREE.DoubleSide, vertexColors: true }), {
    vary: 'varying float load;', vuni: 'uniform float time; attribute float dust;', uniforms: { time }, vert: sway('.0009') + '\nload=dust*smoothstep(.35,.95,abs(normal.y));', color: 'diffuseColor.a*=1.+.55*max(0.,log2(length(fwidth(vMapUv))*512.)); diffuseColor.rgb=mix(diffuseColor.rgb*2.1,vec3(.78,.84,.93),load);' });
  const blades = patch(new THREE.MeshLambertMaterial({ color: 0xc79a4e, vertexColors: true, side: THREE.DoubleSide }), { vuni: 'uniform float time;', uniforms: { time }, vert: sway('.25') });
  const cold = `vec3 a=texture2D(D,(wp.xz+wp.y*.7)*.45).rgb; float chill=clamp(1.2-(-wp.z-50.)/80.,0.,1.);`, cap = 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.86,.94),smoothstep(.45,.75,wn.y+(a.g-.5)*.5)*chill);';
  const snowTop = (m, base, more = {}) => patch(m, { vary: 'varying vec3 wp, wn;', vert: WORLD, uniforms: SKY, uni: 'uniform sampler2D D,P; uniform vec3 tint;', color: cold + base + cap, more });
  const rocky = snowTop(new THREE.MeshLambertMaterial(), 'diffuseColor.rgb=mix(vec3(.13,.115,.105),vec3(.36,.31,.27),a.r);');
  const frost = snowTop(new THREE.MeshLambertMaterial({ color: 0x8cc6e0, emissive: 0x1b5a78, emissiveIntensity: 0.3 }), 'diffuseColor.rgb*=.6+.7*a.r;', { emissivemap_fragment: 'float shine=.55;' + MIRROR });

  function scatter(l, name, mat, { cast = false, receive = false, tilt = 0, dust = null } = {}) {
    if (!l.length) return; const src = model(name), g = src.geometry.clone();
    if (dust) g.setAttribute('dust', new THREE.InstancedBufferAttribute(Float32Array.from(l, dust), 1));
    const im = new THREE.InstancedMesh(g, mat || src.material, l.length);
    l.forEach((q, i) => { eu.set(q[5] * tilt, q[4], -q[5] * tilt); im.setMatrixAt(i, m4.compose(V(q[0], q[2], -q[1]), qt.setFromEuler(eu), V(q[3], q[3], q[3]))); });
    im.castShadow = false; im.receiveShadow = receive;                                                           // their shadows are in the bake
     im.computeBoundingSphere(); scene.add(im);
  }
  const rows = a => { const r = []; for (let i = 0; i < a.length; i += 7) r.push(a.subarray(i, i + 7)); return r; };
  const trees = rows(treeD), dust = q => clamp(1.15 - (q[1] - 60) / 85, 0.06, 0.95), near = strong ? 24 : 10;
  for (const [a, b] of [[-60, 60], [60, 110], [110, 145], [145, 180], [180, 300]]) {                            // grouped along the trail so hidden groups are skipped
    const here = trees.filter(q => q[1] >= a && q[1] < b);
    for (const k of [0, 1]) for (const cast of [true, false]) { const l = here.filter(q => q[6] === k && beside(q) < near && (beside(q) < 8) === cast); scatter(l, 'Pine' + k, needles, { cast, dust, tilt: 0.03 }); scatter(l, `Pine${k}Trunk`, null, { tilt: 0.03 }); }
    scatter(here.filter((q, i) => beside(q) >= near && (strong || !light || i % 2)), 'PineFar', needles, { dust, tilt: 0.03 });
  }
  const rocks = rows(rockD), handy = q => beside(q) < (strong ? 11 : 6);                                         // full detail and shadows only where you pass close by
  for (let k = 0; k < 4; k++) scatter(rocks.filter(q => q[6] === k && handy(q)), 'Rock' + k, rocky, { receive: true, cast: true, tilt: 0.3 });
  scatter(rocks.filter(q => !handy(q)), 'RockFar', rocky, { tilt: 0.3 });
  for (let k = 0; k < 3; k++) scatter(rows(iceD).filter(q => q[6] === k), 'Ice' + k, frost, { cast: true, tilt: 0.16 });
  for (let k = 0; k < 3; k++) scatter(rows(grassD).filter(q => q[6] === k), 'Grass' + k, blades);

  // ─── Boards ─────────────────────────────────────────────────────
  const wood = patch(new THREE.MeshLambertMaterial({ color: 0x8a6039 }), { vary: 'varying vec3 wp, wn;', vert: WORLD, uniforms: { D }, uni: 'uniform sampler2D D;',
    color: 'vec3 g=texture2D(D,vec2(wp.x*.13+wp.z*.2,wp.y*2.3)).rgb,k=texture2D(D,wp.xy*.9).rgb; diffuseColor.rgb*=.45+.75*g.r+.25*k.g;' });
  const plankG = model('Plank').geometry, postG = model('Post').geometry, cubeG = new THREE.BoxGeometry(1, 1, 1), lantern = model('Lantern');
  // boards are edited in index.html: the first section takes the highest place in world.json, the next one the place below it, and the last one always the camp
  const places = Object.values(world.stops).sort((a, b) => a.y - b.y), boards = [...document.querySelectorAll('#content > section')];
  const stops = [{ id: '', name: 'Ridge', y: 0 }];
  for (const [i, el] of boards.entries()) {
    const w = places[i] && i === boards.length - 1 ? places.at(-1) : places[i]; if (!w) throw new Error(`No place in the valley for board "${el.id}": there are ${places.length}`);
    const s = { id: el.id, name: el.dataset.trail, el, y: w.y, side: w.side, group: new THREE.Group(), sign: new CSS3DObject(document.createElement('div')) };
    s.sign.element.append(el); Object.assign(s.sign.element.style, { pointerEvents: 'none', willChange: 'transform' }); $('content').append(s.sign.element);      // a holder, because Chrome ignores clicks on an element that both scrolls and is placed in 3D
    scene.add(s.group); signs.add(s.sign); stops.push(s);
  }
  // three.js prepares a shader per kind of object. A material shared between kinds is prepared again for each, every frame, so each kind gets its own copy
  const kinds = new Map(), depths = {};
  function settle(top) {
    top.traverse(o => {
      if (!o.isMesh || !o.material.isMeshLambertMaterial) return;
      const kind = o.isInstancedMesh ? 'i' : o.isSkinnedMesh ? 's' : 'm', key = kind + o.receiveShadow, base = o.material.userData.base || o.material; let k = kinds.get(base); if (!k) kinds.set(base, k = {});
      if (!k[key]) { if (!Object.keys(k).length) k[key] = base; else { const c = k[key] = base.clone(); c.onBeforeCompile = base.onBeforeCompile; c.customProgramCacheKey = base.customProgramCacheKey; c.userData = { base }; } }
      o.material = k[key]; if (o.castShadow && !base.alphaTest) o.customDepthMaterial = depths[kind] ||= new THREE.MeshDepthMaterial();
    });
  }
  let VW = 0, VH = 0, phone = false, still = false;
  const sharpen = () => { renderer.setPixelRatio(Math.min(devicePixelRatio || 1, SHARP[tier])); renderer.setSize(VW, VH, false); };
  function layout() {                                          // size every board for this window, then work out where the camera must stand to frame it
    VW = innerWidth; VH = innerHeight; phone = VW < 760 || VW < VH;
    camera.aspect = VW / VH; camera.fov = VW < VH ? 60 : 50; camera.updateProjectionMatrix();
    sharpen(); css.setSize(VW, VH); renderer.shadowMap.needsUpdate = true; still = false;
    const top = phone ? 58 : 70, bottom = phone ? 72 : 84, room = VH - top - bottom, half = Math.tan(camera.fov * Math.PI / 360);
    for (const s of stops) {
      if (!s.el) continue;
      s.sign.element.style.display = '';                         // hidden boards have no size
      const st = s.el.style, want = phone ? Math.min(VW - 28, 440) : Math.min(+s.el.dataset.width || 640, VW - 60);
      st.setProperty('--w', want + 'px'); st.setProperty('--mh', 'none');
      const fit = clamp((room - 26) / s.el.offsetHeight, 0.86, phone ? 1 : 1.12);
      st.setProperty('--mh', Math.floor((room - 22) / fit) + 'px');                                            // very short windows: the board itself scrolls
      const w = s.el.offsetWidth, bw = w * PX, bh = s.el.offsetHeight * PX;
      const t = trail(s.y), bx = t.x + s.side * Math.max(2.5, bw / 2 + 0.95), c = s.centre = V(bx, ground(bx, t.z) + bh / 2 + 0.42, t.z);
      s.group.position.copy(c); s.group.rotation.set(0, -s.side * 0.10, 0); s.group.clear();
      const add = (g, m, x, y, z, sx, sy, sz, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.z = rz; o.receiveShadow = true; s.group.add(o); };
      if (s.el.classList.contains('ice')) add(cubeG, frost, 0, -0.1, -0.16, bw + 0.22, bh + 0.5, 0.26);
      else {
        const n = Math.ceil((bh + 0.12) / 0.24), ph = (bh + 0.12) / n;
        const all = new THREE.InstancedMesh(plankG, wood, n); all.receiveShadow = true; s.group.add(all);        // one draw for the whole board
        for (let i = 0; i < n; i++) { eu.set(0, 0, Math.sin(i * 5.7) * 0.004); all.setMatrixAt(i, m4.compose(V(Math.sin(i * 7.3) * 0.025, -bh / 2 - 0.06 + ph * (i + 0.5), -0.045), qt.setFromEuler(eu), V(bw + 0.14 + Math.sin(i * 3.1) * 0.05, ph / 0.2 * 0.97, 1))); }
        all.computeBoundingSphere(); for (const q of [-1, 1]) add(postG, wood, q * (bw / 2 - 0.1), -bh / 2 - 1.1, -0.12, 1.2, bh + 1.32, 1.2);
      }
      const lamp = lantern.clone(), lx = -s.side * (bw / 2 + 0.30); const spot = V(lx, 0, 0.25).applyEuler(s.group.rotation); lamp.position.set(lx, ground(c.x + spot.x, c.z + spot.z) - c.y - 0.03, 0.25); lamp.scale.setScalar(1.15); s.group.add(lamp); s.lamp = lamp;
      settle(s.group); s.sign.rotation.copy(s.group.rotation); s.sign.position.copy(c).add(V(0, 0, 0.012).applyEuler(s.group.rotation)); s.sign.scale.setScalar(PX);
      const cx = phone ? VW / 2 : s.side > 0 ? VW - 48 - w * fit / 2 : 48 + w * fit / 2, cy = top + room / 2;
      s.rect = [cx - w * fit / 2, cx + w * fit / 2, cy - s.el.offsetHeight * fit / 2, cy + s.el.offsetHeight * fit / 2];
      const off = V(-(cx - VW / 2) / fit * PX, (cy - VH / 2) / fit * PX, VH / fit * PX / (2 * half)).applyEuler(s.group.rotation);
      s.cam = { p: c.clone().add(off), q: new THREE.Quaternion().setFromEuler(s.group.rotation) };
    }
  }

  // ─── Camp ───────────────────────────────────────────────────────
  const glow = new THREE.PointLight(0xff9a4a, 0, 16, 1.6);
  const put = (n, x, y, turn, k = 1) => { const o = model(n), t = trail(y); o.position.set(t.x + x, ground(t.x + x, -y) - 0.02, -y); o.rotation.y = turn; o.scale.setScalar(k);  scene.add(o); return o; };
  const tent = put('Tent', -3.6, 213.2, 0.5, 1.2), ring = put('FireRing', -1.75, 208.6, 0, 1.05); put('Backpack', -3.5, 209.6, 0.5); put('Log', -2.9, 207.9, 1.1);
  glow.position.copy(ring.position).add(V(0, 0.75, 0)); FIRE.value.copy(glow.position); scene.add(glow); let inside; tent.traverse(o => { if (o.isMesh && o.material.name === 'CanvasInside') inside = o.material; });
  const flames = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.35).translate(0, 0.62, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { time, D },
    vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 v; uniform float time; uniform sampler2D D;
      void main(){ float n=texture2D(D,vec2(v.x*.32,v.y*.22-time*.42)).b, f=texture2D(D,vec2(v.x*.7+.3,v.y*.4-time*.75)).g, x=abs(v.x-.5+(n-.5)*.35*v.y)*2.;
        float a=smoothstep(1.,.15,x/(1.02-v.y*.95+.001))*smoothstep(0.,.10,v.y)*smoothstep(1.02,.25,v.y+(1.-f)*.62); gl_FragColor=vec4(mix(vec3(1.,.28,.04),vec3(1.,.82,.36),a*a)*a*1.5,a); }` }));
  flames.position.copy(ring.position).add(V(0, 0.06, 0)); scene.add(flames);

  // ─── Air: snow up high, sparks at the camp ──────────────────────
  function air(n, size, color, vert, extra) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, Math.random), 3));
    const o = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, ...extra, uniforms: { time, amount: { value: 1 }, eye: { value: V() }, px: { value: 1 }, color: { value: new THREE.Color(color) } },
      vertexShader: `uniform float time, px, amount; uniform vec3 eye; varying float a; void main(){ vec3 p=position; ${vert} vec4 q=viewMatrix*vec4(w,1.); gl_Position=projectionMatrix*q; gl_PointSize=${size}*px/max(.4,-q.z); }`,
      fragmentShader: 'uniform vec3 color; varying float a; void main(){ gl_FragColor=vec4(color,smoothstep(.5,.1,length(gl_PointCoord-.5))*a); }' }));
    o.frustumCulled = false; scene.add(o); return o.material.uniforms;
  }
  const flakes = air(light ? 500 : 1300, '.030', 0xffffff, 'vec3 b=vec3(26.,15.,26.), w=p*b+vec3(time*(1.1+p.y)+sin(time*.7+p.x*40.)*.4,-time*(.55+p.x*.7),time*.35); w=mod(w-eye,b)-b*.5+eye; a=step(p.z,amount)*.85;');
  const sparks = air(46, '.028', 0xffa040, 'float t=fract(p.x+time*(.16+p.y*.16)); vec3 w=eye+vec3((p.y-.5)*.5+sin(t*9.+p.z*20.)*.22*t,t*2.6,(p.z-.5)*.5); a=(1.-t)*amount;', { blending: THREE.AdditiveBlending }); sparks.eye.value.copy(flames.position);

  // ─── Him ────────────────────────────────────────────────────────
  const clothGlow = { value: 1 }, cloth = new THREE.MeshPhongMaterial({ name: 'Suit', map: suit, normalMap: suitN, normalScale: new THREE.Vector2(1.5, 1.5), specularMap: suitS, specular: 0x7c7f88, shininess: 13 });
  cloth.onBeforeCompile = s => { s.uniforms.glow_ = clothGlow; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float glow_;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += (diffuseColor.rgb * vec3(.30, .26, .12) + vec3(.0072, .0066, .0058)) * glow_;'); };      // light from the sky all around
  const man = new THREE.Group(), rig = model('Rig'), joint = {}; man.rotation.order = 'YXZ'; man.add(rig); scene.add(man);
  const B = (x, y, z) => V(x, z, -y);                          // Blender axes to three's
  rig.updateMatrixWorld(true); const rigInv = rig.getWorldQuaternion(new THREE.Quaternion()).invert();
  rig.traverse(o => { if (o.isBone) joint[o.name] = { o, own: o.quaternion.clone(), rest: rigInv.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion())), now: new THREE.Quaternion() }; if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; if (o.material.name === 'Suit') o.material = cloth; } });      // the same clothes as in the opening
  const LIMB = { body: B(0, 0, 1) };                           // which way each limb points in the model as built
  for (const [n, k] of [['L', -1], ['R', 1]]) Object.assign(LIMB, { ['thigh' + n]: B(k * 0.022, 0.018, -0.41), ['shin' + n]: B(k * 0.014, -0.038, -0.37), ['arm' + n]: B(k * 0.147, -0.054, -0.255), ['fore' + n]: B(k * -0.106, 0.208, -0.235), ['pole' + n]: B(0, 0, -1) });
  for (const n in LIMB) LIMB[n].normalize();
  const dir = V(), turn = new THREE.Quaternion(), still_ = new THREE.Quaternion();
  function point(n, parent, x, y, z) {                         // aim limb n along x right, y up, z forward, whatever its parent is doing
    const j = joint[n]; turn.setFromUnitVectors(LIMB[n], dir.set(x, y, -z).normalize()); j.now.copy(turn).multiply(j.rest);
    j.o.quaternion.copy(parent ? still_.copy(joint[parent].now).invert() : still_.identity()).multiply(j.now);
  }
  const skis = [-1, 1].map(k => { const o = model('Ski').clone(); o.position.set(k * 0.135, 0.015, 0); o.castShadow = true; man.add(o); return o; });
  const TRACKS = 280, tracks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.085, 0.66).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6f88ad, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), TRACKS);
  tracks.frustumCulled = false; m4.makeScale(0, 0, 0); for (let i = 0; i < TRACKS; i++) tracks.setMatrixAt(i, m4); scene.add(tracks);
  const dot = document.createElement('canvas'); dot.width = dot.height = 32; { const x = dot.getContext('2d'), g = x.createRadialGradient(16, 16, 1, 16, 16, 15); g.addColorStop(0, '#fff'); g.addColorStop(0.4, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); } const FLAKE = new THREE.CanvasTexture(dot);
  const PUFFS = light ? 70 : 150, puff = new Float32Array(PUFFS * 3).fill(-999), drift = new Float32Array(PUFFS * 3), life = new Float32Array(PUFFS), powder = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xeef4ff, size: 0.07, map: FLAKE, transparent: true, opacity: 0.8, depthWrite: false }));
  powder.geometry.setAttribute('position', new THREE.BufferAttribute(puff, 3)); powder.frustumCulled = false; scene.add(powder);
  let u = 0, vel = 0, gait = 0, carve = 0, climb = 0, stride = 0, shove = 9, gear = 0, facing = 0, tilt = 0, trackAt = 0, laid = 0, puffAt = 0;
  function ski(dt) {
    const speed = Math.abs(vel), go_ = clamp(speed / 5, 0, 1), s = stops[at]; gait += (go_ - gait) * (1 - Math.exp(-dt * 5)); shove += dt;
    climb += ((vel < -0.3 ? 1 : 0) - climb) * (1 - Math.exp(-dt * 6)); stride += Math.min(speed, 5) * 2.1 * dt; const down = gait * (1 - climb);       // back up the hill he walks, skis on his shoulder, facing us
    carve += Math.min(speed, 8) * 0.42 * dt; const swing = Math.sin(carve), edge = Math.cos(carve);               // long easy turns either side of the line
    const p = trail(u), a = trail(u + 0.8), b = trail(u - 0.8), x = p.x + swing * 0.85 * down, z = p.z;
    const way = Math.atan2(b.x - a.x, b.z - a.z) - edge * 0.36 * down + (vel < -0.3 ? Math.PI : 0) + (s.el ? -s.side * 0.5 * (1 - gait) : 0); let d = way - facing; d = Math.atan2(Math.sin(d), Math.cos(d)); facing += d * (1 - Math.exp(-dt * 8)); if (asleep) facing = 0;
    const fx = -Math.sin(facing), fz = -Math.cos(facing), drop = Math.atan2(ground(x + fx * 0.7, z + fz * 0.7) - ground(x - fx * 0.7, z - fz * 0.7), 1.4); tilt += (drop - tilt) * (dt ? 1 - Math.exp(-dt * 14) : 1);
    man.position.set(x, ground(x, z) + 0.01, z); man.rotation.set(tilt * (1 - climb * 0.85), facing, swing * 0.26 * down);
    const mix = (a, b) => a + (b - a) * climb, lean = mix(0.06 + 0.50 * gait, 0.06 + 0.16 * gait), breathe = Math.sin(time.value * 1.5) * 0.01, bendK = 0.12 + 0.62 * down + 0.08 * Math.abs(edge) * down, back = Math.asin(0.41 / 0.37 * Math.sin(bendK));
    const push_ = shove < 1.5 ? Math.sin(Math.min(1, shove / 1.5) * Math.PI * 2 - 0.4) * (1 - shove / 1.5) : 0;       // setting off: both poles at once
    gear = clamp(gear + (at === 0 && u < 2.5 ? -1 : 1) * dt * 1.6, 0, 1); const worn = smoothstep(gear, 0, 1);
    let reachDown = 0; point('body', null, -swing * 0.10 * down, Math.cos(lean), Math.sin(lean) + breathe);
    for (const [n, k] of [['L', -1], ['R', 1]]) {
      const c = stride + (k > 0 ? Math.PI : 0), step = Math.sin(c) * 0.46 * gait, knee = (0.12 + 0.75 * Math.max(0, Math.cos(c - 0.2))) * gait, th = mix(bendK, step + 0.16 * gait), sh = mix(-back, step + 0.16 * gait - knee);
      point('thigh' + n, null, k * 0.04, -Math.cos(th), Math.sin(th)); point('shin' + n, 'thigh' + n, 0, -Math.cos(sh), Math.sin(sh)); reachDown = Math.max(reachDown, 0.41 * Math.cos(th) + 0.37 * Math.cos(sh));
      const f = joint['foot' + n]; f.o.quaternion.copy(joint['shin' + n].now).invert().multiply(f.rest);
      // arms. Down: a pole is planted on the inside of every turn. Up: the right arm steadies the skis, the left swings with the steps
      const beat = Math.sin(carve + (k > 0 ? 0 : Math.PI)), plant = Math.max(0, beat), on = down * Math.min(1, shove / 1.2), swingArm = k > 0 ? 0 : -Math.sin(c) * 0.75 * gait;
      point('arm' + n, 'body', k * mix(0.46 + 0.12 * down, k > 0 ? 0.30 : 0.26), -0.82, mix(0.10 + 0.22 * down + 0.62 * beat * on + 1.0 * push_, k > 0 ? 0.55 : swingArm));
      point('fore' + n, 'arm' + n, k * mix(0.10 + 0.10 * down, k > 0 ? -0.10 : 0.05), mix(-0.30 + 0.55 * plant * on + 0.5 * push_, k > 0 ? 0.62 : -0.75), mix(0.95, k > 0 ? 0.55 : 0.55 + swingArm * 0.5));
      point('pole' + n, 'fore' + n, k * (0.06 + 0.12 * down), -1 + 0.30 * down * (1 - plant), mix(-0.02 - 0.80 * down * (1 - 1.25 * plant * on), -0.25));
    }
    if (worn < 1) for (const n in joint) { const j = joint[n]; j.o.quaternion.slerp(j.own, 1 - worn); if (n.startsWith('pole')) j.o.scale.setScalar(Math.max(0.001, worn)); } else { joint.poleL.o.scale.setScalar(1); joint.poleR.o.scale.setScalar(1); }
    rig.position.y = (reachDown - 0.78 + 0.035 * (1 - climb) + 0.005) * worn;                                               // whichever leg is longer stands on the ground
    skis.forEach((o, i) => { o.visible = worn > 0.02; o.scale.setScalar(Math.max(0.01, worn));                                   // on his feet going down, on his right shoulder going up
      o.position.set(lerp(i ? 0.135 : -0.135, 0.17 + i * 0.07, climb), lerp(0.015, 1.50 + rig.position.y, climb), lerp(0, 0.12, climb)); o.rotation.set(0.42 * climb, 0.10 * climb, (i ? 1.45 : 1.45) * climb);
    });
    if (speed > 0.4 && climb < 0.3 && Math.abs(u - laid) > 0.5) {
      laid = u; for (const k of [-1, 1]) { const tx = x + Math.cos(facing) * 0.135 * k, tz = z - Math.sin(facing) * 0.135 * k; eu.set(tilt, facing, 0, 'YXZ'); tracks.setMatrixAt(trackAt++ % TRACKS, m4.compose(V(tx, ground(tx, tz) + 0.02, tz), qt.setFromEuler(eu), V(1, 1, 1))); } eu.order = 'XYZ'; tracks.instanceMatrix.needsUpdate = true;
    }
    for (let k = speed > 2 ? Math.round((1 + 3 * Math.abs(swing)) * down) : 0; k > 0; k--) {                      // powder thrown off the outside edge
      const i = puffAt++ % PUFFS, side = Math.sign(swing) || 1, r1 = Math.random(), r2 = Math.random(); life[i] = 0.5 + r1 * 0.5; puff.set([x + side * 0.15 - fx * (0.2 + r2), man.position.y + 0.05, z - fz * (0.2 + r2)], i * 3); drift.set([side * (0.5 + r1 * 1.8) + fx * speed * 0.15, 0.7 + r2 * 1.7, fz * speed * 0.15 + (r1 - 0.5)], i * 3);
    }
    for (let i = 0; i < PUFFS; i++) if (life[i] > 0) { life[i] -= dt; drift[i * 3 + 1] -= 4.5 * dt; for (let c = 0; c < 3; c++) puff[i * 3 + c] += drift[i * 3 + c] * dt; if (life[i] <= 0) puff[i * 3 + 1] = -999; }
    powder.geometry.attributes.position.needsUpdate = true;
  }

  // ─── Light of the day: dawn on the ridge to dusk at the camp ────
  const DAY = [ // y, sky tint, sun colour, sun, sky light, fog colour, fog, exposure
    [0, [1, 0.98, 0.97], 0xffc48c, 4.6, 0.62, 0xc3b9c4, 0.0030, 0.92], [70, [1.02, 1.01, 1], 0xffe0bc, 4.4, 0.70, 0xb4c3d6, 0.0048, 0.92], [125, [0.96, 1, 1.04], 0xfff0dc, 4.0, 0.72, 0xa9bfd2, 0.0055, 0.92],
    [165, [1, 0.88, 0.80], 0xffb06a, 4.2, 0.52, 0xc09a8a, 0.0060, 0.92], [190, [0.66, 0.54, 0.64], 0xff8a50, 1.9, 0.30, 0x6f5f78, 0.0070, 0.95], [205, [0.30, 0.32, 0.50], 0x8fa2e0, 1.1, 0.27, 0x2e3450, 0.0080, 1.0]];
  const ca = new THREE.Color(), cb = new THREE.Color();
  function daylight() {
    let i = 0; while (i < DAY.length - 2 && u > DAY[i + 1][0]) i++;
    const a = DAY[i], b = DAY[i + 1], f = smoothstep(u, a[0], b[0]), up = smoothstep(dawn, 0, 1), mix = k => lerp(a[k], b[k], f), hue = k => ca.set(a[k]).lerp(cb.set(b[k]), f);
    tint.value.setRGB(...a[1].map((v, j) => lerp(v, b[1][j], f) * (0.25 + 0.75 * up))); sun.color.copy(hue(2)); sun.intensity = mix(3) * up; heaven.intensity = 3.1 * mix(4) * (0.3 + 0.7 * up);
    scene.fog.color.copy(hue(5)); scene.fog.density = mix(6); renderer.toneMappingExposure = mix(7);
    flames.visible = u > 120;                                       // the camp costs nothing until you are near it
    const night = smoothstep(u, 176, 203), flick = 0.86 + 0.09 * Math.sin(time.value * 11) + 0.07 * Math.sin(time.value * 23.7 + 1);
    glow.intensity = (6 + 20 * night) * flick * smoothstep(u, 150, 185); BLAZE.value = 2.2 * night * flick; LIFT.value = lerp(1, 0.64, smoothstep(u, 14, 62)); if (inside) inside.emissiveIntensity = 0.15 + 1.1 * night; sparks.amount.value = night; flakes.amount.value = 1 - smoothstep(u, 60, 135) * 0.97;
    clothGlow.value = 1 - 0.8 * night; flames.rotation.y = Math.atan2(camera.position.x - flames.position.x, camera.position.z - flames.position.z);
  }

  // ─── Camera ─────────────────────────────────────────────────────
  const X = V(1, 0, 0), aim = V(), tmp = V(), qa = new THREE.Quaternion(), eyes = new THREE.Matrix4();
  let still1 = 1;                                              // 1 = exactly where the Blender stills were taken from
  const STILL = () => VW / VH > 16 / 9 ? 2 * Math.atan(0.6 * VH / VW) * 180 / Math.PI : 37.3;
  let lift = 0;                                                // how far the camera rises to clear a bump, eased so it never jolts
  function follow(y, p, q, dt) {                                   // behind and above him, looking down the trail; on the ridge lower, with the peak ahead
    const ridge = 1 - smoothstep(y, 0.5, 15), him = trail(y), back = phone ? 6.4 : 5.8;
    trail(y - back, p); p.x = lerp(p.x, him.x, 0.35); p.y = him.y + 2.7;
    const want = Math.max(0, ground(p.x, p.z) + 1.4 - p.y); lift = dt ? lift + (want - lift) * (1 - Math.exp(-dt * Math.max(5, Math.abs(vel) * 0.5))) : want; p.y += lift;
    trail(y + 7, aim); aim.y = lerp(aim.y, him.y, 0.35) + (phone ? 1.5 : 1.15); q.setFromRotationMatrix(eyes.lookAt(p, aim, camera.up));
    if (ridge > 0) { p.lerp(tmp.set(him.x + 0.43, him.y + 1.82, him.z + 7.2), ridge); q.slerp(qa.setFromEuler(eu.set(0.0620, VW < VH ? 0.0081 : -0.0279, 0, 'YXZ')), ridge); eu.order = 'XYZ'; }
    still1 = ridge; PLATE.worn.value = smoothstep(ridge, 0.35, 1);
  }
  const e1 = V(), e2 = V(), t1 = new THREE.Quaternion(), t2 = new THREE.Quaternion(); let unsettled = 0, r1 = 0, r2 = 0;
  const line_ = (v, far, out) => { let x = 0, y = 0; if (far > 0.1) { for (const k of [-1, -0.5, 0, 0.5, 1]) { trail(v + k * far, out); x += out.x / 5; y += out.y / 5; } trail(v, out); out.x = x; out.y = y; return out; } return trail(v, out); };
  const clear = over => over > 1.4 ? 0 : 0.7 + Math.max(0, over) ** 2 / 2.8 - over;      // how much to rise to stay out of the snow, starting gently
  let moving = false, rush = false, asked = -1e4, goal = 0, landed = true, push = 0, pushTo = 0, quiet = 0, armed = true, lookX = 0, lookY = 0, wantX = 0, wantY = 0, mx = 0, my = 0, drag = null;
  const soft = t => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
  const stand = (s, w) => { if (s.cam && w > 0) { camera.position.lerp(s.cam.p, w); camera.quaternion.slerp(s.cam.q, w); } };
  function frame(dt) {
    if (moving) {                                              // always heading for stops[at], from wherever he is and however fast he is going
      const left = stops[at].y - u;
      // one eased spring, so any distance and any change of mind stays smooth; quicker when several stops are asked for in a row
      const w = rush ? 6 : 4, f = Math.exp(-w * dt); goal += (stops[at].y - goal) * (1 - f); const a = u - goal, k = (vel + w * a) * dt; u = goal + (a + k) * f; vel = (vel - w * k) * f;
      u = clamp(u, 0, stops.at(-1).y + 0.5);
      if (!landed && Math.abs(left) < 0.5) { landed = true; arrive(); }
      if (Math.abs(stops[at].y - u) < 0.008 && Math.abs(vel) < 0.04) { u = goal = stops[at].y; vel = 0; moving = false; }
      for (const [i, s] of stops.entries()) s.near = clamp((s.near || 0) + (i === at ? 1 : -1) * (rush ? 3 : 1.5) * dt, 0, 1);
    } else { u = goal = stops[at].y; vel = 0; stops.forEach((s, i) => { s.near = i === at ? 1 : 0; }); }
    follow(u, camera.position, camera.quaternion, dt);
    let hold = 0; for (const s of stops) if (s.near > 0) { const w = soft(s.near) * soft(1 - Math.abs(u - s.y) / 6.5) * (1 - smoothstep(Math.abs(vel), 20, 45)); stand(s, w); s.seen = w > 0 || s === stops[at]; if (s === stops[at]) hold = w; } else s.seen = false;
    // eased twice, measured from where he is on the trail: boards he rushes past cannot tug at the camera, and it never trails behind him
    const ease = dt ? 1 - Math.exp(-dt * 10) : 1; trail(u, tmp); camera.position.sub(tmp); e1.lerp(camera.position, ease); e2.lerp(e1, ease); t1.slerp(camera.quaternion, ease); t2.slerp(t1, ease);
    unsettled = e2.distanceTo(camera.position) + t2.angleTo(camera.quaternion); camera.position.copy(e2).add(tmp); camera.quaternion.copy(t2);
    // at speed the camera rides an averaged line, so the level shelf at each stop is no kerb, and it rises before a bump instead of at it
    const far = Math.abs(vel) * 0.1, ox = e2.x, line = line_(u, far, aim), oy = line.y + e2.y; camera.position.x += line.x - tmp.x; camera.position.y = oy; let need = 0;
    for (let k = -4; k <= 4; k++) { const v = u + k * far * 0.6, q = line_(v, far, aim); need = Math.max(need, clear(q.y + e2.y - ground(q.x + ox, q.z + e2.z))); }
    r1 += (need - r1) * ease; r2 += (r1 - r2) * ease; unsettled += Math.abs(need - r2); camera.position.y += r2;
    const over = camera.position.y - ground(camera.position.x, camera.position.z); if (over < 0.4) camera.position.y += 0.4 - over;
    const wide = lerp(VW < VH ? 60 : 50, STILL(), still1) + Math.min(9, Math.max(0, Math.abs(vel) - 7) * 0.35) * (1 - hold); if (Math.abs(wide - camera.fov) > 0.01) { camera.fov = wide; camera.updateProjectionMatrix(); }      // a little wider at speed
    const b = stops[at].rect, off = b && (mx || my) ? Math.max(b[0] - (mx + 1) * VW / 2, (mx + 1) * VW / 2 - b[1], b[2] - (my + 1) * VH / 2, (my + 1) * VH / 2 - b[3], 0) : 0;
    const free = stops[at].el ? 0.30 * (1 - hold * (1 - soft(off / 220))) : 0.75;       // look around: wide on the ridge, some on the move and over the landscape; still while the mouse is on the board, measured where the board rests so it cannot rock
    if (!drag) { wantX = -mx * free; wantY = -my * free * 0.35; }
    const k = 1 - Math.exp(-dt * (drag ? 14 : 4)); lookX += (wantX - lookX) * k; lookY += (wantY - lookY) * k;
    push += (pushTo - push) * (1 - Math.exp(-dt * 12)); quiet += dt; if (quiet > 0.3) pushTo = 0;                 // a light pull gives, then springs back
    if (Math.abs(push) > 1e-4) { camera.getWorldDirection(tmp); camera.position.addScaledVector(tmp, push * 0.35); }
    if (Math.abs(lookX) + Math.abs(lookY) > 1e-4) { camera.quaternion.premultiply(qa.setFromAxisAngle(camera.up, lookX)); camera.quaternion.multiply(qa.setFromAxisAngle(X, lookY)); }
  }

  // ─── Going from stop to stop ────────────────────────────────────
  const list = $('trail').querySelector('ol'), next = $('next');
  for (const s of stops) if (s.el) { s.li = document.createElement('li'); s.li.innerHTML = `<a href="#${s.id}" aria-label="${s.name}">${s.name}</a>`; list.append(s.li); }
  function mark() {
    const s = stops[at], n = stops[at + 1], menu = s.el?.dataset.menu || s.id, current = (a, yes, v) => yes ? a.setAttribute('aria-current', v) : a.removeAttribute('aria-current');
    root.classList.toggle('away', at > 0); root.dataset.stop = s.id || 'ridge';
    stops.forEach((q, i) => { if (q.el) { q.li.classList.toggle('done', i < at); current(q.li.firstChild, i === at, 'step'); } });
    document.querySelectorAll('#bar nav a').forEach(a => current(a, a.hash.slice(1) === menu, 'page'));
    next.innerHTML = at === 0 ? `<span>${coarse ? 'Swipe up' : 'Scroll'}</span> to set off` : n ? `<span>${coarse ? 'Swipe up' : 'Scroll'}</span> ${n.name}` : '<span>The end</span> Back to the top'; next.setAttribute('aria-label', n ? `Next stop: ${n.name}` : 'Back to the top'); $('mode').href = '?text' + (s.id ? '#' + s.id : '');
  }
  let focusNext = false, asleep = !!intro, wanted = 0, leaving = 0;
  function wakeUp() {                                          // out of the opening: by scrolling (he puts his skis on and sets off) or by the menu (straight there)
    if (!asleep) return; asleep = false; dawn = 1; last = 0; clearTimeout(leaving); renderer.setAnimationLoop(loop);
    closing = 0; if (wanted) { const i = wanted; wanted = 0; intro.close(); go(i); } else leaving = setTimeout(() => go(1), 520);
  }
  function climbOut() {                                        // back on the ridge: skis off, hands in his pockets, and the opening takes over on the same picture
    if (at !== 0 || asleep) return; if (!intro) { intro = opening(); intro?.ready({ form: wakeUp }); if (intro) intro.close(); }
    if (intro) closing = 0.9;
  }
  // focusing a field makes the browser scroll these fixed layers; put them straight back
  document.addEventListener('scroll', e => { const t = e.target; if (t.matches && !t.matches('section, textarea')) t.scrollTop = t.scrollLeft = 0; }, true);
  function arrive() {
    const s = stops[at]; pushTo = 0; if (at === 0) climbOut();
    if (s.el) { s.el.classList.add('here'); s.el.inert = false; if (focusNext) { const h = s.el.querySelector('h1, h2'); h.tabIndex = -1; h.style.outline = 'none'; h.focus({ preventScroll: true }); } }
    focusNext = false;
  }
  function go(i, how = 'push') {
    if (asleep) { wanted = i; if (ready) wakeUp(); return; }
    closing = 0; clearTimeout(leaving);                         // a newer wish beats the automatic first step
    i = clamp(i, 0, stops.length - 1); if (!ready || i === at) return;
    for (const s of stops) if (s.el) { s.el.classList.remove('here'); s.el.inert = true; s.el.scrollTop = 0; }
    if (Math.abs(vel) < 0.5 && stops[i].y > u) shove = 0; at = i; landed = false; moving = true; drag = null; mark();
    const now = performance.now(); rush = now - asked < 900; asked = now;
    if (how) history.pushState(null, '', stops[i].id ? '#' + stops[i].id : location.pathname + location.search);
  }
  const index = () => Math.max(0, stops.findIndex(s => s.id === decodeURIComponent(location.hash.slice(1))));
  addEventListener('popstate', () => go(index(), null));
  document.addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'), i = a ? stops.findIndex(s => s.id === a.hash.slice(1)) : -1; if (i > 0) { e.preventDefault(); focusNext = true; go(i); } });
  next.addEventListener('click', () => go(at + 1 < stops.length ? at + 1 : 0));

  const canScroll = (t, d) => { const s = t.closest && t.closest('textarea, section.here'); return s && s.scrollHeight > s.clientHeight + 2 && (d > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 1); };
  const pull = () => { quiet = 0; if (Math.abs(pushTo) < 1) return false; const s = Math.sign(pushTo); pushTo = 0; go(at + s); return true; };
  let wheelAt = -1e4, rest = 0, way = 0, flow = 0, peak = 0, low = Infinity;
  addEventListener('wheel', e => {                              // one gesture, one stop, however quickly the next one follows
    if (e.ctrlKey) return;
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? VH : 1), size = Math.abs(px), gap = e.timeStamp - wheelAt, notch = e.deltaMode === 1 || (!!e.wheelDeltaY && e.wheelDeltaY % 120 === 0); wheelAt = e.timeStamp;      // the event's own time: a late frame must not merge two flicks
    if (canScroll(e.target, e.deltaY)) { armed = false; rest = 260; way = Math.sign(px); flow = peak = 0; low = Infinity; return; }
    e.preventDefault(); if (asleep || !ready) return;
    flow = gap > 170 ? size : flow * 0.6 + size * 0.4; peak = Math.max(peak, flow); if (flow < peak * 0.6) low = Math.min(low, flow);
    if (!armed && (gap > (rest || (notch ? 100 : 170)) || (size >= 8 && px * way < 0) || (!notch && flow > low * 1.8 + 8))) { armed = true; pushTo = 0; }      // a pause, the other way, or a trackpad's fading tail picking up again: a new gesture
    rest = 0; if (!armed) return;
    pushTo = clamp(pushTo + px / STEP, -1, 1); if (pull()) { armed = false; way = Math.sign(px); peak = flow; low = Infinity; }
  }, { passive: false });
  addEventListener('keydown', e => {
    if (asleep) return;
    if (e.target.closest('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    const on = e.target.closest('a, button'), d = ['ArrowDown', 'PageDown', 'ArrowRight'].includes(e.key) || (!on && (e.key === ' ' || e.key === 'Enter')) ? 1 : ['ArrowUp', 'PageUp', 'ArrowLeft'].includes(e.key) ? -1 : 0;
    if (d) { e.preventDefault(); focusNext = true; go(at + d); } else if (e.key === 'Home') go(0); else if (e.key === 'End') go(stops.length - 1);
  });
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return; mx = e.clientX / VW * 2 - 1; my = e.clientY / VH * 2 - 1;
    if (drag && !drag.touch) { wantX = drag.lx + (e.clientX - drag.x) / VW * 2.6; wantY = clamp(drag.ly + (e.clientY - drag.y) / VH * 0.9, -0.4, 0.5); }
  });
  $('scene').addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') drag = { x: e.clientX, y: e.clientY, lx: lookX, ly: lookY }; });
  addEventListener('pointerup', () => { drag = null; });
  let tx = 0, ty = 0, axis = '', held = null;
  addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; axis = ''; held = e.target; drag = null; }, { passive: true });
  addEventListener('touchmove', e => {
    if (asleep) return;
    if (e.touches.length > 1) return; const dx = e.touches[0].clientX - tx, dy = e.touches[0].clientY - ty;
    if (!axis && Math.hypot(dx, dy) > 9) { axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : canScroll(held, -dy) ? 'scroll' : 'y'; if (axis === 'x') drag = { touch: true, lx: lookX }; }
    if (axis === 'scroll') return; if (e.cancelable) e.preventDefault();
    if (axis === 'x') wantX = drag.lx + dx / VW * 1.9;
    if (axis === 'y') { pushTo = clamp(-dy / 70, -1, 1); if (pull()) axis = 'spent'; }
  }, { passive: false });
  for (const n of ['touchend', 'touchcancel']) addEventListener(n, () => { drag = null; pushTo = 0; });

  // ─── Sound, off until asked for ─────────────────────────────────
  let audio = null;
  $('sound').addEventListener('click', e => {
    const b = e.currentTarget, on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); b.textContent = on ? 'Sound on' : 'Sound off';
    if (!audio) {
      const c = new AudioContext(), n = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const noise = (f, q) => { const s = c.createBufferSource(), f_ = c.createBiquadFilter(), g = c.createGain(); s.buffer = n; s.loop = true; f_.type = 'bandpass'; f_.frequency.value = f; f_.Q.value = q; g.gain.value = 0; s.connect(f_).connect(g).connect(c.destination); s.start(0, Math.random() * 3); return { f: f_.frequency, g: g.gain, s }; };
      audio = { c, wind: noise(380, 0.7), fire: noise(1500, 0.6), hiss: noise(3200, 0.5) };
    }
    on ? audio.c.resume() : audio.c.suspend();
  });

  // ─── Run ────────────────────────────────────────────────────────
  const fonts = Promise.allSettled(['600 20px Oswald', '700 20px Oswald', '400 17px Inter', '500 17px Inter', '600 17px Inter'].map(f => document.fonts.load(f)));
  document.fonts.addEventListener('loadingdone', () => { if (ready) layout(); });                              // late fonts never hold up the start: boards are fitted again when they come
  await Promise.race([fonts, new Promise(r => setTimeout(r, 400))]);
  let rs = 0; layout(); addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(layout, 80); });
  let tock = 0, look_ = true, closing = 0, last = 0, slow = 0, seen = 0;
  function draw(dt) {
    look_ = Math.abs(lookX) + Math.abs(lookY) + Math.abs(push) + unsettled > 1e-4;
    if (closing > 0 && (closing -= dt) <= 0 && at === 0) { asleep = true; intro.back(); setTimeout(() => { if (asleep) renderer.setAnimationLoop(null); }, 600); }
    frame(dt); time.value += dt; dawn = Math.min(1, dawn + dt / 2.6); ski(dt); daylight(); sky.position.copy(camera.position); sky.rotation.x = 0.0162 * still1;
    const c = trail(u, tmp); sun.target.position.set(c.x, c.y, c.z - 4); sun.position.copy(sun.target.position).addScaledVector(sunDir, 45);
    flakes.eye.value.copy(camera.position); flakes.px.value = sparks.px.value = renderer.domElement.height;
    for (const s of stops) if (s.el) { s.lamp.visible = Math.abs(u - s.y) < 26; s.group.visible = s.y - u < 75 && u - s.y < 12; }                // signs far off or behind are not drawn
    for (const s of stops) if (s.el) {                         // the browser draws text over everything, so only the board he is at, or walking to or from, shows its text
      const z = camera.position.z - s.centre.z, shown = !!s.seen && z > 1 && z < 19; s.sign.visible = shown;
      if (s.sign.visible) s.el.style.opacity = clamp((19 - z) / 6, 0, 0.999).toFixed(3);
    }
    if (audio) { const t = time.value; audio.wind.g.value = (0.05 + 0.02 * Math.sin(t * 0.5) + 0.015 * Math.sin(t * 1.7)) * (1 - 0.6 * smoothstep(u, 120, 200)); audio.hiss.g.value = 0.10 * gait * (1 - climb) * (0.7 + 0.3 * Math.abs(Math.sin(carve))); audio.wind.f.value = 380 + 150 * Math.sin(t * 0.37); audio.fire.g.value = smoothstep(u, 180, 203) * (Math.random() > 0.93 ? 0.09 : 0.008); }
    if (tock++ % (moving ? (tier < 2 ? 2 : 1) : 8) === 0) renderer.shadowMap.needsUpdate = true;                                        // he moves: every frame; standing still: now and then
    renderer.render(scene, camera); if (moving || look_ || !still) css.render(signs, camera); still = !moving && !look_;
  }
  function bench(i, n = 14) {                                  // typical ms to draw one frame at stop i, waiting for the graphics card each time
    const gl = renderer.getContext(), px = new Uint8Array(4), was = at, ms = [], one = () => { const t = performance.now(); still = false; renderer.shadowMap.needsUpdate = true; draw(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    at = i; one(); one(); for (let k = 0; k < n; k++) ms.push(one()); at = was; return ms.sort((a, b) => a - b)[n >> 1];
  }
  // draw every stop once behind the title, so nothing is compiled or uploaded in the middle of a walk
  for (const s of stops) if (s.el) s.el.inert = true;
  performance.mark('scene built'); settle(scene); const first = intro ? 0 : index(), pause = () => new Promise(r => setTimeout(r));
  renderer.setPixelRatio(0.15); renderer.setSize(VW, VH, false);                                                // tiny: this is about preparing, not looking
  flames.visible = true; await renderer.compileAsync(scene, camera);
  performance.mark('shaders ready'); for (at = 0; at < stops.length; at++) { still = false; draw(0); await pause(); }
  performance.mark('warm'); const cost = t => { tier = t; sharpen(); return Math.max(bench(1, 4), bench(Math.min(7, stops.length - 1), 4)); }, area = t => Math.min(devicePixelRatio || 1, SHARP[t]) ** 2, few = cost(1), many = cost(3), each = Math.max(0, many - few) / (area(3) - area(1));
  for (tier = strong ? 5 : 3; tier > 1 && each * area(tier) > 6;) tier--;                                         // only the part that depends on sharpness counts
  sharpen();
  performance.mark('timed'); at = first; u = laid = stops[at].y; vel = gait = 0; dawn = at || intro ? 1 : 0; still = false;
  ready = true; root.classList.add('ready'); cue.textContent = coarse ? 'Swipe up to set off, drag sideways to look around' : 'Scroll to set off, move the mouse to look around'; mark(); arrive();
  function loop(now) {
    const ms = last ? now - last : 16; last = now; draw(Math.min(ms, 50) / 1000);
    if (ms < 250) { seen++; if (ms > 21) slow++; }
    if (seen >= 24) { if (slow > 9 && tier > 0) { tier--; sharpen(); } seen = slow = 0; }                         // falling behind: fewer pixels, at once
  }
  if (intro) { draw(0); wanted = wanted || index(); intro.ready({ form: wakeUp }); if (wanted) wakeUp(); } else { draw(0); renderer.setAnimationLoop(loop); }
  // the graphics chip can drop out: start over once, and if it happens again show the plain page
  addEventListener('pagehide', e => { if (e.persisted) return; $('scene').removeEventListener('webglcontextlost', lost); renderer.setAnimationLoop(null);  renderer.dispose(); renderer.forceContextLoss(); });      // hand the graphics memory back at once, or reloads pile up
  window.journey = { skip: () => { if (asleep) { asleep = false; dawn = 1; intro.close(); renderer.setAnimationLoop(loop); } }, bench, draw, freeze: () => renderer.setAnimationLoop(null), stops, go, man, camera, state: () => ({ at, u, asleep, moving: moving || closing > 0, vel, tier, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }) };   // read by blender/world/check.py
}
