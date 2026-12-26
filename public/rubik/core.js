/* Phần logic thuần (không đụng tới DOM): nhận màu, kiểm tra cube, mô tả nước xoay.
   Cube luôn được cầm: vàng trước (F), xanh lá trên (U), đỏ phải (R),
   cam trái (L), trắng sau (B), xanh dương dưới (D). */
(function (root) {
  'use strict';
  var FACES = ['U', 'R', 'F', 'D', 'L', 'B']; // thứ tự mặt trong chuỗi 54 ô của cubejs
  var COLORS = {
    U: { name: 'xanh lá', hex: '#1f9a3c' },
    R: { name: 'đỏ', hex: '#c8161d' },
    F: { name: 'vàng', hex: '#ffd500' },
    D: { name: 'xanh dương', hex: '#1236a0' },
    L: { name: 'cam', hex: '#ff7a00' },
    B: { name: 'trắng', hex: '#f4f4f2' }
  };

  function hexToRgb(h) {
    return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); });
  }

  function toLab(rgb) {
    var c = rgb.map(function (v) {
      v /= 255;
      return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
    });
    var xyz = [
      (0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.9505,
      0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2],
      (0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.089
    ].map(function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; });
    return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])];
  }

  // Độ sáng chỉ tính nửa trọng số để bóng đổ ít ảnh hưởng.
  function dist(a, b) {
    return Math.hypot((a[0] - b[0]) * 0.5, a[1] - b[1], a[2] - b[2]);
  }

  function mean(list) {
    return [0, 1, 2].map(function (i) {
      return list.reduce(function (s, x) { return s + x[i]; }, 0) / list.length;
    });
  }

  function defaultRefs() {
    var r = {};
    FACES.forEach(function (f) { r[f] = toLab(hexToRgb(COLORS[f].hex)); });
    return r;
  }

  function nearest(lab, refs) {
    return FACES.reduce(function (best, f) {
      return dist(lab, refs[f]) < dist(lab, refs[best]) ? f : best;
    }, 'U');
  }

  // Thuật toán Hungary: chọn cột cho từng hàng sao cho tổng chi phí nhỏ nhất.
  function assign(cost) {
    var n = cost.length, u = Array(n + 1).fill(0), v = Array(n + 1).fill(0);
    var p = Array(n + 1).fill(0), way = Array(n + 1).fill(0), i, j;
    for (i = 1; i <= n; i++) {
      p[0] = i;
      var j0 = 0, minv = Array(n + 1).fill(Infinity), used = Array(n + 1).fill(false);
      do {
        used[j0] = true;
        var i0 = p[j0], delta = Infinity, j1 = 0;
        for (j = 1; j <= n; j++) {
          if (used[j]) continue;
          var cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (j = 0; j <= n; j++) {
          if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);
      do { var j2 = way[j0]; p[j0] = p[j2]; j0 = j2; } while (j0);
    }
    var out = [];
    for (j = 1; j <= n; j++) out[p[j] - 1] = j - 1;
    return out;
  }

  // Màu chuẩn học từ chính cube này. Bỏ qua tâm trắng vì thường in logo.
  function learnRefs(samples, faces) {
    var refs = defaultRefs(), groups = {};
    FACES.forEach(function (f) {
      (samples[f] || []).forEach(function (lab, i) {
        if (f === 'B' && i === 4) return;
        var c = faces[f][i];
        (groups[c] = groups[c] || []).push(lab);
      });
    });
    Object.keys(groups).forEach(function (c) { refs[c] = mean(groups[c]); });
    return refs;
  }

  // samples: {U:[9 lab], ...} -> {U:'9 ký tự', ...}, mỗi màu đúng 9 ô.
  function classify(samples) {
    var cells = [], refs = {}, faces;
    FACES.forEach(function (f) {
      refs[f] = samples[f][4];
      samples[f].forEach(function (lab, i) { if (i !== 4) cells.push({ f: f, i: i, lab: lab }); });
    });
    var whiteness = function (l) { return 0.5 * l[0] - Math.hypot(l[1], l[2]); };
    refs.B = mean(cells.map(function (c) { return c.lab; })
      .sort(function (a, b) { return whiteness(b) - whiteness(a); }).slice(0, 6));

    for (var round = 0; round < 3; round++) {
      var slots = assign(cells.map(function (c) {
        var row = [];
        FACES.forEach(function (f) {
          var d = dist(c.lab, refs[f]);
          for (var k = 0; k < 8; k++) row.push(d);
        });
        return row;
      }));
      var grid = {};
      FACES.forEach(function (f) { grid[f] = Array(9).fill(f); });
      cells.forEach(function (c, n) { grid[c.f][c.i] = FACES[Math.floor(slots[n] / 8)]; });
      faces = {};
      FACES.forEach(function (f) { faces[f] = grid[f].join(''); });
      refs = learnRefs(samples, faces);
    }
    return faces;
  }

  function join(faces) { return FACES.map(function (f) { return faces[f]; }).join(''); }

  function isPermutation(a) { return new Set(a).size === a.length; }

  // Trả về null nếu cube hợp lệ, ngược lại là câu giải thích lỗi.
  function validate(str, Cube) {
    var i, sum = function (a) { return a.reduce(function (x, y) { return x + y; }, 0); };
    for (i = 0; i < 6; i++) {
      var n = str.split(FACES[i]).length - 1;
      if (n !== 9) return 'Màu ' + COLORS[FACES[i]].name + ' đang có ' + n + ' ô, phải đúng 9 ô.';
    }
    var c = Cube.fromString(str);
    if (c.asString() !== str || !isPermutation(c.cp) || !isPermutation(c.ep)) {
      return 'Có mảnh mang cặp màu không tồn tại. Thường do nhận nhầm một ô (hay gặp nhất là đỏ và cam).';
    }
    if (sum(c.co) % 3 || sum(c.eo) % 2 || c.cornerParity() !== c.edgeParity()) {
      return 'Các ô màu này không thể giải được. Hãy so lại từng ô. Nếu đúng hết thì cube từng bị tháo ra và lắp sai.';
    }
    return null;
  }

  function rotate(face) {
    return [6, 3, 0, 7, 4, 1, 8, 5, 2].map(function (i) { return face[i]; }).join('');
  }

  // Người dùng có thể chụp một mặt bị nghiêng 90/180 độ. Thử mọi hướng,
  // chỉ sửa khi có đúng một kết quả hợp lệ.
  function repairRotation(faces, Cube) {
    var opts = FACES.map(function (f) {
      var a = [faces[f]];
      for (var k = 0; k < 3; k++) a.push(rotate(a[k]));
      return a;
    });
    var found = {};
    for (var n = 0; n < 4096; n++) {
      var parts = opts.map(function (o, i) { return o[(n >> (2 * i)) & 3]; });
      var s = parts.join('');
      if (!found[s] && validate(s, Cube) === null) found[s] = parts;
    }
    var keys = Object.keys(found);
    if (keys.length !== 1) return null;
    var out = {};
    FACES.forEach(function (f, i) { out[f] = found[keys[0]][i]; });
    return out;
  }

  // Chuyển ký hiệu thành hướng nhìn thấy trên màn hình.
  // mirrored = true khi dùng camera trước (hình lật như soi gương).
  function describe(move, mirrored) {
    var f = move[0], twice = move[1] === '2', rev = move[1] === "'";
    var flip = { left: 'right', right: 'left', cw: 'ccw', ccw: 'cw', up: 'down', down: 'up' };
    var lane = { U: 'top', D: 'bottom', L: 'left', R: 'right', F: 'front', B: 'back' }[f];
    var dir = { U: 'left', D: 'right', L: 'down', R: 'up', F: 'cw', B: 'ccw' }[f];
    if (rev) dir = flip[dir];
    var seenDir = mirrored && !/up|down/.test(dir) ? flip[dir] : dir;
    var seenLane = mirrored && flip[lane] ? flip[lane] : lane;
    var laneText = {
      top: 'Hàng trên', bottom: 'Hàng dưới', left: 'Cột trái', right: 'Cột phải',
      front: 'Cả mặt trước', back: 'Lớp phía sau'
    }[seenLane];
    var dirText = {
      left: 'đẩy sang trái', right: 'đẩy sang phải', up: 'đẩy lên', down: 'kéo xuống',
      cw: 'xoay theo chiều kim đồng hồ', ccw: 'xoay ngược chiều kim đồng hồ'
    }[seenDir];
    // lane/dir là hướng thật để vẽ; lớp hình được CSS lật cùng video.
    return { lane: lane, dir: dir, twice: twice, text: laneText + ': ' + dirText + (twice ? ', 2 lần' : '') };
  }

  function inverse(move) {
    return move[1] === '2' ? move : move[1] === "'" ? move[0] : move + "'";
  }

  // So mặt đang thấy với một trạng thái mong đợi ('?' là ô bị che). Mọi ô phân biệt
  // hai trạng thái mà thấy được phải khớp, và phải thấy ít nhất 2 ô như vậy.
  function matches(seen, target, other) {
    var wrong = 0, keys = 0, keysSeen = 0;
    for (var i = 0; i < 9; i++) {
      if (i === 4) continue;
      var key = target[i] !== other[i];
      if (key) keys++;
      if (seen[i] === '?') continue;
      if (key) keysSeen++;
      if (seen[i] !== target[i]) { if (key) return false; wrong++; }
    }
    return keysSeen >= Math.min(2, Math.max(1, keys)) && wrong <= 1;
  }

  function mismatch(seen, target) {
    var n = 0;
    for (var i = 0; i < 9; i++) if (i !== 4 && seen[i] !== '?' && seen[i] !== target[i]) n++;
    return n;
  }

  function faceOf(str, f) { var i = FACES.indexOf(f) * 9; return str.slice(i, i + 9); }

  // Mọi trạng thái có thể tới sau tối đa `depth` nước xoay nhầm, kèm chuỗi ngắn nhất.
  function mistakes(str, depth, Cube) {
    var known = {}, layer = [{ str: str, path: [] }], all = [];
    known[str] = true;
    for (var d = 0; d < depth; d++) {
      var next = [];
      layer.forEach(function (n) {
        FACES.forEach(function (f) {
          if (n.path.length && n.path[n.path.length - 1][0] === f) return;
          var c = Cube.fromString(n.str);
          ['', '2', "'"].forEach(function (s) {
            c.move(f);
            var t = c.asString();
            if (known[t]) return;
            known[t] = true;
            next.push({ str: t, path: n.path.concat(f + s) });
          });
        });
      });
      all = all.concat(next); layer = next;
    }
    return all;
  }

  // seen: {F: '9 ký tự', R: ...}. Trả về {found} nếu chỉ còn một khả năng,
  // {found: null, left: số khả năng} nếu cần xem thêm mặt khác.
  function diagnose(seen, candidates) {
    var ranked = candidates.map(function (c) {
      var worst = 0, total = 0;
      Object.keys(seen).forEach(function (f) {
        var m = mismatch(seen[f], faceOf(c.str, f));
        worst = Math.max(worst, m); total += m;
      });
      return { c: c, worst: worst, total: total };
    }).filter(function (r) { return r.worst <= 1; }).sort(function (a, b) { return a.total - b.total; });
    if (!ranked.length) return { found: null, left: 0 };
    var sure = ranked.length === 1 || ranked[1].total >= ranked[0].total + 2;
    return { found: sure ? ranked[0].c : null, left: ranked.length };
  }

  // Số góc phần tư còn thiếu để từ nước đã xoay `done` thành nước `want` (cùng một mặt).
  function remaining(done, want) {
    var n = function (m) { return m[1] === '2' ? 2 : m[1] ? 3 : 1; };
    return want[0] + ['', '', '2', "'"][(n(want) - n(done) + 4) % 4];
  }

  /* Tìm mặt cube trong khung hình RGBA:
     1. gom các mảng màu tươi, giữ lại mảng có dạng hình vuông (nhãn dán);
     2. ghép chúng thành lưới 3x3, chịu được cube nghiêng và tầng xoay lệch;
     3. ô không có nhãn phải là nhựa trắng, nếu không (ngón tay che) thì bỏ khung hình.
     Trả về {o, u, v, cells}: tâm ô giữa, vector sang phải, vector xuống dưới
     (đơn vị pixel) và 9 màu RGB; hoặc null. */
  function vivid(r, g, b) {
    var hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
    return d > 30 && d > hi * 0.34;
  }

  function findStickers(data, w, h) {
    var seen = new Uint8Array(w * h), stack = new Int32Array(w * h), out = [];
    var least = Math.min(w, h), minSide = least * 0.03, maxSide = least * 0.3;
    for (var start = 0; start < w * h; start++) {
      if (seen[start]) continue;
      var q = start * 4;
      if (!vivid(data[q], data[q + 1], data[q + 2])) { seen[start] = 1; continue; }
      var top = 0, n = 0, sr = 0, sg = 0, sb = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      stack[top++] = start; seen[start] = 1;
      while (top) {
        var i = stack[--top], x = i % w, y = (i - x) / w, o = i * 4;
        n++; sr += data[o]; sg += data[o + 1]; sb += data[o + 2];
        sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
        for (var k = 0; k < 4; k++) {
          var nx = x + (k === 0) - (k === 1), ny = y + (k === 2) - (k === 3), j = ny * w + nx;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[j]) continue;
          var c = j * 4;
          if (!vivid(data[c], data[c + 1], data[c + 2])) continue;
          if (Math.abs(data[c] - sr / n) + Math.abs(data[c + 1] - sg / n) + Math.abs(data[c + 2] - sb / n) > 75) continue;
          seen[j] = 1; stack[top++] = j;
        }
      }
      if (n < minSide * minSide || n > maxSide * maxSide) continue;
      var mx = sx / n, my = sy / n;
      var vx = sxx / n - mx * mx + 1 / 12, vy = syy / n - my * my + 1 / 12, vxy = sxy / n - mx * my;
      var det = Math.sqrt(Math.max(1e-6, vx * vy - vxy * vxy)), half = (vx + vy) / 2;
      var fill = n / (12 * det), spread = Math.sqrt(Math.max(0, half * half - det * det));
      // Hình vuông đặc có fill = 1; hình dài hoặc lồi lõm bị loại.
      if (fill < 0.86 || fill > 1.1 || (half + spread) / (half - spread) > 2.2) continue;
      out.push({ x: mx, y: my, a: Math.sqrt(n), rgb: [sr / n, sg / n, sb / n] });
    }
    return out;
  }

  // Bình phương tối thiểu cho p = o + c*u + r*v.
  function fitGrid(cells) {
    var m = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    cells.forEach(function (e) {
      var t = [1, e.c, e.r];
      for (var i = 0; i < 3; i++) {
        for (var j = 0; j < 3; j++) m[i][j] += t[i] * t[j];
        m[i][3] += t[i] * e.b.x; m[i][4] += t[i] * e.b.y;
      }
    });
    for (var i = 0; i < 3; i++) {
      var piv = i;
      for (var r = i; r < 3; r++) if (Math.abs(m[r][i]) > Math.abs(m[piv][i])) piv = r;
      if (Math.abs(m[piv][i]) < 1e-6) return null;
      var tmp = m[i]; m[i] = m[piv]; m[piv] = tmp;
      for (r = 0; r < 3; r++) {
        if (r === i) continue;
        var f = m[r][i] / m[i][i];
        for (var k = i; k < 5; k++) m[r][k] -= f * m[i][k];
      }
    }
    var get = function (n) { return [m[n][3] / m[n][n], m[n][4] / m[n][n]]; };
    return { o: get(0), u: get(1), v: get(2) };
  }

  // Các ô không có nhãn trong cửa sổ 3x3 này có phải nhựa trắng của cube không?
  // So với viền nhựa quanh các nhãn đã thấy. Trả về độ lệch, Infinity nếu không phải.
  function blankCost(data, w, h, inside, c0, r0, ux, uy) {
    var len = Math.hypot(ux, uy), dot = len * 0.05, edge = [], filled = {}, cost = 0, count = 0;
    var at = function (x, y) { return patch(data, w, h, x, y, dot); };
    var tone = function (c) { var t = c[0] + c[1] + c[2] + 1; return [c[0] / t, c[1] / t, c[2] / t, t]; };
    inside.forEach(function (e) {
      filled[(e.r - r0) * 3 + e.c - c0] = true;
      [[ux, uy], [-ux, -uy], [-uy, ux], [uy, -ux]].forEach(function (d) {
        var c = at(e.b.x + d[0] * 0.45, e.b.y + d[1] * 0.45);
        if (c && !vivid(c[0], c[1], c[2])) edge.push(tone(c));
      });
    });
    if (edge.length < 4) return Infinity;
    var ref = [0, 1, 2, 3].map(function (k) {
      return edge.map(function (t) { return t[k]; }).sort(function (a, b) { return a - b; })[edge.length >> 1];
    });
    // Gốc lưới: trung bình các nhãn đã thấy, trừ vị trí của chúng.
    var ox = 0, oy = 0;
    inside.forEach(function (e) {
      ox += (e.b.x - e.c * ux + e.r * uy) / inside.length;
      oy += (e.b.y - e.c * uy - e.r * ux) / inside.length;
    });
    for (var i = 0; i < 9; i++) {
      if (filled[i] || i === 4) continue; // ô giữa có thể in logo
      var c = i % 3 + c0, q = Math.floor(i / 3) + r0;
      for (var k = 0; k < 5; k++) {
        var a = c + (k === 1 ? 0.27 : k === 2 ? -0.27 : 0), b = q + (k === 3 ? 0.27 : k === 4 ? -0.27 : 0);
        var p = at(ox + a * ux - b * uy, oy + a * uy + b * ux);
        if (!p || vivid(p[0], p[1], p[2])) return Infinity;
        var t = tone(p), light = t[3] / ref[3];
        var tint = Math.hypot(t[0] - ref[0], t[1] - ref[1], t[2] - ref[2]);
        if (light < 0.62 || light > 1.5 || tint > 0.06) return Infinity;
        cost += tint * 10 + Math.abs(Math.log(light)); count++;
      }
    }
    return count ? cost / count : 0;
  }

  // expected: các mặt có thể đang thấy khi hướng dẫn xoay. Nhờ biết trước màu,
  // vẫn định vị được khi thiếu hàng/cột hoặc bị ngón tay che vài ô (ô che là null).
  // centre: màu tâm đang cần, dùng để chọn khi có nhiều cách đặt lưới.
  function locate(data, w, h, expected, centre, refs) {
    var defaults = refs || defaultRefs(), rivals = [];
    var blobs = findStickers(data, w, h), best = null;
    if (blobs.length > 80) blobs = blobs.sort(function (a, b) { return b.a - a.a; }).slice(0, 80);
    blobs.forEach(function (b) { b.face = nearest(toLab(b.rgb), defaults); });
    blobs.forEach(function (p) {
      blobs.forEach(function (q) {
        var ux = q.x - p.x, uy = q.y - p.y, len = Math.hypot(ux, uy), a = (p.a + q.a) / 2;
        // Chỉ xét hai nhãn kề nhau theo chiều ngang hoặc dọc, nghiêng tối đa 35 độ.
        if (Math.abs(p.a - q.a) > a * 0.25 || len < a * 1.02 || len > a * 1.7) return;
        if (uy > 0 && uy > Math.abs(ux) * 1.43) { var t = ux; ux = uy; uy = -t; } // dọc -> ngang
        else if (!(ux > 0 && ux > Math.abs(uy) * 1.43)) return;
        var at = {};
        blobs.forEach(function (b) {
          if (Math.abs(b.a - a) > a * 0.3) return;
          var dx = b.x - p.x, dy = b.y - p.y, l2 = len * len;
          var c = (dx * ux + dy * uy) / l2, r = (-dx * uy + dy * ux) / l2;
          var ci = Math.round(c), ri = Math.round(r), e = Math.hypot(c - ci, r - ri);
          if (Math.abs(ci) > 2 || Math.abs(ri) > 2 || e > 0.32) return;
          var key = ci + ',' + ri;
          if (!at[key] || at[key].e > e) at[key] = { c: ci, r: ri, b: b, e: e };
        });
        var all = Object.keys(at).map(function (k) { return at[k]; });
        for (var c0 = -2; c0 <= 0; c0++) for (var r0 = -2; r0 <= 0; r0++) {
          var inside = all.filter(function (e) { return e.c >= c0 && e.c < c0 + 3 && e.r >= r0 && e.r < r0 + 3; });
          var spans = [c0, c0 + 2].every(function (v) { return inside.some(function (e) { return e.c === v; }); }) &&
            [r0, r0 + 2].every(function (v) { return inside.some(function (e) { return e.r === v; }); });
          var known = (expected || []).some(function (face) {
            var coloured = 9 - (face.split('B').length - 1);
            return (inside.length === coloured || inside.length >= 4) && inside.every(function (e) {
              return face[(e.r - r0) * 3 + e.c - c0] === e.b.face;
            });
          });
          if (inside.length < 3) continue;
          var blank = 0;
          if (!(inside.length >= 4 && spans) && !known) {
            blank = blankCost(data, w, h, inside, c0, r0, ux, uy);
            if (blank === Infinity) continue;
          }
          var err = inside.reduce(function (s, e) { return s + e.e; }, 0) / inside.length;
          var score = inside.length - err * 3 + (known ? 2 : 0) - blank * 3;
          var mid = inside.filter(function (e) { return e.c === c0 + 1 && e.r === r0 + 1; })[0];
          if (centre && (mid ? mid.b.face : 'B') === centre) score += 1;
          var place = inside[0].b, gx = c0 + 1 - inside[0].c, gy = r0 + 1 - inside[0].r;
          rivals.push({ score: score, x: place.x + gx * ux - gy * uy, y: place.y + gx * uy + gy * ux });
          if (!best || score > best.score) {
            best = { score: score, a: a, known: known, u: [ux, uy], cells: inside.map(function (e) { return { c: e.c - c0 - 1, r: e.r - r0 - 1, b: e.b }; }) };
          }
        }
      });
    });
    var fit = best && fitGrid(best.cells);
    if (!best) return null;
    // Hai cách đặt lưới gần ngang điểm: chưa chắc thì chờ khung hình sau.
    var mine = rivals.filter(function (r) { return r.score === best.score; })[0];
    if (rivals.some(function (r) {
      return best.score - r.score < 0.4 && Math.hypot(r.x - mine.x, r.y - mine.y) > best.a * 0.6;
    })) return null;
    if (!fit) { // các nhãn thẳng hàng: suy ra trục còn lại từ góc vuông
      var e0 = best.cells[0], bu = best.u, bv = [-bu[1], bu[0]];
      fit = { u: bu, v: bv, o: [e0.b.x - e0.c * bu[0] - e0.r * bv[0], e0.b.y - e0.c * bu[1] - e0.r * bv[1]] };
    }
    var cells = Array(9).fill(null);
    best.cells.forEach(function (e) { cells[(e.r + 1) * 3 + e.c + 1] = e.b.rgb; });
    for (var i = 0; i < 9; i++) {
      if (cells[i]) continue;
      var cx = fit.o[0] + (i % 3 - 1) * fit.u[0] + (Math.floor(i / 3) - 1) * fit.v[0];
      var cy = fit.o[1] + (i % 3 - 1) * fit.u[1] + (Math.floor(i / 3) - 1) * fit.v[1];
      var rgb = patch(data, w, h, cx, cy, best.a * 0.25);
      if (!rgb) { if (best.known) continue; return null; }
      if (i !== 4 && (vivid(rgb[0], rgb[1], rgb[2]) || Math.max(rgb[0], rgb[1], rgb[2]) < 70)) {
        if (best.known) continue;
        return null;
      }
      cells[i] = rgb;
    }
    return { o: fit.o, u: fit.u, v: fit.v, cells: cells, whiteCentre: !best.cells.some(function (e) { return !e.c && !e.r; }) };
  }

  // Trung vị từng kênh màu trong ô vuông tâm (cx, cy).
  function patch(data, w, h, cx, cy, reach) {
    var ch = [[], [], []];
    for (var y = Math.round(cy - reach); y <= cy + reach; y++) for (var x = Math.round(cx - reach); x <= cx + reach; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      for (var k = 0; k < 3; k++) ch[k].push(data[(y * w + x) * 4 + k]);
    }
    if (!ch[0].length) return null;
    return ch.map(function (l) { return l.sort(function (p, q) { return p - q; })[l.length >> 1]; });
  }

  var api = {
    locate: locate, patch: patch, FACES: FACES, COLORS: COLORS, toLab: toLab, nearest: nearest, defaultRefs: defaultRefs,
    learnRefs: learnRefs, classify: classify, join: join, validate: validate, rotate: rotate,
    repairRotation: repairRotation, describe: describe, inverse: inverse, matches: matches,
    mismatch: mismatch,
    faceOf: faceOf, mistakes: mistakes, diagnose: diagnose, remaining: remaining
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RubikCore = api;
})(this);
