/* 答案圖形：星、愛心、六角、水滴、圓、叉。不是三角菱形圓方。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MochiShapes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var svgs = {
    A: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2 14.9 8.7 21.8 9.4 16.5 14.1 18.1 21 12 17.4 5.9 21 7.5 14.1 2.2 9.4 9.1 8.7Z"/></svg>',
    B: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 20.6C7 16.8 3.6 13.8 3.6 9.8 3.6 7 5.7 5 8.3 5c1.5 0 2.8.7 3.7 1.8C13 5.7 14.3 5 15.7 5c2.6 0 4.7 2 4.7 4.8 0 4-3.4 7-8.4 10.8Z"/></svg>',
    C: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2 20.2 7v10L12 21.8 3.8 17V7Z"/></svg>',
    D: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2c2.8 3.6 6.2 7.2 6.2 11.1A6.2 6.2 0 0 1 12 21.6a6.2 6.2 0 0 1-6.2-8.3C5.8 9.4 9.2 5.8 12 2.2Z"/></svg>',
    O: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>',
    X: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  };
  return {
    svg: function (id) { return svgs[id] || ''; },
    letter: function (id) { return id || ''; },
  };
});
