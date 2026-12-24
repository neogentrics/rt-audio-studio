'use strict';
// How the teleprompter follows a recording (v1.8). The page moves while the voice is heard and waits when it stops, and it
// remembers where it was at each moment of the take, so that going back in the take takes the page back with it.

(() => {
  const BACK_S = 0.5;          // a step back smaller than this is only the clock settling

  function createFollower() {
    let marks = [];            // [seconds into the take, place on the page], in order
    let take = null;
    let last = 0;

    /** Where the page was at a moment of this take, or null when it was never there. */
    const placeAt = (at) => {
      if (!marks.length || at > marks.at(-1)[0] + 1) return null;
      let i = marks.findIndex(([t]) => t >= at);
      if (i < 0) return marks.at(-1)[1];
      if (i === 0) return marks[0][1];
      const [[t0, p0], [t1, p1]] = [marks[i - 1], marks[i]];
      return p0 + ((p1 - p0) * (at - t0)) / (t1 - t0 || 1);
    };

    return {
      placeAt,
      /**
       * One report from the app: { mode: 'record' | 'play' | 'idle', take, at, moving }. `place` is where the page is now,
       * `step` how far it moves in the time since the last report when the voice is heard. Returns where it should be.
       */
      follow({ mode, take: id, at, moving }, place, step) {
        if (mode === 'idle') return place;
        if (id !== take) { take = id; marks = []; last = at; }
        const back = at < last - BACK_S;
        last = at;
        if (mode === 'play') return placeAt(at) ?? place;
        let next = place;
        if (back) {
          next = placeAt(at) ?? place;
          marks = marks.filter(([t]) => t < at);
        } else if (moving) next = place + step;
        if (!marks.length || at > marks.at(-1)[0]) marks.push([at, next]);
        return next;
      },
    };
  }

  if (typeof window === 'undefined') module.exports = { createFollower };
  else window.createFollower = createFollower;
})();
