'use strict';
// Builds the Windows installer and portable file:  npm run dist:win
//
// electron-builder adds resources\elevate.exe, a helper that only its updater runs: for an installer that has to be
// started as an administrator, or one Windows won't start. This app's installer is neither (nsis.perMachine is false),
// and when it updates a copy that was installed for everyone it asks Windows for that itself (electron-builder's
// installer.nsi). So the helper stays out: this app ships no program it doesn't use. There's a setting to leave it out of the installer (nsis.packElevateHelper), but the
// portable file takes no such setting and adds it all the same, so this turns that one step off for both.
// scripts/check-package.cjs fails the build if it gets back in.
const { CopyElevateHelper } = require('app-builder-lib/out/targets/nsis/nsisUtil');

/** The step asks where the helper is, and does nothing when there's none. */
const leaveOutElevate = () => { CopyElevateHelper.prototype.resolve = () => Promise.resolve(null); };

if (require.main === module) {
  leaveOutElevate();
  const { build, Platform, Arch } = require('electron-builder');
  // --config <file> is for scripts/build-update-test.cjs.
  const config = process.argv[2] === '--config' ? process.argv[3] : undefined;
  build({ targets: Platform.WINDOWS.createTarget(['nsis', 'portable'], Arch.x64), publish: 'never', config })
    .catch((err) => { console.error(err); process.exitCode = 1; });
}

module.exports = { leaveOutElevate };
