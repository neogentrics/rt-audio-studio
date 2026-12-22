'use strict';
// The suite's looks. Which there are comes from the list copied in with the stylesheet (looks.json, recon-theme v0.7.0 on),
// as the themes' list does for colours: a later release adds a look to that list and to its own file, and nothing here changes.
const list = require('../renderer/shared/theme/looks.json');

const LOOKS = list.looks.map((look) => look.id);

module.exports = { list, LOOKS };
