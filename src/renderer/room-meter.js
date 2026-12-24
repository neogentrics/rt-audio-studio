'use strict';
// Noise cancelling you can see (v1.7): with it on, the meter rests at zero while only the room's steady noise is arriving,
// moves for a voice, and asks when it can't tell. It changes what the meter shows and nothing else: what is recorded is
// untouched, and the cleaning is done afterwards, so a wrong guess never spoils a take.

(() => {
  const LOOK_BACK_MS = 8000;   // the room is the quietest thing heard in this long
  const NEAR_DB = 6;           // this close to the room's level is the room
  const VOICE_DB = 15;         // this far above it is someone speaking
  const HOLD_MS = 700;         // the gaps inside a sentence aren't the room going quiet
  const LOUDEST_ROOM_DB = -35; // louder than this is never taken for the room, however steady

  function createRoom() {
    let heard = [];
    let spoke = -Infinity;
    return {
      /** 'rest', 'voice' or 'unsure' for a piece at this RMS level, at `now` in milliseconds. */
      add(rmsDb, now) {
        const level = Number.isFinite(rmsDb) ? rmsDb : -100;
        heard = [...heard.filter((one) => now - one.at < LOOK_BACK_MS), { at: now, level }];
        const room = Math.min(LOUDEST_ROOM_DB, ...heard.map((one) => one.level));
        if (level >= room + VOICE_DB) { spoke = now; return 'voice'; }
        if (now - spoke < HOLD_MS) return 'voice';
        return level <= room + NEAR_DB ? 'rest' : 'unsure';
      },
    };
  }

  if (typeof window === 'undefined') module.exports = { createRoom };
  else window.createRoomMeter = createRoom;
})();
