/* 站位：圓形區域內的向日葵排列，保證最多 60 隻塞得進同一區且不會嚴重重疊。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MochiPack = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var GOLDEN = Math.PI * (3 - Math.sqrt(5));

  function zonesFor(type) {
    if (type === 'ox') {
      return {
        O: { x: -3.55, z: 0, r: 2.25 },
        X: { x: 3.55, z: 0, r: 2.25 },
        wait: { x: 0, z: 0, r: 1.35 },
      };
    }
    if (type === 'abcd') {
      return {
        A: { x: -2.9, z: -1.85, r: 1.72 },
        B: { x: 2.9, z: -1.85, r: 1.72 },
        C: { x: -2.9, z: 1.85, r: 1.72 },
        D: { x: 2.9, z: 1.85, r: 1.72 },
        wait: { x: 0, z: 0, r: 1.05 },
      };
    }
    return { wait: { x: 0, z: 0, r: 3.1 } };
  }

  function packPositions(count, radius) {
    var out = [];
    var n = count | 0;
    if (n <= 0) return out;
    if (n === 1) return [{ x: 0, z: 0 }];
    var usable = radius * 0.9;
    for (var i = 0; i < n; i++) {
      var t = (i + 0.5) / n;
      var dist = usable * Math.sqrt(t);
      var ang = i * GOLDEN;
      out.push({ x: Math.cos(ang) * dist, z: Math.sin(ang) * dist });
    }
    return out;
  }

  /** 身體直徑（世界單位）。60 隻時仍小於向日葵間距。 */
  function creatureScale(count, radius) {
    var n = Math.max(1, count | 0);
    var spacing = (radius * 0.9) / Math.sqrt(n);
    var bySpacing = spacing * 0.72;
    return Math.max(0.16, Math.min(0.62, bySpacing));
  }

  return { zonesFor: zonesFor, packPositions: packPositions, creatureScale: creatureScale, GOLDEN: GOLDEN };
});
