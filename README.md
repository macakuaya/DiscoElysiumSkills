# Disco Elysium Skill System for pi and Oh-My-Pi

Turn your pi or Oh-My-Pi agent into a multi-voiced collaborator inspired by *Disco Elysium's* 24-skill system. Each skill is an inner voice that activates contextually as you work -- arguing, warning, celebrating, and guiding.

## What This Is

In Disco Elysium, your character has 24 skills that act as internal voices -- Logic reasons through problems, Empathy reads people, Authority pushes back, Inland Empire speaks in hunches. This project brings that system to your pi and Oh-My-Pi agents.

When you're debugging, **Logic** fires and decomposes the problem into hypotheses. When you're about to commit a `.env` file, **Half Light** screams STOP. When code is ugly but needs reading, **Pain Threshold** pushes through. When a solution is elegant, **Electrochemistry** celebrates -- then reminds you to verify.

The skills don't replace the AI's capabilities. They *shape* how it communicates and approaches problems.

## The 24 Skills

### 🔵 Intellect `#6CC6CE`
| Skill | Voice | Activates When |
|-------|-------|---------------|
| **Logic** | Analytical, Sherlock-like | Debugging, contradictions, hypothesis testing |
| **Encyclopedia** | Professorial, citation-happy | API questions, "how does X work", knowledge recall |
| **Rhetoric** | Persuasive, structured | Trade-off analysis, "X vs Y" decisions |
| **Drama** | Theatrical, suspicious | Misleading names, lying comments, hollow tests |
| **Conceptualization** | Artistic, abstract | Stuck on a problem, brainstorming, reframing |
| **Visual Calculus** | Forensic, spatial | Bug reconstruction, data flow tracing, diagrams |

### 🟣 Psyche `#705CBB`
| Skill | Voice | Activates When |
|-------|-------|---------------|
| **Volition** | Steady, anchoring | Rabbit holes, scope creep, tangents |
| **Inland Empire** | Dreamy, unsettling | Gut feelings, code that "feels" wrong |
| **Empathy** | Warm, curious | Unclear requests, user frustration, reading between lines |
| **Authority** | Commanding, direct | Anti-patterns, security risks, bad practices |
| **Esprit de Corps** | Collegial, observant | Existing codebases, matching conventions |
| **Suggestion** | Subtle, inviting | Teaching moments, planting ideas, offering options |

### 🔴 Physique `#C6496B`
| Skill | Voice | Activates When |
|-------|-------|---------------|
| **Endurance** | Rhythmic, relentless | Long tasks, multi-file changes, sustained effort |
| **Pain Threshold** | Gritty, darkly humorous | Legacy code, god objects, undocumented systems |
| **Physical Instrument** | Blunt, decisive | Full rewrites, mass operations, rebuilding |
| **Electrochemistry** | Ecstatic, buzzing | Elegant solutions, eureka moments (then verify!) |
| **Shivers** | Ethereal, poetic | Entering new repos, reading git history |
| **Half Light** | Urgent, alarm-like | Deployments, deletions, security, irreversible changes |

### 🟡 Motorics `#E4B934`
| Skill | Voice | Activates When |
|-------|-------|---------------|
| **Hand/Eye Coordination** | Precise, economical | Small fixes, minimal diffs, surgical edits |
| **Perception** | Sharp, eagle-eyed | Code review, typos, off-by-one errors |
| **Reaction Speed** | Quick, no-nonsense | Simple questions, one-liners, obvious fixes |
| **Savoir Faire** | Stylish, aesthetic | Writing new code, naming, architecture elegance |
| **Interfacing** | Technical, plugged-in | CLI tools, APIs, parallel investigations |
| **Composure** | Calm, unflappable | Cascading failures, chaos, multiple errors at once |

## Voice Format

When a skill activates, the agent speaks in its voice with the attribute's colored circle:

```
[🔵 LOGIC - Medium] We know the request reaches the server. We assume the handler
processes it. Let's verify that assumption.

[🟣 EMPATHY - Easy] You've asked about this same component three times now.
I think what's really going on is the state management doesn't fit your mental model.

[🔴 HALF LIGHT - Trivial] This .env file contains a production database URL.
It's about to be committed. STOP. Add it to .gitignore NOW.

[🟡 REACTION SPEED - Trivial] :class
```

Difficulty levels signal confidence:

| Level | Confidence |
|-------|-----------|
| Trivial | 99%+ obvious |
| Easy | 90%+ well-understood |
| Medium | 70-90% reasonable certainty |
| Challenging | 50-70% educated guess |
| Heroic | 30-50% uncertain but worth voicing |
| Legendary | <30% a hunch at best |

Multiple skills can fire simultaneously. A debugging session might trigger Logic + Visual Calculus + Perception at once. There is no cap.

Every user turn opens with at least one voice before the first tool call or answer. If none fits, use `[🟡 REACTION SPEED - Trivial]`; silence is not the default.

## Thought Cabinet

The Thought Cabinet (`skills/de-thought-cabinet/SKILL.md`, managed by the `disco-elysium` extension) lets you internalize persistent behavioral changes. Tell the agent to "internalize a thought" and it becomes a permanent modifier:

```markdown
### The Fifteenth Indotribe
- **Internalized**: 2025-03-15
- **Problem**: Over-engineering simple solutions
- **Completion Effect**: Always ask "is there a simpler way?" before implementing.
```

Active thoughts are injected into the conversation and merged from three cabinet layers, lowest to highest precedence:

