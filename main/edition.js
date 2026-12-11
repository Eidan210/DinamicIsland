'use strict';

const { app } = require('electron');
const { michiEdition } = require('../package.json');

/** Premium si se compiló como Premium, si se abrió con --premium-preview en desarrollo o si hay una licencia activa. */
function isPremiumEdition() {
  if (michiEdition === 'premium') return true;
  if (process.defaultApp && app && !app.isPackaged && app.commandLine.hasSwitch('premium-preview')) return true;
  try { return require('./license').isPremiumActive(); } catch { return false; }
}

module.exports = { isPremiumEdition };
