// Vercel function: POST /api/recovery
const { handle } = require('../lib/game.js');
module.exports = (req, res) => handle('recovery', req, res);
