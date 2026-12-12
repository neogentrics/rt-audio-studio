'use strict';
// recon-core's update notice is a plain script that ends by handing itself to `module.exports`. This gives it one to hand
// itself to, and help.js takes it from here and removes it, so no other script sees a `module`.
window.module = { exports: {} };
