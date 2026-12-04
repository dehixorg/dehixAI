'use strict';
const { classify } = require('../cli/lib/coding');
// Reject sensitive topics BEFORE considering any coding signal, including fenced code.
const PERSONAL = /\b(?:personal|secret|password|passwd|token|api[_ -]?key|credential|private key|bearer|diagnos\w*|depress\w*|anxiety|suicid\w*|medication|therap\w*|pregnan\w*|divorce|salary|bank|credit card|relationship|breakup|dating|religion|politic\w*|lawsuit|medical|health|birthday|vacation|recipe|my (?:wife|husband|partner|family|mom|dad|mother|father|child|son|daughter|friend|doctor))\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:sk-|ghp_|AKIA)[A-Za-z0-9_-]{8,}/i;
const CODING = /\b(?:debug|refactor|compiler|javascript|typescript|python|function|database|unit test|code|api|bug|repository)\b|\.(?:js|ts|py|rs|go|java)\b/i;
function features(text) {
  if (typeof text !== 'string' || PERSONAL.test(text) || !CODING.test(text)) return null;
  return { words: text.trim().split(/\s+/).length, question: Number(text.includes('?')),
    correction: Number(/\b(?:instead|wrong|fix|actually)\b/i.test(text)),
    code: Number(text.includes('```')), ...classify(text) };
}
module.exports = { features };
