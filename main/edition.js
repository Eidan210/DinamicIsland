'use strict';

const { app } = require('electron');
const { michiEdition } = require('../package.json');

function isPremiumEdition() {
  return michiEdition === 'premium' ||
    Boolean(process.defaultApp && app && !app.isPackaged && app.commandLine.hasSwitch('premium-preview'));
}

module.exports = { isPremiumEdition };
