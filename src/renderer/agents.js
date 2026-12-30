/* global window */
/**
 * Launch presets for AI coding CLIs. `command` is typed into the pane's shell,
 * so anything valid in PowerShell/bash works — including npx-style invocations.
 * Users can edit the command inline (that flips the pane to the "custom" agent).
 */
window.AGENTS = [
  { id: 'shell', label: 'Shell only', icon: '❯', color: '#8b949e', command: '' },
  { id: 'claude', label: 'Claude Code', icon: '✳', color: '#d97757', command: 'claude' },
  { id: 'claude-continue', label: 'Claude Code (continue)', icon: '✳', color: '#d97757', command: 'claude --continue' },
  { id: 'codex', label: 'Codex', icon: '◇', color: '#10a37f', command: 'codex' },
  { id: 'gemini', label: 'Gemini CLI', icon: '◆', color: '#4285f4', command: 'gemini' },
  { id: 'opencode', label: 'opencode', icon: '▣', color: '#f5a623', command: 'opencode' },
  { id: 'aider', label: 'Aider', icon: '⌁', color: '#a371f7', command: 'aider' },
  { id: 'cursor', label: 'Cursor Agent', icon: '▸', color: '#59c2ff', command: 'cursor-agent' },
  { id: 'copilot', label: 'GitHub Copilot CLI', icon: '⬡', color: '#7ee787', command: 'copilot' },
  { id: 'qwen', label: 'Qwen Code', icon: '◈', color: '#ff7b72', command: 'qwen' },
  { id: 'crush', label: 'Crush', icon: '✦', color: '#ff9ec6', command: 'crush' },
  { id: 'custom', label: 'Custom command', icon: '⌘', color: '#79c0ff', command: '' }
];

window.agentById = (id) => window.AGENTS.find((a) => a.id === id) || window.AGENTS[0];