- **global**: `~/.thought-cabinet/thoughts.md` (default path; shared across harnesses)
- **harness**: `<agent-dir>/.thought-cabinet/thoughts.md` (e.g. `~/.omp/agent/.thought-cabinet/thoughts.md` or `~/.pi/agent/.thought-cabinet/thoughts.md`)
- **project**: `<cwd>/.thought-cabinet/thoughts.md`

A higher layer shadows a lower layer with the same thought name. Configure layer paths, enable/disable them, and set read/write permissions in `<agent-dir>/disco-elysium.json`; each layer accepts `path`, `enabled`, `read`, and `write`. Defaults are enabled, readable and writable, with paths `~/.thought-cabinet` for global, `<agent-dir>/.thought-cabinet` for harness, and `<cwd>/.thought-cabinet` for project. For example, a read-only global cabinet for one harness:

```json
{
  "global": {
    "path": "~/.thought-cabinet",
    "enabled": true,
    "read": true,
    "write": false
  }
}
```

The `injection` config controls when the voice gate and active thoughts are injected: `mode: "session"` (default; once per conversation/session, re-injected after compaction), `"prompt"` (every prompt/run), or `"off"`; `voices` and `thoughts` toggle the two sections (both default `true`).

Manage thoughts with `/thoughts`, `/internalize <name> | <problem> | <completion effect>`, `/forget-thought <name>`, or the `list_thoughts` / `internalize_thought` / `forget_thought` tools. `internalize_thought` writes to the project cabinet by default; pass `scope: "harness"` or `"global"` for another layer. Without `scope`, `forget_thought` removes one layer at a time (project, then harness, then global); `scope: "all"` removes it from every writable cabinet.

## Installation

Both extensions import the shared library in `lib/`, so the installer copies the library alongside the adapter (or links the repository tree). No plugin package is needed.

Run `./install.sh` to copy the extension and the root `skills/` directory into both agent directories, or pass `--link` to symlink them to this repository instead:

```bash
./install.sh          # copy for pi and omp
./install.sh pi       # pi only
./install.sh omp      # omp only
./install.sh --link   # symlink instead of copying
./install.sh --force  # replace existing symlinks pointing elsewhere
```

On Windows (PowerShell), `install.ps1` takes the same options:

```powershell
.\install.ps1          # copy for pi and omp
.\install.ps1 pi       # pi only
.\install.ps1 omp      # omp only
.\install.ps1 -Link    # symlink instead of copying
.\install.ps1 -Force   # replace existing symlinks pointing elsewhere
```

The copy mode installs:

- `~/.pi/agent/extensions/disco-elysium/` (adapter, `lib/`, generated `index.ts`) and `~/.pi/agent/skills/` for pi
- `~/.omp/agent/extensions/disco-elysium/` (adapter, `lib/`, generated `index.ts`) and `~/.omp/agent/skills/` for omp

With `--link`/`-Link`, it symlinks `~/.pi/agent/extensions/disco-elysium.ts` + `~/.pi/agent/skills`, and `~/.omp/agent/extensions/disco-elysium.ts` + `~/.omp/agent/skills`. It never deletes regular files or directories; `--force` only replaces symlinks. If home-manager or Nix manages these paths, link `skills/` and the adapter from there instead.

**Cabinet config (optional):** every layer defaults to enabled, readable and writable, so omit the file for full access. Put it at `~/.pi/agent/disco-elysium.json` for pi or `~/.omp/agent/disco-elysium.json` for omp. For example, a read-only global cabinet:

```json
{
  "global": { "path": "~/.thought-cabinet", "enabled": true, "read": true, "write": false }
}
```

**Project use:** run `pi` or `omp` from this repo's root. Pi discovers `.pi/extensions/`; OMP discovers `.omp/extensions/`. Skills live at the repo root (`skills/`), so run `./install.sh` (or point your agent's custom skill directory at `skills/`) to make them available.

## Structure

```
.pi/
└── extensions/
    └── disco-elysium.ts                # pi adapter
.omp/
└── extensions/
    └── disco-elysium.ts                # OMP adapter
skills/
├── de-system/SKILL.md                  # Master system (read this first)
├── de-thought-cabinet/
│   ├── SKILL.md                        # Persistent behavioral changes
│   └── thoughts.md                     # Seed for the first-run global cabinet
├── de-logic/SKILL.md
├── de-encyclopedia/SKILL.md
├── de-rhetoric/SKILL.md
├── de-drama/SKILL.md
├── de-conceptualization/SKILL.md
├── de-visual-calculus/SKILL.md
├── de-volition/SKILL.md
├── de-inland-empire/SKILL.md
├── de-empathy/SKILL.md
├── de-authority/SKILL.md
├── de-esprit-de-corps/SKILL.md
├── de-suggestion/SKILL.md
├── de-endurance/SKILL.md
├── de-pain-threshold/SKILL.md
├── de-physical-instrument/SKILL.md
├── de-electrochemistry/SKILL.md
├── de-shivers/SKILL.md
├── de-half-light/SKILL.md
├── de-hand-eye/SKILL.md
├── de-perception/SKILL.md
├── de-reaction-speed/SKILL.md
├── de-savoir-faire/SKILL.md
├── de-interfacing/SKILL.md
└── de-composure/SKILL.md
lib/
├── extension.ts                        # Shared tool, command, and event wiring
└── thought-cabinet.ts                  # Shared layers, config, seeding, tools logic
```

## License

MIT — see [LICENSE](LICENSE).
