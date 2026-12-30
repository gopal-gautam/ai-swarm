# Security Policy

## Supported versions

The latest release on the `main` branch is the only supported version. Fixes go
into a new patch release rather than being backported.

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Use GitHub's private reporting instead:
[**Report a vulnerability**](https://github.com/gopal-gautam/ai-swarm/security/advisories/new).
That opens a private thread visible only to the maintainers.

A useful report includes what you did, what happened, what you expected, and the
version of AI Swarm and Windows you are on. A proof of concept helps a lot.

You should get an acknowledgement within a few days. This is a small project
maintained in spare time, so please be patient with the fix timeline; you will
be credited in the release notes unless you would rather not be.

## What is in scope

AI Swarm runs shells and whatever commands you point it at, so a few things that
look alarming are working as designed:

- **Running arbitrary commands is the feature.** A tile runs the command you
  type in it. That is not a vulnerability.
- **The workspace file** in `%APPDATA%\ai-swarm` stores the folders, titles, and
  commands you configured. Treat it the way you would treat a shell history
  file.
- **The AI CLIs themselves** (Claude Code, Codex, Gemini CLI, and friends) are
  separate programs with their own security models and their own credentials. AI
  Swarm only launches them; report issues in those tools upstream.

Things that *are* in scope and worth reporting:

- Escaping the renderer sandbox, or reaching Node APIs from the renderer
  (`contextIsolation` is on and `nodeIntegration` is off - a way around either
  is a real bug).
- A crafted terminal escape sequence, folder name, git branch name, or dropped
  path that leads to code execution or writes outside the intended location.
- Anything in the release pipeline that would let a third party ship a modified
  build under this project's name.
