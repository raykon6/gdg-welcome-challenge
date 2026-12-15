// Vercel function: POST /api/login
const { handle } = require('../lib/game.js');
module.exports = (req, res) => handle('login', req, res);
