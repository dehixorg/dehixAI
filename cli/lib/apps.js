'use strict';
// App-level consent registry.
// Only apps listed in SUPPORTED can be granted, and only granted apps are ever opened.
// General-purpose chat apps are listed in NEVER so the consent screen can say so; they cannot be granted.
const os = require('node:os');
const path = require('node:path');

// To add a coding app (Cursor, Codex CLI, Copilot...): confirm its real on-disk log format first,
// add its parser to cli/lib/analyze.js, then add an entry here. Do not guess a format.
const SUPPORTED = {
  'claude-code': {
    label: 'Claude Code',
    source: 'Claude Code', // must match the label produced by the parser in analyze.js
    where: '~/.claude/projects (session logs, *.jsonl)',
    dir: () => process.env.CLAUDE_PROJECTS_DIR
      || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'),
  },
};

const NEVER = [
  { id: 'chatgpt', label: 'ChatGPT', source: 'ChatGPT' },
  { id: 'claude-ai', label: 'Claude.ai chat', source: 'Claude.ai' },
  { id: 'gemini', label: 'Gemini', source: 'Gemini' },
];

const supportedIds = () => Object.keys(SUPPORTED);
const isSupported = id => Object.prototype.hasOwnProperty.call(SUPPORTED, id);
const isGeneralSource = source => NEVER.some(n => n.source === source);

module.exports = { SUPPORTED, NEVER, supportedIds, isSupported, isGeneralSource };
