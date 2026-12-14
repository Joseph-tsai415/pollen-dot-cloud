/* Pollen dot cloud code. Format version 6: a tumbling cloud of particles. Data rides on each dot's position, its colour, or both. Encode and decode core (no DOM). */
(function (root) {
  'use strict';

  // ---------- Format numbers ----------
  var F = {
    HEADER: 9,          // mode 1, length 3, message id 2, packet number 3
    GROUP: 256,         // blocks solved together as one group
    MAX_BYTES: 16777215,
    DOTS: 768,          // data dots read in each frame
    CLOUD_DOTS: 8000,   // particles in the whole cloud
    STEPS: 720,         // the cloud tumbles one step per packet
    CLOUD_R: 1.22,      // no particle is farther than this from the middle
    SPACING: 0.048,     // data dots are at least this far apart on screen
    DOT_R: 0.019,       // dot size when dots stay on their spot
    POS_DOT_R: 0.011,   // dot size when position carries data: smaller, so a shifted dot stays clear of its neighbours
    POS_SHIFT: 0.012,   // how far a dot is shifted from its spot to carry 2 bits
    A_OUT: 0.118,       // anchor ring outer radius
    A_GAP: 0.082,       // anchor ring inner radius
    A_CORE: 0.042,      // anchor centre disc radius
    STAGE: 1.36,        // half the width of the dark stage
    GOLDEN: 0.6180339887498949
  };
  // What a frame carries. Each layer in use carries one packet per frame.
  //   kind 0: brightness alone. A dot is lit or unlit: 1 bit a dot, 96 bytes a frame.
  //   kind 1: colour alone. A dot is one of 4 colours: 2 bits a dot, 192 bytes a frame.
  //   kind 2: position alone. A dot sits right, down, left or up of its spot: 2 bits a dot, 192 bytes a frame.
  //   kind 3 and 4: colour and position together, each with its own packet: 4 bits a dot.
  // Repair bytes per frame are chosen by strength 0 to 3: for 96-byte frames, then for 192-byte frames.
  var REPAIR = [[12, 28, 40, 52], [24, 56, 80, 104]];
  function spec(kind, level) {
    var big = kind > 0, N = big ? 192 : 96, R = REPAIR[big ? 1 : 0][level];
    return { kind: kind, level: level, id: 0xA0 | (level << 3) | kind, bits: big ? 2 : 1, N: N, NSYM: R, K: N - R, BLOCK: N - R - 11 };
  }
  function kindsFor(position, colour) { return position && colour ? [3, 4] : colour ? [1] : position ? [2] : [0]; }
  var DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // the four shifts a dot can have: right, down, left, up
  // Anchor centres sit in the corners, in order of angle (y points down, like a screen).
  var ANCHORS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  // ---------- CRC-16 (CCITT) ----------
  var CRC_T = (function () {
    var t = new Uint16Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i << 8;
      for (var b = 0; b < 8; b++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
      t[i] = c;
    }
    return t;
  })();
  function crc16(bytes, start, end) {
    var crc = 0xFFFF;
    for (var i = start || 0, e = end == null ? bytes.length : end; i < e; i++) crc = ((crc << 8) & 0xFFFF) ^ CRC_T[(crc >> 8) ^ bytes[i]];
    return crc;
  }

  // ---------- Reed-Solomon over GF(256) ----------
  var EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  function gmul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function gdiv(a, b) { return a ? EXP[(LOG[a] + 255 - LOG[b]) % 255] : 0; }
  var GENS = {};
  function genFor(nsym) {
    if (GENS[nsym]) return GENS[nsym];
    var g = [1];
    for (var i = 0; i < nsym; i++) {
      var ng = new Array(g.length + 1).fill(0);
      for (var j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gmul(g[j], EXP[i]); }
      g = ng;
    }
    return (GENS[nsym] = g); // highest power first
  }
  function rsEncode(data, m) {
    var out = new Uint8Array(m.N), ns = m.NSYM, GEN = genFor(ns);
    out.set(data);
    var rem = new Uint8Array(ns);
    for (var i = 0; i < m.K; i++) {
      var fb = data[i] ^ rem[0];
      for (var j = 0; j < ns - 1; j++) rem[j] = rem[j + 1] ^ gmul(fb, GEN[j + 1]);
      rem[ns - 1] = gmul(fb, GEN[ns]);
    }
    out.set(rem, m.K);
    return out;
  }
  // Fixes the codeword in place. Returns how many bytes were fixed, or -1 if it cannot be fixed.
  function rsDecode(cw, m) {
    var n = m.N, ns = m.NSYM, i, j;
    var S = new Uint8Array(ns), any = 0;
    for (i = 0; i < ns; i++) {
      var s = 0, a = EXP[i];
      for (j = 0; j < n; j++) s = gmul(s, a) ^ cw[j];
      S[i] = s; any |= s;
    }
    if (!any) return 0;
    // Berlekamp-Massey
    var C = new Uint8Array(ns + 2), B = new Uint8Array(ns + 2), T = new Uint8Array(ns + 2);
    C[0] = 1; B[0] = 1;
    var L = 0, mm = 1, b = 1;
    for (var r = 0; r < ns; r++) {
      var d = S[r];
      for (i = 1; i <= L; i++) d ^= gmul(C[i], S[r - i]);
      if (d === 0) { mm++; continue; }
      var coef = gdiv(d, b);
      if (2 * L <= r) {
        T.set(C);
        for (i = 0; i + mm < ns + 2; i++) C[i + mm] ^= gmul(coef, B[i]);
        L = r + 1 - L; B.set(T); b = d; mm = 1;
      } else {
        for (i = 0; i + mm < ns + 2; i++) C[i + mm] ^= gmul(coef, B[i]);
        mm++;
      }
    }
    if (L > ns / 2) return -1;
    // Error evaluator: S(x) * C(x) mod x^ns
    var O = new Uint8Array(ns);
    for (i = 0; i < ns; i++) {
      var o = 0;
      for (j = 0; j <= i && j <= L; j++) o ^= gmul(C[j], S[i - j]);
      O[i] = o;
    }
    // Chien search and Forney
    var found = 0;
    for (var p = 0; p < n; p++) {           // p = power of x for this byte
      var xi = EXP[(255 - p) % 255];        // X^-1
      var v = 0, xp = 1;
      for (i = 0; i <= L; i++) { v ^= gmul(C[i], xp); xp = gmul(xp, xi); }
      if (v !== 0) continue;
      var num = 0; xp = 1;
      for (i = 0; i < ns; i++) { num ^= gmul(O[i], xp); xp = gmul(xp, xi); }
      var den = 0; xp = 1; var xi2 = gmul(xi, xi);
      for (i = 1; i <= L; i += 2) { den ^= gmul(C[i], xp); xp = gmul(xp, xi2); }
      if (den === 0) return -1;
      cw[n - 1 - p] ^= gmul(EXP[p % 255], gdiv(num, den));
      found++;
    }
    if (found !== L) return -1;
    for (i = 0; i < ns; i++) {
      s = 0; a = EXP[i];
      for (j = 0; j < n; j++) s = gmul(s, a) ^ cw[j];
      if (s) return -1;
    }
    return L;
  }

  // ---------- Small random number generator ----------
  function rng(seed) { // mulberry32: not linear, so packet mixes stay independent
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) >>> 0;
    };
  }
  // The scrambling mask. Every step of the tumble has its own, so the same bytes look different in every frame.
  // That is what keeps a short message, which fits in one frame and is simply sent again and again, from showing
  // the same picture each time. The scanner knows which step it is looking at, so it knows which mask to take off.
  var MASKS = new Array(F.STEPS);
  function maskFor(k) {
    k = ((k % F.STEPS) + F.STEPS) % F.STEPS | 0;
    var m = MASKS[k];
    if (m) return m;
    var r = rng((0x504F4C4E ^ Math.imul(k + 1, 0x9E3779B1)) >>> 0);
    m = MASKS[k] = new Uint8Array(192);
    for (var i = 0; i < 192; i++) m[i] = (r() >>> 13) & 255;
    return m;
  }

  // ---------- The particle cloud ----------
  // Particles fill a lumpy volume. Positions are kept as whole numbers (scale Q), and every step
  // below uses exact arithmetic, so every device picks exactly the same data dots.
  var Q = 1048576, NP = F.CLOUD_DOTS, STEP = 2 * Math.PI / F.STEPS;
  var PX = new Int32Array(NP), PY = new Int32Array(NP), PZ = new Int32Array(NP);
  (function () {
    // Five lobes and a faint core: x, y, z, size, weight. A particle is kept more often where the lobes are dense.
    var lobes = [[0.55, 0.15, 0.05, 0.62, 1.2], [-0.50, 0.34, -0.25, 0.58, 1.2], [0.05, -0.60, 0.30, 0.52, 1.2],
      [-0.25, -0.20, -0.62, 0.50, 1.2], [0.36, 0.52, 0.42, 0.44, 1.2], [0, 0, 0, 0.9, 0.25]];
    var r = rng(0xC10D5EED), R = F.CLOUD_R, n = 0, U = 4294967296;
    while (n < NP) {
      var x = r() / U * 2 * R - R, y = r() / U * 2 * R - R, z = r() / U * 2 * R - R, u = r() / U;
      if (x * x + y * y + z * z > R * R) continue;
      var d = 0;
      for (var l = 0; l < lobes.length; l++) {
        var L = lobes[l], dx = x - L[0], dy = y - L[1], dz = z - L[2], q = 1 + (dx * dx + dy * dy + dz * dz) / (L[3] * L[3]);
        d += L[4] / (q * q * q);
      }
      if (u < d) { PX[n] = Math.round(x * Q); PY[n] = Math.round(y * Q); PZ[n] = Math.round(z * Q); n++; }
    }
  })();
  // The cloud tumbles as if weightless: a steady turn, with a slow nod and roll on top.
  // `s` is the step, which may be a fraction. Returns the three angles.
  function tumble(s) { var a = s * STEP; return [a, 0.35 + 0.38 * Math.sin(a), 0.25 * Math.sin(2 * a + 1)]; }
  // Where every particle is at step `s`: x and y on screen (y down), z toward the viewer.
  function cloudProject(s, out) {
    var t = tumble(s), ca = Math.cos(t[0]), sa = Math.sin(t[0]), cb = Math.cos(t[1]), sb = Math.sin(t[1]), cg = Math.cos(t[2]), sg = Math.sin(t[2]);
    for (var i = 0; i < NP; i++) {
      var x1 = PX[i] * ca + PZ[i] * sa, z1 = PZ[i] * ca - PX[i] * sa, y2 = PY[i] * cb - z1 * sb;
      out.x[i] = (x1 * cg - y2 * sg) / Q; out.y[i] = -(x1 * sg + y2 * cg) / Q; out.z[i] = (PY[i] * sb + z1 * cb) / Q;
    }
    return out;
  }
  // For one step: which 768 particles carry the frame, in bit order, and where to look for them.
  // Particles are taken nearest first, skipping any that would sit too close to one already taken.
  var TABLES = new Array(F.STEPS), tablesDone = 0, SUB = 96, SUBX = null, SUBY = null;
  var DQ = Math.round(F.SPACING * Q), OFF = Math.round(1.3 * Q), BAND = 120000;
  function stepTable(k) {
    k = ((k % F.STEPS) + F.STEPS) % F.STEPS | 0;
    var t = TABLES[k];
    if (t) return t;
    var an = tumble(k), i, j;
    var Ca = Math.round(Math.cos(an[0]) * Q), Sa = Math.round(Math.sin(an[0]) * Q), Cb = Math.round(Math.cos(an[1]) * Q), Sb = Math.round(Math.sin(an[1]) * Q);
    var Cg = Math.round(Math.cos(an[2]) * Q), Sg = Math.round(Math.sin(an[2]) * Q);
    var xs = new Int32Array(NP), ys = new Int32Array(NP), zs = new Int32Array(NP), keys = new Float64Array(NP);
    for (i = 0; i < NP; i++) {
      var x1 = Math.round((PX[i] * Ca + PZ[i] * Sa) / Q), z1 = Math.round((PZ[i] * Ca - PX[i] * Sa) / Q);
      var y2 = Math.round((PY[i] * Cb - z1 * Sb) / Q);
      zs[i] = Math.round((PY[i] * Sb + z1 * Cb) / Q);
      xs[i] = Math.round((x1 * Cg - y2 * Sg) / Q); ys[i] = -Math.round((x1 * Sg + y2 * Cg) / Q);
      keys[i] = (zs[i] + OFF) * 8192 + (8191 - i); // nearest first; ties go to the lower number
    }
    keys.sort();
    var G = Math.floor(2 * OFF / DQ) + 2, grid = new Int32Array(G * G).fill(-1), next = new Int32Array(NP), sel = [];
    for (var o = NP - 1; o >= 0 && sel.length < F.DOTS; o--) {
      i = 8191 - (keys[o] % 8192);
      var cx = Math.floor((xs[i] + OFF) / DQ), cy = Math.floor((ys[i] + OFF) / DQ), ok = true;
      for (var u = -1; u <= 1 && ok; u++) for (var v = -1; v <= 1 && ok; v++) {
        for (j = grid[(cx + u) * G + cy + v]; j >= 0; j = next[j]) {
          var dx = xs[i] - xs[j], dy = ys[i] - ys[j];
          if (dx * dx + dy * dy < DQ * DQ) { ok = false; break; }
        }
      }
      if (ok) { sel.push(i); next[i] = grid[cx * G + cy]; grid[cx * G + cy] = i; }
    }
    if (sel.length < F.DOTS) throw new Error('Cloud too sparse at step ' + k);
    sel.sort(function (p, q) { return Math.floor((ys[p] + OFF) / BAND) - Math.floor((ys[q] + OFF) / BAND) || xs[p] - xs[q] || p - q; });
    // Sampling positions, taken at the middle of the step.
    var am = tumble(k + 0.5), ca = Math.cos(am[0]), sa = Math.sin(am[0]), cb = Math.cos(am[1]), sb = Math.sin(am[1]), cg = Math.cos(am[2]), sg = Math.sin(am[2]);
    var fx = new Float32Array(F.DOTS), fy = new Float32Array(F.DOTS), fz = new Float32Array(F.DOTS);
    for (i = 0; i < F.DOTS; i++) {
      var d = sel[i], a1 = PX[d] * ca + PZ[d] * sa, c1 = PZ[d] * ca - PX[d] * sa, b2 = PY[d] * cb - c1 * sb;
      fx[i] = (a1 * cg - b2 * sg) / Q; fy[i] = -(a1 * sg + b2 * cg) / Q; fz[i] = (PY[d] * sb + c1 * cb) / Q;
    }
    t = TABLES[k] = { sel: Uint16Array.from(sel), x: fx, y: fy, z: fz };
    tablesDone++;
    return t;
  }
  // Builds the tables a few at a time, so the page stays smooth. Returns true when all are ready.
  function warmTables(ms) {
    var t0 = Date.now(), k;
    for (k = 0; k < F.STEPS && tablesDone < F.STEPS; k++) {
      if (!TABLES[k]) { stepTable(k); if (ms != null && Date.now() - t0 > ms) return false; }
    }
    if (!SUBX) {
      SUBX = new Float32Array(F.STEPS * SUB); SUBY = new Float32Array(F.STEPS * SUB);
      for (k = 0; k < F.STEPS; k++) for (var j = 0; j < SUB; j++) { SUBX[k * SUB + j] = TABLES[k].x[j * 8]; SUBY[k * SUB + j] = TABLES[k].y[j * 8]; }
    }
    return true;
  }
  // How large a particle looks at depth z: nearer ones are bigger.
  function sizeAt(z) { return 0.8 + 0.25 * z / F.CLOUD_R; }
  // What every particle is doing in one frame.
  // kind: 0 dust. 1 data dot, unlit. 2 data dot, lit. 3 spare particle, lit. 4 to 7 data dot in colour 0 to 3.
  // dir: 0 on its spot, or 1 to 4 for a data dot shifted right, down, left or up.
  // (A spare is only drawn bright where it is clear of the data dots. The page works that out.)
  function cloudStates(frame, seed) {
    var kind = new Uint8Array(NP), dir = new Uint8Array(NP), r = rng(Math.imul(seed + 1, 0x9E3779B1) | 1), t = stepTable(frame.k), i, L;
    var light = null, col = null, pos = null;
    for (i = 0; i < frame.layers.length; i++) { L = frame.layers[i]; if (L.kind === 0) light = L.sym; else if (L.kind === 1 || L.kind === 3) col = L.sym; else pos = L.sym; }
    for (i = 0; i < NP; i++) kind[i] = ((r() >>> 20) & 3) === 0 ? 3 : 0;
    for (i = 0; i < F.DOTS; i++) {
      var p = t.sel[i];
      kind[p] = light ? (light[i] ? 2 : 1) : col ? 4 + col[i] : 2;
      if (pos) dir[p] = 1 + pos[i];
    }
    return { kind: kind, dir: dir };
  }

  // ---------- Message, packets, frames ----------
  var TYPE_TEXT = 1, TYPE_IMAGE = 2, TYPE_FILE = 3;
  function packMessage(type, payload) {
    var m = new Uint8Array(payload.length + 1);
    m[0] = type; m.set(payload, 1);
    return m;
  }
  // An untouched file: name length, name, type length, type, then the file's own bytes.
  function packFile(name, mime, bytes) {
    var enc = new TextEncoder(), n = enc.encode(name || 'file').subarray(0, 255), t = enc.encode(mime || '').subarray(0, 255);
    var out = new Uint8Array(2 + n.length + t.length + bytes.length);
    out[0] = n.length; out.set(n, 1); out[1 + n.length] = t.length; out.set(t, 2 + n.length); out.set(bytes, 2 + n.length + t.length);
    return out;
  }
  function unpackFile(payload) {
    var dec = new TextDecoder(), nl = payload[0], tl = payload[1 + nl];
    return { name: dec.decode(payload.subarray(1, 1 + nl)), mime: dec.decode(payload.subarray(2 + nl, 2 + nl + tl)), bytes: payload.subarray(2 + nl + tl) };
  }
  // Large messages are split into groups of up to 256 blocks. Each group is solved on its own.
  function groupPlan(K) {
    var G = Math.ceil(K / F.GROUP) || 1, base = Math.floor(K / G), extra = K % G, start = new Uint32Array(G + 1);
    for (var g = 0; g < G; g++) start[g + 1] = start[g] + base + (g < extra ? 1 : 0);
    return { G: G, start: start };
  }
  // Which blocks of a group are XORed into packet number `inner` of that group.
  function comboFor(inner, K, id, g) {
    var bits = new Uint8Array(K);
    if (K === 1) { bits[0] = 1; return bits; }
    if ((inner & 1) === 0) { bits[(inner >>> 1) % K] = 1; return bits; }
    var r = rng(Math.imul(inner + 1, 0x9E3779B1) ^ (id << 16) ^ K ^ Math.imul((g | 0) + 1, 0x85EBCA6B)), any = 0;
    for (var i = 0; i < K; i++) { bits[i] = (r() >>> 16) & 1; any |= bits[i]; }
    if (!any) bits[(inner >>> 1) % K] = 1;
    return bits;
  }
  // cfg: { position: true or false, colour: true or false, level: repair strength 0 to 3 }
  function Sender(message, cfg) {
    if (message.length < 1 || message.length > F.MAX_BYTES) throw new Error('Message must be 1 to ' + F.MAX_BYTES + ' bytes');
    cfg = cfg || {};
    var level = cfg.level == null ? 1 : cfg.level;
    this.specs = kindsFor(!!cfg.position, !!cfg.colour).map(function (k) { return spec(k, level); });
    this.block = this.specs[0].BLOCK;
    this.message = message;
    this.len = message.length;
    this.id = crc16(message);
    this.blocks = Math.ceil(this.len / this.block);
    this.plan = groupPlan(this.blocks);
    this.groups = this.plan.G;
  }
  Sender.prototype.packet = function (seq, sp) {
    seq = (seq >>> 0) & 0xFFFFFF;
    var KB = sp.K, BL = this.block, p = new Uint8Array(KB), len = this.len, msg = this.message;
    p[0] = sp.id; p[1] = len >> 16; p[2] = (len >> 8) & 255; p[3] = len & 255;
    p[4] = this.id >> 8; p[5] = this.id & 255; p[6] = seq >> 16; p[7] = (seq >> 8) & 255; p[8] = seq & 255;
    var G = this.plan.G, g = seq % G, inner = Math.floor(seq / G), s0 = this.plan.start[g], Kg = this.plan.start[g + 1] - s0;
    var combo = comboFor(inner, Kg, this.id, g);
    for (var b = 0; b < Kg; b++) if (combo[b]) {
      var off = (s0 + b) * BL, n = Math.min(BL, len - off);
      for (var i = 0; i < n; i++) p[F.HEADER + i] ^= msg[off + i];
    }
    var c = crc16(p, 0, KB - 2);
    p[KB - 2] = c >> 8; p[KB - 1] = c & 255;
    return p;
  };
  // Frame number `idx`: the tumble step, and for each layer one value per data dot (0 or 1, or 0 to 3).
  Sender.prototype.frame = function (idx) {
    var n = this.specs.length, layers = [], MASK = maskFor(idx % F.STEPS);
    for (var li = 0; li < n; li++) {
      var sp = this.specs[li], cw = rsEncode(this.packet(idx * n + li, sp), sp), out = new Uint8Array(F.DOTS), per = 8 / sp.bits, mask = (1 << sp.bits) - 1;
      for (var i = 0; i < sp.N; i++) {
        var v = cw[i] ^ MASK[i];
        for (var b = 0; b < per; b++) out[i * per + b] = (v >> (8 - sp.bits * (b + 1))) & mask;
      }
      layers.push({ kind: sp.kind, sym: out });
    }
    return { k: idx % F.STEPS, layers: layers };
  };
  // Which frame a packet came from: with two layers, two packets share a frame.
  function frameOf(pk) { var seq = (pk[6] << 16) | (pk[7] << 8) | pk[8]; return (pk[0] & 7) >= 3 ? seq >> 1 : seq; }
  // Turns 768 dot readings back into a checked packet, or null. `kinds` are the layer kinds it may be.
  // The repair strength is not known in advance, so each is tried, the likely one first.
  // `k` is the step of the tumble the readings were taken at: it picks the mask.
  function symbolsToPacket(sym, kinds, hint, k) {
    var probe = spec(kinds[0], 0), per = 8 / probe.bits, raw = new Uint8Array(probe.N), i, MASK = maskFor(k || 0);
    for (i = 0; i < probe.N; i++) {
      var v = 0;
      for (var b = 0; b < per; b++) v = (v << probe.bits) | sym[i * per + b];
      raw[i] = v ^ MASK[i];
    }
    for (var t = 0; t < 4; t++) {
      var level = t === 0 ? (hint || 0) : (t <= (hint || 0) ? t - 1 : t), sp = spec(kinds[0], level), cw = raw.slice();
      var fixed = rsDecode(cw, sp);
      if (fixed < 0) continue;
      var c = crc16(cw, 0, sp.K - 2);
      if (cw[sp.K - 2] !== (c >> 8) || cw[sp.K - 1] !== (c & 255)) continue;
      if ((cw[0] & 0xE0) !== 0xA0 || ((cw[0] >> 3) & 3) !== level || kinds.indexOf(cw[0] & 7) < 0) continue;
      var wrong = 0, dmask = (1 << sp.bits) - 1;
      for (i = 0; i < sp.N; i++) { var d = cw[i] ^ raw[i]; while (d) { if (d & dmask) wrong++; d >>= sp.bits; } }
      return { bytes: cw.subarray(0, sp.K), kind: cw[0] & 7, level: level, fixedBytes: fixed, fixedDots: wrong };
    }
    return null;
  }

  // ---------- Receiver: rebuilds the message from any mix of packets ----------
  function Receiver() { this.reset(); }
  Receiver.prototype.reset = function () {
    this.id = -1; this.len = 0; this.block = 0; this.blocks = 0; this.rank = 0; this.solved = 0; this.groups = 0;
    this.plan = null; this.gens = []; this.seen = null; this.done = false; this.message = null;
    this.pending = ''; this.packets = 0; this.duplicates = 0; this.failed = false;
  };
  Receiver.prototype._start = function (id, len, block) {
    this.reset();
    this.id = id; this.len = len; this.block = block; this.blocks = Math.ceil(len / block);
    this.plan = groupPlan(this.blocks); this.groups = this.plan.G;
    this.gens = new Array(this.groups).fill(null);
    this.seen = new Set();
  };
  function rowSolved(row, c, W) {
    for (var w = 0; w < W; w++) if (row.bits[w] !== (w === (c >> 5) ? (1 << (c & 31)) >>> 0 : 0)) return false;
    return true;
  }
  // Returns 'new', 'duplicate', 'extra' (no new information), 'done', 'other' or 'bad'.
  Receiver.prototype.push = function (pk) {
    var len = (pk[1] << 16) | (pk[2] << 8) | pk[3], id = (pk[4] << 8) | pk[5], seq = (pk[6] << 16) | (pk[7] << 8) | pk[8];
    var BL = pk.length - F.HEADER - 2;
    if (len < 1) return 'bad';
    if (id !== this.id || len !== this.len || BL !== this.block) {
      // Follow a new message at once if idle or finished; otherwise wait for a second packet.
      var key = id + ':' + len + ':' + BL;
      if (this.id < 0 || this.done || this.pending === key) this._start(id, len, BL);
      else { this.pending = key; return 'other'; }
    }
    this.pending = '';
    if (this.done) return 'done';
    if (this.seen.has(seq)) { this.duplicates++; return 'duplicate'; }
    this.seen.add(seq); this.packets++;
    var G = this.plan.G, g = seq % G, inner = Math.floor(seq / G), s0 = this.plan.start[g], K = this.plan.start[g + 1] - s0;
    var gen = this.gens[g];
    if (!gen) gen = this.gens[g] = { K: K, W: (K + 31) >> 5, pivot: new Array(K).fill(null), rank: 0, solved: 0 };
    if (gen.rank === K) return 'extra';
    var W = gen.W, combo = comboFor(inner, K, id, g);
    var bits = new Uint32Array(W), data = pk.slice(F.HEADER, F.HEADER + BL), c, w, i, row;
    for (c = 0; c < K; c++) if (combo[c]) bits[c >> 5] |= 1 << (c & 31);
    for (c = 0; c < K; c++) {
      if (!(bits[c >> 5] & (1 << (c & 31)))) continue;
      row = gen.pivot[c];
      if (!row) continue;
      for (w = 0; w < W; w++) bits[w] ^= row.bits[w];
      for (i = 0; i < BL; i++) data[i] ^= row.data[i];
    }
    var p = -1;
    for (c = 0; c < K; c++) if (bits[c >> 5] & (1 << (c & 31))) { p = c; break; }
    if (p < 0) return 'extra';
    for (c = 0; c < K; c++) {
      row = gen.pivot[c];
      if (!row || !(row.bits[p >> 5] & (1 << (p & 31)))) continue;
      for (w = 0; w < W; w++) row.bits[w] ^= bits[w];
      for (i = 0; i < BL; i++) row.data[i] ^= data[i];
    }
    gen.pivot[p] = { bits: bits, data: data };
    gen.rank++; this.rank++;
    var solved = 0;
    for (c = 0; c < K; c++) if (gen.pivot[c] && rowSolved(gen.pivot[c], c, W)) solved++;
    this.solved += solved - gen.solved; gen.solved = solved;
    if (this.rank === this.blocks) {
      var msg = new Uint8Array(this.blocks * BL);
      for (g = 0; g < G; g++) for (c = 0, gen = this.gens[g]; c < gen.K; c++) msg.set(gen.pivot[c].data, (this.plan.start[g] + c) * BL);
      msg = msg.subarray(0, this.len);
      if (crc16(msg) !== this.id) { this.reset(); this.failed = true; return 'bad'; }
      this.message = msg; this.done = true; this.solved = this.blocks;
      return 'done';
    }
    return 'new';
  };
  Receiver.prototype._find = function (c) {
    var st = this.plan.start, lo = 0, hi = this.plan.G - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (st[mid] <= c) lo = mid; else hi = mid - 1; }
    return lo;
  };
  Receiver.prototype.blockData = function (c) {
    if (!this.plan || c >= this.blocks) return null;
    var g = this._find(c), gen = this.gens[g], k = c - this.plan.start[g];
    if (!gen || !gen.pivot[k] || !rowSolved(gen.pivot[k], k, gen.W)) return null;
    return gen.pivot[k].data;
  };
  Receiver.prototype.isSolved = function (c) { return this.done || !!this.blockData(c); };
  // Share of one group that is known so far, from 0 to 1.
  Receiver.prototype.groupProgress = function (g) { var gen = this.gens[g]; return this.done ? 1 : gen ? gen.rank / gen.K : 0; };

  // ---------- Vision: find the anchors, straighten the view, read the dots ----------
  function Scanner() { this.W = 0; this.H = 0; this.lock = null; this.misses = 0; }
  Scanner.prototype._size = function (W, H) {
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    this.integral = new Uint32Array((W + 1) * (H + 1));
    this.bin = new Uint8Array(W * H);
    this.labels = new Int32Array(W * H);
    this.parent = new Int32Array((W * H >> 1) + 4);
  };
  // rgba: Uint8ClampedArray from a canvas. Brightness is the strongest colour channel.
  Scanner.prototype.grayFromRGBA = function (rgba, W, H) {
    if (!this.gray || this.gray.length !== W * H) this.gray = new Uint8Array(W * H);
    var g = this.gray;
    for (var i = 0, j = 0, n = W * H; i < n; i++, j += 4) {
      var r = rgba[j], gg = rgba[j + 1], b = rgba[j + 2];
      g[i] = r > gg ? (r > b ? r : b) : (gg > b ? gg : b);
    }
    return g;
  };
  Scanner.prototype.findAnchors = function (gray, W, H) {
    this._size(W, H);
    var I = this.integral, bin = this.bin, lab = this.labels, par = this.parent;
    var x, y, i, W1 = W + 1;
    for (y = 0; y < H; y++) {
      var rowSum = 0, o = (y + 1) * W1, po = y * W1, gi = y * W;
      for (x = 0; x < W; x++) { rowSum += gray[gi + x]; I[o + x + 1] = I[po + x + 1] + rowSum; }
    }
    var S = Math.max(8, (Math.max(W, H) / 24) | 0);
    for (y = 0; y < H; y++) {
      var y0 = y - S < 0 ? 0 : y - S, y1 = y + S >= H ? H - 1 : y + S;
      for (x = 0; x < W; x++) {
        var x0 = x - S < 0 ? 0 : x - S, x1 = x + S >= W ? W - 1 : x + S;
        var sum = I[(y1 + 1) * W1 + x1 + 1] - I[y0 * W1 + x1 + 1] - I[(y1 + 1) * W1 + x0] + I[y0 * W1 + x0];
        var cnt = (x1 - x0 + 1) * (y1 - y0 + 1);
        bin[y * W + x] = gray[y * W + x] * cnt > sum * 1.12 + 10 * cnt ? 1 : 0;
      }
    }
    // Label connected bright regions (4-neighbour).
    var next = 1, maxLab = par.length - 1;
    par[0] = 0;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      i = y * W + x;
      if (!bin[i]) { lab[i] = 0; continue; }
      var l = x > 0 ? lab[i - 1] : 0, u = y > 0 ? lab[i - W] : 0;
      if (!l && !u) { if (next >= maxLab) { lab[i] = 0; continue; } par[next] = next; lab[i] = next++; }
      else if (l && u) {
        var a = l, b = u;
        while (par[a] !== a) a = par[a];
        while (par[b] !== b) b = par[b];
        if (a < b) { par[b] = a; lab[i] = a; } else { par[a] = b; lab[i] = b; }
      } else lab[i] = l || u;
    }
    for (i = 1; i < next; i++) { var p = i; while (par[p] !== p) p = par[p]; par[i] = p; }
    var area = new Uint32Array(next), minx = new Int32Array(next).fill(1e9), maxx = new Int32Array(next).fill(-1),
      miny = new Int32Array(next).fill(1e9), maxy = new Int32Array(next).fill(-1), sx = new Float64Array(next), sy = new Float64Array(next);
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      i = y * W + x;
      if (!lab[i]) continue;
      var r = par[lab[i]]; lab[i] = r;
      area[r]++; sx[r] += x; sy[r] += y;
      if (x < minx[r]) minx[r] = x; if (x > maxx[r]) maxx[r] = x;
      if (y < miny[r]) miny[r] = y; if (y > maxy[r]) maxy[r] = y;
    }
    var out = [];
    for (r = 1; r < next; r++) {
      if (area[r] < 24) continue;
      var w = maxx[r] - minx[r] + 1, h = maxy[r] - miny[r] + 1;
      var fill = area[r] / (w * h);
      if (w < 9 || h < 9 || w > 2.6 * h || h > 2.6 * w) continue;
      if (fill < 0.15 || fill > 0.68) continue;
      var cx = sx[r] / area[r], cy = sy[r] / area[r], size = (w + h) / 2;
      if (Math.abs(cx - (minx[r] + maxx[r]) / 2) > 0.2 * size || Math.abs(cy - (miny[r] + maxy[r]) / 2) > 0.2 * size) continue;
      var c = lab[Math.round(cy) * W + Math.round(cx)];
      if (!c || c === r) continue;
      var wc = maxx[c] - minx[c] + 1, hc = maxy[c] - miny[c] + 1;
      if (wc < 0.2 * w || wc > 0.7 * w || hc < 0.2 * h || hc > 0.7 * h) continue;
      if (area[c] / (wc * hc) < 0.5) continue;
      var ccx = sx[c] / area[c], ccy = sy[c] / area[c];
      if (Math.abs(ccx - cx) > 0.15 * size || Math.abs(ccy - cy) > 0.15 * size) continue;
      out.push({ x: (cx + ccx) / 2, y: (cy + ccy) / 2, size: size });
    }
    return out;
  };

  function solve8(M) { // 8 rows of 9 numbers
    for (var c = 0; c < 8; c++) {
      var best = c;
      for (var r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[best][c])) best = r;
      if (Math.abs(M[best][c]) < 1e-12) return null;
      var t = M[c]; M[c] = M[best]; M[best] = t;
      for (r = 0; r < 8; r++) {
        if (r === c) continue;
        var f = M[r][c] / M[c][c];
        if (f) for (var k = c; k < 9; k++) M[r][k] -= f * M[c][k];
      }
    }
    var h = new Float64Array(8);
    for (c = 0; c < 8; c++) h[c] = M[c][8] / M[c][c];
    return h;
  }
  // Maps pattern coordinates to picture coordinates through 4 matching points.
  function homography(src, dst) {
    var M = [];
    for (var i = 0; i < 4; i++) {
      var x = src[i][0], y = src[i][1], u = dst[i][0], v = dst[i][1];
      M.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      M.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    return solve8(M);
  }
  function project(h, x, y, out) {
    var w = h[6] * x + h[7] * y + 1;
    out[0] = (h[0] * x + h[1] * y + h[2]) / w;
    out[1] = (h[3] * x + h[4] * y + h[5]) / w;
  }

  function sampleAt(gray, W, H, u, v, rp) {
    var x = Math.round(u), y = Math.round(v);
    if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return -1;
    var i = y * W + x;
    if (rp < 1.5) return (gray[i] * 2 + gray[i - 1] + gray[i + 1] + gray[i - W] + gray[i + W]) / 6;
    var d = Math.round(rp), e = Math.max(1, Math.round(rp * 0.7));
    if (x - d < 0 || y - d < 0 || x + d >= W || y + d >= H) return gray[i];
    return (gray[i] * 2 + gray[i - d] + gray[i + d] + gray[i - d * W] + gray[i + d * W] +
      gray[i - e - e * W] + gray[i + e - e * W] + gray[i - e + e * W] + gray[i + e + e * W]) / 10;
  }

  // Orders 4 points by angle around their middle. Returns null if they do not make a sensible quad.
  function orderQuad(q) {
    var cx = 0, cy = 0, i;
    for (i = 0; i < 4; i++) { cx += q[i].x / 4; cy += q[i].y / 4; }
    var s = q.slice().sort(function (a, b) { return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx); });
    var sizeAvg = (s[0].size + s[1].size + s[2].size + s[3].size) / 4;
    for (i = 0; i < 4; i++) {
      var a = s[i], b = s[(i + 1) % 4], c = s[(i + 2) % 4];
      var cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (cross <= 0) return null;
      var d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < 2.5 * sizeAvg || d > 16 * sizeAvg) return null;
    }
    return s;
  }
  function candidateQuads(found) {
    if (found.length < 4) return [];
    if (found.length === 4) { var q = orderQuad(found); return q ? [q] : []; }
    var s = found.slice().sort(function (a, b) { return b.size - a.size; }).slice(0, 7), out = [];
    for (var a = 0; a < s.length; a++) for (var b = a + 1; b < s.length; b++)
      for (var c = b + 1; c < s.length; c++) for (var d = c + 1; d < s.length; d++) {
        var four = [s[a], s[b], s[c], s[d]];
        var mx = Math.max(four[0].size, four[1].size, four[2].size, four[3].size);
        var mn = Math.min(four[0].size, four[1].size, four[2].size, four[3].size);
        if (mx > 1.8 * mn) continue;
        var o = orderQuad(four);
        if (o) out.push({ q: o, spread: mx / mn });
      }
    out.sort(function (p, q2) { return p.spread - q2.spread; });
    return out.slice(0, 4).map(function (p) { return p.q; });
  }

  // Average colour around one point of the picture. Returns false if it is off the edge.
  function sampleRGB(rgba, W, H, u, v, rp, out, o) {
    var x = Math.round(u), y = Math.round(v);
    if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
    var d = Math.max(1, Math.round(rp * 0.7));
    if (x - d < 0 || y - d < 0 || x + d >= W || y + d >= H) d = 1;
    var i = (y * W + x) * 4, a = d * 4, b = d * W * 4;
    out[o] = (rgba[i] * 2 + rgba[i - a] + rgba[i + a] + rgba[i - b] + rgba[i + b]) / 6;
    out[o + 1] = (rgba[i + 1] * 2 + rgba[i + 1 - a] + rgba[i + 1 + a] + rgba[i + 1 - b] + rgba[i + 1 + b]) / 6;
    out[o + 2] = (rgba[i + 2] * 2 + rgba[i + 2 - a] + rgba[i + 2 + a] + rgba[i + 2 - b] + rgba[i + 2 + b]) / 6;
    return true;
  }
  // Brightness between pixels, so a shift of a pixel or two can be told apart.
  function bilinear(gray, W, H, u, v) {
    var x = Math.floor(u), y = Math.floor(v);
    if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 0;
    var fx = u - x, fy = v - y, i = y * W + x;
    return (gray[i] * (1 - fx) + gray[i + 1] * fx) * (1 - fy) + (gray[i + W] * (1 - fx) + gray[i + W + 1] * fx) * fy;
  }
  // Turns a colour into its mix of red, green and blue, with the dark level taken off, so brightness does not matter.
  function chroma(src, o, dark, out) {
    var r = Math.max(0, src[o] - dark[0]), g = Math.max(0, src[o + 1] - dark[1]), b = Math.max(0, src[o + 2] - dark[2]), s = Math.max(6, r + g + b);
    out[0] = r / s; out[1] = g / s; out[2] = b / s;
    return out;
  }
  function newMeasure(colour) {
    var n = F.DOTS;
    return { n: 0, home: new Float32Array(n), spot: new Float32Array(n * 4), rgbHome: colour ? new Float32Array(n * 3) : null, rgbSpot: colour ? new Float32Array(n * 12) : null };
  }
  // One look at the 768 data dots, for one guess of the tumble step (k) and of which anchor is which (variant).
  // It records plain numbers, so several looks at the same pattern can be added up and averaged.
  //   home: brightness on the dot's own spot, scaled between the dark and light levels of the anchors
  //   spot: brightness at each of the 4 places a shifted dot could be
  //   rgbHome, rgbSpot: the colour at those same places
  Scanner.prototype._measure = function (c, variant, k) {
    var t = stepTable(k), n = F.DOTS, h = c.h, gray = c.gray, W = c.W, H = c.H, white = c.white, black = c.black, pt = c.pt, px = c.px, py = c.py;
    var M = newMeasure(c.colour), rp = 0.5 * F.DOT_R * c.scale, rq = 0.4 * F.POS_DOT_R * c.scale, bad = 0, j, sd;
    for (j = 0; j < n; j++) {
      var x0 = t.x[j], y0 = t.y[j], sz = sizeAt(t.z[j]);
      for (sd = -1; sd < 4; sd++) {
        var x = x0 + (sd < 0 ? 0 : DIRS[sd][0] * F.POS_SHIFT), y = y0 + (sd < 0 ? 0 : DIRS[sd][1] * F.POS_SHIFT), tmp;
        if (variant === 1) { tmp = x; x = -y; y = tmp; } else if (variant === 2) { x = -x; y = -y; } else if (variant === 3) { tmp = x; x = y; y = -tmp; }
        project(h, x, y, pt);
        var u = pt[0], v = pt[1];
        if (sd < 0) {
          px[j] = u; py[j] = v;
          var g = sampleAt(gray, W, H, u, v, rp * sz);
          if (g < 0) { bad++; g = 0; }
          var s = (x + 1) / 2, tt = (y + 1) / 2;
          var wv = (white[0] * (1 - s) + white[1] * s) * (1 - tt) + (white[3] * (1 - s) + white[2] * s) * tt;
          var kv = (black[0] * (1 - s) + black[1] * s) * (1 - tt) + (black[3] * (1 - s) + black[2] * s) * tt;
          var val = (g - kv) / Math.max(8, wv - kv);
          M.home[j] = val < 0 ? 0 : val > 1 ? 1 : val;
          if (c.colour) sampleRGB(c.rgba, W, H, u, v, rp * sz, M.rgbHome, j * 3);
        } else {
          var q = rq * sz;
          M.spot[j * 4 + sd] = (bilinear(gray, W, H, u, v) * 2 + bilinear(gray, W, H, u - q, v) + bilinear(gray, W, H, u + q, v) + bilinear(gray, W, H, u, v - q) + bilinear(gray, W, H, u, v + q)) / 6;
          if (c.colour) sampleRGB(c.rgba, W, H, u, v, q, M.rgbSpot, (j * 4 + sd) * 3);
        }
      }
    }
    M.n = 1;
    return bad > n * 0.1 ? null : M;
  };
  // Lit or unlit: first one cut for the whole frame (Otsu), then each dot is judged against the lit and
  // unlit dots near it, so a glare patch or a dim corner does not fool it.
  function readLight(home, out) {
    var n = F.DOTS, hist = new Uint32Array(64), i, j;
    for (j = 0; j < n; j++) hist[Math.min(63, (home[j] * 64) | 0)]++;
    var sumAll = 0, wB = 0, sumB = 0, bestVar = -1, cut = 32;
    for (i = 0; i < 64; i++) sumAll += i * hist[i];
    for (i = 0; i < 64; i++) {
      wB += hist[i]; if (!wB) continue;
      var wF = n - wB; if (!wF) break;
      sumB += i * hist[i];
      var mB = sumB / wB, mF = (sumAll - sumB) / wF, bw = wB * wF * (mB - mF) * (mB - mF);
      if (bw > bestVar) { bestVar = bw; cut = i; }
    }
    var thr = (cut + 1) / 64, onS = new Float32Array(n + 1), onC = new Int32Array(n + 1), allS = new Float32Array(n + 1), gapSum = 0;
    for (j = 0; j < n; j++) { var on = home[j] > thr; onS[j + 1] = onS[j] + (on ? home[j] : 0); onC[j + 1] = onC[j] + (on ? 1 : 0); allS[j + 1] = allS[j] + home[j]; }
    for (j = 0; j < n; j++) {
      var a = Math.max(0, j - 24), b = Math.min(n, j + 25), cOn = onC[b] - onC[a], cOff = b - a - cOn, local = thr;
      if (cOn >= 5 && cOff >= 5) { var mOn = (onS[b] - onS[a]) / cOn, mOff = (allS[b] - allS[a] - (onS[b] - onS[a])) / cOff; local = (thr + mOff + 0.45 * (mOn - mOff)) / 2; }
      out[j] = home[j] > local ? 1 : 0; gapSum += Math.abs(home[j] - local);
    }
    return gapSum / n;
  }
  // Which way each dot is shifted: the brightest of its 4 possible places. Only the 4 places of the
  // same dot are compared with each other, so overall light level, glare and colour do not matter.
  function readShift(spot, out) {
    var n = F.DOTS, gap = 0;
    for (var j = 0; j < n; j++) {
      var o = j * 4, best = 0, v1 = -1, v2 = -1;
      for (var s = 0; s < 4; s++) { var v = spot[o + s]; if (v > v1) { v2 = v1; v1 = v; best = s; } else if (v > v2) v2 = v; }
      out[j] = best; gap += (v1 - v2) / (v1 + v2 + 1);
    }
    return gap / n;
  }
  // Which of the 4 colours each dot is. It starts from the colours in the middle of the anchors, then
  // moves each reference to the average of the dots that matched it and matches again: the dots are
  // judged against each other, not against fixed colours.
  function readColour(rgb, pick, dark, refs, variant, out) {
    var n = F.DOTS, ch = [0, 0, 0], C = new Float32Array(n * 3), R = [], i, j, gap = 0;
    for (i = 0; i < 4; i++) R.push(refs[(i + variant) & 3].slice()); // anchor i shows colour i; seen another way up they move round
    for (j = 0; j < n; j++) { chroma(rgb, pick ? (j * 4 + pick[j]) * 3 : j * 3, dark, ch); C[j * 3] = ch[0]; C[j * 3 + 1] = ch[1]; C[j * 3 + 2] = ch[2]; }
    for (var pass = 0; pass < 3; pass++) {
      var sum = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      gap = 0;
      for (j = 0; j < n; j++) {
        var best = 0, d1 = 9, d2 = 9;
        for (i = 0; i < 4; i++) {
          var dr = C[j * 3] - R[i][0], dg = C[j * 3 + 1] - R[i][1], db = C[j * 3 + 2] - R[i][2], d = dr * dr + dg * dg + db * db;
          if (d < d1) { d2 = d1; d1 = d; best = i; } else if (d < d2) d2 = d;
        }
        out[j] = best;
        sum[best][0] += C[j * 3]; sum[best][1] += C[j * 3 + 1]; sum[best][2] += C[j * 3 + 2]; sum[best][3]++;
        d1 = Math.sqrt(d1); d2 = Math.sqrt(d2); gap += (d2 - d1) / (d2 + d1 + 1e-6);
      }
      if (pass === 2) break;
      for (i = 0; i < 4; i++) if (sum[i][3] >= 40) { R[i][0] = sum[i][0] / sum[i][3]; R[i][1] = sum[i][1] / sum[i][3]; R[i][2] = sum[i][2] / sum[i][3]; }
    }
    return gap / n;
  }
  // Turns one measurement (a single look, or several averaged) into packets. A frame may hold one or two.
  Scanner.prototype._decode = function (c, M, variant, k) {
    var n = F.DOTS, inv = 1 / M.n, i, sym = new Uint8Array(n), out = { packets: [], kinds: [], fixedDots: 0, margin: 0, level: 0, want: 1, bits: null }, self = this;
    var home = M.home, spot = M.spot, rgbHome = M.rgbHome, rgbSpot = M.rgbSpot;
    if (M.n > 1) {
      home = new Float32Array(n); spot = new Float32Array(n * 4);
      for (i = 0; i < n; i++) home[i] = M.home[i] * inv;
      for (i = 0; i < n * 4; i++) spot[i] = M.spot[i] * inv;
      if (c.colour) { rgbHome = new Float32Array(n * 3); rgbSpot = new Float32Array(n * 12); for (i = 0; i < n * 3; i++) rgbHome[i] = M.rgbHome[i] * inv; for (i = 0; i < n * 12; i++) rgbSpot[i] = M.rgbSpot[i] * inv; }
    }
    function take(kinds, margin) {
      var pk = symbolsToPacket(sym, kinds, self.levelHint, k);
      if (!pk || frameOf(pk.bytes) % F.STEPS !== k) return false;
      out.packets.push(pk.bytes); out.kinds.push(pk.kind); out.fixedDots += pk.fixedDots; out.margin = margin; out.level = pk.level;
      self.levelHint = pk.level; out.bits = sym.slice();
      return true;
    }
    var shift = null, tries = c.colour ? (this.pairHint ? ['pair', 'colour'] : ['colour', 'pair']) : (this.posHint ? ['pos', 'light'] : ['light', 'pos']);
    for (var t = 0; t < tries.length && !out.packets.length; t++) {
      var what = tries[t], m;
      if (what === 'light') { m = readLight(home, sym); take([0], m); }
      else if (what === 'colour') { m = readColour(rgbHome, null, c.dark, c.refs, variant, sym); take([1], m); }
      else {
        // Dots are shifted. Read the shift first, then (with colour) read each dot's colour where it actually is.
        shift = new Uint8Array(n); m = readShift(spot, shift);
        if (what === 'pair') { var mc = readColour(rgbSpot, shift, c.dark, c.refs, variant, sym); take([3], mc); out.want = 2; }
        sym.set(shift);
        if (take(what === 'pair' ? [4] : [2], m) && what === 'pair') out.want = 2;
        if (what === 'pair' && !out.packets.length) out.want = 1;
      }
      if (out.packets.length) { this.pairHint = what === 'pair'; this.posHint = what === 'pos'; }
    }
    return out;
  };
  // Finds how far the cloud has tumbled, with no prior knowledge. At the right step, the dot spots land on lit dots.
  // Each spot is scored by the light in a small box around it (from the summed-area table), so a shifted dot still counts.
  Scanner.prototype._search = function (c) {
    warmTables(null);
    var h = c.h, W = c.W, H = c.H, M = F.STEPS, best = [], I = this.integral, W1 = W + 1;
    var a0 = h[0], a1 = h[1], a2 = h[2], a3 = h[3], a4 = h[4], a5 = h[5], a6 = h[6], a7 = h[7];
    var hb = Math.max(1, Math.round(0.017 * c.scale));
    for (var v = 0; v < 4; v++) for (var k = 0; k < M; k++) {
      var sum = 0, o = k * SUB;
      for (var j = 0; j < SUB; j++) {
        var x = SUBX[o + j], y = SUBY[o + j], tmp;
        if (v === 1) { tmp = x; x = -y; y = tmp; } else if (v === 2) { x = -x; y = -y; } else if (v === 3) { tmp = x; x = y; y = -tmp; }
        var w = a6 * x + a7 * y + 1, u = ((a0 * x + a1 * y + a2) / w + 0.5) | 0, vv = ((a3 * x + a4 * y + a5) / w + 0.5) | 0;
        var x0 = u - hb, x1 = u + hb + 1, y0 = vv - hb, y1 = vv + hb + 1;
        if (x0 >= 0 && y0 >= 0 && x1 <= W && y1 <= H) sum += I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0];
      }
      if (best.length < 8 || sum > best[best.length - 1].score) {
        best.push({ score: sum, variant: v, k: k });
        best.sort(function (p, q) { return q.score - p.score; });
        if (best.length > 8) best.pop();
      }
    }
    return best;
  };
  // Reads one camera picture. gray: one brightness byte per pixel. rgba (optional): the colour picture, needed for colour.
  // Set scanner.average to false to stop adding up looks at the same pattern.
  Scanner.prototype.read = function (gray, W, H, rgba) {
    var res = { anchors: [], quad: null, packets: [], kinds: [], fixedDots: 0, contrast: 0, margin: 0, variant: -1, points: null, bits: null, step: -1, colour: false, level: 0, averaged: 0 };
    var found = this.findAnchors(gray, W, H);
    res.anchors = found;
    var quads = candidateQuads(found), pt = [0, 0], n = F.DOTS, M = F.STEPS, self = this;
    for (var qi = 0; qi < quads.length; qi++) {
      var q = quads[qi];
      var h = homography(ANCHORS, [[q[0].x, q[0].y], [q[1].x, q[1].y], [q[2].x, q[2].y], [q[3].x, q[3].y]]);
      if (!h) continue;
      if (!res.quad) res.quad = q;
      project(h, 0, 0, pt); var ox = pt[0], oy = pt[1];
      project(h, 0.1, 0, pt); var sA = Math.hypot(pt[0] - ox, pt[1] - oy) * 10;
      project(h, 0, 0.1, pt); var sB = Math.hypot(pt[0] - ox, pt[1] - oy) * 10;
      var scale = Math.min(sA, sB);
      // Light and dark levels at each anchor.
      var white = [0, 0, 0, 0], black = [0, 0, 0, 0], ok = true, k, j, rr = (F.A_CORE + F.A_GAP) / 2;
      for (k = 0; k < 4; k++) {
        project(h, ANCHORS[k][0], ANCHORS[k][1], pt);
        white[k] = sampleAt(gray, W, H, pt[0], pt[1], 0.5 * F.A_CORE * scale);
        var bs = 0;
        for (j = 0; j < 8; j++) {
          project(h, ANCHORS[k][0] + rr * Math.cos(j * Math.PI / 4), ANCHORS[k][1] + rr * Math.sin(j * Math.PI / 4), pt);
          var bv = sampleAt(gray, W, H, pt[0], pt[1], 0);
          if (bv < 0) ok = false;
          bs += bv / 8;
        }
        black[k] = bs;
        if (white[k] < 0 || white[k] - black[k] < 12) ok = false;
      }
      if (!ok) continue;
      res.contrast = (white[0] + white[1] + white[2] + white[3] - black[0] - black[1] - black[2] - black[3]) / 4;
      var c = { gray: gray, W: W, H: H, h: h, scale: scale, white: white, black: black, pt: pt, rgba: rgba, colour: false,
        px: new Float32Array(n), py: new Float32Array(n) };
      if (rgba) {
        // The colours in the middle of the anchors. If the four differ, colour carries data.
        var dark = [0, 0, 0], col = [0, 0, 0], refs = [], m, far = 9;
        for (k = 0; k < 4; k++) for (j = 0; j < 8; j++) {
          project(h, ANCHORS[k][0] + rr * Math.cos(j * Math.PI / 4), ANCHORS[k][1] + rr * Math.sin(j * Math.PI / 4), pt);
          if (sampleRGB(rgba, W, H, pt[0], pt[1], 0, col, 0)) { dark[0] += col[0] / 32; dark[1] += col[1] / 32; dark[2] += col[2] / 32; }
        }
        for (k = 0; k < 4; k++) {
          project(h, ANCHORS[k][0], ANCHORS[k][1], pt);
          sampleRGB(rgba, W, H, pt[0], pt[1], 0.5 * F.A_CORE * scale, col, 0);
          refs.push(chroma(col, 0, dark, [0, 0, 0]));
        }
        for (k = 0; k < 4; k++) for (m = k + 1; m < 4; m++) far = Math.min(far, Math.hypot(refs[k][0] - refs[m][0], refs[k][1] - refs[m][1], refs[k][2] - refs[m][2]));
        if (far > 0.05) { c.colour = true; c.refs = refs; c.dark = dark; }
      }
      var hit = null, lock = this.lock, d, looks = [];
      var attempt = function (variant, kk) {
        var Mm = self._measure(c, variant, kk);
        if (!Mm) return null;
        var out = self._decode(c, Mm, variant, kk);
        looks.push({ variant: variant, k: kk, M: Mm });
        return out.packets.length ? { out: out, variant: variant, k: kk, M: Mm, px: c.px.slice(), py: c.py.slice() } : null;
      };
      // First follow the tumble from the last good frame. If that fails twice, search every step.
      if (lock) { var near = [0, 1, 2, 3, M - 1]; for (d = 0; d < near.length && !hit; d++) hit = attempt(lock.variant, (lock.k + near[d]) % M); }
      if (!hit && (!lock || this.misses >= 2)) {
        var cands = this._search(c);
        for (d = 0; d < cands.length && !hit; d++) hit = attempt(cands[d].variant, cands[d].k);
      }
      // Average over time: add this look to earlier looks at the same pattern, and read the sum.
      if (this.average !== false) {
        var look = hit ? { variant: hit.variant, k: hit.k, M: hit.M } : null;
        if (!look && lock && looks.length) {
          // No clean read. Take the nearby step whose dots are sharpest, so its look can be added up.
          var bestS = -1;
          for (d = 0; d < looks.length; d++) {
            var sc = 0, L = looks[d].M;
            for (j = 0; j < n; j += 4) sc += Math.max(L.home[j] * 255, L.spot[j * 4], L.spot[j * 4 + 1], L.spot[j * 4 + 2], L.spot[j * 4 + 3]);
            if (sc > bestS) { bestS = sc; look = looks[d]; }
          }
        }
        if (look) {
          var acc = this.acc;
          if (!acc || acc.variant !== look.variant || acc.k !== look.k || acc.colour !== c.colour) acc = this.acc = { variant: look.variant, k: look.k, colour: c.colour, M: newMeasure(c.colour) };
          var A = acc.M, B = look.M;
          for (j = 0; j < n; j++) A.home[j] += B.home[j];
          for (j = 0; j < n * 4; j++) A.spot[j] += B.spot[j];
          if (c.colour) { for (j = 0; j < n * 3; j++) A.rgbHome[j] += B.rgbHome[j]; for (j = 0; j < n * 12; j++) A.rgbSpot[j] += B.rgbSpot[j]; }
          A.n++;
          if (A.n >= 2 && (!hit || hit.out.packets.length < hit.out.want)) {
            var avg = this._decode(c, A, look.variant, look.k);
            if (avg.packets.length > (hit ? hit.out.packets.length : 0)) {
              if (!hit) { this._measure(c, look.variant, look.k); hit = { variant: look.variant, k: look.k, px: c.px.slice(), py: c.py.slice() }; }
              hit.out = avg; res.averaged = A.n;
            }
          }
        }
      }
      if (hit) {
        this.lock = { variant: hit.variant, k: hit.k }; this.misses = 0;
        res.quad = q; res.packets = hit.out.packets; res.kinds = hit.out.kinds; res.fixedDots = hit.out.fixedDots; res.level = hit.out.level;
        res.variant = hit.variant; res.points = { x: hit.px, y: hit.py }; res.bits = hit.out.bits; res.margin = hit.out.margin; res.scale = scale; res.step = hit.k; res.colour = c.colour;
        return res;
      }
    }
    this.misses = (this.misses || 0) + 1;
    return res;
  };

  // ---------- Helpers for message content ----------
  function sniffImage(b) {
    if (b[0] === 0xFF && b[1] === 0xD8) return 'image/jpeg';
    if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
    if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
    if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
    return 'application/octet-stream';
  }

  var api = {
    F: F, ANCHORS: ANCHORS, cloudProject: cloudProject, tumble: tumble, stepTable: stepTable, warmTables: warmTables, cloudStates: cloudStates, sizeAt: sizeAt, TYPE_TEXT: TYPE_TEXT, TYPE_IMAGE: TYPE_IMAGE, TYPE_FILE: TYPE_FILE,
    packFile: packFile, unpackFile: unpackFile, groupPlan: groupPlan,
    crc16: crc16, rsEncode: rsEncode, rsDecode: rsDecode, packMessage: packMessage, comboFor: comboFor,
    Sender: Sender, Receiver: Receiver, Scanner: Scanner, symbolsToPacket: symbolsToPacket, spec: spec, kindsFor: kindsFor, frameOf: frameOf, DIRS: DIRS, REPAIR: REPAIR,
    homography: homography, project: project, sniffImage: sniffImage
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Pollen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
