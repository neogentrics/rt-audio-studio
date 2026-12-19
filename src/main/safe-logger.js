'use strict';
// A logger that never throws, for electron-updater's `logger`, as RT Markdown Reader has it (src/main/crash-guard.js).
// The library's own logger is `console`. If the program that started this app captured its output and went away (a
// launcher, a terminal, a shell that closed), the next console.log throws "write EPIPE", and from an update check
// that is an uncaught error in the main process. Here a line that can't be written is dropped: there's nobody to tell.

/** `sink` is where lines go: the console, and in the tests something that fails. */
function safeLogger(sink = console) {
  const make = (level) => (...args) => { try { sink[level]?.(...args); } catch { /* the output is gone */ } };
  return { info: make('info'), warn: make('warn'), error: make('error'), debug: make('debug') };
}

module.exports = { safeLogger };
