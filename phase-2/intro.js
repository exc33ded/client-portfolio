/* Designed and built by Mohammed Sarim, https://github.com/exc33ded */
/* ═══════════════════════════════════════════════════════════════
   SUMMIT INTRO — three checkpoints, then it gets out of the way.
     title ──scroll──▶ view (orbit around him) ──scroll──▶ portfolio
   The moves between checkpoints are 60 fps videos rendered in Blender; the orbit
   is a set of stills. The finale is WebGL, drawn in the portfolio's own language:
     survey   – a scan line turns the photo into a contour map (real heights from the .blend)
     collapse – the map breaks into concrete pixels that fall into one terracotta dot
     build    – the dot bursts and its pixels land as the actual headline and portrait
   Then the overlay is deleted, so it can never replay mid-visit.
   Files: res/intro/{wide,tall}/  No dependencies.
   ═══════════════════════════════════════════════════════════════ */
'use strict';

(() => {
  const root = document.documentElement, $ = id => document.getElementById(id);
  const intro = $('intro'), canvas = $('introCanvas');
  let resolveDone;
  let resolveGone;
  window.introDone = new Promise(r => { resolveDone = r; });   // the site is becoming visible: script.js starts the hero
  window.introGone = new Promise(r => { resolveGone = r; });   // overlay deleted: script.js starts its background canvases

  const gl = root.classList.contains('has-intro') &&
    canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) { root.classList.remove('has-intro', 'in-intro'); intro.remove(); resolveDone(); resolveGone(); return; }

  const title = $('introTitle'), hint = $('introHint'), apex = $('introApex'), rise = $('introRise'), fly = $('introFly');
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const others = [...document.body.children].filter(e => e !== intro && e.tagName !== 'SCRIPT');
  others.forEach(e => { e.inert = true; });
  history.scrollRestoration = 'manual';
  scrollTo(0, 0);

  // ─── Device tier ────────────────────────────────────────────────
  const tall = innerHeight > innerWidth;
  const saver = !!(navigator.connection && navigator.connection.saveData);
  const light = tall || saver || innerWidth < 900 || (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
  const dir = `res/intro/${tall ? 'tall' : 'wide'}/`;
  rise.src = dir + 'rise.mp4'; fly.src = dir + 'fly.mp4';

  // ─── Orbit stills: evenly spaced around him, middle one = straight behind ──
  // Each is decoded off-thread, uploaded once into a small ring of textures, then freed,
  // and the shader re-projects between neighbours, so motion is continuous rather than stepped.
  const N = 181, DEGREES = 1.5, COLS = 14, ROWS = 13;             // stills, degrees between them, layout of the distance atlas
  const STILL_H = 1200;           // px, for 1600 wide. The screen shows 900 of it; the rest is room to look up and down
  const LEAN = STILL_H > 900 ? 1 : 1.14;                     // without spare height, ease in this much to make room
  const MID = (N - 1) / 2, STEP = saver ? 4 : light ? 2 : 1;
  const RING = light ? 4 : 5;     // full-size stills kept on the graphics card (~8 MB each)
  const blobs = new Array(N), pending = new Map(), decoding = new Set();
  // A small copy of every other still lives on the graphics card before the visitor may turn that far, so there is
  // always a near neighbour to draw from. Full-size stills replace them when the view is slow or at rest.
  const COARSE = Math.max(2, STEP), small = new Map(), seeds = [];
  let reach = 0;                 // how far (in stills) the view may turn each way: grows as copies arrive
  let frugal = light;
  const opts = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  if (light) Object.assign(opts, { resizeWidth: tall ? 600 : 1120, resizeQuality: 'medium' });
  const toBitmap = b => createImageBitmap(b, opts);
  const get = async name => { const r = await fetch(dir + name); if (!r.ok) throw new Error(r.status); return r.blob(); };

  let lastFrame = null;          // the image that shatters
  Promise.all([get('last.webp').then(toBitmap), get('survey.webp').then(toBitmap)]).then(b => { lastFrame = b; prewarm(); }).catch(() => {});
  fetch('res/intro/depth.webp').then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then(b => { upload(relief, b, gl.LUMINANCE); dirty = true; wake(); }).catch(() => {});

  // download from the middle outwards: every COARSE-th still first, then the ones between
  const order = [];
  for (const odd of [false, true]) for (let d = 0; d <= MID; d += STEP) if ((d % COARSE !== 0) === odd) order.push(...(d ? [MID - d, MID + d] : [MID]));
  let next = 0;
  async function worker() {
    while (next < order.length && state !== 'done') {
      const i = order[next++];
      try { blobs[i] = await get(`o${String(i).padStart(3, '0')}.webp`); wake(); } catch (_) { /* neighbours cover a missing still */ }
    }
  }
  function decode(i) {
    if (!blobs[i] || pending.has(i) || decoding.has(i) || decoding.size > 3 || ring.some(s => s.frame === i)) return;
    decoding.add(i);
    toBitmap(blobs[i]).then(b => { pending.set(i, b); wake(); }, () => { blobs[i] = undefined; }).finally(() => decoding.delete(i));
  }
  function nearest(i, d) { while (i >= 0 && i < N && !blobs[i]) i += d; return i >= 0 && i < N ? i : -1; }

  // ─── GL ─────────────────────────────────────────────────────────
  const COVER = `
    uniform vec2 uRes, uImg;
    vec2 cover(vec2 s){ float a=uRes.x/uRes.y, b=uImg.x/uImg.y; vec2 k = a>b ? vec2(1., b/a) : vec2(a/b, 1.); return (s-.5)*k+.5; }`;
  function program(vs, fs) {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([t, src]) => {
      const s = gl.createShader(t); gl.shaderSource(s, 'precision highp float;' + src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    ['a', 'g', 'k'].forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p);
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  const QUAD_VS = `attribute vec4 a; varying vec2 v; void main(){ v=a.xy*.5+.5; gl_Position=vec4(a.xy,0.,1.); }`;

  // Two neighbouring orbit stills, each re-projected as if the camera had turned on to the wanted angle.
  // D is an atlas of real distances exported from Blender, stored as 7.2 m / distance / 3, so mountains,
  // ground and figure each move by exactly the right amount. Where one still has him standing in front of
  // what we need, the other still is used, so fast turns don't leave copies of him behind.
  const film = program(QUAD_VS, `${COVER}
    varying vec2 v; uniform sampler2D A, B, D; uniform float uCrop, uMix, uPan; uniform vec2 uTurn, uTile; const vec2 GRID=vec2(${COLS}.,${ROWS}.);
    const float f=.8333, H=${(STILL_H / 1600).toFixed(5)}, SHOWN=${(900 / STILL_H).toFixed(5)}; uniform float uLean, uCrisp, uBlur; uniform vec2 uImg2;
    float full(float x){ return (x-.5)*uCrop+(uCrop<1.?-.03:0.)+.5; }
    float nearAt(float tile, vec2 q){ return texture2D(D,(vec2(mod(tile,GRID.x),floor(tile/GRID.x))+clamp(vec2(full(q.x),q.y),vec2(.004,.007),vec2(.996,.993)))/GRID).r*3.; }
    vec4 view(sampler2D T, float tile, float turn, vec2 q){
      float x=(full(q.x)-.5)/f, y=(q.y-.5)*H/f, near=nearAt(tile,q);
      vec2 flow=vec2(f*(1.+x*x-(1.-.09*x)*near)/uCrop, f*y*(x+.09*near)/H), s=q+turn*flow;
      float hidden=smoothstep(.02,.10,nearAt(tile,s)-near), off=step(1.,s.x)+step(s.x,0.);
      vec3 c=texture2D(T,s).rgb;
      // resampling between stills softens them a little: put back what was lost so sharpness stays level while turning
      if(uCrisp>0.){ vec2 d=1.1/uImg2; c=max(c+uCrisp*(c-.25*(texture2D(T,s+d).rgb+texture2D(T,s-d).rgb+texture2D(T,s+vec2(d.x,-d.y)).rgb+texture2D(T,s+vec2(-d.x,d.y)).rgb)),0.); }
      vec2 m=flow*uBlur;
      if(abs(uBlur)>.0003) c=(c+texture2D(T,s+m*.5).rgb+texture2D(T,s-m*.5).rgb+texture2D(T,s+m*.25).rgb+texture2D(T,s-m*.25).rgb+texture2D(T,s+m*.375).rgb+texture2D(T,s-m*.375).rgb+texture2D(T,s+m*.125).rgb+texture2D(T,s-m*.125).rgb)/9.;
      return vec4(c, (1.-hidden)*(1.-.98*off)+.002);
    }
    void main(){
      vec2 q=cover(vec2(v.x,1.-v.y)); q=vec2(mix(uCrop<1.?.5:.425,q.x,1./uLean),.5+(q.y-.5)*SHOWN/uLean+uPan); vec4 a=view(A,uTile.x,uTurn.x,q), b=view(B,uTile.y,uTurn.y,q);
      float wa=a.a*(1.-uMix), wb=b.a*uMix; gl_FragColor=vec4((a.rgb*wa+b.rgb*wb)/(wa+wb+1e-5),1.);
    }`);

  // The portfolio's palette: void, slate, cloudy grey, dusty concrete, terracotta
  const DRAFT = `
    uniform sampler2D L; const vec3 VOID=vec3(.0745,.0824,.0941), TERRA=vec3(.70,.49,.385);
    vec3 drafted(vec3 p, vec2 q){
      vec3 l=texture2D(L,q).rgb; float land=step(.3,l.b), y=dot(p,vec3(.3,.59,.11));
      vec3 c=VOID+land*vec3(.105,.115,.125)*smoothstep(.12,.8,y);
      c+=vec3(.640,.667,.682)*l.r*.42+vec3(.761,.780,.773)*clamp(l.b*2.-1.,0.,1.)*.75;
      return mix(c,TERRA,l.g);
    }`;
  const survey = program(QUAD_VS, `${COVER}${DRAFT}
    varying vec2 v; uniform sampler2D A; uniform float uG, uAlpha, uZoom; uniform vec2 uPeak;
    void main(){
      vec2 q=mix(uPeak,cover(vec2(v.x,1.-v.y)),1./uZoom); vec3 p=texture2D(A,q).rgb, d=drafted(p,q);
      float s=uG*1.16-.06, e=v.y-s, done=1.-smoothstep(-.05,.0,e);
      vec3 c=mix(p,d,done);
      c+=TERRA*(exp(-abs(e)*uRes.y*.45)*.95+exp(min(e,0.)*16.)*step(e,0.)*.30)*(1.-smoothstep(.9,1.,uG));   // scan line + its trail
      gl_FragColor=vec4(c,1.)*uAlpha;
    }`);

  // Page-coloured cover that opens from the dot, with compass ring, diamond, crosshair and the site's 80px grid.
  const curtain = program(QUAD_VS, `
    varying vec2 v; uniform vec2 uRes; uniform float uC, uB, uPx;
    const vec3 VOID=vec3(.0745,.0824,.0941), TERRA=vec3(.70,.49,.385), CLOUD=vec3(.640,.667,.682);
    float line(float d, float w, float px){ return 1.-smoothstep(w*.5, w*.5+px*1.2, abs(d)); }
    void main(){
      float m=min(uRes.x,uRes.y), px=1./m, u=uPx*px; vec2 p=(v-.5)*uRes*px; float r=length(p), far=length(uRes)*px*.5;
      float t=clamp(uB*1.9,0.,1.), R=(1.-pow(1.-t,2.6))*(far+.25), life=uB>0. ? 1.-smoothstep(.22,.56,uB) : 0.;
      float a=uB>0. ? smoothstep(R-.30*t-.02,R,r) : 1.;
      float th=atan(p.y,p.x)/6.28318+.5, f=abs(fract(th*72.)-.5), big=step(fract(th*12.+1./12.*.5),1./6.);
      vec3 c=vec3(0.);
      c+=TERRA*line(r-R,1.6*u,px)*life;
      c+=CLOUD*step(.5-.9/72./max(r,.02)*u*72.*.16,f)*step(R,r)*step(r,R+.012+.012*big)*life*.7;
      c+=CLOUD*line(r-R*.62,1.*u,px)*step(.5,fract(th*48.))*life*.45;
      c+=CLOUD*line((abs(p.x)+abs(p.y))-R*.86,1.*u,px)*life*.35;
      float arm=R*1.35; c+=CLOUD*(line(p.x,1.*u,px)*step(abs(p.y),arm)+line(p.y,1.*u,px)*step(abs(p.x),arm))*life*.28;
      vec2 g=mod(vec2(v.x,1.-v.y)*uRes/uPx,80.); c+=CLOUD*(step(g.x,1.)+step(g.y,1.))*exp(-abs(r-R)*5.)*life*.16;
      float charge=smoothstep(.5,1.,uC)*(1.-smoothstep(0.,.10,uB));
      c+=mix(TERRA,vec3(.93,.94,.93),smoothstep(5.*u,1.*u,r))*(smoothstep(6.5*u,5.*u,r)+.0012/(r*r+.003))*charge;
      c+=TERRA*exp(-r*4.)*smoothstep(0.,.03,uB)*(1.-smoothstep(.03,.20,uB))*.55;
      gl_FragColor=vec4(VOID*a+c,a);
    }`);

  // a: home cell + two randoms, g: landing spot + size, k: landing colour
  const dust = program(`${COVER}${DRAFT}
    attribute vec4 a, g, k; uniform float uC, uB, uCell, uPx, uZoom; uniform vec2 uPeak; uniform sampler2D A; varying vec4 c;
    float ss(float x){ x=clamp(x,0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }
    void main(){
      vec2 asp=uRes/min(uRes.x,uRes.y), p=(a.xy-.5)*asp; float r=length(p), far=length(asp)*.5;
      // outer pixels let go first, the rest follow in a ragged wave
      float w=clamp((uC-(1.-r/far)*.26-a.z*.20)/.54,0.,1.); w=w*w*(3.-2.*w);
      float ang=w*w*(1.3+a.w*1.1); vec2 q=p*(1.-w)*(1.+sin(w*3.14159)*(a.w-.5)*.2);
      q=mat2(cos(ang),sin(ang),-sin(ang),cos(ang))*q;
      vec2 uv=mix(uPeak,cover(vec2(a.x,1.-a.y)),1./uZoom); vec3 base=drafted(texture2D(A,uv).rgb,uv);
      // masonry tones, so the lines don't vanish into single dark pixels
      float n=fract(a.w*13.7); vec3 tone=n<.16 ? TERRA : n<.45 ? vec3(.478,.510,.541) : n<.75 ? vec3(.640,.667,.682) : vec3(.761,.780,.773);
      vec3 col=mix(base,tone,smoothstep(.02,.35,w)*.8);
      float size=mix(uCell*1.06,max(1.6,2.1*uPx),smoothstep(0.,.6,w)), al=smoothstep(0.,.05,uC);
      if(uB>0.){
        float th=a.z*6.28318, out1=1.-exp(-7.*uB), land=ss((uB-.12-a.w*.17)/.47);
        vec2 burst=vec2(cos(th),sin(th))*fract(a.w*7.31)*far*out1, home=(g.xy-.5)*asp, d=home-burst;
        q=mix(burst,home,land)+vec2(-d.y,d.x)*sin(land*3.14159)*.16*(a.z-.5);
        size=mix(max(1.6,2.4*uPx),g.z,ss(land*1.3-.3)); col=mix(tone,k.rgb,smoothstep(.35,.95,land));
        al=(1.-smoothstep(.86,1.,uB))*mix(1.,k.a,land);
      }
      c=vec4(col*al,al); gl_Position=vec4(q/asp*2.,0.,1.); gl_PointSize=size;
    }`, `varying vec4 c; void main(){ gl_FragColor=c; }`);

  const quad = gl.createBuffer(), pts = gl.createBuffer(), goals = gl.createBuffer(), tints = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,0,0, 3,-1,0,0, -1,3,0,0]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  // units 0-2 hold the last flight frame, its contour map and the distance atlas; stills are bound to units 3 and 4 as needed
  const SCRATCH = 3;
  const bind = (slot, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, slot.t); };
  const makeTex = (unit = SCRATCH) => {
    const slot = { t: gl.createTexture(), unit, frame: -1 }; bind(slot, unit);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]
      .forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    return slot;
  };
  const upload = (slot, b, fmt = gl.RGB) => {
    bind(slot, slot.unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, fmt, gl.UNSIGNED_BYTE, b);
    const size = [b.width, b.height]; b.close(); return size;
  };
  const shatter = makeTex(0), chart = makeTex(1), relief = makeTex(2), ring = [];
  for (let i = 0; i < RING; i++) ring.push(makeTex());
  let img = tall ? [680, 900] : [1600, 900];       // the part of a picture that fills the screen

  let seedAt = 0, seeding = 0;
  function seed() {                                 // returns true while there is still something to load
    if (!seeds.length) for (let d = 0; d <= MID; d += COARSE) for (const i of d ? [MID - d, MID + d] : [MID]) seeds.push(i);
    for (let k = 0; k < seeds.length && seeding < 2; k++) {
      const i = seeds[k]; if (!blobs[i] || small.has(i)) continue;
      small.set(i, null); seeding++;
      createImageBitmap(blobs[i], { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: tall ? 240 : frugal ? 360 : 512, resizeQuality: 'medium' })
        .then(b => { small.set(i, b); wake(); }, () => {}).finally(() => { seeding--; });
    }
    if (seedAt++ % 2 === 0) for (const [i, b] of small) if (b && !b.t) { const slot = makeTex(); upload(slot, b); slot.frame = i; small.set(i, slot); break; }
    const up = i => { const c = small.get(i); return c && c.t; };
    while (reach < MID && up(MID) && up(MID - reach - COARSE) && up(MID + reach + COARSE)) reach += COARSE;
    return seeding > 0 || [...small.values()].some(b => b && !b.t);
  }

  // ─── Size + quality tier ────────────────────────────────────────
  let quality = light ? 1 : 2, W = 0, H = 0, count = 0, cell = 4;
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, [0.75, 1, 1.25][quality]);
    W = canvas.width = Math.max(1, Math.round(intro.clientWidth * dpr));
    H = canvas.height = Math.max(1, Math.round(intro.clientHeight * dpr));
    gl.viewport(0, 0, W, H);
    cell = Math.sqrt(W * H / [5000, 12000, 24000][quality]);
    const cols = Math.ceil(W / cell), rows = Math.ceil(H / cell), d = new Float32Array(cols * rows * 4);
    count = cols * rows;
    for (let i = 0; i < count; i++) d.set([(i % cols + 0.5) / cols, ((i / cols | 0) + 0.5) / rows, Math.random(), Math.random()], i * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, pts); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    stale = true;
    if (ready && state !== 'view') buildGoals();
    dirty = true; wake();
  }
  function draw(prog, buf, n, mode, set) {
    gl.useProgram(prog.p); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.uniform2f(prog.u.uRes, W, H); if (prog.u.uImg) gl.uniform2f(prog.u.uImg, img[0], img[1]);
    set(prog.u); gl.drawArrays(mode, 0, n);
  }
  let sweep = 0;                 // stills turned since the last frame: drives the motion blur
  const CRISP = 0.25;             // calibrated by measuring edge contrast along a turn
  const filmPass = (lo, hi, pos, mix, gap) => draw(film, quad, 3, gl.TRIANGLES, u => {
    bind(lo, SCRATCH); bind(hi, SCRATCH + 1);
    gl.uniform1i(u.A, SCRATCH); gl.uniform1i(u.B, SCRATCH + 1); gl.uniform1i(u.D, 2);
    gl.uniform2f(u.uTurn, (lo.frame - pos) * DEG, (hi.frame - pos) * DEG); gl.uniform2f(u.uTile, lo.frame, hi.frame);
    gl.uniform1f(u.uMix, mix); gl.uniform1f(u.uCrisp, frugal ? 0 : CRISP * (1 - Math.abs(2 * gap - 1))); gl.uniform2f(u.uImg2, img[0], STILL_H); gl.uniform1f(u.uBlur, frugal ? 0 : clamp(sweep * DEG * 0.4, -0.022, 0.022)); gl.uniform1f(u.uLean, 1 + (LEAN - 1) * lean); gl.uniform1f(u.uPan, tilt * (1 - 900 / STILL_H / (1 + (LEAN - 1) * lean)) / 2); gl.uniform1f(u.uCrop, tall ? 0.425 : 1);
  });

  const DEG = DEGREES * Math.PI / 180;
  let drawn = false, loading = false, calm = 0;        // calm: ms since the view last moved
  // Draws the orbit at fractional position `pos`; returns false until the first still is ready.
  function renderOrbit(pos, vel) {
    // moving fast, skip stills: re-projection covers the gaps and the decoder keeps up
    const turning = frugal ? calm < 250 : Math.abs(vel) * DEGREES > 0.22, stride = STEP * (Math.abs(vel) > 0.9 ? 4 : Math.abs(vel) > 0.4 ? 2 : 1), way = vel < 0 ? -1 : 1;
    const grid = MID + Math.round((pos - MID) / stride) * stride;
    loading = seed();
    if (!turning) for (const k of frugal ? [0, 1, -1] : [0, 1, -1, 2, 3]) { const i = grid + k * stride * way; if (i >= 0 && i < N) decode(i); }

    // at most one upload per frame, the most useful first
    if (pending.size && !turning) {
      const [i] = [...pending.keys()].sort((a, b) => Math.abs(a - pos) - Math.abs(b - pos));
      const slot = ring.reduce((far, s) => (s.frame < 0 ? 1e9 : Math.abs(s.frame - pos)) > (far.frame < 0 ? 1e9 : Math.abs(far.frame - pos)) ? s : far);
      upload(slot, pending.get(i)); slot.frame = i; pending.delete(i);
      if (pending.size > 4) for (const [k, b] of pending) if (Math.abs(k - pos) > 8) { b.close(); pending.delete(k); }
    }
    let lo = null, hi = null;
    for (const s of ring) {
      if (s.frame < 0) continue;
      if (s.frame <= pos && (!lo || s.frame > lo.frame)) lo = s;
      if (s.frame >= pos && (!hi || s.frame < hi.frame)) hi = s;
    }
    for (const s of small.values()) {                // small copies fill in wherever no full-size still is at hand
      if (!s || !s.t) continue;
      if (s.frame <= pos && (!lo || s.frame > lo.frame)) lo = s;
      if (s.frame >= pos && (!hi || s.frame < hi.frame)) hi = s;
    }
    if (!lo && !hi) return drawn;
    lo = lo || hi; hi = hi || lo;
    const m = hi.frame > lo.frame ? (pos - lo.frame) / (hi.frame - lo.frame) : 0;
    // mostly one still at a time with a short hand-over in the middle: a long blend makes sharpness pulse while turning
    const x = clamp((m - 0.32) / 0.36);
    filmPass(lo, hi, pos, lo === hi ? 0 : Math.min(0.999, Math.max(0.001, x * x * (3 - 2 * x))), lo === hi ? 0 : m);
    return drawn = true;
  }
  // First use of a shader or texture stalls the GPU, so spend that while the title is up
  function prewarm() {
    if (!lastFrame) return;
    upload(chart, lastFrame[1]);
    const t0 = performance.now(); upload(shatter, lastFrame[0]);
    const took = performance.now() - t0;
    shatter.frame = 0; lastFrame = null;
    if (took > 28) relieve();      // measured: ~10-18 ms on a mid-range PC, ~50+ on a slow one. Decide now, not mid-turn
    warm();
  }
  let built = false;             // landing spots are on the graphics card; never draw the dust before that
  function warm() {
    if (built && shatter.frame === 0 && state === 'title') { renderFinale(0.5, 0, 0); renderFinale(1, 0.5, 0); renderFinale(1, 1, 0.5); }
  }
  const PEAK = [tall ? 0.571 : 0.5, 0.417];        // summit in the last flight frame
  const PUSH = 0.39, EASE = 0.6;                   // flight's closing speed (1/s) and how long it takes to settle (s)
  const lens = u => { gl.uniform2f(u.uPeak, PEAK[0], PEAK[1]); gl.uniform1f(u.uZoom, 1 + PUSH * EASE * (1 - Math.exp(-clock / 1000 / EASE))); };
  // Device can't keep up while looking around: smaller stills, fewer of them, fewer pixels
  function relieve() {
    frugal = true;
    opts.resizeWidth = Math.min(opts.resizeWidth || 1e4, tall ? 600 : 960); opts.resizeQuality = 'medium';
    if (quality > 0) { quality--; resize(); }
    pending.forEach(b => b.close()); pending.clear();
  }
  let stale = false;             // landing spots need re-measuring
  let ready = false;             // fonts + portrait loaded: the landing spots can be measured
  addEventListener('load', () => document.fonts.ready.then(() => { if (state !== 'done') { ready = true; buildGoals(); warm(); } }));
  function renderFinale(g, c, b) {
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const ok = shatter.frame === 0;
    const chartPass = alpha => draw(survey, quad, 3, gl.TRIANGLES, u => { gl.uniform1i(u.A, 0); gl.uniform1i(u.L, 1); gl.uniform1f(u.uG, g); gl.uniform1f(u.uAlpha, alpha); lens(u); });
    if (c <= 0 && ok) { chartPass(1); return; }
    const px = W / innerWidth;
    draw(curtain, quad, 3, gl.TRIANGLES, u => { gl.uniform1f(u.uC, c); gl.uniform1f(u.uB, b); gl.uniform1f(u.uPx, px); });
    if (!ok || !built) return;
    if (c < 0.1) chartPass(1 - c / 0.1);
    gl.enableVertexAttribArray(1); gl.bindBuffer(gl.ARRAY_BUFFER, goals); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(2); gl.bindBuffer(gl.ARRAY_BUFFER, tints); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    draw(dust, pts, count, gl.POINTS, u => { gl.uniform1i(u.A, 0); gl.uniform1i(u.L, 1); gl.uniform1f(u.uC, c); gl.uniform1f(u.uB, b); gl.uniform1f(u.uCell, cell); gl.uniform1f(u.uPx, px); lens(u); });
    gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2);
  }

  // Paint the hero's real headline, portrait and frames into a scratch canvas exactly where the page
  // has them, then give every particle one of those painted pixels to land on.
  function buildGoals() {
    stale = false;
    // the typewriter empties this paragraph when the hero starts; hold its height so nothing shifts off its pixels
    const sub = $('heroSub'); sub.style.minHeight = ''; sub.style.minHeight = sub.offsetHeight + 'px';
    const vw = innerWidth, vh = innerHeight, cv = document.createElement('canvas'); cv.width = vw; cv.height = vh;
    const x = cv.getContext('2d', { willReadFrequently: true });
    const glyphs = sel => document.querySelectorAll(sel).forEach(el => {
      const st = getComputedStyle(el), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
      x.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`; x.fillStyle = st.color; x.textBaseline = 'alphabetic';
      for (let n; (n = walk.nextNode());) for (let i = 0; i < n.length; i++) {
        const ch = st.textTransform === 'uppercase' ? n.data[i].toUpperCase() : n.data[i]; if (!ch.trim()) continue;
        range.setStart(n, i); range.setEnd(n, i + 1);
        const b = range.getBoundingClientRect(), m = x.measureText(ch);
        x.fillText(ch, b.left, b.top + (b.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
      }
    });
    const boxes = (sel, fill) => document.querySelectorAll(sel).forEach(el => {
      const b = el.getBoundingClientRect(), st = getComputedStyle(el);
      if (fill) { x.fillStyle = st.backgroundColor; x.fillRect(b.left, b.top, b.width, b.height); }
      else { x.strokeStyle = 'rgb(122,130,138)'; x.lineWidth = 2; x.strokeRect(b.left + 1, b.top + 1, b.width - 2, b.height - 2); }
    });
    boxes('.status-plaque, .megalith-scale-telemetry, .hero-eyebrow, .btn-secondary-arch');
    boxes('.btn-primary-arch, .nav-logo .logo-box', true);
    glyphs('.hero-heading .line, .nav-logo .logo-rest, .stat-n');
    const ph = $('heroPhoto'), b = ph.getBoundingClientRect(), k = Math.max(b.width / ph.naturalWidth, b.height / ph.naturalHeight);
    if (ph.naturalWidth) x.drawImage(ph, (ph.naturalWidth - b.width / k) / 2, (ph.naturalHeight - b.height / k) / 2, b.width / k, b.height / k, b.left, b.top, b.width, b.height);
    const inPhoto = (px, py) => px >= b.left && px < b.right && py >= b.top && py < b.bottom;

    const d = x.getImageData(0, 0, vw, vh).data, spots = [];
    for (let i = 0, n = vw * vh; i < n; i++) if (d[i * 4 + 3] > 90 && (Math.random() < 0.5 || !inPhoto(i % vw, i / vw | 0))) spots.push(i);
    const goal = new Float32Array(count * 4), tint = new Uint8Array(count * 4), dens = Math.sqrt(spots.length / count), scale = W / vw;
    for (let j = 0; j < count; j++) {
      const i = spots.length ? spots[(j + Math.random()) / count * spots.length | 0] : Math.random() * vw * vh | 0, px = i % vw, py = i / vw | 0;
      goal.set([(px + 0.5) / vw, 1 - (py + 0.5) / vh, Math.max(1.5, dens * (inPhoto(px, py) ? 1.75 : 1.2) * scale), 0], j * 4);
      tint.set(spots.length ? d.subarray(i * 4, i * 4 + 4) : [122, 130, 138, 0], j * 4);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, goals); gl.bufferData(gl.ARRAY_BUFFER, goal, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, tints); gl.bufferData(gl.ARRAY_BUFFER, tint, gl.STATIC_DRAW);
    built = true;
  }

  // ─── State ──────────────────────────────────────────────────────
  // title → rise → view → leave → fly → burst → done   (view can also go back to title)
  let state = 'title', dirty = true, raf = 0, last = 0, clock = 0, slow = 0, fast = 0;
  let room = 0, base = MID, across = 0, edge = 0, yaw = MID, yawTo = MID, yawV = 0, aim = MID, tilt = 0, tiltTo = 0, tiltV = 0, lean = 0,          // tilt: -1 up, 1 down
     guard = 0, prevNow = 0;
  // Elastic pull: wheel/drag stretches it, letting go springs it home, past 1 it commits
  let pull = 0, pullV = 0, held = 0, armed = true, quiet = 0;
  const NEED = { title: 80, view: 150 };     // px of wheel travel to commit: one notch, about two notches
  const SURVEY = 1250, COLLAPSE = 1150, HOLD = 120, BUILD = 2500;

  function wake() { if (!raf && state !== 'done') { last = 0; raf = requestAnimationFrame(tick); } }
  function setState(s) { state = s; intro.dataset.state = s; clock = 0; dirty = true; wake(); }

  function playVideo(v, then) {
    const fail = () => { if (state === 'rise' || state === 'fly') finish(); };
    clearTimeout(guard); guard = setTimeout(fail, 12000);                    // never trap a visitor on a dead connection
    v.currentTime = 0;
    v.onplaying = () => { clearTimeout(guard); guard = setTimeout(fail, 15000); const show = () => { v.classList.add('on'); then.start && then.start(); }; v.requestVideoFrameCallback ? v.requestVideoFrameCallback(show) : show(); };
    v.onended = () => { clearTimeout(guard); then.end(); };
    v.onerror = fail;
    v.play().catch(fail);
  }
  // the sunrise video gets the bandwidth first; the stills follow while the title is still up
  let started = false;
  function startStills() { if (started) return; started = true; for (let k = 0; k < 6; k++) worker(); }
  if (!saver) { rise.addEventListener('canplaythrough', startStills, { once: true }); setTimeout(startStills, 2500); }
  function toView() {
    setState('rise');
    startStills();
    fly.preload = 'auto';
    playVideo(rise, { end: () => { yaw = yawTo = aim = base = MID; edge = across = 0; yawV = sweep = tilt = tiltTo = tiltV = lean = 0; intro.classList.remove('looked'); armed = false; rearm(); setState('view'); prime(); } });
  }
  function prime() { fly.play().then(() => { if (state === 'view') { fly.pause(); fly.currentTime = 0; } }).catch(() => {}); }
  function toTitle() { canvas.classList.remove('on'); rise.classList.remove('on'); setState('title'); }
  function toPortfolio() { edge = 0; aim = yawTo = MID; tiltTo = 0; setState('leave'); }                  // swing back behind him, then go
  // pin the "+1480M // APEX" tag (same label as the site's elevation ruler) to the summit in the frame
  function placeApex() {
    const [iw, ih] = img, k = Math.max(innerWidth / iw, intro.clientHeight / ih), [u, v] = PEAK;
    apex.style.left = innerWidth / 2 + (u - 0.5) * iw * k + 'px'; apex.style.top = intro.clientHeight / 2 + (v - 0.5) * ih * k + 'px';
  }
  function startFly() {
    if (stale) setTimeout(buildGoals, 500);      // the flight is a video, so there is time to spare
    setState('fly');
    playVideo(fly, { start: () => canvas.classList.remove('on'), end: () => { placeApex(); renderFinale(0, 0, 0); canvas.classList.add('on', 'now'); setState('burst'); } });
  }
  let opened = false, laid = false, revealed = false;
  function open() {                                                          // the site is now visible through the blast
    if (opened) return; opened = true;
    root.classList.remove('in-intro');
    others.forEach(e => { e.inert = false; });
    resolveDone();
  }
  function finish(fade) {
    if (state === 'done') return;
    if (scrollY && !opened) scrollTo(0, 0);
    open(); state = 'done'; clearTimeout(guard); cancelAnimationFrame(raf);
    const bye = () => {
      intro.style.display = 'none'; root.classList.remove('has-intro');
      setTimeout(() => {
        pending.forEach(b => b.close()); pending.clear(); small.clear(); blobs.length = 0;
        [rise, fly].forEach(v => { v.onerror = null; v.removeAttribute('src'); v.load(); });
        const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
        intro.remove(); resolveGone();
      }, 60);
    };
    removeEventListener('wheel', onWheel); removeEventListener('keydown', onKey);
    if (fade) { intro.classList.add('leaving'); setTimeout(bye, 450); } else bye();
  }

  function commit(dir) {
    held = 0;                                                                // the spring relaxes by itself during the move
    if (state === 'title' && dir > 0) toView();
    else if (state === 'view') dir > 0 ? toPortfolio() : toTitle();
  }

  // ─── Loop: runs only while something moves ──────────────────────
  function tick(now) {
    raf = 0;
    const dt = last ? Math.min(now - last, 50) : 16.7;
    if (last && (state === 'view' || state === 'burst')) {                    // step down a tier if it can't hold the frame rate
      now - last > 24 ? slow++ : fast++;
      if (slow + fast > 24) { if (slow > 5 && state === 'view') relieve(); slow = fast = 0; }
    }
    last = now; clock += dt;
    let moving = false;

    // elastic spring, critically damped: it gives and returns without wobbling
    if (pull || pullV || held) {
      quiet += dt;
      if (quiet > 380 && !touching) held = 0;                                 // let the next wheel notch arrive before relaxing
      const h = dt / 1000;
      for (let i = 0; i < 4; i++) { pullV += (-90 * (pull - held) - 19 * pullV) * h / 4; pull += pullV * h / 4; }
      if (!held && Math.abs(pull) < 0.002 && Math.abs(pullV) < 0.02) pull = pullV = 0;
      if (state === 'title') title.style.transform = `translate3d(0,${(-pull * 7).toFixed(3)}vh,0) scale(${(1 + pull * 0.07).toFixed(5)})`;
      else canvas.style.transform = fly.style.transform = `scale(${(1 + Math.max(0, pull) * 0.04).toFixed(5)})`;
      moving = true;
    }
    if (state === 'rise') { loading = seed(); moving = true; }      // the small set loads while the sunrise plays
    if (state === 'view' || state === 'leave' || (state === 'fly' && clock < 700)) {
      const w = state === 'view' ? 24 : 13, h = dt / 1000, was = yaw;
      const top = 200 / DEGREES * h, pace = 1 - Math.exp(-h / 0.025);               // at most 200 degrees a second
      let drifting = false;
      if (state === 'view' && edge) {
        const from = base;
        base = clamp(base - edge * DRIFT * h, Math.min(MID, SPAN / 2), Math.max(MID, N - 1 - SPAN / 2));
        drifting = base !== from; if (drifting) aim = clamp(base + across, 0, N - 1);
      }
      room = Math.min(reach, room + 60 / DEGREES * h);                              // the limit opens gradually, not in steps
      const goal = state === 'view' ? clamp(aim, MID - room, MID + room) : MID;      // never past what is loaded
      if (state === 'view') yawTo += clamp((goal - yawTo) * pace, -top, top); else yawTo = MID;
      if (Math.abs(goal - yawTo) < 0.004) yawTo = goal;
      const e = Math.exp(-w * h), ta = tilt - tiltTo, tk = (tiltV + w * ta) * h, leaning = tilt !== tiltTo;
      tilt = tiltTo + (ta + tk) * e; tiltV = (tiltV - w * tk) * e;
      if (Math.abs(tiltTo - tilt) < 0.0005 && Math.abs(tiltV) < 0.005) { tilt = tiltTo; tiltV = 0; }
      const leanTo = state === 'view' && intro.classList.contains('looked') ? 1 : 0, easing = LEAN > 1 && Math.abs(leanTo - lean) > 0.0005;
      lean = easing ? lean + (leanTo - lean) * (1 - Math.exp(-w * 0.6 * h)) : leanTo;
      const a = yaw - yawTo, k = (yawV + w * a) * h;      // exact solution: smooth at any frame rate
      yaw = yawTo + (a + k) * e; yawV = (yawV - w * k) * e;
      if (Math.abs(yawTo - yaw) < 0.01 && Math.abs(yawV) < 0.05) { yaw = yawTo; yawV = 0; }
      sweep += (yaw - was - sweep) * 0.5; if (Math.abs(sweep) < 0.004) sweep = 0;
      calm = Math.abs(yaw - was) > 0.002 ? 0 : calm + dt;
      const settling = frugal && calm < 300;                                        // light devices sharpen once the mouse has stopped
      if (yaw !== was || sweep || settling || leaning || easing || dirty || pending.size || loading || !drawn) { if (renderOrbit(yaw, yaw - was) && state !== 'fly') canvas.classList.add('on'); dirty = false; }
      moving = moving || yaw !== yawTo || yawTo !== goal || room < reach || settling || drifting || sweep !== 0 || tilt !== tiltTo || easing || pending.size > 0 || loading;
      if (state === 'leave' && (Math.abs(yaw - MID) < 1.5 || clock > 900)) startFly();
    }
    if (state === 'burst') {
      const g = clamp(clock / SURVEY), c = clamp((clock - SURVEY) / COLLAPSE), b = clamp((clock - SURVEY - COLLAPSE - HOLD) / BUILD);
      apex.classList.toggle('on', g > 0.52 && c < 0.06);
      if (c >= 1 && !laid) { laid = true; root.classList.remove('in-intro'); }
      if (b > 0 && !revealed) { revealed = true; intro.classList.add('open'); }
      if (b > 0.72) open();
      renderFinale(g * g * (3 - 2 * g), c, b);
      if (b >= 1) { finish(); return; }
      moving = true;
    }
    if (moving) raf = requestAnimationFrame(tick);
  }

  // ─── Input ──────────────────────────────────────────────────────
  let touching = false, tx = 0, ty = 0, axis = '', yaw0 = MID, tilt0 = 0, armTimer = 0;
  const rearm = () => { clearTimeout(armTimer); armTimer = setTimeout(() => { armed = true; }, 160); };
  const waiting = () => state === 'title' || state === 'view';
  function stretch(v) { held = clamp(v, state === 'title' ? -0.25 : -1.05, 1.05); quiet = 0; wake(); if (Math.abs(held) >= 1) commit(Math.sign(held)); }

  function onWheel(e) {
    if (opened) return;
    e.preventDefault();
    if (!waiting()) return;
    if (!armed) { rearm(); return; }                                        // swallow leftover trackpad momentum
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1);
    stretch(held + px / NEED[state]);
  }
  function onKey(e) {
    if (e.key === 'Escape') { finish(true); return; }
    if (e.target.closest && e.target.closest('button')) return;
    const k = e.key;
    if (['ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); if (waiting()) commit(1); }
    else if (!opened && (k === 'Home' || k === 'End')) e.preventDefault();
    else if (['ArrowUp', 'PageUp'].includes(k)) { e.preventDefault(); if (state === 'view') commit(-1); }
    else if (state === 'view' && (k === 'ArrowLeft' || k === 'ArrowRight')) { look(aim + (k === 'ArrowLeft' ? 8 : -8)); }
  }
  // The screen's width covers SPAN stills (85 degrees); `base` is where its middle points. Rest near an edge and base drifts on.
  const SPAN = 85 / DEGREES, DRIFT = 50 / DEGREES;
  function look(i, up) { if (up !== undefined) tiltTo = clamp(up, -1, 1); aim = clamp(i, 0, N - 1); intro.classList.add('looked'); wake(); }

  addEventListener('wheel', onWheel, { passive: false });
  addEventListener('keydown', onKey);
  intro.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && state === 'view' && !held) {
      const x = e.clientX / innerWidth - 0.5;
      edge = Math.sign(x) * clamp((Math.abs(x) - 0.38) / 0.1);
      across = -x * SPAN;
      look(base + across, (e.clientY / innerHeight - 0.5) * 2.2);
    }
  });
  intro.addEventListener('touchstart', e => { touching = true; axis = ''; tx = e.touches[0].clientX; ty = e.touches[0].clientY; yaw0 = aim; tilt0 = tiltTo; armed = true; }, { passive: true });
  intro.addEventListener('touchmove', e => {
    if (opened) return;
    e.preventDefault();
    if (!touching || !waiting()) return;
    const dx = e.touches[0].clientX - tx, dy = e.touches[0].clientY - ty;
    if (!axis && Math.hypot(dx, dy) > 8) axis = state === 'view' && Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (axis === 'x') look(yaw0 + dx / innerWidth * SPAN, tilt0 - dy / innerHeight * 3);
    else if (axis === 'y') { stretch(-dy / (state === 'title' ? 90 : 150)); if (!waiting()) touching = false; }
  }, { passive: false });
  const release = () => { touching = false; held = 0; wake(); };
  intro.addEventListener('touchend', release); intro.addEventListener('touchcancel', release);
  $('introSkip').addEventListener('click', () => finish(true));
  canvas.addEventListener('webglcontextlost', () => finish());

  if (matchMedia('(pointer: coarse)').matches) hint.textContent = 'Drag to look around  ·  Swipe up to enter';
  new ResizeObserver(resize).observe(intro);
  setState('title'); resize();
})();
