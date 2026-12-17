// Shaded 3D-style figures for each exercise. Each pose moves between frame a and frame b.
(function () {
  const SIDE = 'h:60,19 n:60,27 p:60,54 k1:61,72 f1:61,90 k2:59,72 f2:59,90 e1:61,41 w1:62,54 e2:59,41 w2:58,54';
  const FRONT = 'h:60,19 n:60,27 p:60,54 k1:56,72 f1:55,90 k2:64,72 f2:65,90 e1:53,40 w1:51,53 e2:67,40 w2:69,53';
  const FLOOR = '<line class="eq" x1="8" y1="91" x2="112" y2="91"/>';

  function parse(str, base) {
    const o = base ? Object.assign({}, base) : {};
    (str || '').trim().split(/\s+/).forEach(t => {
      if (!t) return;
      const [k, v] = t.split(':');
      const [x, y] = v.split(',').map(Number);
      o[k] = [x, y];
    });
    return o;
  }

  // a: start frame (or base + changes), b: changes for the end frame.
  // j: extra lines and weights that follow the joints.
  const P = {
    walk: { base: SIDE, a: 'k1:64,72 f1:68,90 k2:56,72 f2:52,90 e1:56,41 w1:54,52 e2:64,41 w2:67,52', b: 'k1:56,72 f1:52,90 k2:64,72 f2:68,90 e1:64,41 w1:67,52 e2:56,41 w2:54,52', s: FLOOR },
    pullApart: { base: FRONT, a: 'e1:52,38 w1:57,38 e2:68,38 w2:63,38', b: 'e1:46,32 w1:34,32 e2:74,32 w2:86,32', j: [['l', 'w1', 'w2', 'band']], s: FLOOR },
    legSwing: { base: SIDE, a: 'k1:70,68 f1:80,82 e2:70,40 w2:80,44', b: 'k1:52,70 f1:44,86 e2:70,40 w2:80,44', s: FLOOR + '<line class="eq" x1="82" y1="30" x2="82" y2="91"/>' },
    hinge: { base: SIDE, a: '', b: 'h:82,36 n:76,40 p:52,52 k1:57,72 k2:56,72 e1:76,54 w1:76,66 e2:74,54 w2:73,66', j: [['c', 'w1', 4, 'wt']], s: FLOOR },
    trapBar: { base: SIDE, a: '', b: 'h:76,40 n:72,46 p:50,62 k1:66,72 k2:65,72 e1:68,60 w1:62,72 e2:66,60 w2:60,72', j: [['c', 'w1', 4, 'wt']], s: FLOOR },
    pullThrough: { base: SIDE, a: 'h:44,38 n:48,44 p:62,58 k1:60,73 k2:62,73 f1:56,90 f2:66,90 e1:52,58 w1:58,74 e2:52,58 w2:58,74', b: 'h:60,20 n:60,28 p:61,55 k1:60,72 k2:62,72 e1:58,42 w1:58,58 e2:58,42 w2:58,58', j: [['f', 'w1', 20, 90, 'cable']], s: FLOOR },
    legPress: { a: 'h:26,45 n:31,52 p:46,73 k1:52,52 f1:66,60 k2:51,53 f2:65,61 e1:40,66 w1:47,72 e2:39,66 w2:46,72', b: 'k1:63,61 f1:80,50 k2:62,62 f2:79,51', j: [['o', 'f1', -5, -8, 5, 8, 'eq']], s: '<line class="eq" x1="18" y1="42" x2="42" y2="80"/><line class="eq" x1="42" y1="80" x2="60" y2="80"/>' },
    calfPress: { a: 'h:26,45 n:31,52 p:46,73 k1:63,61 f1:79,51 k2:62,62 f2:78,52 e1:40,66 w1:47,72 e2:39,66 w2:46,72', b: 'f1:82,48 f2:81,49', j: [['o', 'f1', -5, -8, 5, 8, 'eq']], s: '<line class="eq" x1="18" y1="42" x2="42" y2="80"/>' },
    bench: { a: 'h:28,61 n:35,64 p:62,64 k1:74,66 f1:78,90 k2:73,66 f2:76,90 e1:36,72 w1:38,56 e2:37,72 w2:39,56', b: 'e1:37,52 w1:37,40 e2:38,52 w2:38,40', j: [['c', 'w1', 4, 'wt']], s: FLOOR + '<rect class="eqf" x="24" y="68" width="48" height="4" rx="2"/><line class="eq" x1="34" y1="72" x2="34" y2="91"/><line class="eq" x1="64" y1="72" x2="64" y2="91"/>' },
    incline: { a: 'h:31,52 n:38,57 p:62,70 k1:74,68 f1:78,90 k2:73,68 f2:76,90 e1:38,68 w1:43,54 e2:39,68 w2:44,54', b: 'e1:44,46 w1:47,34 e2:45,46 w2:48,34', j: [['c', 'w1', 4, 'wt']], s: FLOOR + '<line class="eq" x1="26" y1="52" x2="62" y2="74"/><line class="eq" x1="62" y1="74" x2="62" y2="91"/>' },
    machinePress: { a: 'h:42,34 n:44,42 p:46,68 k1:64,68 f1:64,90 k2:63,68 f2:63,90 e1:44,56 w1:58,52 e2:44,56 w2:58,52', b: 'e1:58,46 w1:74,46 e2:58,46 w2:74,46', j: [['c', 'w1', 3, 'wt']], s: FLOOR + '<line class="eq" x1="38" y1="30" x2="40" y2="72"/><line class="eq" x1="36" y1="72" x2="58" y2="72"/>' },
    pullUp: { base: FRONT, a: 'h:60,31 n:60,38 p:60,62 k1:57,76 f1:57,90 k2:63,76 f2:63,90 e1:52,24 w1:48,12 e2:68,24 w2:72,12', b: 'h:60,10 n:60,18 p:60,43 k1:57,57 f1:57,71 k2:63,57 f2:63,71 e1:44,22 w1:48,12 e2:76,22 w2:72,12', s: '<line class="eq" x1="30" y1="12" x2="90" y2="12"/>' },
    dip: { base: FRONT, a: 'h:60,18 n:60,26 p:60,52 k1:57,66 f1:57,80 k2:63,66 f2:63,80 e1:51,39 w1:49,52 e2:69,39 w2:71,52', b: 'h:60,32 n:60,40 p:60,66 k1:57,78 f1:56,88 k2:63,78 f2:64,88 e1:44,38 w1:49,52 e2:76,38 w2:71,52', s: '<line class="eq" x1="38" y1="52" x2="56" y2="52"/><line class="eq" x1="64" y1="52" x2="82" y2="52"/><line class="eq" x1="44" y1="52" x2="44" y2="91"/><line class="eq" x1="76" y1="52" x2="76" y2="91"/>' },
    pulldown: { base: FRONT, a: 'h:60,28 n:60,36 p:60,64 k1:51,66 f1:50,90 k2:69,66 f2:70,90 e1:47,22 w1:42,10 e2:73,22 w2:78,10', b: 'e1:44,46 w1:44,34 e2:76,46 w2:76,34', j: [['l', 'w1', 'w2', 'eq'], ['m', 'w1', 'w2', 60, 0, 'cable']], s: '<line class="eq" x1="44" y1="68" x2="76" y2="68"/>' },
    seatedRow: { a: 'h:48,37 n:47,45 p:45,72 k1:62,64 f1:80,70 k2:61,65 f2:79,71 e1:60,52 w1:73,55 e2:60,52 w2:73,55', b: 'h:46,37 n:45,45 e1:36,58 w1:54,58 e2:36,58 w2:54,58', j: [['f', 'w1', 104, 58, 'cable']], s: '<line class="eq" x1="34" y1="76" x2="58" y2="76"/><line class="eq" x1="82" y1="62" x2="82" y2="80"/>' },
    oneArmRow: { base: SIDE, a: 'h:64,21 n:63,29 p:58,55 k1:66,72 f1:72,90 k2:52,72 f2:46,90 e1:72,44 w1:84,48 e2:60,42 w2:62,54', b: 'e1:48,48 w1:58,56', j: [['f', 'w1', 108, 50, 'cable']], s: FLOOR },
    dbRow: { a: 'h:76,40 n:70,42 p:44,46 k1:44,66 f1:36,84 k2:52,66 f2:52,91 e1:70,54 w1:70,66 e2:72,54 w2:74,66', b: 'e1:62,40 w1:66,52', j: [['c', 'w1', 4, 'wt']], s: FLOOR + '<rect class="eqf" x="34" y="64" width="44" height="4" rx="2"/>' },
    legCurl: { base: SIDE, a: 'e1:70,40 w1:80,42 e2:70,40 w2:80,42', b: 'f2:44,66', j: [['f', 'f2', 30, 90, 'cable']], s: FLOOR + '<line class="eq" x1="82" y1="28" x2="82" y2="91"/>' },
    legExt: { a: 'h:42,34 n:44,42 p:46,68 k1:64,68 f1:66,90 k2:63,68 f2:65,90 e1:44,56 w1:50,70 e2:44,56 w2:50,70', b: 'f1:84,64 f2:83,64', j: [['c', 'f1', 3, 'eq']], s: FLOOR + '<line class="eq" x1="38" y1="30" x2="40" y2="72"/><line class="eq" x1="36" y1="72" x2="62" y2="72"/>' },
    lateral: { base: FRONT, a: 'e1:53,40 w1:52,54 e2:67,40 w2:68,54', b: 'e1:44,30 w1:34,31 e2:76,30 w2:86,31', j: [['c', 'w1', 3.5, 'wt'], ['c', 'w2', 3.5, 'wt']], s: FLOOR },
    leanLateral: { base: FRONT, a: 'h:56,20 n:57,28 p:62,54 k1:60,72 f1:60,90 k2:66,72 f2:68,90 e1:53,42 w1:54,55 e2:74,32 w2:86,32', b: 'e1:44,30 w1:34,30', j: [['f', 'w1', 82, 88, 'cable']], s: FLOOR + '<line class="eq" x1="88" y1="20" x2="88" y2="91"/>' },
    facePull: { base: SIDE, a: 'e1:72,30 w1:84,28 e2:71,30 w2:83,28', b: 'e1:52,24 w1:66,20 e2:51,24 w2:65,20', j: [['f', 'w1', 108, 24, 'cable']], s: FLOOR },
    reverseFly: { base: SIDE, a: 'h:80,38 n:74,42 p:52,52 k1:57,72 k2:56,72 e1:74,56 w1:76,66 e2:73,56 w2:75,66', b: 'e1:68,40 w1:64,30 e2:80,40 w2:84,30', j: [['c', 'w1', 3, 'wt']], s: FLOOR },
    hipThrust: { a: 'h:26,56 n:34,60 p:55,80 k1:70,64 f1:76,90 k2:69,65 f2:74,90 e1:42,66 w1:52,74 e2:42,66 w2:52,74', b: 'h:27,55 n:35,60 p:57,62 k1:72,62 k2:71,63 w1:56,60 w2:56,60', j: [['c', 'p', 4, 'wt']], s: FLOOR + '<rect class="eqf" x="18" y="62" width="22" height="4" rx="2"/><line class="eq" x1="29" y1="66" x2="29" y2="91"/>' },
    bridge: { a: 'h:22,84 n:30,84 p:54,86 k1:66,70 f1:76,89 k2:65,71 f2:74,89 e1:40,86 w1:50,88 e2:40,86 w2:50,88', b: 'p:56,72 k1:68,66 k2:67,67', s: FLOOR },
    curl: { base: SIDE, a: 'e1:62,42 w1:63,56 e2:58,42 w2:57,56', b: 'w1:68,30 w2:63,30', j: [['c', 'w1', 3.5, 'wt']], s: FLOOR },
    inclineCurl: { a: 'h:36,36 n:40,44 p:52,72 k1:68,70 f1:72,90 k2:67,71 f2:70,90 e1:42,62 w1:43,78 e2:41,62 w2:42,78', b: 'w1:36,50 w2:35,50', j: [['c', 'w1', 3.5, 'wt']], s: FLOOR + '<line class="eq" x1="30" y1="34" x2="52" y2="76"/><line class="eq" x1="52" y1="76" x2="52" y2="91"/>' },
    pushdown: { base: SIDE, a: 'e1:62,42 w1:70,36 e2:61,42 w2:69,36', b: 'w1:66,58 w2:65,58', j: [['f', 'w1', 76, 6, 'cable']], s: FLOOR },
    ohExt: { base: SIDE, a: 'e1:66,12 w1:54,20 e2:65,12 w2:53,20', b: 'e1:64,12 w1:68,0 e2:63,12 w2:67,0', j: [['f', 'w1', 30, 90, 'cable']], s: FLOOR },
    ohPress: { base: FRONT, a: 'h:60,28 n:60,36 p:60,64 k1:51,66 f1:50,90 k2:69,66 f2:70,90 e1:46,44 w1:46,30 e2:74,44 w2:74,30', b: 'e1:50,24 w1:53,10 e2:70,24 w2:67,10', j: [['c', 'w1', 3.5, 'wt'], ['c', 'w2', 3.5, 'wt']], s: '<line class="eq" x1="44" y1="68" x2="76" y2="68"/>' },
    fly: { base: FRONT, a: 'e1:44,48 w1:36,60 e2:76,48 w2:84,60', b: 'e1:50,36 w1:57,30 e2:70,36 w2:63,30', j: [['f', 'w1', 10, 90, 'cable'], ['f', 'w2', 110, 90, 'cable']], s: FLOOR },
    flyMid: { base: FRONT, a: 'e1:44,38 w1:32,40 e2:76,38 w2:88,40', b: 'e1:52,38 w1:58,40 e2:68,38 w2:62,40', j: [['f', 'w1', 6, 38, 'cable'], ['f', 'w2', 114, 38, 'cable']], s: FLOOR },
    lunge: { base: SIDE, a: '', b: 'h:60,33 n:60,41 p:58,66 k1:72,70 f1:72,90 k2:46,84 f2:36,90', j: [['o', 'n', -18, -1, 18, -1, 'eq']], s: FLOOR },
    pushUp: { a: 'h:86,58 n:80,62 p:50,66 k1:34,70 f1:20,74 k2:34,70 f2:20,74 e1:80,76 w1:80,90 e2:79,76 w2:79,90', b: 'h:86,76 n:80,80 p:50,80 k1:34,78 k2:34,78 e1:68,80 e2:67,80', s: FLOOR },
    calfStand: { base: SIDE, a: 'e1:60,40 w1:52,28 e2:60,40 w2:68,28', b: 'h:60,15 n:60,23 p:60,50 k1:61,68 f1:61,86 k2:59,68 f2:59,86 e1:60,36 w1:52,24 e2:60,36 w2:68,24', j: [['l', 'w1', 'w2', 'eq']], s: FLOOR },
    hamStretch: { base: SIDE, a: 'h:62,24 n:61,31 p:56,56 k1:56,72 f1:56,90 k2:70,56 f2:88,58 e1:64,44 w1:70,54 e2:63,44 w2:69,54', b: 'h:76,36 n:71,40 e1:78,50 w1:84,56 e2:77,50 w2:83,56', s: FLOOR + '<rect class="eqf" x="80" y="60" width="26" height="4" rx="2"/><line class="eq" x1="93" y1="64" x2="93" y2="91"/>' },
    foldSit: { a: 'h:40,56 n:42,64 p:44,88 k1:62,86 f1:80,88 k2:62,86 f2:80,88 e1:52,74 w1:62,80 e2:52,74 w2:62,80', b: 'h:58,64 n:54,70 e1:64,80 w1:74,84 e2:64,80 w2:74,84', s: FLOOR },
    towel: { base: FRONT, a: 'e1:50,14 w1:56,28 e2:68,50 w2:62,44', b: 'e1:50,12 w1:56,24 e2:68,52 w2:62,48', j: [['l', 'w1', 'w2', 'band']], s: FLOOR },
    crossBody: { base: FRONT, a: 'e1:66,36 w1:76,34 e2:70,40 w2:64,36', b: 'e1:68,34 w1:80,32 e2:72,38 w2:66,34', s: FLOOR },
    doorway: { base: SIDE, a: 'e1:56,27 w1:56,14 e2:56,27 w2:56,14 k1:66,72 f1:72,90 k2:56,72 f2:50,90', b: 'h:66,19 n:66,27 p:64,54 e1:56,27 w1:54,14 e2:56,27 w2:54,14', s: FLOOR + '<line class="eq" x1="52" y1="6" x2="52" y2="91"/>' },
    wallSlide: { base: FRONT, a: 'e1:46,30 w1:46,18 e2:74,30 w2:74,18', b: 'e1:50,16 w1:52,4 e2:70,16 w2:68,4', s: FLOOR },
    hipFlexor: { a: 'h:52,36 n:52,44 p:52,70 k1:68,72 f1:68,90 k2:40,90 f2:24,90 e1:56,56 w1:62,66 e2:56,56 w2:62,66', b: 'h:55,36 n:55,44 p:57,70 k1:71,72', s: FLOOR },
    generic: { base: SIDE, a: '', b: 'e1:66,30 w1:72,20 e2:54,30 w2:48,20', s: FLOOR },
  };

  const MAP = [
    [/bike|walk/i, 'walk'],
    [/pull-apart|band pull/i, 'pullApart'],
    [/leg swing/i, 'legSwing'],
    [/glute bridge/i, 'bridge'],
    [/ramp-up/i, 'generic'],
    [/calf raise/i, null], // decided below
    [/leg press/i, 'legPress'],
    [/hip hinge/i, 'hinge'],
    [/trap-bar/i, 'trapBar'],
    [/rdl/i, 'hinge'],
    [/pull-through/i, 'pullThrough'],
    [/hip thrust/i, 'hipThrust'],
    [/incline db press|incline press|machine incline/i, 'incline'],
    [/incline dumbbell curl/i, 'inclineCurl'],
    [/bench press/i, 'bench'],
    [/chest press/i, 'machinePress'],
    [/push-up/i, 'pushUp'],
    [/pull-up|chin-up/i, 'pullUp'],
    [/dip/i, 'dip'],
    [/pulldown/i, 'pulldown'],
    [/single-arm db row/i, 'dbRow'],
    [/single-arm cable row/i, 'oneArmRow'],
    [/row/i, 'seatedRow'],
    [/leg curl/i, 'legCurl'],
    [/leg extension/i, 'legExt'],
    [/leaning cable lateral/i, 'leanLateral'],
    [/lateral raise/i, 'lateral'],
    [/face pull/i, 'facePull'],
    [/reverse cable fly/i, 'reverseFly'],
    [/low-to-high/i, 'fly'],
    [/pec deck|cable fly/i, 'flyMid'],
    [/shoulder press|db press|landmine/i, 'ohPress'],
    [/pushdown/i, 'pushdown'],
    [/overhead cable extension/i, 'ohExt'],
    [/curl/i, 'curl'],
    [/lunge/i, 'lunge'],
    [/hamstring stretch/i, 'hamStretch'],
    [/forward fold/i, 'foldSit'],
    [/towel/i, 'towel'],
    [/cross-body/i, 'crossBody'],
    [/doorway/i, 'doorway'],
    [/wall slide/i, 'wallSlide'],
    [/hip-flexor/i, 'hipFlexor'],
  ];

  function poseKey(name) {
    if (P[name]) return name;
    for (const [re, key] of MAP) {
      if (re.test(name)) {
        if (key === null) return /leg press/i.test(name) ? 'calfPress' : 'calfStand';
        return key;
      }
    }
    return 'generic';
  }

  const f = n => Math.round(n * 10) / 10;
  function anim(attr, a, b) {
    if (a === b) return '';
    return `<animate attributeName="${attr}" values="${f(a)};${f(b)};${f(a)}" dur="2.6s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines=".45 0 .55 1;.45 0 .55 1"/>`;
  }
  function line(A, B, A2, B2, cls) {
    return `<line class="${cls}" x1="${f(A[0])}" y1="${f(A[1])}" x2="${f(B[0])}" y2="${f(B[1])}">` +
      anim('x1', A[0], A2[0]) + anim('y1', A[1], A2[1]) + anim('x2', B[0], B2[0]) + anim('y2', B[1], B2[1]) + '</line>';
  }
  function circle(C, C2, r, cls) {
    return `<circle class="${cls}" cx="${f(C[0])}" cy="${f(C[1])}" r="${r}">` + anim('cx', C[0], C2[0]) + anim('cy', C[1], C2[1]) + '</circle>';
  }

  // 3D mannequin look: each limb is a shaded tube (dark rim, mid tone, light highlight), joints are shaded balls.
  const LIMBS_FAR = [['p', 'k2'], ['k2', 'f2'], ['n', 'e2'], ['e2', 'w2']];
  const LIMBS_NEAR = [['p', 'k1'], ['k1', 'f1'], ['n', 'e1'], ['e1', 'w1']];
  const W = { thigh: 9.2, shin: 7.6, upper: 7.4, fore: 6.4 };
  const width = (s, e) => (s === 'p' ? W.thigh : s[0] === 'k' ? W.shin : s === 'n' ? W.upper : W.fore);
  function tube(A, B, A2, B2, w, far) {
    const g = far ? 'far' : 'near';
    return line(A, B, A2, B2, `rim ${g}" stroke-width="${f(w + 2)}`) +
      line(A, B, A2, B2, `mid ${g}" stroke-width="${f(w)}`) +
      `<g transform="translate(-0.9,-1)">${line(A, B, A2, B2, `hi ${g}" stroke-width="${f(w * 0.34)}`)}</g>`;
  }
  function ball(C, C2, r, cls) { return circle(C, C2, r, cls); }
  function person(a, b) {
    let o = '';
    LIMBS_FAR.forEach(([s, e]) => { o += tube(a[s], a[e], b[s], b[e], width(s, e), true); });
    ['k2', 'e2'].forEach(k => { o += ball(a[k], b[k], 3.7, 'jt far'); });
    o += ball(a.f2, b.f2, 4, 'jt far') + ball(a.w2, b.w2, 3.6, 'jt far');
    // torso: chest and hips as one thick tube, with a lighter front
    o += tube(a.n, a.p, b.n, b.p, 15, false);
    o += ball(a.p, b.p, 6.4, 'jt') + ball(a.n, b.n, 5.6, 'jt');
    LIMBS_NEAR.forEach(([s, e]) => { o += tube(a[s], a[e], b[s], b[e], width(s, e), false); });
    ['k1', 'e1'].forEach(k => { o += ball(a[k], b[k], 3.9, 'jt'); });
    o += ball(a.f1, b.f1, 4.2, 'jt') + ball(a.w1, b.w1, 3.8, 'jt');
    o += circle(a.h, b.h, 7.4, 'head');
    return o;
  }

  function svgFor(name) {
    const P0 = P[poseKey(name)];
    const base = P0.base ? parse(P0.base) : {};
    const a = parse(P0.a, base);
    const b = parse(P0.b, a);
    // shadow on the floor under the body
    const sx = (a.p[0] + a.f1[0] + a.f2[0]) / 3;
    let out = `<svg viewBox="8 2 104 92" class="fig" role="img" aria-label="${name.replace(/"/g, '')}">` +
      `<ellipse class="shadow" cx="${f(sx)}" cy="91.5" rx="30" ry="4"/>` + (P0.s || '');
    let front = '';
    (P0.j || []).forEach(j => {
      if (j[0] === 'l') out += line(a[j[1]], a[j[2]], b[j[1]], b[j[2]], j[3]);
      if (j[0] === 'c') front += circle(a[j[1]], b[j[1]], j[2] + 1, j[3]);
      if (j[0] === 'f') out += line(a[j[1]], [j[2], j[3]], b[j[1]], [j[2], j[3]], j[4]);
      if (j[0] === 'o') {
        const A = a[j[1]], B = b[j[1]];
        front += line([A[0] + j[2], A[1] + j[3]], [A[0] + j[4], A[1] + j[5]], [B[0] + j[2], B[1] + j[3]], [B[0] + j[4], B[1] + j[5]], j[6]);
      }
      if (j[0] === 'm') {
        const mid = (o) => [(o[j[1]][0] + o[j[2]][0]) / 2, (o[j[1]][1] + o[j[2]][1]) / 2];
        out += line(mid(a), [j[3], j[4]], mid(b), [j[3], j[4]], j[5]);
      }
    });
    return out + person(a, b) + front + '</svg>';
  }

  // Shared shading, added once to the page.
  function defs() {
    if (document.getElementById('fig-defs')) return;
    const d = document.createElement('div');
    d.innerHTML = `<svg id="fig-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
      <radialGradient id="gBall" cx=".34" cy=".3" r=".75"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#c9d5e6"/><stop offset=".8" stop-color="#6c7d98"/><stop offset="1" stop-color="#3a4558"/></radialGradient>
      <radialGradient id="gBallFar" cx=".34" cy=".3" r=".75"><stop offset="0" stop-color="#aebcd1"/><stop offset=".5" stop-color="#6d7b93"/><stop offset="1" stop-color="#2c3442"/></radialGradient>
      <radialGradient id="gHead" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".3" stop-color="#d7e0ee"/><stop offset=".75" stop-color="#7d8ea9"/><stop offset="1" stop-color="#3d485c"/></radialGradient>
      <radialGradient id="gWt" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#b9ffe0"/><stop offset=".45" stop-color="#3ddc97"/><stop offset="1" stop-color="#0f5a3b"/></radialGradient>
      <radialGradient id="gShadow"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="gPad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a96aa"/><stop offset="1" stop-color="#3a4250"/></linearGradient>
    </defs></svg>`;
    document.body.appendChild(d.firstElementChild);
  }
  if (document.body) defs(); else document.addEventListener('DOMContentLoaded', defs);

  window.Figures = { svgFor, poseKey, poses: P };
})();
