/* The opening from Experiment 1: title, sunrise, and a 270 degree look-around made of Blender stills.
     title ──scroll──▶ rise (video) ──▶ view ──scroll──▶ the live world (journey.js), which starts on the same ridge with the same picture
   Climbing back up to the ridge comes back here. The world loads while this plays. `opening()` returns null when it cannot run. */
export function opening() {
  const $ = id => document.getElementById(id), intro = $('intro'), canvas = $('introCanvas');
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl || !window.createImageBitmap || !window.ResizeObserver) { intro.remove(); return null; }
  document.documentElement.classList.add('opening');
  const title = $('introTitle'), hint = $('introHint'), rise = $('introRise');
  let world = null, wanted = false;                            // the live world, once it has loaded; has the visitor asked to set off?
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  // ─── Device tier ────────────────────────────────────────────────
  const tall = innerHeight > innerWidth;
  const saver = !!(navigator.connection && navigator.connection.saveData);
  const light = tall || saver || innerWidth < 900 || (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
  const dir = `res/intro/${tall ? 'tall' : 'wide'}/`;
  rise.src = dir + 'rise.mp4';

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

  fetch('res/intro/depth.webp').then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then(b => { upload(relief, b, gl.LUMINANCE); dirty = true; wake(); }).catch(() => {});

  // download from the middle outwards: every COARSE-th still first, then the ones between
  const order = [];
  for (const odd of [false, true]) for (let d = 0; d <= MID; d += STEP) if ((d % COARSE !== 0) === odd) order.push(...(d ? [MID - d, MID + d] : [MID]));
  let next = 0;
  async function worker() {
    while (next < order.length && state !== 'away') {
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
    varying vec2 v; uniform sampler2D A, B, D; uniform float uCrop, uMix, uPan, uOut; uniform vec2 uTurn, uTile; const vec2 GRID=vec2(${COLS}.,${ROWS}.);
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
      float wa=a.a*(1.-uMix), wb=b.a*uMix; vec3 c=(a.rgb*wa+b.rgb*wb)/(wa+wb+1e-5);
      float keep=1.-uOut; gl_FragColor=vec4(c*keep,keep);
    }`);

  const quad = gl.createBuffer();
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
  const relief = makeTex(2), ring = [];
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
  let quality = light ? 1 : 2, W = 0, H = 0;
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, [0.75, 1, 1.25][quality]);
    W = canvas.width = Math.max(1, Math.round(intro.clientWidth * dpr));
    H = canvas.height = Math.max(1, Math.round(intro.clientHeight * dpr));
    gl.viewport(0, 0, W, H);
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
    gl.uniform1f(u.uMix, mix); gl.uniform1f(u.uOut, out); gl.uniform1f(u.uCrisp, frugal ? 0 : CRISP * (1 - Math.abs(2 * gap - 1))); gl.uniform2f(u.uImg2, img[0], STILL_H); gl.uniform1f(u.uBlur, frugal ? 0 : clamp(sweep * DEG * 0.4, -0.022, 0.022)); gl.uniform1f(u.uLean, 1 + (LEAN - 1) * lean); gl.uniform1f(u.uPan, tilt * (1 - 900 / STILL_H / (1 + (LEAN - 1) * lean)) / 2); gl.uniform1f(u.uCrop, tall ? 0.425 : 1);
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
  // Device can't keep up while looking around: smaller stills, fewer of them, fewer pixels
  function relieve() {
    frugal = true;
    opts.resizeWidth = Math.min(opts.resizeWidth || 1e4, tall ? 600 : 960); opts.resizeQuality = 'medium';
    if (quality > 0) { quality--; resize(); }
    pending.forEach(b => b.close()); pending.clear();
  }
  // ─── State ──────────────────────────────────────────────────────
  // title → rise → view → leave → reveal → done   (view can also go back to title)
  let state = 'title', dirty = true, raf = 0, last = 0, clock = 0, slow = 0, fast = 0;
  let room = 0, base = MID, across = 0, edge = 0, yaw = MID, yawTo = MID, yawV = 0, aim = MID, tilt = 0, tiltTo = 0, tiltV = 0, lean = 0,          // tilt: -1 up, 1 down
     guard = 0, prevNow = 0;
  // Elastic pull: wheel/drag stretches it, letting go springs it home, past 1 it commits
  let pull = 0, pullV = 0, held = 0, armed = true, quiet = 0;
  const NEED = { title: 80, view: 150 };     // px of wheel travel to commit: one notch, about two notches
  let out = 0;                    // how much of the live world shows through

  function wake() { if (!raf && state !== 'away') { last = 0; raf = requestAnimationFrame(tick); } }
  function setState(s) { state = s; intro.dataset.state = s; clock = 0; dirty = true; wake(); }

  function playVideo(v, then) {
    const fail = () => { if (state === 'rise') leave(); };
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
    playVideo(rise, { end: () => { yaw = yawTo = aim = base = MID; edge = across = 0; yawV = sweep = tilt = tiltTo = tiltV = lean = 0; intro.classList.remove('looked'); armed = false; rearm(); setState('view'); } });
  }
  function toTitle() { canvas.classList.remove('on'); rise.classList.remove('on'); setState('title'); }
  function leave() {                                           // swing back behind him; go on as soon as the world is there
    wanted = true; hint.textContent = world ? '' : 'One moment, the slope is forming';
    if (world && state !== 'leave' && state !== 'reveal' && state !== 'away') { edge = 0; aim = yawTo = MID; tiltTo = 0; setState(drawn ? 'leave' : 'reveal'); if (state === 'reveal') begin(); }
  }
  function begin() { out = 0; setState('reveal'); world.form(); }
  function finish() {                                          // hand over, but stay ready for the way back
    if (state === 'away') return;
    clearTimeout(guard); rise.onended = rise.onerror = null; rise.pause(); setState('away'); cancelAnimationFrame(raf); raf = 0; wanted = false; pull = pullV = held = 0;
    canvas.classList.remove('on'); canvas.style.opacity = canvas.style.transform = ''; document.documentElement.classList.remove('opening');
  }
  function back() {                                            // he has climbed up again: the same view he left from, then the title above it
    out = 0; hint.textContent = HINT; document.documentElement.classList.add('opening'); armed = false; rearm();
    if (!drawn) { toTitle(); return; }
    yaw = yawTo = aim = base = MID; edge = across = yawV = sweep = tilt = tiltTo = tiltV = 0; intro.classList.remove('looked'); setState('view'); renderOrbit(MID, 0); canvas.classList.add('on');
  }

  function commit(dir) {
    held = 0;                                                                // the spring relaxes by itself during the move
    if (state === 'title' && dir > 0) toView();
    else if (state === 'view') dir > 0 ? leave() : toTitle();
  }

  // ─── Loop: runs only while something moves ──────────────────────
  function tick(now) {
    raf = 0;
    const dt = last ? Math.min(now - last, 50) : 16.7;
    if (last && state === 'view') {                    // step down a tier if it can't hold the frame rate
      now - last > 24 ? slow++ : fast++;
      if (slow + fast > 24) { if (slow > 5) relieve(); slow = fast = 0; }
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
      else canvas.style.transform = `scale(${(1 + Math.max(0, pull) * 0.04).toFixed(5)})`;
      moving = true;
    }
    if (state === 'rise') { loading = seed(); moving = true; }      // the small set loads while the sunrise plays
    if (state === 'view' || state === 'leave') {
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
      if (yaw !== was || sweep || settling || leaning || easing || dirty || pending.size || loading || !drawn) { if (renderOrbit(yaw, yaw - was)) canvas.classList.add('on'); dirty = false; }
      moving = moving || yaw !== yawTo || yawTo !== goal || room < reach || settling || drifting || sweep !== 0 || tilt !== tiltTo || easing || pending.size > 0 || loading;
      if (state === 'leave' && ((Math.abs(yaw - MID) < 0.02 && !tilt) || clock > 1600)) { yaw = yawTo = MID; tilt = tiltTo = 0; begin(); }
    }
    if (state === 'reveal') {
      out = clamp(clock / 450); canvas.style.transform = ''; rise.classList.remove('on');
      if (drawn) renderOrbit(MID, 0); else canvas.style.opacity = 1 - out;
      if (out >= 1) { finish(); return; }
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
    if (state === 'away') return;
    e.preventDefault();
    if (!waiting()) return;
    if (!armed) { rearm(); return; }                                        // swallow leftover trackpad momentum
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1);
    stretch(held + px / NEED[state]);
  }
  function onKey(e) {
    if (state === 'away') return;                               // the world has the keyboard now, and its form needs the space bar
    if (e.key === 'Escape') { leave(); return; }
    if (e.target.closest && e.target.closest('a, button')) return;
    const k = e.key;
    if (['ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); if (waiting()) commit(1); }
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
    if (state === 'away') return;
    e.preventDefault();
    if (!touching || !waiting()) return;
    const dx = e.touches[0].clientX - tx, dy = e.touches[0].clientY - ty;
    if (!axis && Math.hypot(dx, dy) > 8) axis = state === 'view' && Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (axis === 'x') look(yaw0 + dx / innerWidth * SPAN, tilt0 - dy / innerHeight * 3);
    else if (axis === 'y') { stretch(-dy / (state === 'title' ? 90 : 150)); if (!waiting()) touching = false; }
  }, { passive: false });
  const release = () => { touching = false; held = 0; wake(); };
  intro.addEventListener('touchend', release); intro.addEventListener('touchcancel', release);
  canvas.addEventListener('webglcontextlost', () => { if (state !== 'away') { drawn = false; leave(); } });

  const HINT = matchMedia('(pointer: coarse)').matches ? 'Drag to look around, swipe up to set off' : 'Move the mouse to look around, scroll to set off'; hint.textContent = HINT;
  new ResizeObserver(resize).observe(intro);
  setState('title'); resize();
  return {
    settled: saver ? Promise.resolve() : new Promise(ok => { rise.addEventListener('canplaythrough', ok, { once: true }); setTimeout(ok, 1500); }),      // the world starts loading after the sunrise has arrived
    ready(w) { world = w; hint.textContent = HINT; if (wanted) leave(); },
    back,
    close: finish,                                             // someone used the menu: straight into the world
  };
}
