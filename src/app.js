(function () {
  'use strict';
  var P = window.Pollen, F = P.F, TAU = Math.PI * 2, NS = F.CLOUD_DOTS;
  var $ = function (id) { return document.getElementById(id); };
  var NB = 12;
  var PALETTES = {
    pollen: [[255, 210, 63], [255, 159, 28], [255, 248, 225]],
    tide: [[98, 240, 245], [157, 183, 255], [242, 251, 255]],
    mist: [[255, 196, 214], [205, 190, 255], [190, 235, 255]],
    plain: [[255, 255, 255], [255, 255, 255], [255, 255, 255]]
  };
  var reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var current = 'make', downloads = null;

  function fmtBytes(n) { return n < 1024 ? n + ' bytes' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 2 : 1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'; }
  function fmtTime(s) {
    if (s < 90) return s.toFixed(1) + ' s';
    var m = Math.round(s / 60);
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }
  function setPill(el, text, state) { el.textContent = text; if (state) el.setAttribute('data-state', state); else el.removeAttribute('data-state'); }
  function note(el, text) { el.textContent = text; el.hidden = !text; }

  // ================= MAKE =================
  var make = {
    mode: 'text', sender: null, fps: 8, palette: 'pollen', hold: false,
    position: true, colourOn: true, level: 1, prevDir: null, curDir: null, pos: true, colours: [[255, 90, 95], [255, 210, 63], [69, 255, 182], [77, 168, 255]],
    t0: 0, idx: -1, prev: null, cur: null, mix: 1, step: 0.5, turb: reduceMotion ? 0 : 0.6, soft: 0.6, size: 1, dust: 1, dustGlow: 0.6, fade: 0.35, dustStyle: 'ink', dustWord: 'pollen', fill: true, fillAmt: 1, fillFall: 2, fillDim: 0, fillShrink: 0, anchorStyle: 'plain', anchorTint: false, blink: false, blinkLen: 2, blinkPhase: -1, blinkOwn: false, blinkOwnLen: 2.5, blinkOwnShare: 0.5, blinkJoin: true, blinkT: null, time: 0, seqNow: 0,
    imgSource: null, imgFile: null, imgBytes: null, imgType: 2, large: false
  };
  var pcanvas = $('pattern'), pctx = pcanvas.getContext('2d');
  // Each particle keeps its colour, set by where it sits in the cloud, so colours tumble with it.
  var bucketOf = new Uint8Array(NS), pos = { x: new Float32Array(NS), y: new Float32Array(NS), z: new Float32Array(NS) };
  var mid = { x: new Float32Array(NS), y: new Float32Array(NS), z: new Float32Array(NS) };
  (function () {
    P.cloudProject(0, pos);
    for (var i = 0; i < NS; i++) { var f = 0.5 + 0.33 * pos.x[i] + 0.21 * pos.y[i] + 0.12 * pos.z[i]; f -= Math.floor(f); bucketOf[i] = Math.floor(f * NB) % NB; }
  })();
  // A lit spare particle is only drawn bright where it is clear of every data dot.
  var KEEP = 0.056, GN = Math.ceil(2.7 / KEEP) + 2, gHead = new Int16Array(GN * GN), gNext = new Int16Array(F.DOTS);
  function clearSpares(st, k) {
    var t = P.stepTable(k), i, j;
    P.cloudProject(k + 0.5, mid);
    gHead.fill(-1);
    for (j = 0; j < F.DOTS; j++) { var g = Math.floor((t.x[j] + 1.35) / KEEP) * GN + Math.floor((t.y[j] + 1.35) / KEEP); gNext[j] = gHead[g]; gHead[g] = j; }
    for (i = 0; i < NS; i++) {
      if (st[i] !== 3) continue;
      var cx = Math.floor((mid.x[i] + 1.35) / KEEP), cy = Math.floor((mid.y[i] + 1.35) / KEEP), ok = true;
      for (var u = -1; u <= 1 && ok; u++) for (var v = -1; v <= 1 && ok; v++) {
        for (j = gHead[(cx + u) * GN + cy + v]; j >= 0; j = gNext[j]) {
          var dx = mid.x[i] - t.x[j], dy = mid.y[i] - t.y[j];
          if (dx * dx + dy * dy < KEEP * KEEP) { ok = false; break; }
        }
      }
      if (!ok) st[i] = 0;
    }
    return st;
  }
  // One particle picture. soft 0 is a hard shaded ball. soft 1 is a blob that fades out into a halo.
  // The ball itself fills the middle of the picture; the halo reaches HALO times its radius.
  var HALO = 1.8;
  function ballSprite(rgb, soft, flat) {
    var c = document.createElement('canvas'), n = 96, h = n / 2, r = h / HALO, x = c.getContext('2d');
    c.width = c.height = n;
    // flat: one pure colour all the way through, with no white highlight, so a camera can tell the colour.
    var mid = rgb.join(','), lit = flat ? mid : rgb.map(function (v) { return Math.round(v + (255 - v) * 0.8); }).join(',');
    var edge = rgb.map(function (v) { return Math.round(v * (flat ? 0.62 : 0.5)); }).join(',');
    if (soft < 1) {
      var g = flat ? x.createRadialGradient(h, h, r * 0.3, h, h, r) : x.createRadialGradient(h - r * 0.28, h - r * 0.32, r * 0.05, h, h, r);
      g.addColorStop(0, 'rgb(' + lit + ')'); g.addColorStop(0.45, 'rgb(' + mid + ')'); g.addColorStop(1, 'rgb(' + edge + ')');
      x.globalAlpha = 1 - 0.8 * soft; x.fillStyle = g; x.beginPath(); x.arc(h, h, r, 0, TAU); x.fill();
    }
    if (soft > 0) {
      var s = x.createRadialGradient(h, h, 0, h, h, h);
      s.addColorStop(0, 'rgba(' + lit + ',1)'); s.addColorStop(0.3, 'rgba(' + mid + ',0.96)'); s.addColorStop(1 / HALO, 'rgba(' + mid + ',0.42)'); s.addColorStop(1, 'rgba(' + mid + ',0)');
      x.globalAlpha = soft; x.fillStyle = s; x.fillRect(0, 0, n, n);
    }
    return c;
  }
  var sprites = { key: '', balls: [], core: null };
  function palRgb(name, phase) {
    var st = PALETTES[name], s = (phase % 1) * 3, i = Math.floor(s) % 3, f = s - Math.floor(s), a = st[i], b = st[(i + 1) % 3];
    return [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)];
  }
  function getSprites(palette, time, soft) {
    var key = palette + ':' + Math.floor(time / 150) + ':' + soft;
    if (key !== sprites.key) {
      sprites.key = key; sprites.balls = [];
      for (var b = 0; b < NB; b++) sprites.balls.push(ballSprite(palRgb(palette, b / NB + time * 0.00003), soft));
    }
    return sprites;
  }
  var colourSprites = { key: '', balls: [] };
  function getColourSprites(colours, soft) {
    var key = colours.join(';') + ':' + soft;
    if (key !== colourSprites.key) { colourSprites.key = key; colourSprites.balls = colours.map(function (c) { return ballSprite(c, soft, true); }); }
    return colourSprites.balls;
  }
  // ---------- Dust styles ----------
  // Dust carries no data, so it is free to be art. It only has to stay faint and fine next to the data dots,
  // and clear of the anchors. Three styles:
  //   ink:      dust runs along curling currents and leaves fading trails, over soft clouds of colour.
  //             The currents circle the cloud, as if it were stirring them.
  //   sketch:   dust gathers to draw a word or the picture, holds it, then bursts apart and flows away as ink
  //   stardust: fine dust rides the tumbling cloud and is stirred by the turbulence, and a thin field of the same
  //             dust covers the rest of the stage. Through it drift loose clusters of dust, each with a breath of
  //             colour: the arms of a spinning galaxy whose middle is off the stage.
  var ND = 20000, TINTS = 6, EDGE = F.STAGE; // dust fills the whole stage, out to its edge
  // The stage is a square by default. Shown full screen it is as wide and as tall as the screen, and the art fills all of it.
  // EX and EY: how far the stage reaches from the middle, in pattern units. OX, OY: where the square starts on the canvas.
  var EX = EDGE, EY = EDGE, OX = 0, OY = 0, CW = 0, CH = 0, NA = 9000;
  var dust = { x: new Float32Array(ND), y: new Float32Array(ND), ox: new Float32Array(ND), oy: new Float32Array(ND), life: new Float32Array(ND),
    home: new Uint16Array(ND), rnd: new Float32Array(ND * 3), tx: new Float32Array(ND), ty: new Float32Array(ND),
    last: 0, dt: 0, layers: {}, shapeKey: '', shapeOK: false };
  (function () { for (var i = 0; i < ND; i++) { dust.home[i] = (Math.random() * NS) | 0; dust.rnd[i * 3] = Math.random(); dust.rnd[i * 3 + 1] = Math.random(); dust.rnd[i * 3 + 2] = Math.random(); dust.life[i] = 0; } })();
  // Dust keeps a thin clear ring around each anchor, so the scanner can still pick the anchors out.
  function nearAnchor(x, y, gap) { if (x * x + y * y < 1.4) return false; var ax = Math.abs(x) - 1, ay = Math.abs(y) - 1, g = gap || 0.155; return ax * ax + ay * ay < g * g; }
  function dustTint(st, b, alpha) {
    var cols = st === make ? make.active : st.colours || null, c = cols ? cols[b % 4] : palRgb(st.palette, b / TINTS + st.time * 0.00003);
    // When colour carries data, dust is washed out toward white so it cannot pull a dot toward the wrong colour.
    if (cols) c = [Math.round(c[0] * 0.3 + 178), Math.round(c[1] * 0.3 + 178), Math.round(c[2] * 0.3 + 178)];
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + alpha.toFixed(3) + ')';
  }
  // The same curling current that stirs the cloud. out[0], out[1]: which way dust at (x, y) is carried.
  function streamAt(x, y, tt, out) {
    var wx = x + 0.22 * Math.sin(3.1 * y + 1.1 * tt), wy = y + 0.22 * Math.sin(2.7 * x - 0.8 * tt);
    var ca = Math.cos(2.1 * wx + 1.3 * wy + 0.7 * tt), cb = Math.cos(-1.7 * wx + 2.6 * wy - 0.9 * tt + 1.3), ce = Math.cos(4.3 * wx - 3.1 * wy + 1.3 * tt + 4.1);
    out[0] = 0.585 * ca + 0.78 * cb - 0.434 * ce; out[1] = -(0.945 * ca - 0.51 * cb + 0.602 * ce);
  }
  // The points the dust should gather on to draw the word, or the picture being sent if there is no word.
  function sketchTargets() {
    var word = (make.dustWord || '').trim().slice(0, 14), usePic = !word && make.mode === 'image' && make.imgSource;
    var key = usePic ? 'pic:' + (make.imgBytes ? make.imgBytes.length : 0) : 'w:' + word;
    if (key === dust.shapeKey) return dust.shapeOK;
    dust.shapeKey = key; dust.shapeOK = false;
    var n = 200, cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true }), i;
    cv.width = cv.height = n;
    x.fillStyle = '#000'; x.fillRect(0, 0, n, n);
    if (usePic) {
      var im = make.imgSource, iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, s = Math.min(n * 0.86 / iw, n * 0.86 / ih);
      x.drawImage(im, (n - iw * s) / 2, (n - ih * s) / 2, iw * s, ih * s);
    } else {
      if (!word) word = 'pollen';
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
      var size = 120; x.font = '700 ' + size + 'px "Bricolage Grotesque", system-ui, sans-serif';
      size = Math.min(120, size * n * 0.9 / Math.max(1, x.measureText(word).width));
      x.font = '700 ' + size + 'px "Bricolage Grotesque", system-ui, sans-serif';
      x.fillText(word, n / 2, n / 2);
    }
    var d = x.getImageData(0, 0, n, n).data, pts = [], wts = [], total = 0;
    for (i = 0; i < n * n; i++) { var lum = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 765; if (lum > 0.22) { total += lum; pts.push(i); wts.push(total); } }
    if (pts.length < 40) return false;
    for (i = 0; i < ND; i++) {
      var want = Math.random() * total, lo = 0, hi = wts.length - 1;
      while (lo < hi) { var mid2 = (lo + hi) >> 1; if (wts[mid2] < want) lo = mid2 + 1; else hi = mid2; }
      var p = pts[lo];
      dust.tx[i] = ((p % n + Math.random()) / n - 0.5) * 2.05; dust.ty[i] = ((Math.floor(p / n) + Math.random()) / n - 0.5) * 2.05;
    }
    return (dust.shapeOK = true);
  }
  function dustLayer(now) {
    var key = CW + 'x' + CH, L = dust.layers[key];
    if (!L) {
      if (Object.keys(dust.layers).length > 3) dust.layers = {}; // the screen was resized a few times: drop the old ones
      var cv = document.createElement('canvas'); cv.width = CW; cv.height = CH; L = dust.layers[key] = { canvas: cv, ctx: cv.getContext('2d'), last: 0 };
    }
    L.ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (now - L.last > 400) L.ctx.clearRect(0, 0, CW, CH); // stale trails from an earlier view
    L.ctx.setTransform(1, 0, 0, 1, OX, OY);
    L.last = now;
    return L;
  }
  // Draws the dust. `pos` already holds where the cloud's particles are.
  function drawDust(ctx, S, U, c, st, style, glow, dustN) {
    var now = st.time, dt = 0, i, u, v, b, tt = now * 0.0004, T = st.turb || 0, out = [0, 0], rs = Math.max(0.6, 0.003 * U);
    if (now !== dust.last) { dt = Math.min(0.05, Math.max(0, (now - dust.last) / 1000)); dust.last = now; }
    if (style === 'ink' || style === 'sketch') {
      // Soft clouds of colour behind everything.
      for (b = 0; b < 6; b++) {
        var hx = c + U * 0.7 * EX * Math.cos(now * 0.00011 * (1 + b * 0.3) + b * 1.7), hy = c + U * 0.66 * EY * Math.sin(now * 0.00009 * (1 + b * 0.2) + b * 2.3);
        var hz = ctx.createRadialGradient(hx, hy, 0, hx, hy, 0.8 * U);
        hz.addColorStop(0, dustTint(st, b, 0.07 * glow)); hz.addColorStop(1, dustTint(st, b, 0));
        ctx.fillStyle = hz; ctx.fillRect(hx - 0.8 * U, hy - 0.8 * U, 1.6 * U, 1.6 * U);
      }
      // Where the sketch is in its cycle: flow, gather, hold, then flow again.
      // When the hold ends, the drawing bursts outward for a moment before the streams take it.
      var pull = 0, burst = 0;
      if (style === 'sketch' && sketchTargets()) {
        var cyc = (now / 1000) % 11; pull = cyc < 4.5 ? 0 : cyc < 7 ? (cyc - 4.5) / 2.5 : cyc < 9.6 ? 1 : 0;
        if (cyc >= 9.6 && cyc < 10.5) burst = 1 - (cyc - 9.6) / 0.9;
      }
      var speed = 0.1 + 0.16 * T, L = dustLayer(now), lx = L.ctx;
      if (dt > 0) {
        for (i = 0; i < NA; i++) {
          if (dust.life[i] <= 0) { // start again anywhere on the stage
            dust.x[i] = dust.ox[i] = (Math.random() * 2 - 1) * EX; dust.y[i] = dust.oy[i] = (Math.random() * 2 - 1) * EY;
            dust.life[i] = 1.5 + 3.5 * Math.random();
            continue;
          }
          dust.ox[i] = dust.x[i]; dust.oy[i] = dust.y[i];
          streamAt(dust.x[i], dust.y[i], tt, out);
          // The streams also circle the cloud, strongly beside it and less further out, as if it were stirring them.
          var qx = dust.x[i], qy = dust.y[i], qr = Math.sqrt(qx * qx + qy * qy), sw = 1.6 / (1 + qr * qr * qr);
          out[0] -= qy * sw; out[1] += qx * sw;
          var free = 1 - pull;
          dust.x[i] += out[0] * speed * dt * free; dust.y[i] += out[1] * speed * dt * free;
          if (burst > 0) { dust.x[i] += qx / (qr + 0.05) * burst * 0.9 * dt; dust.y[i] += qy / (qr + 0.05) * burst * 0.9 * dt; }
          if (pull > 0) {
            var k = 1 - Math.exp(-dt * (1.5 + 6 * pull));
            dust.x[i] += (dust.tx[i] - dust.x[i]) * k; dust.y[i] += (dust.ty[i] - dust.y[i]) * k;
          } else dust.life[i] -= dt;
          if (Math.abs(dust.x[i]) > EX + 0.03 || Math.abs(dust.y[i]) > EY + 0.03 || nearAnchor(dust.x[i], dust.y[i])) dust.life[i] = 0;
        }
        // Old trails fade; new strokes are added on top.
        // The trails must look the same on a fast screen and a slow one, or a fast phone would show brighter dust and be
        // harder to read. So they fade in fixed steps of about a fifteenth of a second, whatever the frame rate, and each
        // new stroke has flat ends, so short strokes drawn often add up to the same as long strokes drawn seldom.
        var tick = false;
        L.wait = (L.wait || 0) + dt;
        if (L.wait >= 0.066) {
          tick = true;
          lx.globalCompositeOperation = 'destination-out';
          lx.fillStyle = 'rgba(0,0,0,' + (1 - Math.exp(-L.wait / 0.5)).toFixed(3) + ')';
          lx.fillRect(-OX, -OY, CW, CH);
          lx.globalCompositeOperation = 'source-over';
          L.wait = 0;
        }
        lx.lineWidth = Math.max(1, S / 620); lx.lineCap = 'butt';
        for (b = 0; b < TINTS; b++) {
          lx.strokeStyle = lx.fillStyle = dustTint(st, b, 0.33);
          lx.beginPath();
          var still = tick ? new Path2D() : null, lw = lx.lineWidth;
          for (i = b; i < NA; i += TINTS) {
            if (i % 100 >= dustN || dust.life[i] <= 0) continue;
            var px0 = c + U * dust.ox[i], py0 = c + U * dust.oy[i], px1 = c + U * dust.x[i], py1 = c + U * dust.y[i];
            // A particle that is hardly moving (the sketch holding its drawing) leaves no stroke, so it gets a dot.
            // Dots are only added on the fade steps, so they too look the same at any frame rate.
            if (Math.abs(px1 - px0) + Math.abs(py1 - py0) < 0.35) { if (still) still.rect(px1 - lw / 2, py1 - lw / 2, lw, lw); continue; }
            lx.moveTo(px0, py0); lx.lineTo(px1, py1);
          }
          lx.stroke();
          if (still) lx.fill(still);
        }
      }
      ctx.globalAlpha = 0.75 * glow; ctx.drawImage(L.canvas, -OX, -OY); ctx.globalAlpha = 1;
      return;
    }
    // stardust
    // First the plain dust. Inside the cloud it is the cloud's own particles (drawn by drawPattern). Beyond the cloud,
    // a thin field of the same small round specks covers the rest of the stage and sways with the turbulence.
    var dot = (st.pos ? F.POS_DOT_R : F.DOT_R) * U * (st.size || 1) * 0.24; // the size of one speck, as in the cloud
    ctx.fillStyle = 'rgba(255,255,255,' + (0.5 * glow).toFixed(3) + ')';
    ctx.beginPath();
    for (i = 0; i < NA; i += 2) {
      if (i % 100 >= dustN) continue;
      u = (dust.rnd[i * 3] * 2 - 1) * EX; v = (dust.rnd[i * 3 + 1] * 2 - 1) * EY;
      if (u * u + v * v < 1.2) continue; // the cloud's own dust is drawn there
      streamAt(u, v, tt, out); u += 0.08 * T * out[0]; v += 0.08 * T * out[1];
      if (nearAnchor(u, v)) continue;
      var fr = dot * (0.8 + 0.3 * dust.rnd[i * 3 + 2]);
      ctx.moveTo(c + U * u + fr, c + U * v); ctx.arc(c + U * u, c + U * v, fr, 0, TAU);
    }
    ctx.fill();
    // Then the moving clusters. They are the arms of a spiral galaxy, tipped back a little, spinning at the cloud's
    // rate. Its middle lies beyond the bottom left corner of the stage, so the stage never shows the core: only
    // loose clusters of dust, which sweep across as the galaxy turns.
    var G = starField(), tm = P.tumble(st.step), spin = reduceMotion ? 0.6 : tm[0], cs = Math.cos(spin), sn = Math.sin(spin), flat = G.flat;
    var u1 = cs, v1 = -sn * flat, u2 = sn, v2 = cs * flat; // where the disc's two axes land on screen
    // Each cluster has a faint breath of colour. They are painted once into a picture (clusterTexture), which is
    // laid on the disc turned and tipped with one drawImage.
    var tex = clusterTexture(G, !!(st === make ? make.active : st.colours));
    var k = U * tex.unit, ma = k * u1, mb = k * v1, mc = k * u2, md = k * v2, half = tex.size / 2;
    ctx.setTransform(ma, mb, mc, md, OX + c + U * G.cx - half * (ma + mc), OY + c + U * G.cy - half * (mb + md));
    ctx.globalAlpha = Math.min(1, 0.6 * glow); ctx.drawImage(tex.canvas, 0, 0); ctx.globalAlpha = 1; // kept quiet: it is a backdrop
    ctx.setTransform(1, 0, 0, 1, OX, OY);
    // The glow must not wash over the anchors: the scanner finds them by the dark gap inside each ring.
    for (b = 0; b < 4; b++) {
      var ax = c + U * P.ANCHORS[b][0], ay = c + U * P.ANCHORS[b][1], ar = 0.175 * U, ag = ctx.createRadialGradient(ax, ay, 0.122 * U, ax, ay, ar);
      ag.addColorStop(0, 'rgba(10,16,32,1)'); ag.addColorStop(1, 'rgba(10,16,32,0)');
      ctx.fillStyle = ag; ctx.fillRect(ax - ar, ay - ar, 2 * ar, 2 * ar);
    }
    // The specks of the clusters: the same small round dot as the rest of the dust, stirred by the same turbulence.
    // Most of the galaxy is off the stage, so only about one speck in seven is in view. Each has its own size, and its brightness rises and
    // falls slowly. They are sorted into five tints at five strengths: one path for each, filled once.
    var paths = [], twk = reduceMotion ? 0 : now * 0.0011, colData = !!(st === make ? make.active : st.colours), LV5 = [0.18, 0.32, 0.5, 0.7, 0.92];
    for (b = 0; b < 25; b++) paths.push(new Path2D());
    for (i = 0; i < NA; i++) {
      if (i % 100 >= dustN) continue;
      var a0 = dust.rnd[i * 3], a1 = dust.rnd[i * 3 + 1];
      u = G.cx + G.x[i] * u1 + G.z[i] * u2; v = G.cy + G.x[i] * v1 + G.z[i] * v2;
      if (Math.abs(u) > EX || Math.abs(v) > EY) continue;
      if (T > 0) { streamAt(u, v, tt, out); u += 0.08 * T * out[0]; v += 0.08 * T * out[1]; }
      if (nearAnchor(u, v)) continue;
      // Among the data dots the dust is a little finer and fainter. The change is gradual, so no edge shows.
      var d2 = u * u + v * v, out2 = d2 < 1 ? 0 : d2 > 1.7 ? 1 : (d2 - 1) / 0.7;
      var bri = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(twk * (0.4 + a1) + a0 * 40))) * (0.72 + 0.28 * out2);
      var rr = dot * G.size[i] * (0.85 + 0.15 * out2), px = c + U * u, py = c + U * v, pth = paths[(colData && d2 < 1.6 ? 4 : G.cls[i]) * 5 + Math.min(4, (bri * 5) | 0)];
      pth.moveTo(px + rr, py); pth.arc(px, py, rr, 0, TAU);
    }
    for (b = 0; b < 25; b++) { ctx.fillStyle = starTint(st, (b / 5) | 0, LV5[b % 5] * glow, 0); ctx.fill(paths[b]); }
  }
  // Stardust colours: warm white, blue white, pink and teal, as in photographs of the Milky Way.
  // The fifth is a plain white for specks that sit among the data dots while colour carries data.
  var STAR_RGB = [[255, 226, 186], [186, 206, 255], [255, 150, 196], [140, 226, 228], [236, 238, 244]], STAR = null;
  // `wash` (0 to 1) fades a tint toward white. It only applies when colour carries data, and only where the dust is
  // close to data dots, so it cannot pull a dot toward the wrong colour. Further out the colours stay as they are.
  function starTint(st, which, alpha, wash) {
    var k = STAR_RGB[which];
    if (wash && (st === make ? make.active : st.colours)) { var keep = 1 - 0.7 * wash, add = 178 * wash; k = [Math.round(k[0] * keep + add), Math.round(k[1] * keep + add), Math.round(k[2] * keep + add)]; }
    return 'rgba(' + k[0] + ',' + k[1] + ',' + k[2] + ',' + alpha.toFixed(3) + ')';
  }
  // ----- The stardust galaxy -----
  // Three arms, each the same spiral turned a third of the way round. Along each arm sit 20 clusters of dust,
  // spaced evenly by angle, so they are small and close together near the middle and large and far apart at the rim.
  var ARMS = 3, CLUSTERS = 20, R_IN = 0.4;
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); } // a fixed "random" number for n
  // One cluster: where it is on the disc, how big, how long it is stretched along its arm, and its colour.
  function clusterAt(arm, j, RD) {
    var id = arm * 100 + j, t = (j + 0.15 + 0.7 * hash(id)) / CLUSTERS, r = R_IN * Math.pow(RD / R_IN, t);
    var ang = arm * TAU / ARMS + 3 * Math.log(r / R_IN) + (hash(id + 0.31) - 0.5) * 0.3, pk = hash(id + 0.57);
    return { x: r * Math.cos(ang), z: r * Math.sin(ang), ang: ang + 1.25, sig: (0.05 + 0.065 * Math.pow(r, 0.85)) * (0.8 + 0.5 * hash(id + 0.73)), stretch: 1.3 + 0.9 * hash(id + 0.91),
      tint: pk < 0.52 ? 1 : pk < 0.78 ? 0 : pk < 0.92 ? 2 : 3, rich: 0.5 + 0.9 * hash(id + 0.13) };
  }
  // Paints the faint colour of every cluster, face on, once: a few soft blobs each, in the cluster's own tint.
  // `wash` makes a paler version for when colour carries data.
  var GTEX = {};
  function clusterTexture(G, wash) {
    var RD = G.RD, key = (wash ? 'w' : 'c') + RD.toFixed(1);
    if (GTEX[key]) return GTEX[key];
    if (Object.keys(GTEX).length > 3) GTEX = {};
    var T = 1024, cv = document.createElement('canvas'), g, s = T / (2 * RD * 1.03), mid = T / 2, arm, j, q;
    cv.width = cv.height = T; g = cv.getContext('2d');
    var sprites = STAR_RGB.map(function (k) {
      var sc = document.createElement('canvas'), sg2, gr;
      sc.width = sc.height = 64; sg2 = sc.getContext('2d'); gr = sg2.createRadialGradient(32, 32, 0, 32, 32, 32);
      if (wash) k = [Math.round(k[0] * 0.45 + 140), Math.round(k[1] * 0.45 + 140), Math.round(k[2] * 0.45 + 140)];
      var rgb = 'rgba(' + k[0] + ',' + k[1] + ',' + k[2] + ',';
      gr.addColorStop(0, rgb + '1)'); gr.addColorStop(0.3, rgb + '0.55)'); gr.addColorStop(0.65, rgb + '0.14)'); gr.addColorStop(1, rgb + '0)');
      sg2.fillStyle = gr; sg2.fillRect(0, 0, 64, 64);
      return sc;
    });
    for (arm = 0; arm < ARMS; arm++) for (j = 0; j < CLUSTERS; j++) {
      var cl = clusterAt(arm, j, RD), ca = Math.cos(cl.ang), sa = Math.sin(cl.ang);
      for (q = 0; q < 7; q++) { // a few overlapping blobs, strung along the arm, make an uneven cloud and not a disc
        var along = (hash(arm * 100 + j + q * 0.071) - 0.5) * 2.2 * cl.sig * cl.stretch, across = (hash(arm * 100 + j + q * 0.113 + 0.4) - 0.5) * 1.4 * cl.sig;
        var rad = cl.sig * (1.6 + 1.4 * hash(arm * 100 + j + q * 0.137 + 0.8));
        g.globalAlpha = 0.075 * cl.rich;
        g.drawImage(sprites[q === 6 && cl.tint === 1 ? 2 : cl.tint], mid + (cl.x + along * ca - across * sa - rad) * s, mid + (cl.z + along * sa + across * ca - rad) * s, 2 * rad * s, 2 * rad * s);
      }
    }
    g.globalAlpha = 1;
    return (GTEX[key] = { canvas: cv, size: T, unit: 1 / s });
  }
  // Where every speck sits on the galaxy's disc (x and z across it), and where the disc sits on the stage.
  // Every speck belongs to a cluster: thick at its middle and thinning to nothing, stretched along the arm.
  function starField() {
    var hyp = Math.sqrt(EX * EX + EY * EY), flat = 0.8, far = 1.3 * hyp, RD = (far + 1.05 * hyp) / flat, i;
    if (STAR && Math.abs(STAR.RD - RD) < 0.03) return STAR;
    if (!STAR) STAR = { RD: 0, x: new Float32Array(ND), z: new Float32Array(ND), size: new Float32Array(ND), cls: new Uint8Array(ND) };
    STAR.flat = flat; // the disc is tipped back, so it looks this much shorter top to bottom
    STAR.cx = -far * EX / hyp; STAR.cy = far * EY / hyp; // the galaxy's middle: out past the bottom left corner
    var cache = {};
    for (i = 0; i < ND; i++) {
      var a0 = dust.rnd[i * 3], a1 = dust.rnd[i * 3 + 1], a2 = dust.rnd[i * 3 + 2], pick = (a2 * 7.3) % 1, gx, gz;
      var sz = (a2 * 31.7) % 1; STAR.size[i] = 0.8 + 0.9 * sz * sz * sz; // mostly the usual size, a few larger
      {
        var arm = ((i / 3) | 0) % ARMS, j = Math.min(CLUSTERS - 1, (a0 * CLUSTERS) | 0), key = arm * 100 + j, cl = cache[key] || (cache[key] = clusterAt(arm, j, RD));
        // Two bell-shaped spreads (three random numbers added together): one along the arm, one across it.
        var b1 = (a1 + (a2 * 13.1) % 1 + (a2 * 57.3) % 1) / 1.5 - 1, b2 = ((a1 * 7.7) % 1 + (a2 * 91.3) % 1 + (a0 * CLUSTERS * 37.1) % 1) / 1.5 - 1;
        var along = b1 * 2.4 * cl.sig * cl.stretch, across = b2 * 2.4 * cl.sig, ca = Math.cos(cl.ang), sa = Math.sin(cl.ang);
        gx = cl.x + along * ca - across * sa; gz = cl.z + along * sa + across * ca;
        STAR.cls[i] = pick < 0.78 ? cl.tint : pick < 0.9 ? 1 : pick < 0.96 ? 0 : 2; // mostly the cluster's own colour
      }
      STAR.x[i] = gx; STAR.z[i] = gz;
    }
    STAR.RD = RD;
    return STAR;
  }
  // ---------- Stand-in dots ----------
  // Dots that look just like data dots but mean nothing. They are the outer part of the same cloud: a wide shell of
  // particles round the data, turning with exactly the same tumble. So the whole screen is one cloud turning in space,
  // and the data dots are simply its middle. Stand-ins change with every frame like real dots, and fade out wherever
  // they would come too close to a data dot, an anchor or each other.
  // How fast the shell thins out with distance is a setting. On screen, the number of dots in a patch falls as
  // 1 / distance^p. With p = 2 it falls the way light does: twice as far from the middle, four times sparser.
  // p = 0 keeps the dots even; a larger p keeps them close to the data. At the cloud's edge they always start out
  // about as dense as the data.
  var SH3 = null, SMAX = 9000;
  function shellFor(R, p) {
    var i, j;
    if (SH3 && Math.abs(SH3.R - R) < 0.03 && SH3.p === p) return SH3;
    if (!SH3) { // each dot keeps its direction and its own random number, so moving the slider slides dots in and out smoothly
      SH3 = { n: 0, R: 0, p: -1, ux: new Float32Array(SMAX), uy: new Float32Array(SMAX), uz: new Float32Array(SMAX), u: new Float32Array(SMAX),
        x: new Float32Array(SMAX), y: new Float32Array(SMAX), z: new Float32Array(SMAX),
        pk: new Uint8Array(SMAX), ck: new Uint8Array(SMAX), pd: new Uint8Array(SMAX), cd: new Uint8Array(SMAX), lastIdx: -2, mode: '' };
      for (i = 0; i < SMAX; i++) {
        var h = Math.random() * 2 - 1, a = Math.random() * TAU, w = Math.sqrt(1 - h * h);
        SH3.ux[i] = w * Math.cos(a); SH3.uy[i] = h; SH3.uz[i] = w * Math.sin(a); SH3.u[i] = Math.random();
      }
    }
    // In space the dots are spread as 1 / r^(p + 1), which looks like 1 / distance^p on screen.
    // First work out how many dots give the wanted density at the cloud's edge (Simpson's rule along the line of sight).
    var R0 = 1.12, d0 = 1.25, q = 2 - p, Z = Math.sqrt(R * R - d0 * d0), steps = 200, sum = 0;
    for (j = 0; j <= steps; j++) { var zz = Z * j / steps; sum += (j === 0 || j === steps ? 1 : j % 2 ? 4 : 2) * Math.pow(d0 * d0 + zz * zz, -(p + 1) / 2); }
    var perUnit = 2 * sum * Z / steps / 3, flat = Math.abs(q) < 0.001, a0 = Math.pow(R0, q), a1 = Math.pow(R, q);
    var span = flat ? Math.log(R / R0) : (a1 - a0) / q;
    SH3.n = Math.max(0, Math.min(SMAX, Math.round(4 * Math.PI * (295 / perUnit) * span)));
    for (i = 0; i < SMAX; i++) {
      var r = flat ? R0 * Math.pow(R / R0, SH3.u[i]) : Math.pow(a0 + SH3.u[i] * (a1 - a0), 1 / q);
      SH3.x[i] = r * SH3.ux[i]; SH3.y[i] = r * SH3.uy[i]; SH3.z[i] = r * SH3.uz[i];
    }
    SH3.R = R; SH3.p = p;
    return SH3;
  }
  var DG = 0.085, zHead = new Int32Array(1), zW = 0, zH = 0, zNext = new Int32Array(F.DOTS + SMAX), zX = new Float32Array(F.DOTS + SMAX), zY = new Float32Array(F.DOTS + SMAX);
  function drawDecoys(ctx, U, c, st, cols, posOn, r0, sprites, csp, X, Y, cur, mix) {
    var now = st.time, i, j, out = [0, 0], tt = now * 0.0004, T = st.turb || 0, SH = F.POS_SHIFT, D = P.DIRS;
    var R = 1.3 * Math.sqrt(EX * EX + EY * EY), S3 = shellFor(R, st.fillFall == null ? 2 : st.fillFall), n = S3.n, amt = Math.round((st.fillAmt == null ? 1 : st.fillAmt) * 100), mode = (cols ? 'c' : '') + (posOn ? 'p' : ''), dimP = st.fillDim || 0, shrinkP = st.fillShrink || 0;
    if ((st === make && make.idx !== S3.lastIdx) || mode !== S3.mode) { // a new frame: every stand-in takes a new random colour and shift
      S3.lastIdx = st === make ? make.idx : S3.lastIdx; S3.mode = mode;
      for (i = 0; i < n; i++) {
        S3.pk[i] = S3.ck[i] || 2; S3.pd[i] = S3.cd[i];
        var rn = (Math.random() * 4) | 0;
        S3.ck[i] = cols ? 4 + rn : posOn ? 2 : rn < 2 ? 2 : 1; S3.cd[i] = posOn ? 1 + ((Math.random() * 4) | 0) : 0;
      }
    }
    // A grid of where the real data dots are now, so stand-ins can keep clear of them (and of each other).
    var w = Math.ceil(2 * (EX + 0.1) / DG) + 2, h = Math.ceil(2 * (EY + 0.1) / DG) + 2, nd = 0, g;
    if (w !== zW || h !== zH) { zW = w; zH = h; zHead = new Int32Array(w * h); }
    zHead.fill(-1);
    for (i = 0; i < NS && nd < F.DOTS; i++) {
      if (cur[i] === 0 || cur[i] === 3) continue;
      zX[nd] = X[i]; zY[nd] = Y[i];
      g = Math.floor((X[i] + EX + 0.1) / DG) * zH + Math.floor((Y[i] + EY + 0.1) / DG); zNext[nd] = zHead[g]; zHead[g] = nd; nd++;
    }
    var nData = nd, t = P.tumble(st.step), ca = Math.cos(t[0]), sa = Math.sin(t[0]), cb = Math.cos(t[1]), sb = Math.sin(t[1]), cg = Math.cos(t[2]), sg = Math.sin(t[2]), sway = 0.02 * T;
    for (i = 0; i < n; i++) {
      if (i % 100 >= amt) continue;
      var x1 = S3.x[i] * ca + S3.z[i] * sa, z1 = S3.z[i] * ca - S3.x[i] * sa, y2 = S3.y[i] * cb - z1 * sb;
      var x = x1 * cg - y2 * sg, y = -(x1 * sg + y2 * cg);
      if (Math.abs(x) > EX + 0.03 || Math.abs(y) > EY + 0.03) continue;
      if (sway > 0) { streamAt(x, y, tt, out); x += out[0] * sway; y += out[1] * sway; }
      if (nearAnchor(x, y, 0.175)) continue;
      var cx = Math.floor((x + EX + 0.1) / DG), cy = Math.floor((y + EY + 0.1) / DG), nearD = 1, nearS = 1;
      if (cx < 1 || cy < 1 || cx >= zW - 1 || cy >= zH - 1) continue;
      for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) {
        for (j = zHead[(cx + a) * zH + cy + b]; j >= 0; j = zNext[j]) {
          var ddx = x - zX[j], ddy = y - zY[j], d2 = ddx * ddx + ddy * ddy;
          if (j < nData) { if (d2 < nearD) nearD = d2; } else if (d2 < nearS) nearS = d2;
        }
      }
      // Gone inside 0.062 of a data dot and fully there beyond 0.082. Stand-ins may sit a little closer to each other.
      var show = Math.min((Math.sqrt(nearD) - 0.062) / 0.02, (Math.sqrt(nearS) - 0.046) / 0.016);
      if (show <= 0.03) continue;
      if (show > 1) show = 1;
      // When the dots blink, a stand-in either blinks with the data dots, or on its own: at its own pace and its
      // own moment, showing for a set share of the time. On its own it also picks its new colour and shift itself,
      // each time it has gone dark, so nothing is seen to change.
      var brs = 1, own = -1;
      if (st.blinkPhase != null && st.blinkPhase >= 0) {
        if (st.blinkOwn) {
          var pace = (st.blinkOwnLen || 2.5) * 1000 * (0.6 + 0.8 * ((i * 0.7548776662) % 1)), turn = now / pace + (i * 0.569840291) % 1, part2 = (turn - Math.floor(turn)) / (st.blinkOwnShare || 0.5);
          own = Math.floor(turn);
          if (part2 < 1) { var up = part2 < 0.3 ? part2 / 0.3 : part2 > 0.7 ? (1 - part2) / 0.3 : 1; brs = up * up * (3 - 2 * up); } else brs = 0;
        } else { var TB = blinkTiming(st); brs = breathAt(st.blinkPhase, lateOf(i + 4099, TB), TB); }
      }
      // Past the cloud's edge a stand-in can also grow dimmer and smaller with distance, each by its own setting.
      // Dimming follows 1 / distance^p like the thinning (p = 2 is how light fades). Shrinking with p = 1 is how
      // things look to the eye: twice as far, half the size.
      var far = (x * x + y * y) / 1.5625, small = 1; // 1.5625 = 1.25 squared: the cloud's edge
      if (far > 1) {
        if (shrinkP > 0) small = Math.max(0.25, Math.pow(far, -shrinkP / 2));
        if (dimP > 0) show *= Math.max(0.05, Math.pow(far, -dimP / 2));
      }
      if (nd < zX.length) { zX[nd] = x; zY[nd] = y; g = cx * zH + cy; zNext[nd] = zHead[g]; zHead[g] = nd; nd++; }
      if (brs <= 0.004) continue;
      show *= brs; small *= 0.55 + 0.45 * brs;
      var pk = S3.pk[i], qk = S3.ck[i], d0 = S3.pd[i], d1 = S3.cd[i];
      if (own >= 0) { // blinking on its own: a fixed "random" pick for this dot and this blink of its own
        var hv = Math.sin(i * 12.9898 + own * 78.233) * 43758.5453, pick = Math.floor((hv - Math.floor(hv)) * 16);
        pk = qk = cols ? 4 + (pick & 3) : posOn ? 2 : (pick & 3) < 2 ? 2 : 1; d0 = d1 = posOn ? 1 + (pick >> 2) : 0;
      }
      if (d0 || d1) {
        var sx0 = d0 ? D[d0 - 1][0] : 0, sy0 = d0 ? D[d0 - 1][1] : 0, sx1 = d1 ? D[d1 - 1][0] : 0, sy1 = d1 ? D[d1 - 1][1] : 0;
        x += SH * (sx0 + (sx1 - sx0) * mix); y += SH * (sy0 + (sy1 - sy0) * mix);
      }
      var lv = (pk === 1 ? 0 : 1) * (1 - mix) + (qk === 1 ? 0 : 1) * mix;
      if (lv <= 0.02) continue;
      var depth = 0.82 + 0.2 * (S3.y[i] * sb + z1 * cb) / R, r = r0 * (0.3 + 0.7 * lv) * depth * small * HALO, u = c + U * x, v = c + U * y;
      if (cols) {
        var was = csp[pk >= 4 ? pk - 4 : i & 3], is = csp[qk >= 4 ? qk - 4 : i & 3];
        if (was !== is && mix < 1) { ctx.globalAlpha = show * (1 - mix); ctx.drawImage(was, u - r, v - r, r * 2, r * 2); ctx.globalAlpha = show * mix; ctx.drawImage(is, u - r, v - r, r * 2, r * 2); }
        else { ctx.globalAlpha = show; ctx.drawImage(is, u - r, v - r, r * 2, r * 2); }
      } else { ctx.globalAlpha = show * (lv >= 1 ? 1 : 0.3 + 0.7 * lv); ctx.drawImage(sprites.balls[bucketOf[(i * 7) % NS]], u - r, v - r, r * 2, r * 2); }
    }
    ctx.globalAlpha = 1;
  }
  // The timing of one blink, as shares of its length:
  //   late: the longest a dot waits before it starts, so the dots do not all come and go together
  //   wide: how long one dot takes to rise, hold and fall.  edge: how long the rise takes, and the fall
  //   mid:  the middle of the moment when every dot is at full strength, which is when the scanner can read
  // BLINK_PLAIN: the dots take most of the blink and then every one is gone (full from 0.36 to 0.48, gone from 0.84).
  // BLINK_JOIN:  the data is shown early and briefly (full from 0.22 to 0.32, over by 0.54). That leaves the rest
  //              of the blink for the data dots to twinkle as decoration, like the stand-in dots.
  var BLINK_PLAIN = { late: 0.22, wide: 0.62, edge: 0.14, mid: 0.42, join: false }, BLINK_JOIN = { late: 0.12, wide: 0.42, edge: 0.1, mid: 0.27, join: true };
  function blinkTiming(st) { return st.blinkOwn && st.blinkJoin ? BLINK_JOIN : BLINK_PLAIN; }
  // How bright one dot is at a point in the blink (0 gone, 1 full). `phase` runs 0 to 1 through the blink.
  function breathAt(phase, late, T) {
    var t = phase - late, s2;
    if (t <= 0 || t >= T.wide) return 0;
    s2 = t < T.edge ? t / T.edge : t > T.wide - T.edge ? (T.wide - t) / T.edge : 1;
    return s2 * s2 * (3 - 2 * s2);
  }
  function lateOf(i, T) { return ((i * 0.6180339887) % 1) * T.late; } // a fixed wait for dot i
  // A data dot acting as decoration, after it has shown its data: it may light once more, at a moment and for a
  // length of its own, in a colour of its own, and is dark again before the blink ends. `share` is the chance that
  // it lights at all in this blink. out[0] is how bright it is now, out[1] which of the 4 colours it shows.
  function twinkleAt(phase, i, idx, T, share, out) {
    var hv = Math.sin(i * 12.9898 + idx * 4.1414) * 43758.5453, u1 = hv - Math.floor(hv), u2 = (u1 * 57.31) % 1, u3 = (u1 * 913.7) % 1;
    out[0] = 0; out[1] = Math.floor(((u1 * 7919.3) % 1) * 4);
    if (u3 > Math.max(0.15, share)) return;
    var from = lateOf(i, T) + T.wide + 0.03, room = 0.97 - from, len = room * (0.5 + 0.5 * u2), x = (phase - from - u1 * (room - len)) / len;
    if (x <= 0 || x >= 1) return;
    var up = x < 0.3 ? x / 0.3 : x > 0.7 ? (1 - x) / 0.3 : 1;
    out[0] = up * up * (3 - 2 * up);
  }
  // Draws one frame of the pattern. S is the size of the square in pixels. W and H are the canvas size when it is not
  // a square (full screen): the square sits in the middle and the art carries on round it.
  // st.step is how far the cloud has tumbled. st.prev and st.cur say what each particle is:
  // 0 dust, 1 data dot unlit, 2 data dot lit, 3 spare particle lit, 4 to 7 data dot in colour 0 to 3.
  // st.colours: the 4 data colours, when colour carries the data. They are also shown in the middle of the anchors.
  // st.pos: position carries data. Then st.prevDir and st.curDir say which way each data dot is shifted (0 none, 1 to 4).
  // st.turb (0 to 1) is the strength of the swirl that carries the dust around like smoke.
  // Data dots are held almost still so the scanner can find them.
  // st.soft, st.size, st.dust and st.dustGlow only change the look: soft edges, particle size, how much dust and how bright.
  var DX = new Float32Array(NS), DY = new Float32Array(NS), PU = new Float32Array(NS), BK = new Uint8Array(NS), LV = new Float32Array(NS);
  var LEVEL = [0, 0, 1, 0.7, 1, 1, 1, 1], LOOSE = [1, 0, 0, 0.12, 0, 0, 0, 0];
  function drawPattern(ctx, S, st, W, H) {
    var U = S / 2 / F.STAGE, c = S / 2, i, u, v, z, r, T = st.turb || 0, tt = st.time * 0.0004;
    CW = W || S; CH = H || S; OX = Math.round((CW - S) / 2); OY = Math.round((CH - S) / 2); EX = CW / 2 / U; EY = CH / 2 / U;
    NA = Math.min(ND, Math.round(9000 * EX * EY / (EDGE * EDGE)));
    var soft = st.soft || 0, size = st.size || 1, dustN = Math.round((st.dust == null ? 1 : st.dust) * 100), glow = st.dustGlow == null ? 0.6 : st.dustGlow;
    P.cloudProject(st.step, pos);
    ctx.setTransform(1, 0, 0, 1, OX, OY);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0A1020';
    ctx.fillRect(-OX, -OY, CW, CH);
    var cols = st === make ? make.active : st.colours || null, posOn = !!st.pos, pd = st.prevDir, cd = st.curDir, SH = F.POS_SHIFT, D = P.DIRS;
    if (soft > 0 && !cols) { // a faint haze behind the cloud (left out in colour mode, where it would tint the dots)
      var hz = ctx.createRadialGradient(c, c, 0, c, c, 1.25 * U);
      hz.addColorStop(0, 'rgba(255,255,255,' + (0.07 * soft).toFixed(3) + ')'); hz.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hz; ctx.fillRect(0, 0, S, S);
    }
    var prev = st.prev, cur = st.cur, mix = st.mix, X = pos.x, Y = pos.y, Z = pos.z, r0 = (posOn ? F.POS_DOT_R : F.DOT_R) * U * size;
    for (i = 0; i < NS; i++) {
      var x = X[i], y = Y[i], p = prev[i], q = cur[i];
      LV[i] = LEVEL[p] + (LEVEL[q] - LEVEL[p]) * mix;
      if (T > 0) {
        var wx = x + 0.22 * Math.sin(3.1 * y + 1.1 * tt), wy = y + 0.22 * Math.sin(2.7 * x - 0.8 * tt);
        var a = 2.1 * wx + 1.3 * wy + 0.7 * tt, b = -1.7 * wx + 2.6 * wy - 0.9 * tt + 1.3, e = 4.3 * wx - 3.1 * wy + 1.3 * tt + 4.1;
        var ca = Math.cos(a), cb = Math.cos(b), ce = Math.cos(e);
        var w = LOOSE[p] + (LOOSE[q] - LOOSE[p]) * mix, amp = T * ((posOn ? 0.0015 : 0.006) + 0.16 * w);
        x += amp * 0.5 * (0.585 * ca + 0.78 * cb - 0.434 * ce);
        y -= amp * 0.5 * (0.945 * ca - 0.51 * cb + 0.602 * ce);
        PU[i] = 1 + T * (0.07 + 0.2 * w) * Math.sin(a + e);
        BK[i] = Math.floor(((bucketOf[i] / NB + T * 0.45 * (0.5 + 0.5 * Math.sin(b + 0.8 * Math.sin(a)))) % 1) * NB) % NB;
        // Keep drifting particles clear of the anchors.
        if (x * x + y * y > 1.2) { var ax = Math.abs(x) - 1, ay = Math.abs(y) - 1; if (ax * ax + ay * ay < 0.045) { x = X[i]; y = Y[i]; } }
      } else { PU[i] = 1; BK[i] = bucketOf[i]; }
      if (posOn) { // a data dot slides from its old shifted place to its new one
        var d0 = pd[i], d1 = cd[i];
        if (d0 || d1) {
          var sx0 = d0 ? D[d0 - 1][0] : 0, sy0 = d0 ? D[d0 - 1][1] : 0, sx1 = d1 ? D[d1 - 1][0] : 0, sy1 = d1 ? D[d1 - 1][1] : 0;
          x += SH * (sx0 + (sx1 - sx0) * mix); y += SH * (sy0 + (sy1 - sy0) * mix);
        }
      }
      DX[i] = c + U * x; DY[i] = c + U * y;
    }
    // Dust: every particle that is not a data dot. Kept faint and tiny so it never reads as a lit dot.
    var style = st.dustStyle || 'stardust';
    // With brightness alone carrying the data, bright dust is what confuses the reading most, so it is turned down a little.
    drawDust(ctx, S, U, c, st, style, cols || posOn ? glow : glow * 0.6, dustN);
    // Stardust: the cloud's own dust, far particles first. It tumbles with the data and is stirred by the turbulence.
    for (var pass = 0; pass < 2 && style === 'stardust'; pass++) {
      ctx.fillStyle = 'rgba(255,255,255,' + ((pass ? 0.7 : 0.33) * glow).toFixed(3) + ')';
      ctx.beginPath();
      for (i = 0; i < NS; i++) {
        z = Z[i]; if ((z >= 0) !== !!pass) continue;
        if ((cur[i] !== 0 && cur[i] !== 3) || i % 100 >= dustN) continue; // data specks are drawn below at a fixed strength
        u = DX[i]; v = DY[i]; r = r0 * 0.24 * P.sizeAt(z) * PU[i];
        ctx.moveTo(u + r, v); ctx.arc(u, v, r, 0, TAU);
      }
      ctx.fill();
    }
    var bp = st.blinkPhase, blinkOn = bp != null && bp >= 0, BT = blinkTiming(st), joinOn = blinkOn && BT.join, tw = [0, 0];
    // Unlit data dots: a small speck, always the same strength (when blinking, it comes and goes with the rest).
    ctx.fillStyle = 'rgba(255,255,255,' + (0.32 * (blinkOn ? breathAt(bp, BT.late / 2, BT) : 1)).toFixed(3) + ')';
    ctx.beginPath();
    for (i = 0; i < NS; i++) {
      if (cur[i] !== 1 && cur[i] !== 2) continue;
      u = DX[i]; v = DY[i]; r = F.DOT_R * U * 0.3 * P.sizeAt(Z[i]);
      ctx.moveTo(u + r, v); ctx.arc(u, v, r, 0, TAU);
    }
    ctx.fill();
    // Lit particles: data dots at full strength, spares a little fainter.
    var sp = cols ? null : getSprites(st.palette, st.time, soft), csp = cols ? getColourSprites(cols, soft) : null;
    for (i = 0; i < NS; i++) {
      var lv = LV[i], deco = -1;
      if (lv <= 0.01 && !(joinOn && cur[i] === 1)) continue;
      var br = !blinkOn ? 1 : lv > 0.01 ? breathAt(bp, lateOf(i, BT), BT) : 0; // a blinking dot swells a little as it brightens
      if (br <= 0.004 && joinOn && cur[i] !== 0) {
        // Its data has been shown. For the rest of the blink it is decoration: it may twinkle once in a colour of
        // its own. (With brightness alone there are no colours, so it either lights or stays dark.)
        twinkleAt(bp, i, st.idx || 0, BT, st.blinkOwnShare == null ? 0.5 : st.blinkOwnShare, tw);
        if (tw[0] > 0.004 && (cols || posOn || tw[1] < 2)) { br = tw[0]; deco = tw[1]; lv = 1; }
      }
      if (br <= 0.004) continue;
      r = r0 * (0.3 + 0.7 * lv) * P.sizeAt(Z[i]) * PU[i] * HALO * (0.55 + 0.45 * br);
      var al = (lv >= 1 ? 1 : 0.3 + 0.7 * lv) * br;
      if (!cols) { ctx.globalAlpha = al; ctx.drawImage(sp.balls[BK[i]], DX[i] - r, DY[i] - r, r * 2, r * 2); continue; }
      if (deco >= 0) { ctx.globalAlpha = al; ctx.drawImage(csp[deco], DX[i] - r, DY[i] - r, r * 2, r * 2); continue; }
      // Colour mode: a data dot shows its colour. When it changes colour, the old one fades out as the new one fades in.
      var pk = prev[i], qk = cur[i], spare = csp[bucketOf[i] & 3];
      var was = pk >= 4 ? csp[pk - 4] : pk === 3 ? spare : null, now = qk >= 4 ? csp[qk - 4] : qk === 3 ? spare : null;
      if (was && now && was !== now && mix < 1) {
        ctx.globalAlpha = al * (1 - mix); ctx.drawImage(was, DX[i] - r, DY[i] - r, r * 2, r * 2);
        ctx.globalAlpha = al * mix; ctx.drawImage(now, DX[i] - r, DY[i] - r, r * 2, r * 2);
      } else { ctx.globalAlpha = al; ctx.drawImage(now || was, DX[i] - r, DY[i] - r, r * 2, r * 2); }
    }
    ctx.globalAlpha = 1;
    if (st.fill) drawDecoys(ctx, U, c, st, cols, posOn, r0, sp, csp, X, Y, cur, mix);
    for (i = 0; i < 4; i++) {
      // The ring is white, or takes its colour from the dots: the anchor's own data colour, or a palette colour.
      // It is lightened, because the scanner needs the ring to be bright whatever its hue.
      var ring = [255, 255, 255];
      if (st.anchorTint) { var base = cols ? cols[i] : palRgb(st.palette, i / 4 + st.time * 0.00003); ring = [Math.round(base[0] * 0.7 + 77), Math.round(base[1] * 0.7 + 77), Math.round(base[2] * 0.7 + 77)]; }
      // In colour mode the middle of anchor i shows data colour i. The scanner learns the colours from here.
      drawAnchor(ctx, c + U * P.ANCHORS[i][0], c + U * P.ANCHORS[i][1], U, st.anchorStyle || 'plain', ring, cols ? 'rgb(' + cols[i].join(',') + ')' : '#FFFFFF', reduceMotion ? 0 : st.time, i);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  // ---------- Anchors ----------
  // Draws one anchor at (u, v). The scanner needs three things from it, and every style keeps them: a bright closed
  // ring, a dark gap inside the ring, and a filled dot in the middle. Everything added is the same on opposite sides,
  // so the middle of the shape stays exactly on the anchor's spot, which is what the scanner measures from.
  //   plain:  a ring and a dot
  //   star:   a slimmer ring with a soft glow and four faint rays that breathe
  //   flower: the ring's outer edge is eight petals, turning slowly. The dot is the pollen.
  //   orbit:  a thin ring with two small moons opposite each other, travelling round it
  function drawAnchor(ctx, u, v, U, style, ring, core, time, n) {
    var css = 'rgb(' + ring.join(',') + ')', rgba = 'rgba(' + ring.join(',') + ',', OUT = F.A_OUT * U, GAP = F.A_GAP * U, q, a;
    ctx.fillStyle = css; ctx.strokeStyle = css;
    if (style === 'star') {
      // The glow starts at the ring's outer edge, so it never lights the dark gap inside.
      var gr = 0.2 * U, glow2 = ctx.createRadialGradient(u, v, OUT * 0.98, u, v, gr);
      glow2.addColorStop(0, rgba + '0.3)'); glow2.addColorStop(1, rgba + '0)');
      ctx.fillStyle = glow2; ctx.beginPath(); ctx.arc(u, v, gr, 0, TAU); ctx.arc(u, v, OUT * 0.98, 0, TAU, true); ctx.fill();
      // Four rays, up, down, left and right, clear of the ring. They point along the stage's edges, away from the data.
      var from = 0.137 * U, to = (0.25 + 0.03 * Math.sin(time / 900 + n * 1.7)) * U, wide = 0.011 * U;
      for (q = 0; q < 4; q++) {
        var dx = q === 0 ? 1 : q === 2 ? -1 : 0, dy = q === 1 ? 1 : q === 3 ? -1 : 0, ray = ctx.createLinearGradient(u + dx * from, v + dy * from, u + dx * to, v + dy * to);
        ray.addColorStop(0, rgba + '0.5)'); ray.addColorStop(1, rgba + '0)');
        ctx.fillStyle = ray; ctx.beginPath();
        ctx.moveTo(u + dx * from - dy * wide, v + dy * from + dx * wide); ctx.lineTo(u + dx * to, v + dy * to); ctx.lineTo(u + dx * from + dy * wide, v + dy * from - dx * wide); ctx.fill();
      }
      ctx.lineWidth = OUT - 0.088 * U; ctx.beginPath(); ctx.arc(u, v, (OUT + 0.088 * U) / 2, 0, TAU); ctx.stroke();
    } else if (style === 'flower') {
      var turn = time * 0.00012 + n * 0.4;
      ctx.beginPath();
      for (q = 0; q <= 128; q++) { // the outer edge: eight petals, from 0.106 at the notches out to 0.13 at the tips
        a = q / 128 * TAU; var pr = (0.106 + 0.024 * Math.pow(Math.abs(Math.cos(4 * (a - turn))), 0.6)) * U;
        if (q) ctx.lineTo(u + pr * Math.cos(a), v + pr * Math.sin(a)); else ctx.moveTo(u + pr * Math.cos(a), v + pr * Math.sin(a));
      }
      ctx.closePath(); ctx.moveTo(u + GAP, v); ctx.arc(u, v, GAP, 0, TAU, true); // the inner edge stays a plain circle
      ctx.fill();
    } else if (style === 'orbit') {
      var thin = 0.092 * U, mid = (OUT + thin) / 2, at = time * 0.0005 + n * 0.8;
      ctx.lineWidth = OUT - thin; ctx.beginPath(); ctx.arc(u, v, mid, 0, TAU); ctx.stroke();
      for (q = 0; q < 2; q++) { a = at + q * Math.PI; ctx.beginPath(); ctx.arc(u + mid * Math.cos(a), v + mid * Math.sin(a), 0.026 * U, 0, TAU); ctx.fill(); }
    } else {
      ctx.lineWidth = OUT - GAP; ctx.beginPath(); ctx.arc(u, v, (OUT + GAP) / 2, 0, TAU); ctx.stroke();
    }
    ctx.fillStyle = core; ctx.beginPath(); ctx.arc(u, v, F.A_CORE * U, 0, TAU); ctx.fill();
  }
  function isStatic() { return make.sender && make.sender.blocks === 1 && make.hold; }
  // Blinking: every pattern fades in, is held, and fades right out before the next one, like stars that come and go.
  // One blink lasts make.blinkLen seconds, so this is far slower than the normal way. It suits short messages.
  function blinking() { return make.blink && !isStatic(); }
  function framePeriod() { return blinking() ? make.blinkLen * 1000 : 1000 / make.fps; } // milliseconds for one pattern
  // The cloud should keep turning while the dots blink, at about the pace it has in the normal way. But the scanner
  // can only read a pattern when the cloud is at that pattern's own step of the tumble. So a blinking sender skips
  // ahead: each blink shows the pattern that is `stride` steps further on, and the cloud turns that far in between.
  // The stride is an odd number that shares no factor with the number of blocks, so every block still gets its turn.
  // (A very long message, sent in more than one group, takes one step at a time.)
  function gcd(a, b) { while (b) { var r = a % b; a = b; b = r; } return a; }
  function blinkStride() {
    var s = make.sender, n;
    if (!s || s.groups > 1) return 1;
    n = Math.max(3, Math.round(make.fps * make.blinkLen)) | 1;
    while (gcd(n, s.blocks) > 1) n += 2;
    return n;
  }
  // How far the cloud has turned at a point in the blink, as a share of the stride. It is exactly on the pattern's
  // step at the middle of the moment when every dot is at full strength (`mid`), and it moves slowly there. It makes
  // up the distance while the dots are fading and in the dark. The pace changes smoothly, also from blink to blink.
  function blinkTurn(phase, mid) { var x = phase - mid; return x - 0.8 * Math.sin(TAU * x) / TAU; }
  function advance(now) {
    var stat = isStatic(), blink = blinking(), period = framePeriod(), t = now - make.t0, stride = blink ? blinkStride() : 1;
    var count = Math.max(0, Math.floor(t / period)), idx = stat ? 0 : (count * stride) % 8388608; // count: which pattern in a row. idx: which frame it shows
    if (idx !== make.idx || !make.cur) {
      var frame = make.sender.frame(idx), st = P.cloudStates(frame, idx);
      clearSpares(st.kind, frame.k);
      make.prev = make.cur || st.kind; make.cur = st.kind; make.prevDir = make.curDir || st.dir; make.curDir = st.dir; make.idx = idx; make.seqNow = idx;
      $('frameInfo').textContent = stat ? 'one pattern, no changes' : blink ? 'blink ' + (count + 1) + ', frame ' + idx : 'frame ' + idx;
    }
    var part = (t - count * period) / period; // how far through this pattern, 0 to 1
    make.mix = stat || blink || reduceMotion ? 1 : Math.min(1, part / Math.max(0.05, make.fade));
    // The cloud tumbles one step for each frame, smoothly. When blinking it turns a whole stride for each blink.
    make.step = stat ? 0.5 : (idx % F.STEPS) + (blink ? 0.5 + stride * blinkTurn(part, blinkTiming(make).mid) : part);
    make.blinkPhase = blink ? part : -1;
    make.time = now;
  }
  function sizePattern() {
    // How large the pattern may be so that it and the settings both fit the window: on a wide screen all the height
    // of the view less the line under the pattern, and on a narrow one a little under half of it.
    var mv = $('view-make');
    if (mv.clientHeight && !make.large) {
      var wideView = window.matchMedia && matchMedia('(min-width:860px)').matches, room = mv.clientHeight - 54;
      document.documentElement.style.setProperty('--stage-max', Math.max(150, Math.round(wideView ? room : room * 0.5)) + 'px');
    }
    var cw = pcanvas.clientWidth || 360, ch = make.large ? pcanvas.clientHeight || cw : cw, dpr = Math.min(window.devicePixelRatio || 1, 3);
    // Keep the square between 360 and 1080 pixels. A full screen is held to about a million pixels so it stays smooth.
    var lo = Math.min(cw, ch), hi = Math.max(cw, ch), k = Math.min(Math.max(dpr, 360 / lo), 1080 / lo, Math.max(360 / lo, Math.sqrt(1.05e6 / (lo * hi))));
    var W = Math.round(cw * k), H = Math.round(ch * k);
    if (pcanvas.width !== W || pcanvas.height !== H) { pcanvas.width = W; pcanvas.height = H; }
  }
  // Message bytes carried by one frame with the current settings: one packet per layer in use.
  function frameBytes() { var k = P.kindsFor(make.position, make.colourOn); return P.spec(k[0], make.level).BLOCK * k.length; }
  function updateFacts() {
    var s = make.sender; if (!s) return;
    var K = s.blocks, stat = isStatic();
    $('factSize').textContent = fmtBytes(s.len);
    $('factBlocks').textContent = K;
    var rate = 1000 / framePeriod(), secs = (K * 1.05 / s.specs.length + s.groups) / rate;
    $('repairNote').textContent = s.block + ' message bytes in each packet, ' + s.specs[0].NSYM + ' repair bytes. About ' + Math.round(frameBytes() * rate) + ' bytes a second at this speed.';
    $('factTime').textContent = K === 1 ? (blinking() ? 'one blink' : 'one frame') : fmtTime(secs);
    note($('longNote'), K > 1 && secs > 120 ? 'This is a long transfer. The scanner must watch the pattern for the whole time. Raise the speed or pick a smaller size to shorten it.' : '');
    $('holdRow').hidden = K !== 1;
    setPill($('modePill'), stat ? 'Static' : 'Animated', stat ? 'good' : 'busy');
    $('btnSavePng').hidden = !(stat && downloads);
  }
  function rebuild() {
    var bytes;
    if (make.mode === 'text') bytes = P.packMessage(P.TYPE_TEXT, new TextEncoder().encode($('msgText').value));
    else { if (!make.imgBytes) return; bytes = P.packMessage(make.imgType, make.imgBytes); }
    if (bytes.length > F.MAX_BYTES) {
      note($('makeError'), 'This is too large to send. The limit is 16 MB and this is ' + fmtBytes(bytes.length) + '. Pick a smaller size.');
      return;
    }
    note($('makeError'), '');
    make.sender = new P.Sender(bytes, { position: make.position, colour: make.colourOn, level: make.level });
    make.active = make.colourOn ? make.colours : null; make.pos = make.position;
    make.cur = null; make.curDir = null; make.idx = -1; make.t0 = performance.now();
    updateFacts();
  }
  var rebuildTimer = 0;
  function rebuildSoon() { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 200); }

  function dataUrlBytes(u) {
    var bin = atob(u.slice(u.indexOf(',') + 1)), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function samplePicture() {
    var c = document.createElement('canvas'); c.width = 256; c.height = 192;
    var x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 192);
    g.addColorStop(0, '#12224A'); g.addColorStop(0.6, '#F29E4C'); g.addColorStop(1, '#F7D58B');
    x.fillStyle = g; x.fillRect(0, 0, 256, 192);
    x.fillStyle = '#FFE9A8'; x.beginPath(); x.arc(176, 104, 30, 0, TAU); x.fill();
    x.fillStyle = '#1E3A5F'; x.beginPath(); x.moveTo(0, 150); x.quadraticCurveTo(70, 96, 140, 146); x.quadraticCurveTo(200, 112, 256, 140); x.lineTo(256, 192); x.lineTo(0, 192); x.fill();
    x.fillStyle = '#0F2238'; x.beginPath(); x.moveTo(0, 172); x.quadraticCurveTo(90, 138, 170, 170); x.quadraticCurveTo(220, 158, 256, 172); x.lineTo(256, 192); x.lineTo(0, 192); x.fill();
    return c;
  }
  var previewUrl = null, fitToken = 0, webpOK = null;
  function canWebp() {
    if (webpOK === null) {
      try { var c = document.createElement('canvas'); c.width = c.height = 2; webpOK = c.toDataURL('image/webp').indexOf('data:image/webp') === 0; } catch (e) { webpOK = false; }
    }
    return webpOK;
  }
  function showPicture(bytes, mime, text) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
    $('imgPreview').src = previewUrl;
    $('imgNote').textContent = text;
    rebuild();
  }
  // Finds the largest, most detailed version of the picture that fits in `budget` bytes.
  async function fitPicture(src, sw, sh, budget, token) {
    var longest = Math.max(sw, sh), canvases = {}, mime = canWebp() ? 'image/webp' : 'image/jpeg';
    function enc(side, q) {
      var c = canvases[side];
      if (!c) {
        var s = Math.min(1, side / longest);
        c = canvases[side] = document.createElement('canvas');
        c.width = Math.max(1, Math.round(sw * s)); c.height = Math.max(1, Math.round(sh * s));
        var x = c.getContext('2d'); x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height);
      }
      return new Promise(function (res) {
        c.toBlob(function (b) {
          if (b) res({ bytes: null, blob: b, size: b.size, w: c.width, h: c.height, mime: b.type || mime });
          else { var d = dataUrlBytes(c.toDataURL('image/jpeg', q)); res({ bytes: d, blob: null, size: d.length, w: c.width, h: c.height, mime: 'image/jpeg' }); }
        }, mime, q);
      });
    }
    if (!budget) return enc(96, 0.5);
    var first = Math.min(longest, 2048);
    var sides = [first].concat([1600, 1280, 1024, 800, 640, 512, 384, 256, 192, 128, 96, 64].filter(function (v) { return v < first; }));
    var i = 0, r = await enc(sides[0], 0.6);
    if (token !== fitToken) return null;
    if (r.size > budget) { var est = sides[0] * Math.sqrt(budget / r.size) * 0.95; while (i < sides.length - 1 && sides[i] > est) i++; }
    for (;;) {
      var lo = 0.3, hi = 0.92, best = null;
      for (var k = 0; k < 5; k++) {
        var q = (lo + hi) / 2;
        r = await enc(sides[i], q);
        if (token !== fitToken) return null;
        if (r.size <= budget) { best = r; lo = q; } else hi = q;
      }
      if (best) return best;
      if (i >= sides.length - 1) return enc(sides[i], 0.3);
      i++;
    }
  }
  function refreshImage() {
    var src = make.imgSource; if (!src) return;
    var token = ++fitToken, sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height, plan = $('imgPlan').value;
    if (plan === 'orig') { // the exact bytes, with the file's name and type
      var f = make.imgFile || { name: 'sample-picture.png', type: 'image/png', bytes: dataUrlBytes(src.toDataURL('image/png')) };
      make.imgType = P.TYPE_FILE; make.imgBytes = P.packFile(f.name, f.type, f.bytes);
      showPicture(f.bytes, f.type, 'Sent untouched: ' + sw + ' by ' + sh + ' pixels, ' + (f.type.replace('image/', '').toUpperCase() || 'file') + ', ' + fmtBytes(f.bytes.length) + '. The receiver gets the exact file.');
      return;
    }
    var budget = plan === 'tiny' ? 0 : Math.max(600, Math.floor(+plan * (1000 / framePeriod()) * frameBytes() / 1.06) - 80);
    $('imgNote').textContent = 'Fitting the picture to the time.';
    fitPicture(src, sw, sh, budget, token).then(function (r) {
      if (!r || token !== fitToken) return null;
      return (r.bytes ? Promise.resolve(r.bytes) : r.blob.arrayBuffer().then(function (b) { return new Uint8Array(b); })).then(function (bytes) {
        if (token !== fitToken) return;
        make.imgType = P.TYPE_IMAGE; make.imgBytes = bytes;
        var shrunk = r.w < sw ? 'Shrunk from ' + sw + ' by ' + sh + ' to ' : 'Sent at full size, ';
        showPicture(bytes, r.mime, shrunk + r.w + ' by ' + r.h + ' pixels, ' + r.mime.replace('image/', '').toUpperCase() + ', ' + fmtBytes(bytes.length) + '.');
      });
    }).catch(function () { note($('makeError'), 'The picture could not be prepared. Try another picture.'); });
  }
  var refitTimer = 0;
  function refitSoon() { clearTimeout(refitTimer); refitTimer = setTimeout(function () { if (make.mode === 'image' && /^\d+$/.test($('imgPlan').value)) refreshImage(); }, 400); }
  function setMode(mode) {
    make.mode = mode;
    $('typeText').setAttribute('aria-pressed', mode === 'text');
    $('typeImage').setAttribute('aria-pressed', mode === 'image');
    $('textBox').hidden = mode !== 'text';
    $('imageBox').hidden = mode !== 'image';
    if (mode === 'image') { if (!make.imgSource) make.imgSource = samplePicture(); refreshImage(); } else rebuild();
  }
  $('typeText').addEventListener('click', function () { setMode('text'); });
  $('typeImage').addEventListener('click', function () { setMode('image'); });
  $('msgText').addEventListener('input', rebuildSoon);
  $('imgPlan').addEventListener('change', refreshImage);
  $('fileImage').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () {
      var reader = new FileReader();
      reader.onload = function () {
        var bytes = new Uint8Array(reader.result);
        make.imgSource = img; make.imgFile = { name: f.name || 'picture', type: f.type || P.sniffImage(bytes), bytes: bytes };
        $('imgName').textContent = f.name || 'Your picture'; note($('makeError'), ''); refreshImage();
      };
      reader.onerror = function () { note($('makeError'), 'That file could not be read. Try choosing it again.'); };
      reader.readAsArrayBuffer(f);
    };
    img.onerror = function () { URL.revokeObjectURL(url); note($('makeError'), 'That file could not be opened as a picture. Try a JPEG or PNG.'); };
    img.src = url; e.target.value = '';
  });
  $('speed').addEventListener('input', function () {
    make.fps = +this.value; $('speedVal').textContent = this.value;
    make.t0 = performance.now() - Math.max(0, make.idx) * framePeriod(); updateFacts(); refitSoon();
  });
  function showBlink() {
    $('blink').checked = make.blink; $('blinkLen').value = Math.round(make.blinkLen * 10); $('blinkLenVal').textContent = make.blinkLen.toFixed(1);
    $('blinkLenBox').hidden = !make.blink; $('speedBox').hidden = make.blink; $('blinkMore').hidden = !make.blink;
    $('blinkOwn').value = make.blinkOwn ? 'own' : 'with'; $('blinkOwnBox').hidden = !make.blinkOwn; $('blinkJoin').value = make.blinkJoin ? 'join' : 'gone';
    $('blinkOwnLen').value = Math.round(make.blinkOwnLen * 10); $('blinkOwnLenVal').textContent = make.blinkOwnLen.toFixed(1);
    $('blinkOwnShare').value = Math.round(make.blinkOwnShare * 100); $('blinkOwnShareVal').textContent = Math.round(make.blinkOwnShare * 100);
  }
  $('blinkOwn').addEventListener('change', function () { make.blinkOwn = this.value === 'own'; showBlink(); });
  $('blinkJoin').addEventListener('change', function () { make.blinkJoin = this.value === 'join'; showBlink(); });
  $('blinkOwnLen').addEventListener('input', function () { make.blinkOwnLen = +this.value / 10; showBlink(); });
  $('blinkOwnShare').addEventListener('input', function () { make.blinkOwnShare = +this.value / 100; showBlink(); });
  function blinkChanged() { make.cur = null; make.curDir = null; make.idx = -1; make.t0 = performance.now(); showBlink(); updateFacts(); refitSoon(); }
  $('blink').addEventListener('change', function () { make.blink = this.checked; blinkChanged(); });
  $('blinkLen').addEventListener('input', function () { make.blinkLen = +this.value / 10; blinkChanged(); });
  showBlink();
  Array.prototype.forEach.call(document.querySelectorAll('.swatch[data-pal]'), function (b) {
    b.addEventListener('click', function () {
      make.palette = b.getAttribute('data-pal');
      Array.prototype.forEach.call(document.querySelectorAll('.swatch[data-pal]'), function (o) { o.setAttribute('aria-pressed', o === b); });
    });
  });
  // What carries the data: brightness (1 bit a dot) or colour (2 bits a dot), and which 4 colours.
  function hex(c) { return '#' + c.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join(''); }
  function brighten(h) { // any picked colour is scaled up so its strongest channel is full: the scanner needs bright dots
    var c = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)], m = Math.max(c[0], c[1], c[2]);
    return m ? c.map(function (v) { return Math.round(v * 255 / m); }) : [255, 255, 255];
  }
  function mixOf(c) { var s = c[0] + c[1] + c[2]; return [c[0] / s, c[1] / s, c[2] / s]; }
  function checkColours() {
    var worst = 9, pair = '';
    for (var a = 0; a < 4; a++) for (var b = a + 1; b < 4; b++) {
      var p = mixOf(make.colours[a]), q = mixOf(make.colours[b]), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (d < worst) { worst = d; pair = (a + 1) + ' and ' + (b + 1); }
    }
    note($('colourWarn'), worst < 0.1 ? 'Colours ' + pair + ' are too alike. The scanner may mix them up. Pick colours that differ more.' : '');
  }
  function showColours() { for (var i = 0; i < 4; i++) $('col' + i).value = hex(make.colours[i]); checkColours(); }
  function setLayers() {
    make.position = $('layPos').checked; make.colourOn = $('layCol').checked; make.level = +$('repair').value;
    $('colourBox').hidden = !make.colourOn; $('paletteBox').hidden = make.colourOn;
    if (make.mode === 'image' && /^\d+$/.test($('imgPlan').value)) refreshImage(); else rebuild();
  }
  $('layPos').addEventListener('change', setLayers);
  $('layCol').addEventListener('change', setLayers);
  $('repair').addEventListener('change', setLayers);
  [0, 1, 2, 3].forEach(function (i) {
    $('col' + i).addEventListener('input', function () { make.colours[i] = brighten(this.value); checkColours(); });
    $('col' + i).addEventListener('change', function () { make.colours[i] = brighten(this.value); this.value = hex(make.colours[i]); checkColours(); });
  });
  var COLOUR_SETS = {
    bright: [[255, 90, 95], [255, 210, 63], [69, 255, 182], [77, 168, 255]],
    candy: [[255, 110, 199], [255, 179, 71], [125, 249, 255], [178, 141, 255]],
    primary: [[255, 64, 64], [255, 224, 64], [64, 255, 112], [64, 128, 255]]
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-set]'), function (b) {
    b.addEventListener('click', function () { make.colours = COLOUR_SETS[b.getAttribute('data-set')].map(function (c) { return c.slice(); }); make.active = make.colourOn ? make.colours : null; showColours(); });
  });
  showColours();
  $('layPos').checked = make.position; $('layCol').checked = make.colourOn; $('repair').value = make.level;
  $('colourBox').hidden = !make.colourOn; $('paletteBox').hidden = make.colourOn;
  // Look sliders: each maps a 0 to 100 slider (or a percentage) onto one drawing setting.
  var LOOK = [['turb', 'turb', 100], ['soft', 'soft', 100], ['psize', 'size', 100], ['dust', 'dust', 100], ['dustGlow', 'dustGlow', 100], ['fade', 'fade', 100], ['fillAmt', 'fillAmt', 100]];
  var LOOK_START = {};
  LOOK.forEach(function (d) {
    var el = $(d[0]);
    LOOK_START[d[1]] = make[d[1]];
    el.value = Math.round(make[d[1]] * d[2]); $(d[0] + 'Val').textContent = el.value;
    el.addEventListener('input', function () { make[d[1]] = this.value / d[2]; $(d[0] + 'Val').textContent = this.value; });
  });
  $('dustStyle').value = make.dustStyle; $('dustWord').value = make.dustWord; $('dustWordBox').hidden = make.dustStyle !== 'sketch';
  $('dustStyle').addEventListener('change', function () { make.dustStyle = this.value; $('dustWordBox').hidden = this.value !== 'sketch'; });
  $('dustWord').addEventListener('input', function () { make.dustWord = this.value; });
  $('anchorStyle').value = make.anchorStyle; $('anchorTint').checked = make.anchorTint;
  $('anchorStyle').addEventListener('change', function () { make.anchorStyle = this.value; });
  $('anchorTint').addEventListener('change', function () { make.anchorTint = this.checked; });
  $('fillStage').checked = make.fill;
  $('fillStage').addEventListener('change', function () { make.fill = this.checked; });
  // Three sliders say what happens to stand-in dots as they get further from the data: fewer, dimmer, smaller.
  // Each row: slider id, the setting it drives, the slider's top value in that setting, and how to name the value.
  function lightWord(p) { return p < 0.05 ? 'even' : Math.abs(p - 2) < 0.05 ? 'like light' : p < 2 ? 'slower than light' : 'faster than light'; }
  var FAR = [
    ['fillFall', 'fillFall', 4, lightWord],
    ['fillDim', 'fillDim', 4, function (p) { return p < 0.05 ? 'off' : lightWord(p); }],
    ['fillShrink', 'fillShrink', 2, function (p) { return p < 0.03 ? 'off' : Math.abs(p - 1) < 0.03 ? 'as the eye sees' : p < 1 ? 'gentle' : 'strong'; }]
  ], FAR_START = {};
  function showFar(d) { $(d[0]).value = Math.round(make[d[1]] / d[2] * 100); $(d[0] + 'Val').textContent = d[3](make[d[1]]); }
  FAR.forEach(function (d) {
    FAR_START[d[1]] = make[d[1]];
    $(d[0]).addEventListener('input', function () { make[d[1]] = +this.value / 100 * d[2]; showFar(d); });
    showFar(d);
  });
  $('btnLookReset').addEventListener('click', function () {
    LOOK.forEach(function (d) { make[d[1]] = LOOK_START[d[1]]; $(d[0]).value = Math.round(make[d[1]] * d[2]); $(d[0] + 'Val').textContent = $(d[0]).value; });
    FAR.forEach(function (d) { make[d[1]] = FAR_START[d[1]]; showFar(d); });
  });
  $('hold').addEventListener('change', function () { make.hold = this.checked; make.cur = null; make.curDir = null; make.idx = -1; make.t0 = performance.now(); updateFacts(); });
  // Full screen: the stage covers the whole screen and the art fills it. Where the browser allows, the page's own
  // bars are hidden too. Where it does not (an iPhone, or a page shown inside another page), the stage still covers the page.
  var wake = null, quietTimer = 0;
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function showClose() {
    var stage = $('stage'); stage.classList.remove('quiet'); clearTimeout(quietTimer);
    quietTimer = setTimeout(function () { if (make.large) stage.classList.add('quiet'); }, 3000);
  }
  function setLarge(on) {
    var stage = $('stage');
    make.large = on; stage.classList.toggle('large', on); $('stageClose').hidden = !on;
    if (on) {
      showClose();
      try { var go = stage.requestFullscreen || stage.webkitRequestFullscreen; if (go) { var p = go.call(stage); if (p && p.catch) p.catch(function () {}); } } catch (e) {}
      // Keep the screen awake while the pattern plays, where the browser supports it.
      try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { if (make.large) wake = w; else w.release(); }).catch(function () {}); } catch (e2) {}
    } else {
      clearTimeout(quietTimer); stage.classList.remove('quiet');
      try { if (fsElement()) { var out = document.exitFullscreen || document.webkitExitFullscreen; if (out) { var q = out.call(document); if (q && q.catch) q.catch(function () {}); } } } catch (e3) {}
      if (wake) { try { wake.release(); } catch (e4) {} wake = null; }
    }
    setTimeout(sizePattern, 30); setTimeout(sizePattern, 350);
  }
  function fsChanged() { if (make.large && !fsElement() && fsWas) setLarge(false); fsWas = !!fsElement(); sizePattern(); }
  var fsWas = false;
  document.addEventListener('fullscreenchange', fsChanged); document.addEventListener('webkitfullscreenchange', fsChanged);
  $('stage').addEventListener('click', function (e) { if (make.large && e.target !== $('stageClose')) showClose(); });
  $('btnLarge').addEventListener('click', function () { setLarge(true); });
  $('stageClose').addEventListener('click', function (e) { e.stopPropagation(); setLarge(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && make.large) setLarge(false); });
  window.addEventListener('resize', function () { sizePattern(); scan.mapKey = ''; });
  $('btnSavePng').addEventListener('click', function () {
    if (!downloads || !make.cur) return;
    var c = document.createElement('canvas'); c.width = 1400; c.height = 1400;
    drawPattern(c.getContext('2d'), 1400, { anchorStyle: make.anchorStyle, anchorTint: make.anchorTint, step: make.step, turb: make.turb, soft: make.soft, size: make.size, dust: make.dust, dustGlow: make.dustGlow, dustStyle: 'stardust', fill: make.fill, fillAmt: make.fillAmt, fillFall: make.fillFall, fillDim: make.fillDim, fillShrink: make.fillShrink, colours: make.active, pos: make.pos, prevDir: make.curDir, curDir: make.curDir, time: make.time, palette: make.palette, mix: 1, prev: make.cur, cur: make.cur });
    c.toBlob(function (blob) {
      downloads.save({ filename: 'pollen-pattern.png', data: blob }).then(function () { note($('saveNote'), 'Saved.'); })
        .catch(function (err) { note($('saveNote'), err && err.code === 'declined' ? '' : 'The picture could not be saved here.'); });
    }, 'image/png');
  });

  // ================= SCAN =================
  var view = $('view'), vctx = view.getContext('2d', { willReadFrequently: true }), video = $('clipVideo');
  var scan = {
    source: null, receiver: new P.Receiver(), scanner: new P.Scanner(), stats: null, last: null, session: '',
    note: '', pump: 0, lastUI: 0, mapKey: '', resultUrl: null, resultBlob: null, resultName: '', resultText: '', shown: false, auto: false, stream: null
  };
  function resetStats() { scan.stats = { seen: 0, read: 0, unclear: 0, fixSum: 0, fixLast: 0, contrast: 0, margin: 0, tilt: 0, kind: '', level: '', avg: 0, anchors: 0, tFirst: 0, tDone: 0 }; }
  resetStats();
  function clearResult() {
    scan.shown = false; scan.resultText = ''; scan.resultBlob = null;
    if (scan.resultUrl) { URL.revokeObjectURL(scan.resultUrl); scan.resultUrl = null; }
    $('resultText').hidden = false; $('resultText').textContent = 'Nothing received yet.'; $('resultText').className = 'partial';
    $('resultImg').hidden = true; $('resultMeta').hidden = true; $('btnCopy').hidden = true; $('btnSaveImg').hidden = true; note($('copyNote'), '');
  }
  function showResult() {
    var m = scan.receiver.message, type = m[0], payload = m.subarray(1);
    scan.shown = true;
    if (type === P.TYPE_TEXT) {
      scan.resultText = new TextDecoder().decode(payload);
      $('resultText').textContent = scan.resultText || '(empty text)'; $('resultText').className = '';
      $('btnCopy').hidden = false;
    } else if (type === P.TYPE_IMAGE || type === P.TYPE_FILE) {
      var f = type === P.TYPE_FILE ? P.unpackFile(payload) : { name: '', mime: '', bytes: payload };
      var mime = f.mime || P.sniffImage(f.bytes), kind = mime.replace('image/', '').toUpperCase();
      var ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : mime === 'image/gif' ? 'gif' : 'jpg';
      scan.resultBlob = new Blob([f.bytes.slice()], { type: mime });
      scan.resultName = f.name || 'pollen-picture.' + ext;
      var label = (f.name ? f.name + ', ' : '') + fmtBytes(f.bytes.length), meta = $('resultMeta'), img = $('resultImg');
      meta.textContent = label; meta.hidden = false;
      $('btnSaveImg').textContent = type === P.TYPE_FILE ? 'Save file' : 'Save picture';
      $('btnSaveImg').hidden = !downloads;
      if (mime.indexOf('image/') === 0) {
        scan.resultUrl = URL.createObjectURL(scan.resultBlob);
        img.onload = function () {
          meta.textContent = (f.name ? f.name + ', ' : '') + img.naturalWidth + ' by ' + img.naturalHeight + ' pixels, ' + kind + ', ' + fmtBytes(f.bytes.length);
          img.style.imageRendering = img.naturalWidth > 256 ? 'auto' : 'pixelated';
        };
        img.onerror = function () { img.hidden = true; $('resultText').hidden = false; $('resultText').className = ''; $('resultText').textContent = 'File received and checked. This browser cannot show this picture type.'; };
        img.src = scan.resultUrl; img.hidden = false; $('resultText').hidden = true;
      } else {
        $('resultText').textContent = 'File received and checked.'; $('resultText').className = '';
      }
    } else {
      $('resultText').textContent = 'Unknown content type ' + type + ', ' + fmtBytes(payload.length) + '.'; $('resultText').className = '';
    }
  }
  function partialPreview() {
    var rc = scan.receiver, b0 = rc.blocks ? rc.blockData(0) : null;
    if (!b0) return rc.blocks ? 'Collecting packets.' : null;
    if (b0[0] === P.TYPE_IMAGE) return 'A picture is arriving.';
    if (b0[0] === P.TYPE_FILE) return 'A file is arriving.';
    if (b0[0] !== P.TYPE_TEXT || rc.blocks > 2000) return 'Collecting packets.';
    var dec = new TextDecoder(), out = '';
    for (var c = 0; c < rc.blocks; c++) {
      var d = rc.blockData(c);
      if (d) out += dec.decode(d.subarray(c === 0 ? 1 : 0, Math.min(rc.block, rc.len - c * rc.block))).split(String.fromCharCode(65533)).join('');
      else out += ' ░░░░░░ ';
    }
    return out;
  }
  var KIND_NAME = ['Brightness', 'Colour', 'Position', 'Position and colour', 'Position and colour'], LEVEL_NAME = ['Light', 'Normal', 'Strong', 'Maximum'];
  function processFrame(rgba, W, H, now) {
    scan.scanner.average = $('avgTime').checked;
    var gray = scan.scanner.grayFromRGBA(rgba, W, H), r = scan.scanner.read(gray, W, H, rgba), s = scan.stats, took = false;
    s.seen++; s.anchors = r.anchors.length; scan.last = r;
    // fresh: this camera frame brought a packet that had not been seen before. The screen holds each pattern for
    // several camera frames, so the same packet is usually read more than once.
    var fresh = false;
    for (var i = 0; i < r.packets.length; i++) {
      var wasDone = scan.receiver.done, out = scan.receiver.push(r.packets[i]), key = scan.receiver.id + ':' + scan.receiver.len + ':' + scan.receiver.block;
      if (out === 'bad') { scan.note = 'The message failed its final check. Starting again.'; scan.session = ''; resetStats(); clearResult(); return r; }
      if (key !== scan.session && out !== 'other') { scan.session = key; resetStats(); s = scan.stats; s.seen = 1; s.anchors = r.anchors.length; s.tFirst = now; clearResult(); }
      if (out !== 'other') took = true;
      if (out === 'new' || out === 'extra' || (out === 'done' && !wasDone)) fresh = true;
    }
    if (took) {
      s.read++; s.fixSum += r.fixedDots; s.fixLast = r.fixedDots; s.contrast = r.contrast; s.margin = r.margin; s.tilt = r.step; scan.note = '';
      s.kind = KIND_NAME[r.kinds[0]]; s.level = LEVEL_NAME[r.level]; if (r.averaged) s.avg++;
      if (scan.receiver.done && !s.tDone) s.tDone = now;
      if (scan.receiver.done && !scan.shown) showResult();
      if (current === 'user' && fresh) userCatch(r, rgba, W, H, now); // only new data throws out dots, not a second look at the same pattern
    } else if (r.quad && !r.packets.length) s.unclear++;
    return r;
  }
  function drawOverlay(r, W) {
    if (!r) return;
    var i;
    vctx.lineWidth = Math.max(2, W / 200);
    vctx.strokeStyle = r.packets.length ? '#4ADE80' : '#FFD23F';
    for (i = 0; i < r.anchors.length; i++) { vctx.beginPath(); vctx.arc(r.anchors[i].x, r.anchors[i].y, r.anchors[i].size * 0.72, 0, TAU); vctx.stroke(); }
    if (r.quad) {
      vctx.globalAlpha = 0.7; vctx.beginPath(); vctx.moveTo(r.quad[0].x, r.quad[0].y);
      for (i = 1; i < 4; i++) vctx.lineTo(r.quad[i].x, r.quad[i].y);
      vctx.closePath(); vctx.stroke(); vctx.globalAlpha = 1;
    }
    if (r.packets.length && r.points) {
      var d = Math.max(2, r.scale * F.DOT_R * 0.6);
      vctx.fillStyle = '#4ADE80';
      for (i = 0; i < F.DOTS; i++) if (r.kinds[0] > 0 || r.bits[i]) vctx.fillRect(r.points.x[i] - d / 2, r.points.y[i] - d / 2, d, d);
    }
  }
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  // Share of the blocks from a up to b that are ready. Wide ranges are sampled, so huge files stay fast.
  function mapShare(rc, a, b) {
    if (rc.done) return 1;
    var stride = Math.max(1, Math.ceil((b - a) / 32)), n = 0, hit = 0;
    for (var k = a; k < b; k += stride) { n++; if (rc.isSolved(k)) hit++; }
    return n ? hit / n : 0;
  }
  function drawMap() {
    var c = $('blockMap'), rc = scan.receiver, K = rc.blocks || 0, cssW = c.clientWidth || 300, bundled = K > 400, N = K, cell = 16, per;
    // Small messages: one square per block. Large ones: the same grid of about 400 squares, each standing for a run of blocks.
    if (bundled) { cell = Math.max(4, Math.floor(Math.sqrt(cssW * 110 / 400))); per = Math.max(1, Math.floor(cssW / cell)); N = Math.min(K, per * Math.max(1, Math.round(400 / per))); }
    else if (N) cell = Math.max(4, Math.min(16, Math.floor(Math.sqrt(cssW * 110 / N))));
    per = Math.max(1, Math.floor(cssW / cell));
    var key = K + ':' + (rc.done ? 'done' : rc.solved) + ':' + c.clientWidth + ':' + cssVar('--accent');
    if (key === scan.mapKey) return;
    scan.mapKey = key;
    $('mapNote').textContent = bundled ? 'Each square is about ' + Math.round(K / N) + ' blocks of the message. It fills in as they arrive.' : 'Each square is one block of the message. A filled square is ready.';
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    
    var rows = Math.max(1, Math.ceil(N / per));
    c.width = Math.round(cssW * dpr); c.height = Math.round(rows * cell * dpr); c.style.height = rows * cell + 'px';
    var x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, cssW, rows * cell);
    var on = cssVar('--accent'), off = cssVar('--line'), gap = cell > 6 ? 2 : 1;
    for (var i = 0; i < N; i++) {
      var px = (i % per) * cell, py = Math.floor(i / per) * cell, a = Math.floor(i * K / N), frac = mapShare(rc, a, Math.max(a + 1, Math.floor((i + 1) * K / N)));
      x.globalAlpha = 1; x.fillStyle = off; x.fillRect(px, py, cell - gap, cell - gap);
      if (frac > 0) { x.globalAlpha = frac >= 1 ? 1 : 0.15 + 0.6 * frac; x.fillStyle = on; x.fillRect(px, py, cell - gap, cell - gap); }
    }
    x.globalAlpha = 1;
  }
  function updateScanUI(force) {
    var now = performance.now();
    if (!force && now - scan.lastUI < 100) return;
    scan.lastUI = now;
    var rc = scan.receiver, s = scan.stats, K = rc.blocks || 0, rank = rc.done ? K : rc.rank, pct = K ? Math.floor(100 * rank / K) : 0, r = scan.last;
    $('bar').setAttribute('aria-valuenow', pct);
    $('pct').textContent = pct + '%'; $('pk').textContent = rank + ' of ' + K + ' packets';
    $('rAnchors').textContent = Math.min(4, s.anchors) + ' of 4';
    $('rSeen').textContent = s.seen; $('rRead').textContent = s.read; $('rUnclear').textContent = s.unclear; $('rDup').textContent = rc.duplicates || 0;
    $('rFixLast').textContent = s.fixLast; $('rFixAvg').textContent = s.read ? (s.fixSum / s.read).toFixed(1) : '0.0';
    $('rContrast').textContent = Math.round(100 * s.contrast / 255) + '%'; $('rMargin').textContent = Math.round(100 * s.margin) + '%'; $('rTilt').textContent = s.tilt + ' of ' + F.STEPS; $('rMode').textContent = s.kind || 'Not known yet'; $('rLevel').textContent = s.level || 'Not known yet'; $('rAvg').textContent = s.avg;
    $('rSize').textContent = fmtBytes(rc.len || 0);
    var secs = s.tFirst ? ((s.tDone || now) - s.tFirst) / 1000 : 0;
    $('rTime').textContent = fmtTime(secs);
    $('rRate').textContent = secs > 0.05 && K ? Math.round(rc.len * rank / K / secs) + ' bytes/s' : '0 bytes/s';
    var pill = $('statePill'), text = $('stateText');
    if (rc.done) { setPill(pill, 'Done', 'good'); text.textContent = 'Message received and checked in ' + fmtTime(secs) + '.'; }
    else if (scan.note) { setPill(pill, 'Check', 'warn'); text.textContent = scan.note; }
    else if (!scan.source) { setPill(pill, 'Waiting', ''); text.textContent = 'No source yet.'; }
    else if (r && r.packets.length) { setPill(pill, 'Reading', 'busy'); text.textContent = 'Pattern locked. Collecting packets.'; }
    else if (r && r.quad) { setPill(pill, 'Found', 'busy'); text.textContent = 'Pattern found. This frame was unclear.'; }
    else if (r) { setPill(pill, 'Searching', ''); text.textContent = 'Looking for the pattern. ' + Math.min(4, s.anchors) + ' of 4 anchors in view.'; }
    else { setPill(pill, 'Starting', ''); text.textContent = 'Waiting for the first frame.'; }
    drawMap();
    if (!rc.done && !scan.shown) { var pt = partialPreview(); if (pt != null) $('resultText').textContent = pt; }
  }

  // ----- sources -----
  function stopSource() {
    scan.pump++;
    try { video.pause(); } catch (e) { /* not playing */ }
    if (scan.stream) { scan.stream.getTracks().forEach(function (t) { t.stop(); }); scan.stream = null; video.srcObject = null; }
    scan.source = null; scan.last = null; scan.note = '';
    scan.scanner.lock = null; scan.scanner.misses = 0; scan.scanner.acc = null; // a new source starts with a full search for the tumble step
    $('srcLabel').hidden = true; $('simSettings').hidden = true; $('btnPlayClip').hidden = true;
    $('srcSim').setAttribute('aria-pressed', 'false');
  }
  function labelSource(text) { $('srcLabel').textContent = text; $('srcLabel').hidden = false; $('camEmpty').hidden = true; }

  // Simulated camera: tilts, shrinks, softens and adds noise to the live pattern.
  var sim = { W: 600, H: 800, src: document.createElement('canvas'), sctx: null, frame: null, bg: null, noise: null, last: 0 };
  function simInit() {
    var W = sim.W, H = sim.H, i, x, y;
    sim.bg = new Uint8ClampedArray(W * H * 4);
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      var v = 52 + 30 * y / H + 8 * Math.sin(x / 61) + (((x >> 6) + (y >> 6)) & 1 ? 7 : 0); i = (y * W + x) * 4;
      sim.bg[i] = v * 1.05; sim.bg[i + 1] = v; sim.bg[i + 2] = v * 0.92; sim.bg[i + 3] = 255;
    }
    sim.noise = new Int8Array(65536);
    for (i = 0; i < 65536; i++) sim.noise[i] = Math.max(-127, Math.min(127, (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 55));
  }
  function rot3(p, ax, ay, az) {
    var x = p[0], y = p[1], z = p[2], c = Math.cos(ax), s = Math.sin(ax), t;
    t = y * c - z * s; z = y * s + z * c; y = t;
    c = Math.cos(ay); s = Math.sin(ay); t = x * c + z * s; z = -x * s + z * c; x = t;
    c = Math.cos(az); s = Math.sin(az); t = x * c - y * s; y = x * s + y * c; x = t;
    return [x, y, z];
  }
  function simStep(now) {
    if (now - sim.last < 30) return;
    sim.last = now;
    if (!sim.bg) simInit();
    var W = sim.W, H = sim.H;
    if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
    if (!sim.frame) sim.frame = vctx.createImageData(W, H);
    var tilt = +$('simTilt').value * Math.PI / 180, dist = +$('simDist').value / 100, blur = +$('simBlur').value, noise = +$('simNoise').value, cast = +$('simCast').value / 100;
    var res = Math.round(640 - blur * 4.4);
    if (sim.src.width !== res || !sim.sctx) { sim.src.width = res; sim.src.height = res; sim.sctx = sim.src.getContext('2d', { willReadFrequently: true }); }
    drawPattern(sim.sctx, res, make);
    var sd = sim.sctx.getImageData(0, 0, res, res).data, d = sim.frame.data;
    var size = 540 / dist, wob = reduceMotion ? 0 : 1;
    var tx = tilt * 0.35 * Math.sin(now / 1300) * wob, ty = tilt * (0.85 + 0.15 * Math.sin(now / 900) * wob), roll = 0.1 + 0.08 * Math.sin(now / 2100) * wob;
    var cx = W / 2 + 8 * Math.sin(now / 700) * wob, cy = H / 2 - 20 + 10 * Math.cos(now / 1100) * wob, far = 2.5;
    var q = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], corners = [], bx0 = W, bx1 = 0, by0 = H, by1 = 0, i;
    for (i = 0; i < 4; i++) {
      var p = rot3([q[i][0], q[i][1], 0], tx, ty, roll), z = far + p[2], px = cx + size * far * p[0] / z, py = cy + size * far * p[1] / z;
      corners.push([px, py]);
      bx0 = Math.min(bx0, px); bx1 = Math.max(bx1, px); by0 = Math.min(by0, py); by1 = Math.max(by1, py);
    }
    var h = P.homography(corners, [[0, 0], [res, 0], [res, res], [0, res]]);
    d.set(sim.bg);
    if (h) {
      bx0 = Math.max(0, Math.floor(bx0)); bx1 = Math.min(W - 1, Math.ceil(bx1)); by0 = Math.max(0, Math.floor(by0)); by1 = Math.min(H - 1, Math.ceil(by1));
      var lim = res - 1;
      for (var y = by0; y <= by1; y++) {
        var nu = h[1] * y + h[2] + h[0] * bx0, nv = h[4] * y + h[5] + h[3] * bx0, nw = h[7] * y + 1 + h[6] * bx0, o = (y * W + bx0) * 4;
        for (var x = bx0; x <= bx1; x++, o += 4, nu += h[0], nv += h[3], nw += h[6]) {
          var u = nu / nw, v = nv / nw;
          if (u < 0 || v < 0 || u >= lim || v >= lim) continue;
          var x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, a = (y0 * res + x0) * 4, b = a + res * 4;
          var w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
          d[o] = sd[a] * w00 + sd[a + 4] * w10 + sd[b] * w01 + sd[b + 4] * w11;
          d[o + 1] = sd[a + 1] * w00 + sd[a + 5] * w10 + sd[b + 1] * w01 + sd[b + 5] * w11;
          d[o + 2] = sd[a + 2] * w00 + sd[a + 6] * w10 + sd[b + 2] * w01 + sd[b + 6] * w11;
        }
      }
    }
    if (noise > 0 || cast > 0) {
      // Noise, and a warm colour cast like indoor light: green and blue are turned down.
      var k = (Math.random() * 65536) | 0, nt = sim.noise, amp = noise / 28, cg = 1 - 0.18 * cast, cb = 1 - 0.45 * cast;
      for (i = 0; i < W * H * 4; i += 4) { var n = nt[k = (k + 1) & 65535] * amp; d[i] += n; d[i + 1] = d[i + 1] * cg + n; d[i + 2] = d[i + 2] * cb + n; }
    }
    vctx.putImageData(sim.frame, 0, 0);
    var r = processFrame(d, W, H, now);
    if (current !== 'user') drawOverlay(r, W);
    updateScanUI(false);
  }
  function startSim() {
    stopSource(); scan.source = 'sim';
    labelSource('Simulated camera'); $('simSettings').hidden = false; $('srcSim').setAttribute('aria-pressed', 'true');
    updateScanUI(true);
  }
  $('srcSim').addEventListener('click', startSim);
  [['simTilt', 'simTiltVal', 1], ['simDist', 'simDistVal', 100], ['simBlur', 'simBlurVal', 1], ['simNoise', 'simNoiseVal', 1], ['simCast', 'simCastVal', 1]].forEach(function (s) {
    $(s[0]).addEventListener('input', function () { $(s[1]).textContent = s[2] === 100 ? (this.value / 100).toFixed(1) : this.value; });
  });

  // Film clip or live camera: both arrive through the video element.
  function grabVideo(now) {
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return;
    var s = Math.min(1, 1280 / Math.max(vw, vh)), W = Math.round(vw * s), H = Math.round(vh * s);
    if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
    vctx.drawImage(video, 0, 0, W, H);
    var r = processFrame(vctx.getImageData(0, 0, W, H).data, W, H, now);
    if (current !== 'user') drawOverlay(r, W); // the User tab shows the plain picture and draws its own marks
    updateScanUI(false);
  }
  function pumpVideo() {
    var token = ++scan.pump;
    function step() {
      if (token !== scan.pump) return;
      if (video.readyState >= 2 && !video.paused && !video.ended) grabVideo(performance.now());
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(step); else requestAnimationFrame(step);
    }
    step();
  }
  function playVideo() {
    var p = video.play();
    if (p && p.then) p.then(function () { $('btnPlayClip').hidden = true; }).catch(function () { $('btnPlayClip').hidden = false; });
  }
  var clipUrl = null;
  function startClip(file) {
    stopSource(); scan.source = 'clip'; labelSource('Film clip');
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(file);
    video.srcObject = null; video.loop = false; video.muted = true; video.src = clipUrl;
    video.onerror = function () { if (scan.source === 'clip') { scan.note = 'This clip could not be played here. Try an MP4 or WebM clip.'; updateScanUI(true); } };
    video.onended = function () {
      if (scan.source !== 'clip') return;
      if (!scan.receiver.done) scan.note = scan.receiver.blocks ? 'The clip ended before the message was complete. Film for longer, or load another clip to carry on.' : 'No pattern was found in this clip. Keep the whole dark stage in view.';
      updateScanUI(true);
    };
    pumpVideo(); playVideo(); updateScanUI(true);
  }
  $('fileClip').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; if (f) startClip(f); e.target.value = ''; });
  $('btnPlayClip').addEventListener('click', playVideo);
  function startPhoto(file) {
    stopSource(); scan.source = 'photo'; labelSource('Photo');
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var caps = [1920, 1280], r = null;
      for (var i = 0; i < caps.length; i++) {
        var s = Math.min(1, caps[i] / Math.max(img.naturalWidth, img.naturalHeight)), W = Math.round(img.naturalWidth * s), H = Math.round(img.naturalHeight * s);
        view.width = W; view.height = H; vctx.drawImage(img, 0, 0, W, H);
        r = processFrame(vctx.getImageData(0, 0, W, H).data, W, H, performance.now());
        if (r.packets.length || s === 1) break;
      }
      drawOverlay(r, view.width);
      if (!r.packets.length) scan.note = 'No readable pattern in this photo. Keep the whole dark stage in view and hold steady.';
      else if (!scan.receiver.done) scan.note = 'This photo holds one packet of ' + scan.receiver.blocks + '. An animated pattern needs a film clip.';
      URL.revokeObjectURL(url); updateScanUI(true);
    };
    img.onerror = function () { URL.revokeObjectURL(url); scan.note = 'That file could not be opened as a picture.'; updateScanUI(true); };
    img.src = url;
  }
  $('filePhoto').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; if (f) startPhoto(f); e.target.value = ''; });
  // Live camera is always offered. Inside a frame the browser usually blocks it, and the page says so.
  var standalone = false;
  try { standalone = window.top === window.self; } catch (e) { standalone = false; }
  {
    var liveBlocked = function () {
      if (scan.source !== 'live') return;
      stopSource();
      if (current === 'user') userBlocked();
      scan.note = standalone ? 'The camera could not be opened. Allow camera access, or film a clip instead.' : 'The camera is blocked while this page is shown inside another page. Open it in its own tab, or film a clip instead.';
      updateScanUI(true);
    };
    var startLive = function () {
      stopSource(); scan.source = 'live'; labelSource('Live camera');
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { liveBlocked(); return; }
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } })
        .then(function (stream) {
          if (scan.source !== 'live') { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
          scan.stream = stream; video.removeAttribute('src'); video.srcObject = stream; pumpVideo(); playVideo();
        })
        .catch(liveBlocked);
      updateScanUI(true);
    };
    $('srcLive').hidden = false;
    $('srcLive').addEventListener('click', startLive);
  }
  $('btnReset').addEventListener('click', function () {
    scan.receiver.reset(); scan.session = ''; scan.note = ''; scan.mapKey = ''; resetStats(); clearResult();
    scan.scanner.lock = null; scan.scanner.misses = 0;
    if (scan.source === 'clip') { try { video.currentTime = 0; } catch (e) { /* ignore */ } playVideo(); }
    updateScanUI(true);
  });
  function say(el, ok, good, bad) { note(el, ok ? good : bad); if (ok) setTimeout(function () { note(el, ''); }, 2500); }
  function copyText(text, el) {
    try { navigator.clipboard.writeText(text).then(function () { say(el, true, 'Copied.'); }, function () { say(el, false, '', 'Copy was blocked. Select the text and copy it by hand.'); }); }
    catch (e) { say(el, false, '', 'Copy was blocked. Select the text and copy it by hand.'); }
  }
  $('btnCopy').addEventListener('click', function () { copyText(scan.resultText, $('copyNote')); });
  function saveResult(el) {
    if (!downloads || !scan.resultBlob) return;
    downloads.save({ filename: scan.resultName, data: scan.resultBlob }).then(function () { say(el, true, 'Saved.'); })
      .catch(function (err) {
        if (err && err.code === 'declined') return;
        say(el, false, '', err && err.code === 'rejected_extension' ? 'This file type cannot be saved from here.' : 'The file could not be saved here.');
      });
  }
  $('btnSaveImg').addEventListener('click', function () { saveResult($('copyNote')); });

  // ================= USER =================
  // The view for the person receiving. It runs the same scanner as the Scan tab and shows none of the readings:
  //   1. the camera picture, until the four anchors are found
  //   2. then the picture fades away and leaves an aiming cross, with four marks that follow the anchors
  //   3. squares spread over the screen fill in as the message arrives
  //   4. the text or picture fades in
  var user = { view: $('userView'), ctx: $('userView').getContext('2d'), cam: 1, aim: 0, lastQuad: -1e9, last: 0, key: '', count: 0, order: [], lit: 0, done: false, pts: null, tAim: 0, tGrid: 0, tLit: 0, demo: false, bursts: [], tCatch: -1e9, h: null };
  function userShowStart(text, canCam) { $('ustartText').textContent = text; $('uCam').hidden = !canCam; $('ustart').hidden = false; $('ustatus').textContent = ''; }
  function userBlocked() {
    userShowStart(standalone ? 'The camera could not be opened. Allow camera access for this page and try again.' : 'The camera is blocked while this page is shown inside another page. Open it in its own tab to use your camera.', standalone);
  }
  // Clears the last message and gets ready for a new one.
  function userReset() {
    scan.receiver.reset(); scan.session = ''; scan.note = ''; scan.mapKey = ''; resetStats(); clearResult();
    scan.scanner.lock = null; scan.scanner.misses = 0; scan.scanner.acc = null;
    user.cam = 1; user.aim = 0; user.lastQuad = -1e9; user.key = ''; user.count = 0; user.lit = 0; user.done = false; user.pts = null; user.tAim = 0; user.tGrid = 0; user.tLit = 0; user.bursts = []; user.tCatch = -1e9; user.h = null; user.thrown = 0; $('ustage').setAttribute('data-bursts', 0);
    $('ugrid').textContent = ''; $('ugrid').classList.remove('gone'); $('ugrid').setAttribute('aria-valuenow', 0);
    $('uresult').classList.remove('show'); $('uresult').hidden = true; note($('uNote'), '');
  }
  function userBegin(kind) {
    userReset(); $('ustart').hidden = true;
    if (kind === 'sim') startSim(); else startLive();
  }
  // Opening the tab opens the camera, where the browser lets a page do that.
  function userEnter() {
    if (scan.source === 'live' && !user.done) { $('ustart').hidden = true; return; }
    stopSource(); userReset();
    if (standalone && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) userBegin('live'); else userBlocked();
  }
  $('uCam').addEventListener('click', function () { userBegin('live'); });
  $('uDemo').addEventListener('click', function () { userBegin('sim'); });
  $('uAgain').addEventListener('click', function () { var was = user.demo; userReset(); if (was) userBegin('sim'); else userEnter(); });
  $('uCopy').addEventListener('click', function () { copyText(scan.resultText, $('uNote')); });
  $('uSave').addEventListener('click', function () { saveResult($('uNote')); });
  // The progress squares. They are spread evenly over the whole screen, not packed in a row: the screen is cut into
  // a grid with more cells than squares, and the squares take cells at even steps through it. Three squares on a
  // 3 by 3 grid sit in cells 1, 5 and 9. A long message gets at most 64 squares, each standing for a run of blocks.
  function userSquares(rc) {
    var grid = $('ugrid'), N = Math.min(rc.blocks, 64), n = N === 1 ? 1 : Math.ceil(Math.sqrt(N)) + 1, i;
    var box = $('ustage'), cell = Math.min(box.clientWidth, box.clientHeight) * 0.84 / n, size = Math.max(8, Math.min(42, cell * 0.4));
    grid.textContent = ''; user.count = N; user.lit = 0; user.order = [];
    for (i = 0; i < N; i++) {
      var at = N === 1 ? 0 : Math.round(i * (n * n - 1) / (N - 1)), col = at % n, row = Math.floor(at / n), sq = document.createElement('span');
      sq.className = 'usq'; sq.style.width = sq.style.height = size + 'px';
      sq.style.left = (8 + 84 * (col + 0.5) / n) + '%'; sq.style.top = (8 + 84 * (row + 0.5) / n) + '%';
      grid.appendChild(sq); user.order.push(i);
    }
    // They light in a mixed-up order, the same each time for the same message.
    var seed = (rc.id || 1) * 2654435761 >>> 0;
    for (i = N - 1; i > 0; i--) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; var j = seed % (i + 1), t = user.order[i]; user.order[i] = user.order[j]; user.order[j] = t; }
  }
  function userDone() {
    user.done = true; user.demo = scan.source === 'sim';
    var text = $('uText'), img = $('uImg'), meta = $('uMeta'), isText = !scan.resultBlob;
    text.hidden = false; img.hidden = true; meta.hidden = true; $('uOpen').hidden = true; $('uCopy').hidden = !isText; $('uSave').hidden = !(scan.resultBlob && downloads);
    if (isText) {
      var t = scan.resultText || $('resultText').textContent;
      text.textContent = t; text.className = t.length > 220 ? 'long' : '';
      if (/^https?:\/\/[^\s]+$/.test(t.trim())) { $('uOpen').href = t.trim(); $('uOpen').hidden = false; } // a web address can be opened
    } else if (scan.resultUrl) {
      img.onload = function () { meta.textContent = $('resultMeta').textContent; meta.hidden = false; };
      img.onerror = function () { img.hidden = true; text.hidden = false; text.textContent = 'File received and checked. This browser cannot show this picture type.'; };
      img.src = scan.resultUrl; img.hidden = false; text.hidden = true;
    } else { text.textContent = 'File received and checked: ' + scan.resultName; text.className = ''; }
    $('uSave').textContent = scan.resultUrl ? 'Save picture' : 'Save file';
    $('ugrid').classList.add('gone'); $('uresult').hidden = false;
    requestAnimationFrame(function () { requestAnimationFrame(function () { $('uresult').classList.add('show'); }); });
    if (scan.source === 'live') stopSource(); // the camera is no longer needed
  }
  // Each time the scanner reads a pattern it has not read before, the view shows some of what it caught: about one
  // dot in three, in the
  // place and the colour the camera saw it. This is for show, so it does not need every dot, and a different third
  // is taken each time. They are kept as a "burst". userRender draws a burst flying outward from the pattern until
  // it is spread far wider than the pattern itself, while the dots stay their own small size, and fading.
  // A dot is looked for a little way round its spot, because when position carries data the dot sits to one side.
  function userCatch(r, rgba, W, H, now) {
    if (!r.points || now - user.tCatch < 260) return; // no more than four bursts a second
    var n = F.DOTS, reach = Math.max(1, Math.round(F.POS_SHIFT * r.scale) + 1), i, dx, dy, groups = {}, any = false;
    user.turn = ((user.turn || 0) + 1) % 3;
    for (i = user.turn; i < n; i += 3) {
      var px = Math.round(r.points.x[i]), py = Math.round(r.points.y[i]), best = 0, bx = px, by = py, bo = 0;
      if (px < reach || py < reach || px >= W - reach || py >= H - reach) continue;
      for (dy = -reach; dy <= reach; dy++) for (dx = -reach; dx <= reach; dx++) {
        var o = ((py + dy) * W + px + dx) * 4, v = Math.max(rgba[o], rgba[o + 1], rgba[o + 2]);
        if (v > best) { best = v; bx = px + dx; by = py + dy; bo = o; }
      }
      if (best < 70) continue; // an unlit dot: nothing to show
      // Shown at full brightness, in the hue the camera saw. Colours are rounded to a few steps, so dots of
      // nearly the same colour can be drawn together in one go.
      var k = 255 / best, css = 'rgb(' + Math.min(255, Math.round(rgba[bo] * k / 36) * 36) + ',' + Math.min(255, Math.round(rgba[bo + 1] * k / 36) * 36) + ',' + Math.min(255, Math.round(rgba[bo + 2] * k / 36) * 36) + ')';
      (groups[css] || (groups[css] = [])).push(bx, by); any = true;
    }
    if (!any) return;
    user.tCatch = now;
    user.bursts.push({ t: now, groups: groups, size: Math.max(1.4, F.POS_DOT_R * r.scale * 1.3) });
    user.thrown = (user.thrown || 0) + 1; $('ustage').setAttribute('data-bursts', user.thrown); // a count, for testing
    if (user.bursts.length > 4) user.bursts.shift();
  }
  // Draws the User view. Called for every animation frame while the tab is open, so the fades are smooth.
  function userRender(now) {
    var cv = user.view, ctx = user.ctx, cw = cv.clientWidth, ch = cv.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!cw || !ch) return;
    var W = Math.round(cw * dpr), H = Math.round(ch * dpr), dt = Math.min(100, now - (user.last || now)), i;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    user.last = now;
    var rc = scan.receiver, r = scan.source ? scan.last : null, live = !!scan.source && view.width > 0;
    if (r && r.quad) user.lastQuad = now;
    var got = rc.done && scan.shown, found = got || now - user.lastQuad < 900, K = rc.blocks || 0, rank = rc.done ? K : rc.rank || 0;
    // The scanner can finish in a fraction of a second, which is too quick to follow. So the view takes its own
    // time: each stage is shown for a moment before the next one starts, however fast the message arrived.
    if (!found) user.tAim = 0; else if (!user.tAim) user.tAim = now;
    var locked = found && now - user.tAim > 450; // the picture stays a moment after the pattern is found, then fades
    var camTo = user.done || locked ? 0 : 1, aimTo = locked && !user.done ? 1 : 0, ease = 1 - Math.exp(-dt / 260);
    if (reduceMotion) ease = 1;
    user.cam += (camTo - user.cam) * ease; user.aim += (aimTo - user.aim) * ease;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = '#0A1020'; ctx.fillRect(0, 0, W, H);
    // The camera picture fills the stage, cropped at the sides or at the top and bottom as needed.
    var sc = live ? Math.max(W / view.width, H / view.height) : 1, ox = live ? (W - view.width * sc) / 2 : 0, oy = live ? (H - view.height * sc) / 2 : 0;
    if (live && user.cam > 0.01 && !user.done) { ctx.globalAlpha = user.cam; ctx.drawImage(view, ox, oy, view.width * sc, view.height * sc); ctx.globalAlpha = 1; }
    // The four anchors as the camera sees them, gliding rather than jumping. Each new point is matched to the nearest
    // old one first, because the scanner does not always list the anchors in the same order.
    if (r && r.quad) {
      var fresh = r.quad.map(function (p) { return { x: ox + p.x * sc, y: oy + p.y * sc }; });
      if (!user.pts) user.pts = fresh;
      else {
        var used = [false, false, false, false], glide = Math.min(1, ease * 2.2);
        for (i = 0; i < 4; i++) {
          var bestJ = -1, bestD = 1e18;
          for (var j2 = 0; j2 < 4; j2++) { if (used[j2]) continue; var ddx = fresh[j2].x - user.pts[i].x, ddy = fresh[j2].y - user.pts[i].y, d2 = ddx * ddx + ddy * ddy; if (d2 < bestD) { bestD = d2; bestJ = j2; } }
          used[bestJ] = true;
          user.pts[i].x += (fresh[bestJ].x - user.pts[i].x) * glide; user.pts[i].y += (fresh[bestJ].y - user.pts[i].y) * glide;
        }
      }
    }
    // From the four anchors, the map from the pattern's own flat square to the screen. Everything in the aiming
    // frame is drawn through it, so the frame tilts and leans exactly as the pattern does in the camera.
    var hm = null, pt = [0, 0];
    if (user.pts) {
      // Put the corners in order round the middle, so they pair up with the pattern's corners.
      var mx0 = 0, my0 = 0; for (i = 0; i < 4; i++) { mx0 += user.pts[i].x / 4; my0 += user.pts[i].y / 4; }
      var ring = user.pts.slice().sort(function (p1, p2) { return Math.atan2(p1.y - my0, p1.x - mx0) - Math.atan2(p2.y - my0, p2.x - mx0); });
      hm = P.homography(P.ANCHORS, ring.map(function (p) { return [p.x, p.y]; }));
    }
    function at(x, y) { P.project(hm, x, y, pt); return pt; }
    function line(x0, y0, x1, y1) { var p0 = at(x0, y0), sx = p0[0], sy = p0[1], p1 = at(x1, y1); ctx.moveTo(sx, sy); ctx.lineTo(p1[0], p1[1]); }
    if (user.aim > 0.01) {
      var a = user.aim, cx = W / 2, cy = H / 2, u = Math.min(W, H), q, flash = Math.max(0, 1 - (now - user.tCatch) / 260); // the frame brightens for a moment on each catch
      if (hm) {
        var E = F.STAGE, arm = 0.34;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // the edge of the stage, faint
        ctx.strokeStyle = 'rgba(255,210,63,' + ((0.16 + 0.2 * flash) * a).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, u / 520);
        ctx.beginPath(); line(-E, -E, E, -E); line(E, -E, E, E); line(E, E, -E, E); line(-E, E, -E, -E); ctx.stroke();
        // a bracket at each corner of the stage
        ctx.strokeStyle = 'rgba(255,210,63,' + (Math.min(1, 0.85 + 0.15 * flash) * a).toFixed(3) + ')'; ctx.lineWidth = Math.max(2, u / 240) * (1 + 0.5 * flash);
        ctx.beginPath();
        for (q = 0; q < 4; q++) { var gx = q === 0 || q === 3 ? -1 : 1, gy = q < 2 ? -1 : 1; line(gx * (E - arm), gy * E, gx * E, gy * E); line(gx * E, gy * E, gx * E, gy * (E - arm)); }
        ctx.stroke();
        // the cross, lying on the pattern: four short lines with a gap between them, and a point in the middle
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.9 * a).toFixed(3) + ')'; ctx.lineWidth = Math.max(1.5, u / 340);
        ctx.beginPath(); line(0.1, 0, 0.36, 0); line(-0.1, 0, -0.36, 0); line(0, 0.1, 0, 0.36); line(0, -0.1, 0, -0.36); ctx.stroke();
        var mid = at(0, 0); ctx.fillStyle = 'rgba(255,255,255,' + (0.9 * a).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(mid[0], mid[1], Math.max(1.5, u / 300), 0, TAU); ctx.fill();
      }
      // A thin ring in the middle of the screen: bring the cross into it.
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.38 * a).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, u / 520);
      ctx.beginPath(); ctx.arc(cx, cy, u * 0.045, 0, TAU); ctx.stroke();
    }
    // What the camera caught. Each burst starts on the pattern, where the dots really are, and flies outward from
    // its middle until it is spread to almost three times the pattern's width, well past the edges of the screen.
    // Only the spacing grows. The dots keep their own small size. Then it is gone.
    if (user.bursts.length && !user.done) {
      var keep = [], cxp = W / 2, cyp = H / 2, life = reduceMotion ? 300 : 950;
      if (hm) { var c0 = at(0, 0); cxp = c0[0]; cyp = c0[1]; }
      ctx.globalCompositeOperation = 'lighter';
      for (var bi = 0; bi < user.bursts.length; bi++) {
        var B = user.bursts[bi], age = (now - B.t) / life;
        if (age >= 1) continue;
        keep.push(B);
        var wide = reduceMotion ? 1 : 1 + 1.9 * (1 - Math.pow(1 - age, 2.4)), rad = Math.max(1.5, B.size * sc); // quick at first, then easing off
        ctx.globalAlpha = Math.pow(1 - age, 1.3);
        for (var css in B.groups) {
          var g2 = B.groups[css];
          ctx.fillStyle = css; ctx.beginPath();
          for (i = 0; i < g2.length; i += 2) {
            var sx2 = cxp + (ox + g2[i] * sc - cxp) * wide, sy2 = cyp + (oy + g2[i + 1] * sc - cyp) * wide;
            if (sx2 < -rad || sy2 < -rad || sx2 > W + rad || sy2 > H + rad) continue; // flown off the screen
            ctx.moveTo(sx2 + rad, sy2); ctx.arc(sx2, sy2, rad, 0, TAU);
          }
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      user.bursts = keep;
    }
    if (user.done || !scan.source) return;
    // The squares appear once the cross is showing. Then they light one after another, never faster than the eye
    // can follow, until as many are lit as the share of the message that has arrived.
    var key = K ? rc.id + ':' + rc.len + ':' + rc.block : '';
    if (key !== user.key && (!K || (user.aim > 0.85 && now - user.tAim > 1350))) { // the cross is shown on its own for a moment first
      user.key = key; user.tGrid = now; user.tLit = now + 450;
      if (K) userSquares(rc); else { $('ugrid').textContent = ''; user.count = 0; user.lit = 0; }
    }
    if (user.count && user.key === key) {
      var want = rc.done ? user.count : Math.min(user.count, Math.floor(user.count * rank / K + 1e-9)), gap = Math.max(45, Math.min(260, 900 / user.count));
      if (user.lit > want) { user.lit = want; for (i = 0; i < user.count; i++) $('ugrid').children[user.order[i]].classList.toggle('on', i < want); }
      if (user.lit < want && now - user.tLit > gap) {
        $('ugrid').children[user.order[user.lit]].classList.add('on');
        user.lit++; user.tLit = now; $('ugrid').setAttribute('aria-valuenow', Math.round(100 * user.lit / user.count));
      }
      // When every square is lit and has been seen for a moment, the message fades in.
      if (got && user.lit === user.count && now - user.tLit > 700) { userDone(); $('ustatus').textContent = ''; return; }
    }
    var status = !live || !scan.last ? 'Starting the camera.' : got ? '' : !found ? (K ? 'Lost the pattern. Point at it again.' : 'Point the camera at the pattern. Keep all four corner rings in view.') : !K ? 'Found it. Hold steady.' : 'Receiving. ' + rank + ' of ' + K + '.';
    if ($('ustatus').textContent !== status) $('ustatus').textContent = status;
  }
  // ================= HOW =================
  function coreSource() { return $('core-src').textContent.trim(); }
  $('codeBox').addEventListener('toggle', function () { if (this.open && !$('codePre').textContent) $('codePre').textContent = coreSource(); });
  $('btnCopyCode').addEventListener('click', function () { copyText(coreSource(), $('codeNote')); });
  $('btnSaveCode').addEventListener('click', function () {
    if (!downloads) return;
    downloads.save({ filename: 'pollen-core.txt', data: coreSource() }).then(function () { say($('codeNote'), true, 'Saved.'); })
      .catch(function (err) { if (!err || err.code !== 'declined') say($('codeNote'), false, '', 'The file could not be saved here.'); });
  });

  // ================= ROUTING AND LOOP =================
  function route() {
    var h = (location.hash || '#make').slice(1);
    if (['make', 'scan', 'user', 'how'].indexOf(h) < 0) h = 'make';
    var was = current;
    current = h;
    ['make', 'scan', 'user', 'how'].forEach(function (n) { $('view-' + n).hidden = n !== h; });
    Array.prototype.forEach.call(document.querySelectorAll('.tabs a'), function (a) {
      if (a.getAttribute('data-tab') === h) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (was === 'user' && h !== 'user' && scan.source === 'live') stopSource(); // leaving the User tab closes its camera
    if (h === 'scan') { if (!scan.source) { scan.auto = true; startSim(); } scan.mapKey = ''; updateScanUI(true); }
    else if (h === 'user') userEnter();
    else if (scan.source === 'clip' || scan.source === 'live') stopSource();
    if (h === 'make') sizePattern();
  }
  window.addEventListener('hashchange', route);
  function loop(now) {
    requestAnimationFrame(loop);
    var showMake = current === 'make' || make.large, simOn = (current === 'scan' || current === 'user') && scan.source === 'sim';
    if (make.sender && (showMake || simOn)) {
      advance(now);
      if (showMake) drawPattern(pctx, Math.min(pcanvas.width, pcanvas.height), make, pcanvas.width, pcanvas.height);
      if (simOn) simStep(now);
    }
    if (current === 'user') userRender(now);
  }
  // Saving a file: make a link to the data and click it.
  downloads = {
    save: function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data]), a = document.createElement('a'), url = URL.createObjectURL(blob);
      a.href = url; a.download = o.filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      return Promise.resolve({ status: 'saved' });
    }
  };
  $('btnSaveCode').hidden = false;
  // Prepare the scanner's tables in small pieces so the page stays smooth.
  (function warm() { if (!P.warmTables(12)) setTimeout(warm, 25); })();
  rebuild();
  route();
  sizePattern();
  requestAnimationFrame(loop);
})();
