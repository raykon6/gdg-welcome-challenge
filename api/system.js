// Vercel function: POST /api/system
const { handle } = require('../lib/game.js');
module.exports = (req, res) => handle('system', req, res);
