// Vercel function: POST /api/boot
const { handle } = require('../lib/game.js');
module.exports = (req, res) => handle('boot', req, res);
