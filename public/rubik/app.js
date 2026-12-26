(function () {
  'use strict';
  var C = window.RubikCore, Cube = window.Cube;
  var $ = function (id) { return document.getElementById(id); };

  // Mặt cần quét, mặt nằm phía trên/dưới khung và cách đưa cube tới đó.
  var SCANS = [
    { f: 'F', top: 'U', bottom: 'D', hint: 'Cầm cube sao cho tâm vàng hướng vào camera, tâm xanh lá ở trên.' },
    { f: 'R', top: 'U', bottom: 'D', hint: 'Giữ xanh lá ở trên. Quay cả cube để tâm đỏ hướng vào camera.' },
    { f: 'B', top: 'U', bottom: 'D', hint: 'Giữ xanh lá ở trên. Quay tiếp cùng chiều tới tâm trắng (có thể có logo).' },
    { f: 'L', top: 'U', bottom: 'D', hint: 'Giữ xanh lá ở trên. Quay tiếp cùng chiều tới tâm cam.' },
    { f: 'U', top: 'B', bottom: 'F', hint: 'Quay về tâm vàng, rồi ngả cube cho mặt trên hướng vào camera. Vàng nằm phía dưới.' },
    { f: 'D', top: 'F', bottom: 'B', hint: 'Quay về tâm vàng, rồi ngả cube cho mặt đáy hướng vào camera. Vàng nằm phía trên.' }
  ];
  var HOLD_MS = 450;   // mặt trước phải khớp liên tục chừng này mới tính là đã xoay
  var SCAN_MS = 700;   // giữ yên chừng này thì tự nhận mặt
  var LOST_MS = 3500;  // không khớp lâu chừng này thì nhắc người dùng

  var stream = null, facing = 'environment', mode = 'start';
  var samples, faces, refs, scanIndex, paint = 'F';
  var states = [], moves = [], step = 0, matchSince = 0, knownSince = 0;
  var pose = null, poseAt = 0, still = null; // vị trí cube đang bám và chuỗi khung hình đứng yên
  var worker = null, solverReady = false;
  var pixels = document.createElement('canvas');
  var ctx = pixels.getContext('2d', { willReadFrequently: true });

  function reset() {
    samples = {}; faces = {}; refs = C.defaultRefs(); scanIndex = 0;
    C.FACES.forEach(function (f) { faces[f] = f.repeat(9); });
  }

  function show(name) {
    mode = name;
    ['start', 'scan', 'review', 'guide', 'done'].forEach(function (id) { $(id).hidden = id !== name; });
    document.body.classList.toggle('nocam', !stream || name === 'review');
    $('switchCam').hidden = !stream;
    $('edgeTop').textContent = $('edgeBottom').textContent = '';
    $('overlay').innerHTML = '';
    layout();
  }

  /* ---------- Camera ---------- */
  function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('Trình duyệt chặn camera. Trang phải được mở bằng https:// hoặc localhost.'));
    }
    closeCamera();
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
    }).then(function (s) {
      stream = s;
      var got = s.getVideoTracks()[0].getSettings().facingMode;
      // Webcam máy tính không báo hướng: coi như camera trước.
      facing = got === 'environment' ? 'environment' : 'user';
      $('view').classList.toggle('mirrored', facing === 'user');
      $('video').srcObject = s;
      if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(function () {});
      return $('video').play();
    });
  }

  function closeCamera() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
  }

  function cameraMessage(e) {
    if (e.name === 'NotAllowedError') return 'Không dùng được camera. Nếu đang mở trong app Claude, hãy chép link và dán vào Safari hoặc Chrome. Nếu đã ở trong trình duyệt, hãy cho phép trang này dùng camera rồi thử lại.';
    if (e.name === 'NotFoundError') return 'Không tìm thấy camera trên máy này.';
    if (e.name === 'NotReadableError') return 'Camera đang bị ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi thử lại.';
    return e.message;
  }

  function layout() {
    var w = $('stage').clientWidth, h = $('stage').clientHeight;
    $('overlay').setAttribute('viewBox', '0 0 ' + (w || 1) + ' ' + (h || 1));
    placeGrid();
  }

  // Khung mặc định ở giữa màn hình, dùng khi chưa tìm thấy cube.
  function centrePose() {
    var w = $('stage').clientWidth, h = $('stage').clientHeight, c = Math.min(w, h) * 0.2;
    return { o: [w / 2, h / 2], u: [c, 0], v: [0, c] };
  }

  function placeGrid() {
    var g = $('grid');
    if (!g) return;
    var p = pose || centrePose(), k = 0.01;
    g.setAttribute('transform', 'matrix(' + [p.u[0] * k, p.u[1] * k, p.v[0] * k, p.v[1] * k,
      p.o[0] - 1.5 * (p.u[0] + p.v[0]), p.o[1] - 1.5 * (p.u[1] + p.v[1])] + ')');
    g.setAttribute('opacity', pose ? 1 : 0.55);
  }

  // Lấy đúng phần video đang hiện trên màn hình, thu nhỏ để xử lý nhanh.
  function grab() {
    var v = $('video'), w = $('stage').clientWidth, h = $('stage').clientHeight;
    if (!stream || !v.videoWidth || !w || !h) return null;
    var shrink = 320 / Math.max(w, h), scale = Math.max(w / v.videoWidth, h / v.videoHeight);
    var pw = Math.round(w * shrink), ph = Math.round(h * shrink);
    if (pixels.width !== pw || pixels.height !== ph) { pixels.width = pw; pixels.height = ph; }
    ctx.drawImage(v, (v.videoWidth - w / scale) / 2, (v.videoHeight - h / scale) / 2, w / scale, h / scale, 0, 0, pw, ph);
    return { data: ctx.getImageData(0, 0, pw, ph).data, w: pw, h: ph, shrink: shrink };
  }

  // Tìm cube, cập nhật khung bám theo. Trả về kết quả của khung hình này hoặc null.
  function look(centre, expected) {
    var img = grab(), now = Date.now();
    var hit = img && C.locate(img.data, img.w, img.h, expected, centre);
    if (hit) {
      var toStage = function (a) { return [a[0] / img.shrink, a[1] / img.shrink]; };
      var next = { o: toStage(hit.o), u: toStage(hit.u), v: toStage(hit.v) };
      var near = pose && Math.hypot(next.o[0] - pose.o[0], next.o[1] - pose.o[1]) < Math.hypot(next.u[0], next.u[1]) * 0.5;
      ['o', 'u', 'v'].forEach(function (k) {
        if (near) next[k] = [0, 1].map(function (i) { return pose[k][i] * 0.5 + next[k][i] * 0.5; });
      });
      hit.moved = !near;
      pose = next; poseAt = now;
      hit.labs = hit.cells.map(C.toLab);
    } else if (pose && now - poseAt > 600) pose = null;
    placeGrid();
    return hit;
  }

  // Đọc 9 ô theo khung cố định ở giữa (nút chụp thủ công).
  function readCentre() {
    var img = grab();
    if (!img) return null;
    var p = centrePose(), out = [];
    for (var i = 0; i < 9; i++) {
      out.push(C.toLab(C.patch(img.data, img.w, img.h,
        (p.o[0] + (i % 3 - 1) * p.u[0]) * img.shrink, (p.o[1] + (Math.floor(i / 3) - 1) * p.v[1]) * img.shrink,
        p.u[0] * 0.2 * img.shrink)));
    }
    return out;
  }

  /* ---------- Hình vẽ trên camera ---------- */
  function gridSvg(extra) {
    var s = '<g id="grid">';
    for (var i = 0; i < 9; i++) {
      var a = 'x="' + ((i % 3) * 100 + 4) + '" y="' + (Math.floor(i / 3) * 100 + 4) + '" width="92" height="92" rx="10" fill="none"';
      s += '<rect ' + a + ' stroke="#000" stroke-opacity=".6" stroke-width="7"/><rect ' + a + ' stroke="#fff" stroke-width="4" class="cell"/>';
    }
    return s + (extra || '') + '</g>';
  }

  function strokePath(d, head) {
    return '<path d="' + d + '" fill="none" stroke="#000" stroke-width="30" stroke-linecap="round"/>' +
      '<path d="' + head + '" fill="#fff" stroke="#000" stroke-width="14" stroke-linejoin="round"/>' +
      '<path d="' + d + '" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round"/>' +
      '<path d="' + head + '" fill="#fff"/>';
  }

  function arrowSvg(m) {
    var s = '';
    if (m.dir === 'cw' || m.dir === 'ccw') {
      // Mặt trước: vòng tròn trong khung. Lớp sau: vòng lớn bên ngoài khung.
      var r = m.lane === 'front' ? 100 : 178, y = 150 - r * 0.5, x = r * 0.866;
      // Cung nửa trên, vẽ từ trái sang phải rồi lật nếu ngược chiều.
      s = strokePath('M' + (150 - x) + ' ' + y + ' A' + r + ' ' + r + ' 0 0 1 ' + (150 + x) + ' ' + y,
        'M-14 -32 L34 0 L-14 32 Z');
      s = s.replace(/<path d="M-14/g, '<path transform="translate(' + (150 + x) + ' ' + y + ') rotate(60)" d="M-14');
      if (m.dir === 'ccw') s = '<g transform="translate(300 0) scale(-1 1)">' + s + '</g>';
    } else {
      var angle = { right: 0, down: 90, left: 180, up: 270 }[m.dir];
      var c = { top: [150, 50], bottom: [150, 250], left: [50, 150], right: [250, 150] }[m.lane];
      var band = m.lane === 'top' || m.lane === 'bottom'
        ? 'x="0" width="300" height="100" y="' + (c[1] - 50) + '"' : 'y="0" height="300" width="100" x="' + (c[0] - 50) + '"';
      s = '<rect ' + band + ' rx="12" fill="#1a4fd6" fill-opacity=".35"/>' +
        '<g transform="translate(' + c + ') rotate(' + angle + ')">' +
        strokePath('M-120 0 L80 0', 'M76 -34 L136 0 L76 34 Z') + '</g>';
    }
    return '<g class="move">' + s + '</g>';
  }

  /* ---------- Quét ---------- */
  function renderScan() {
    show('scan');
    still = null;
    setScanStatus('Đang tìm cube…');
    var s = SCANS[scanIndex], name = function (f) { return C.COLORS[f].name; };
    $('scanCount').textContent = 'Mặt ' + (scanIndex + 1) + ' / 6';
    $('scanTitle').textContent = 'Mặt có tâm ' + name(s.f);
    $('scanHint').textContent = s.hint + ' Giữ yên một chút, app sẽ tự nhận.';
    $('scanBack').hidden = scanIndex === 0;
    [['edgeTop', s.top, 'Trên: '], ['edgeBottom', s.bottom, 'Dưới: ']].forEach(function (e) {
      $(e[0]).textContent = e[2] + name(e[1]);
      $(e[0]).style.background = C.COLORS[e[1]].hex;
      $(e[0]).style.color = /[FBL]/.test(e[1]) ? '#111' : '#fff';
    });
    $('overlay').innerHTML = gridSvg();
    layout();
  }

  function setScanStatus(text) {
    if ($('scanStatus').textContent !== text) $('scanStatus').textContent = text;
  }

  function accept(labs) {
    samples[SCANS[scanIndex].f] = labs;
    if (navigator.vibrate) navigator.vibrate(60);
    $('stage').classList.remove('flash');
    void $('stage').offsetWidth; // chạy lại hiệu ứng nháy
    $('stage').classList.add('flash');
    scanIndex++;
    if (scanIndex < 6) return renderScan();
    faces = C.classify(samples);
    solve();
  }

  function centreOf(hit) { return hit.whiteCentre ? 'B' : C.nearest(hit.labs[4], refs); }

  function trackScan() {
    var want = SCANS[scanIndex].f, hit = look(want);
    if (!hit) {
      if (!pose) { still = null; setScanStatus('Đang tìm cube… Đưa cube lại gần, đừng để ngón tay che ô màu.'); }
      return;
    }
    var got = centreOf(hit);
    // Đỏ và cam dễ lẫn dưới đèn vàng; hai mặt này không quét liền nhau nên chấp nhận cả hai.
    if (got !== want && !(/[RL]/.test(got) && /[RL]/.test(want))) {
      still = null;
      return setScanStatus('Đang thấy tâm ' + C.COLORS[got].name + '. Cần tâm ' + C.COLORS[want].name + '.');
    }
    var look9 = hit.labs.map(function (l) { return C.nearest(l, refs); }).join('');
    var differ = still && look9.split('').filter(function (c, i) { return i !== 4 && c !== still.look[i]; }).length;
    if (!still || hit.moved || differ > 1) still = { since: Date.now(), look: look9, all: [] };
    still.all.push(hit.labs);
    setScanStatus('Đã thấy cube. Giữ yên…');
    if (Date.now() - still.since < SCAN_MS || still.all.length < 4) return;
    // Trung vị theo thời gian để bỏ các khung hình nhiễu.
    var all = still.all;
    accept(hit.labs.map(function (_, i) {
      return [0, 1, 2].map(function (k) {
        return all.map(function (l) { return l[i][k]; }).sort(function (a, b) { return a - b; })[all.length >> 1];
      });
    }));
  }

  /* ---------- Kiểm tra màu ---------- */
  function renderReview(error) {
    show('review');
    $('reviewError').textContent = error;
    $('palette').innerHTML = '';
    C.FACES.forEach(function (f) {
      var b = document.createElement('button');
      b.style.background = C.COLORS[f].hex;
      b.setAttribute('aria-label', 'Màu ' + C.COLORS[f].name);
      b.setAttribute('aria-pressed', f === paint);
      b.onclick = function () { paint = f; renderReview($('reviewError').textContent); };
      $('palette').appendChild(b);
    });
    $('net').innerHTML = '';
    var at = { U: '1/2', L: '2/1', F: '2/2', R: '2/3', B: '2/4', D: '3/2' };
    C.FACES.forEach(function (f) {
      var g = document.createElement('div');
      g.className = 'face';
      g.style.gridArea = at[f];
      faces[f].split('').forEach(function (c, i) {
        var b = document.createElement('button');
        b.style.background = C.COLORS[c].hex;
        b.setAttribute('aria-label', 'Mặt ' + C.COLORS[f].name + ', ô ' + (i + 1) + ': ' + C.COLORS[c].name);
        b.disabled = i === 4;
        b.style.opacity = 1;
        b.onclick = function () {
          faces[f] = faces[f].slice(0, i) + paint + faces[f].slice(i + 1);
          renderReview('');
        };
        g.appendChild(b);
      });
      $('net').appendChild(g);
    });
  }

  function solve() {
    if (mode !== 'review') renderReview('');
    refs = C.learnRefs(samples, faces);
    var error = C.validate(C.join(faces), Cube);
    if (error) {
      var fixed = C.repairRotation(faces, Cube);
      if (!fixed) return renderReview(error);
      // Xoay cả mẫu màu theo, rồi để người dùng xác nhận vì đây chỉ là suy đoán.
      C.FACES.forEach(function (f) {
        for (var face = faces[f], k = 0; face !== fixed[f] && k < 3; k++) {
          face = C.rotate(face);
          if (samples[f]) samples[f] = [6, 3, 0, 7, 4, 1, 8, 5, 2].map(function (i) { return samples[f][i]; });
        }
      });
      faces = fixed;
      return renderReview('Có mặt bị quét nghiêng, app đã tự xoay lại. Hãy so với cube thật rồi bấm Giải.');
    }
    var str = C.join(faces);
    if (Cube.fromString(str).isSolved()) return show('done');
    $('solve').disabled = true;
    $('solve').textContent = 'Đang tính…';
    var finish = function () { $('solve').disabled = false; $('solve').textContent = 'Giải'; };
    solveString(str, function (result) {
      finish();
      if (mode !== 'review') return;
      if (!result) return renderReview('Bộ giải gặp lỗi. Hãy tải lại trang rồi thử lại.');
      moves = result;
      var c = Cube.fromString(str);
      states = [str].concat(moves.map(function (m) { return c.move(m).asString(); }));
      step = 0;
      renderStep();
    });
  }

  function startWorker() {
    try {
      worker = new Worker('solver-worker.js');
      worker.onerror = function () { worker = null; };
      worker.postMessage(null); // chuẩn bị bảng tra ngay khi mở trang
    } catch (e) { worker = null; }
  }

  function solveString(str, done) {
    // Không có Worker thì giải ngay trên trang (màn hình đứng vài giây).
    var here = function () {
      worker = null;
      setTimeout(function () {
        try {
          if (!solverReady) { Cube.initSolver(); solverReady = true; }
          done(Cube.fromString(str).solve().trim().split(/\s+/));
        } catch (e) { done(null); }
      }, 50);
    };
    if (!worker) return here();
    worker.onerror = here;
    worker.onmessage = function (e) { done(e.data); };
    worker.postMessage(str);
  }

  /* ---------- Hướng dẫn xoay ---------- */
  function front(str) { return str.slice(18, 27); }

  function renderStep() {
    if (step >= moves.length) return show('done');
    show('guide');
    matchSince = 0; knownSince = Date.now();
    var m = C.describe(moves[step], !!stream && facing === 'user');
    $('stepCount').textContent = 'Bước ' + (step + 1) + ' / ' + moves.length;
    $('stepText').textContent = m.text;
    $('prev').disabled = step === 0;
    var visible = front(states[step]) !== front(states[step + 1]);
    setStatus(!stream ? 'Luôn giữ tâm vàng trước mặt, xanh lá ở trên.'
      : visible ? 'Giữ tâm vàng hướng vào camera, xanh lá ở trên. Xoay đúng sẽ tự sang bước sau.'
        : 'Camera không thấy được bước này. Xoay xong hãy bấm nút.', '');
    var cells = front(states[step + 1]).split('');
    // Camera trước lật hình, nên ô mẫu cũng lật theo.
    if (stream && facing === 'user') cells = [2, 1, 0, 5, 4, 3, 8, 7, 6].map(function (i) { return cells[i]; });
    $('target').innerHTML = cells.map(function (c) { return '<i style="background:' + C.COLORS[c].hex + '"></i>'; }).join('');
    $('overlay').innerHTML = gridSvg(arrowSvg(m));
    layout();
  }

  function setStatus(text, cls) {
    if ($('stepStatus').textContent !== text) $('stepStatus').textContent = text;
    $('stepStatus').className = cls;
  }

  function go(delta) { step = Math.max(0, step + delta); renderStep(); }

  function trackGuide() {
    var before = front(states[step]), after = front(states[step + 1]), move = moves[step];
    // Xoay nửa chừng (nước 2 lần) hoặc xoay ngược chiều.
    var turned = front(Cube.fromString(states[step]).move(move[1] === '2' ? move[0] : C.inverse(move)).asString());
    var hit = look('F', [before, after, turned]);
    if (before === after) return; // camera không phân biệt được, chờ bấm nút
    if (!hit) { matchSince = 0; knownSince = Date.now(); return; }
    var got = centreOf(hit);
    if (got !== 'F') {
      matchSince = 0;
      return setStatus('Đang thấy tâm ' + C.COLORS[got].name + '. Hãy quay tâm vàng vào camera.', 'bad');
    }
    var seen = hit.labs.map(function (l) { return C.nearest(l, refs); }).join('');
    if (C.matches(seen, after, before)) {
      matchSince = matchSince || Date.now();
      if (Date.now() - matchSince >= HOLD_MS) {
        if (navigator.vibrate) navigator.vibrate(40);
        go(1);
      }
      return;
    }
    matchSince = 0;
    if (C.matches(seen, before, after)) {
      knownSince = Date.now();
      return setStatus('Đã thấy cube. Hãy xoay theo mũi tên.', 'good');
    }
    if (C.matches(seen, turned, before) && C.matches(seen, turned, after)) {
      knownSince = Date.now();
      return move[1] === '2' ? setStatus('Được một nửa rồi. Xoay thêm một lần nữa.', 'good')
        : setStatus('Bạn xoay ngược chiều rồi. Hãy xoay lớp đó 2 lần theo mũi tên.', 'bad');
    }
    if (Date.now() - knownSince > LOST_MS) {
      setStatus('Mặt vàng không khớp. Kiểm tra xanh lá có ở trên không. Nếu đã xoay nhầm, bấm Quét lại.', 'bad');
    }
  }

  function track() {
    if (!stream) return;
    if (mode === 'scan') trackScan();
    else if (mode === 'guide') trackGuide();
  }

  /* ---------- Nút bấm ---------- */
  function begin() { reset(); if (stream) renderScan(); else renderReview(''); }

  $('openCam').onclick = function () {
    $('camError').textContent = '';
    openCamera().then(begin).catch(function (e) { closeCamera(); $('camError').textContent = cameraMessage(e); });
  };
  $('switchCam').onclick = function () {
    facing = facing === 'user' ? 'environment' : 'user';
    openCamera().then(function () { if (mode === 'guide') renderStep(); else if (mode === 'scan') renderScan(); })
      .catch(function (e) { closeCamera(); show('start'); $('camError').textContent = cameraMessage(e); });
  };
  $('manual').onclick = begin;
  $('capture').onclick = function () { var labs = readCentre(); if (labs) accept(labs); };
  $('scanBack').onclick = function () { scanIndex--; renderScan(); };
  $('solve').onclick = solve;
  $('rescan').onclick = $('restart').onclick = $('again').onclick = begin;
  $('next').onclick = function () { go(1); };
  $('prev').onclick = function () { go(-1); };
  window.addEventListener('resize', layout);

  reset();
  startWorker();
  show('start');
  setInterval(track, 80);
})();
