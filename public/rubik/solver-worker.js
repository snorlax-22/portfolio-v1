/* Chạy bộ giải ở luồng riêng để camera không bị giật. */
importScripts('vendor/cube.js', 'vendor/solve.js');
var ready = false;
onmessage = function (e) {
  if (!ready) { Cube.initSolver(); ready = true; }
  if (e.data) postMessage(Cube.fromString(e.data).solve().trim().split(/\s+/));
};
