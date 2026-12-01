#!/usr/bin/env bash
# Validates the Agentic-team repo. One line per check, then "OK <n> checks".
# Exit 1 if any check fails. Bash 3.2 compatible (uses python3 only to read JSON).
#
# Usage: scripts/validate.sh [--release]
#   --release  also checks git history identities and .git/config (local use only;
#              never in CI, because outside contributors have other identities).
set -u

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 1

RELEASE=0
case "${1:-}" in
  "") ;;
  --release) RELEASE=1 ;;
  -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
  *) echo "unknown option: $1" >&2; exit 2 ;;
esac

N=0
FAILED=0
pass() { N=$((N + 1)); echo "ok   $1"; }
fail() { N=$((N + 1)); FAILED=$((FAILED + 1)); echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; }

NOREPLY_NAME="KhodorRifaii"
NOREPLY_EMAIL="149893733+KhodorRifaii@users.noreply.github.com"

# ---- helpers ---------------------------------------------------------------

# frontmatter FILE -> prints the lines between the first two '---' lines.
# Prints nothing and returns 1 if the file does not start with a frontmatter block.
frontmatter() {
  awk 'NR==1 { if ($0 != "---") exit 1; next }
       $0 == "---" { found=1; exit }
       { print }
       END { if (!found) exit 1 }' "$1"
}

# fm_get FILE KEY -> value of "KEY: value" in the frontmatter
fm_get() {
  frontmatter "$1" 2>/dev/null | awk -v k="$2" '
    index($0, k ":") == 1 { sub("^" k ":[ \t]*", ""); print; exit }'
}

# split_tools "A, Agent(b, c), D" -> one token per line. Commas inside
# parentheses do not split, so Agent(a, b, c) stays ONE token.
split_tools() {
  printf '%s\n' "$1" | awk '{
    depth = 0; tok = ""
    for (i = 1; i <= length($0); i++) {
      ch = substr($0, i, 1)
      if (ch == "(") depth++
      if (ch == ")") depth--
      if (ch == "," && depth == 0) { print_tok(); tok = ""; continue }
      tok = tok ch
    }
    print_tok()
    if (depth != 0) print "!UNBALANCED"
  }
  function print_tok(  t) { t = tok; gsub(/^[ \t]+|[ \t]+$/, "", t); if (t != "") print t }'
}

join_lines() { tr '\n' '|' | sed 's/|$//'; }

# all repo files except .git and this script
list_files() {
  find . -path ./.git -prune -o -type f ! -name .DS_Store ! -name .private-words ! -path ./scripts/validate.sh ! -path ./scripts/validate.mjs -print | sort
}

roles() { python3 -I -c '
import json
for a in json.load(open("roster.json"))["agents"]: print(a["name"])'; }

# ---- 1. required files ------------------------------------------------------

REQUIRED="LICENSE .gitignore roster.json docs/claude-code-facts.md
shared/approvals.md shared/brief-template.md shared/report-template.md
shared/lessons-template.md shared/board-template.md shared/decisions-template.md shared/agent-rules.md docs/folders.md install.sh scripts/build-skills-md.sh SKILLS.md scripts/bad-commands.txt scripts/good-commands.txt skills/assemble/SKILL.md skills/new-agent/SKILL.md
templates/agent/agent.md templates/agent/skills.tsv templates/agent/lessons.md
scripts/validate.sh"
missing=""
for f in $REQUIRED; do [ -f "$f" ] || missing="$missing $f"; done
if [ -z "$missing" ]; then pass "required files exist"; else fail "required files exist" "missing:$missing"; fi

if ! command -v python3 >/dev/null 2>&1; then
  fail "python3 available (needed to read roster.json)"
  echo "FAILED $FAILED of $N checks"
  exit 1
fi

# ---- 2. roster.json ---------------------------------------------------------

if python3 -I -c 'import json; json.load(open("roster.json"))' 2>/dev/null; then
  pass "roster.json parses"
else
  fail "roster.json parses"
  echo "FAILED $FAILED of $N checks"
  exit 1
fi

roster_err=$(python3 -I - <<'PY'
import json, os, re, sys
r = json.load(open("roster.json"))
errs = []
agents = r.get("agents")
if not isinstance(agents, list) or not agents:
    errs.append("agents must be a non-empty list")
    agents = []
need = {"name": str, "pack": str, "job": str, "tools": list, "skills_file": str,
        "edits_code": bool, "external_actions": str}
names = []
for a in agents:
    n = a.get("name", "?")
    names.append(n)
    for k, t in need.items():
        if k not in a:
            errs.append("%s: missing key %s" % (n, k))
        elif not isinstance(a[k], t):
            errs.append("%s: key %s must be %s" % (n, k, t.__name__))
    if not re.match(r"^[a-z][a-z0-9-]{1,30}$", n if isinstance(n, str) else "") or "\n" in str(n):
        errs.append("%s: name must match ^[a-z][a-z0-9-]{1,30}$" % n)
    if a.get("external_actions") != "draft-only":
        errs.append("%s: external_actions must be draft-only" % n)
    sf = a.get("skills_file")
    if isinstance(sf, str) and not os.path.isfile(sf):
        errs.append("%s: skills_file %s not found" % (n, sf))
if len(set(names)) != len(names):
    errs.append("duplicate agent names")
folders = sorted(d for d in os.listdir("agents") if os.path.isdir(os.path.join("agents", d))) if os.path.isdir("agents") else []
for n in names:
    if n not in folders:
        errs.append("roster agent %s has no agents/%s folder" % (n, n))
for d in folders:
    if d not in names:
        errs.append("agents/%s is not in roster.json" % d)
print("; ".join(errs))
PY
)
if [ -z "$roster_err" ]; then pass "roster.json matches agents/ folders (keys, draft-only, skills_file)"; else fail "roster.json matches agents/ folders" "$roster_err"; fi

# ---- 3. frontmatter rule (our own convention) ------------------------------

check_frontmatter() {
  f=$1; folder=$(basename "$(dirname "$f")")
  if ! frontmatter "$f" >/dev/null 2>&1; then fail "frontmatter block in $f"; return; fi
  name=$(fm_get "$f" name); desc=$(fm_get "$f" description)
  if [ -z "$name" ]; then fail "frontmatter name in $f"; return; fi
  if [ -z "$desc" ]; then fail "frontmatter description in $f"; return; fi
  if [ "$name" != "$folder" ]; then fail "frontmatter name equals folder in $f" "name '$name' but folder '$folder'"; return; fi
  pass "frontmatter ok: $f"
}
for f in agents/*/agent.md skills/*/SKILL.md; do
  [ -f "$f" ] && check_frontmatter "$f"
done

# ---- 3b. setup skills: line cap (150) and a "Use when" description --------

for f in skills/*/SKILL.md; do
  [ -f "$f" ] || continue
  lines=$(wc -l < "$f" | tr -d ' ')
  if [ "$lines" -le 150 ]; then pass "line cap (150) for $f: $lines"; else fail "line cap (150) for $f" "$lines lines"; fi
  case "$(fm_get "$f" description)" in "Use when"*) pass "description starts with Use when: $f" ;; *) fail "description starts with Use when: $f" ;; esac
done

# ---- 3c. setup skills: safety content (a deleted safeguard fails the build) ---

# need_text FILE LABEL FIXED-STRING [i]  (i = ignore case)
need_text() {
  ci=""; [ "${4:-}" = i ] && ci="-i"
  if grep -F -q ${ci:+"$ci"} -- "$3" "$1" 2>/dev/null; then pass "$2"; else fail "$2" "missing in $1: $3"; fi
}
A=skills/assemble/SKILL.md
# section FILE HEADING -> the lines under "## HEADING" up to the next "## " heading
section() { awk -v h="## $2" '$0 == h { on = 1; next } /^## / { on = 0 } on' "$1"; }
# need_in_section FILE HEADING LABEL FIXED-STRING [x]  (x = the whole line must match)
need_in_section() {
  if [ "${5:-}" = x ]; then n=$(section "$1" "$2" | grep -c -x -F -- "$4"); else n=$(section "$1" "$2" | grep -c -F -- "$4"); fi
  if [ "$n" -ge 1 ]; then pass "$3"; else fail "$3" "the '$2' section of $1 must contain: $4"; fi
}
# The checks are scoped to their own section, so the same words elsewhere (the intro) do not count.
need_in_section "$A" "Show the plan" "assemble shows a --dry-run plan (Show the plan section)" "/install.sh\" <role ...> --dry-run"
need_in_section "$A" "Install" "assemble installs only after the human says yes (Install step gate)" "Only after the human says yes to this plan:" x
need_in_section "$A" "Install" "assemble installs with --no-skills (Install step)" "with \`--no-skills\`"
need_in_section "$A" "Install" "assemble never passes --force or --yes on its own (Install step)" "Never pass \`--force\` or \`--yes\` unless the human asks for it in this chat."
need_text "$A" "assemble needs a separate yes for third-party skills" "install only after a separate yes" i
need_text "$A" "assemble has the start marker" "<!-- agentic-team:start -->"
need_text "$A" "assemble has the end marker" "<!-- agentic-team:end -->"
# shellcheck disable=SC2016 # literal text to find, not an expansion
need_text "$A" "assemble refuses a symlinked CLAUDE.md" '[ -L "$f" ]'
need_text "$A" "assemble stops on malformed markers" "STOP:"
need_text "$A" "assemble passes the block path through ENVIRON" 'ENVIRON["BLK"]'
N2=skills/new-agent/SKILL.md
need_text "$N2" "new-agent states the role-name rule" '^[a-z][a-z0-9-]{1,30}$'
need_text "$N2" "new-agent never commits" "never commit" i
# The setup skills only search for skills; any install command (skills add, a, i, install) fails.
INSTALL_RE='skills[[:space:]]+(add|a|i|install)([[:space:]]|$)'
for f in "$A" "$N2"; do
  if grep -E -i -q "$INSTALL_RE" "$f" 2>/dev/null; then
    fail "no skills install command in $f" "$(grep -E -i -n "$INSTALL_RE" "$f" | head -2 | tr '\n' ' ')"
  else
    pass "no skills install command in $f"
  fi
done

# ---- 4. tools line: Agent(a, b, c) is ONE token ----------------------------

roster_tools=$(python3 -I - <<'PY'
import json
for a in json.load(open("roster.json"))["agents"]:
    print(a["name"] + "\t" + "|".join(a["tools"]))
PY
)
for f in agents/*/agent.md; do
  [ -f "$f" ] || continue
  role=$(basename "$(dirname "$f")")
  tl=$(fm_get "$f" tools)
  if [ -z "$tl" ]; then fail "tools line present in $f"; continue; fi
  toks=$(split_tools "$tl")
  if printf '%s\n' "$toks" | grep -q '^!UNBALANCED$'; then fail "tools line balanced in $f" "$tl"; continue; fi
  got=$(printf '%s\n' "$toks" | join_lines)
  want=$(printf '%s\n' "$roster_tools" | awk -F'\t' -v r="$role" '$1 == r { print $2 }')
  if [ "$got" = "$want" ]; then pass "tools of $role match roster.json"; else fail "tools of $role match roster.json" "agent.md: $got | roster: $want"; fi
done

# ---- 4b. agent file rules (Step 2) -----------------------------------------

# Placeholders taken from the template itself, so a new template placeholder is covered too.
# Kept (used in finished agents on purpose): <role> <id> <rule> <what happened> <one line>.
PH_FILE=$(mktemp "${TMPDIR:-/tmp}/agentic-ph.XXXXXX")
trap 'rm -f "$PH_FILE"' EXIT
grep -o -E '<[a-z][^<>]*>' templates/agent/agent.md 2>/dev/null | sort -u |
  grep -v -x -F -e '<role>' -e '<id>' -e '<rule>' -e '<what happened>' -e '<one line>' > "$PH_FILE" || true
# Scaffolding prose from the template that a finished agent replaces: "One sentence..." lines,
# whole-line (...) notes and the "(If this role has Bash" swap note.
grep -o -E '^One sentence.*$|^\(.*\)$|\(If this role has Bash' templates/agent/agent.md 2>/dev/null | sort -u >> "$PH_FILE" || true
# Known limit: a finished agent that uses one of these exact tokens on purpose (for example the
# literal text <step>) is flagged too; reword it. See docs/open-items.md (Known validator limits).
PLACEHOLDERS=$(cat "$PH_FILE")
if [ -n "$PLACEHOLDERS" ]; then pass "template placeholders read ($(wc -l < "$PH_FILE" | tr -d ' '))"; else fail "template placeholders read" "none found in templates/agent/agent.md"; fi

SECTIONS="Job|Use when / Do not use when|Inputs it needs|Process|Output format|Approval and limits|Skills|Lessons|Untrusted input|Board|Direct chat mode"
MANAGER_ALLOW="ai-engineer qa-engineer marketing-specialist project-manager"
for f in agents/*/agent.md; do
  [ -f "$f" ] || continue
  role=$(basename "$(dirname "$f")")
  # sections present, in order
  got=$(grep -E '^## ' "$f" | sed 's/^## //' | join_lines)
  if [ "$got" = "$SECTIONS" ]; then pass "sections present and in order: $role"; else fail "sections present and in order: $role" "found: $got"; fi
  # line cap
  lines=$(wc -l < "$f" | tr -d ' ')
  if [ "$lines" -le 140 ]; then pass "line cap (140) for $role: $lines"; else fail "line cap (140) for $role" "$lines lines"; fi
  # description: under 300 characters and contains "Use when"
  desc=$(fm_get "$f" description)
  if [ "${#desc}" -lt 300 ]; then pass "description under 300 chars: $role (${#desc})"; else fail "description under 300 chars: $role" "${#desc} chars"; fi
  case "$desc" in *"Use when"*) pass "description says Use when: $role" ;; *) fail "description says Use when: $role" ;; esac
  # references
  if grep -q 'approvals\.md' "$f"; then pass "references approvals.md: $role"; else fail "references approvals.md: $role"; fi
  if grep -q 'board\.md' "$f"; then pass "references board.md: $role"; else fail "references board.md: $role"; fi
  if grep -q 'shared/agent-rules\.md' "$f"; then pass "points to agent-rules.md: $role"; else fail "points to agent-rules.md: $role"; fi
  if grep -q 'subagent' "$f" && grep -q 'Direct chat mode' "$f"; then pass "covers subagent and direct chat: $role"; else fail "covers subagent and direct chat: $role"; fi
  if split_tools "$(fm_get "$f" tools)" | grep -qx 'Skill'; then pass "Skill in tools: $role"; else fail "Skill in tools: $role"; fi
  # tools rules
  toks=$(split_tools "$(fm_get "$f" tools)")
  agent_toks=$(printf '%s\n' "$toks" | grep -E '^(Agent|Task)(\(|$)' || true)
  case "$role" in
    manager)
      n=$(printf '%s\n' "$agent_toks" | grep -c '^Agent(' || true)
      names=$(printf '%s\n' "$agent_toks" | sed -n 's/^Agent(\(.*\))$/\1/p' | tr ',' '\n' | sed 's/^ *//;s/ *$//' | sort | tr '\n' ' ')
      want=$(printf '%s\n' "$MANAGER_ALLOW" | tr ' ' '\n' | sort | tr '\n' ' ')
      if [ "$n" = 1 ] && [ "$names" = "$want" ] && [ "$(printf '%s\n' "$agent_toks" | wc -l | tr -d ' ')" = 1 ]; then
        pass "manager tools: Agent( with exactly the four allowed names"
      else
        fail "manager tools: Agent( with exactly the four allowed names" "got: $agent_toks"
      fi ;;
    *)
      if [ -z "$agent_toks" ]; then pass "no Agent or Task tool in $role"; else fail "no Agent or Task tool in $role" "found: $agent_toks"; fi ;;
  esac
  # unfilled template placeholders: ROLE-NAME, the template's first sentence, or any
  # <placeholder> from templates/agent/agent.md except the few that finished agents keep
  left=$(grep -n -F -e 'ROLE-NAME' -e 'One sentence saying what this agent does' "$f" | head -2)
  if [ -z "$left" ] && [ -n "$PLACEHOLDERS" ]; then
    left=$(grep -n -F -f "$PH_FILE" "$f" | head -2)
  fi
  if [ -z "$left" ]; then pass "no unfilled template placeholders: $role"; else fail "no unfilled template placeholders: $role" "$(printf '%s\n' "$left" | tr '\n' ' ')"; fi
  # phrases that carry the rules (so a deleted rule fails the build)
  need_phrase() { # need_phrase PHRASE FILE LABEL
    if grep -F -q -- "$1" "$2"; then pass "phrase '$1' in $3"; else fail "phrase '$1' in $3"; fi
  }
  need_phrase "Board row:" "$f" "$role"
  need_phrase "does not count" "$f" "$role"
  case "$role" in
    manager|qa-engineer) ;;
    *) need_phrase "DONE, not ready" "$f" "$role" ;;
  esac
  if [ "$role" = "manager" ]; then need_phrase "5 pipe-separated fields" "$f" "$role"; fi
  if [ "$role" = "qa-engineer" ]; then
    bad=$(printf '%s\n' "$toks" | grep -i -E '^(MultiEdit|Edit|Write|NotebookEdit)(\(|$)' | tr '\n' ' ')
    if [ -z "$bad" ]; then pass "qa-engineer has no Edit or Write tool"; else fail "qa-engineer has no Edit or Write tool" "found: $bad"; fi
  fi
done

# agent-rules.md must carry the safe board-append recipe
if grep -F -q "printf '%s\\n'" shared/agent-rules.md 2>/dev/null; then pass "agent-rules.md has the safe printf board recipe"; else fail "agent-rules.md has the safe printf board recipe"; fi

for ph in "first line only" "Board row:" "does not count" "DONE, not ready" "Manager exception" "quoted heredoc" "lessons/<role>.md"; do
  if grep -F -q -- "$ph" shared/agent-rules.md; then pass "phrase '$ph' in shared/agent-rules.md"; else fail "phrase '$ph' in shared/agent-rules.md"; fi
done
if grep -F -q 'IFS= read -r text <<'"'"'EOF'"'"'' shared/agent-rules.md && grep -F -q 'IFS= read -r lesson <<'"'"'EOF'"'"'' shared/agent-rules.md; then pass "agent-rules.md uses the quoted-heredoc form for board text and lesson text"; else fail "agent-rules.md uses the quoted-heredoc form for board text and lesson text"; fi
if grep -E -q '(text|lesson)="' shared/agent-rules.md; then fail "agent-rules.md never assigns free text with text=\"...\""; else pass "agent-rules.md never assigns free text with text=\"...\""; fi

# ---- 4c. skills.tsv: header, 5 columns, allowed install command pattern ----

# Single source for the allowed pattern: install.sh. A missing pattern fails the build.
CMD_RE=$(sed -n "s/^CMD_RE='\(.*\)'\$/\1/p" install.sh)
if [ -n "$CMD_RE" ]; then pass "allowed install-command pattern read from install.sh"; else fail "allowed install-command pattern read from install.sh"; CMD_RE='^$'; fi
TSV_HEADER=$(printf 'skill\tsource\tlicence\tinstall_command\twhy')
# Known-bad commands the pattern must refuse (catches a loosened pattern), and good ones it must accept.
# They live in data files, never in shell code, so they can never be executed by accident.
accepted=""; nbad=0
while IFS= read -r c; do
  nbad=$((nbad + 1))
  if printf '%s\n' "$c" | grep -E -q "$CMD_RE"; then accepted="$accepted$c;"; fi
done < scripts/bad-commands.txt
if [ -z "$accepted" ] && [ "$nbad" -gt 0 ]; then pass "pattern refuses $nbad known-bad commands"; else fail "pattern refuses known-bad commands" "accepted: $accepted"; fi
rejected=""
while IFS= read -r c; do
  if ! printf '%s\n' "$c" | grep -E -q "$CMD_RE"; then rejected="$rejected$c;"; fi
done < scripts/good-commands.txt
if [ -z "$rejected" ]; then pass "pattern accepts the known-good commands"; else fail "pattern accepts the known-good commands" "rejected: $rejected"; fi

for tsv in agents/*/skills.tsv; do
  [ -f "$tsv" ] || continue
  if [ "$(head -1 "$tsv")" != "$TSV_HEADER" ]; then fail "skills.tsv header: $tsv"; continue; fi
  badcols=$(awk -F'\t' 'FNR>1 && NF && NF != 5 { printf "line %d has %d columns; ", FNR, NF }' "$tsv")
  badcmd=$(awk -F'\t' 'FNR>1 && NF { print $4 }' "$tsv" | grep -v -E "$CMD_RE" | head -2 | tr '\n' ';')
  rows=$(awk 'FNR>1 && NF' "$tsv" | wc -l | tr -d ' ')
  badchars=$(awk -F'\t' 'FNR>1 && NF { for (i = 1; i <= 3; i++) if ($i ~ /[<>`|]/ || $i == "") printf "line %d column %d; ", FNR, i }' "$tsv")
  role_of=$(basename "$(dirname "$tsv")")
  pack_of=$(python3 -I -c 'import json,sys
for a in json.load(open("roster.json"))["agents"]:
    if a["name"] == sys.argv[1]: print(a["pack"])' "$role_of")
  # Decision: core agents must list at least one verified skill; custom agents (made with /new-agent) may have a header-only file.
  if [ "$rows" = 0 ] && [ "$pack_of" = "core" ]; then fail "core skills.tsv has at least one row: $tsv" "header only; core agents need at least one verified row"
  elif [ -n "$badchars" ]; then fail "skills.tsv columns 1-3 are non-empty and free of < > backtick and pipe: $tsv" "$badchars"
  elif [ -n "$badcols" ]; then fail "skills.tsv has 5 columns per row: $tsv" "$badcols"
  elif [ -n "$badcmd" ]; then fail "skills.tsv install commands match the allowed pattern: $tsv" "$badcmd"
  else pass "skills.tsv ok (header, 5 columns, allowed commands): $tsv"; fi
done

if bash scripts/build-skills-md.sh --check >/dev/null 2>&1; then pass "SKILLS.md is up to date"; else fail "SKILLS.md is up to date" "run scripts/build-skills-md.sh"; fi

# ---- 5. private-data scan --------------------------------------------------

FILES=$(list_files)
scan() { # scan DESCRIPTION EXTENDED-REGEX [grep flags]
  desc=$1; re=$2; flags=${3:--E}
  hits=$(printf '%s\n' "$FILES" | while IFS= read -r f; do
    [ -n "$f" ] && grep -I -n "$flags" -e "$re" "$f" 2>/dev/null | sed "s|^|$f:|" | cut -c1-140
  done)
  if [ -z "$hits" ]; then pass "$desc"; else fail "$desc" "$(printf '%s\n' "$hits" | head -3 | tr '\n' ' ')"; fi
}
scan "scan: no /Users/ paths" '/Users/'
scan "scan: no /home/<name> paths" '/home/[A-Za-z0-9_.-]+'
scan "scan: no email addresses" '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
scan "scan: no key or token shapes" '(^|[^A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|://[^/@ ]+:[^/@ ]+@'
scan "scan: no Telegram bot token or chat id shapes" '[0-9]{8,10}:[A-Za-z0-9_-]{35}|chat_?id["'"'"' :=]+-?[0-9]{6,}'
# Private words come from a gitignored local file (.private-words, one word per line,
# case-insensitive, whole word), or from AGENTIC_TEAM_PRIVATE_WORDS_FILE. The list itself
# never lives in the repo. Without the file (CI, outside contributors) this scan is skipped.
PW_FILE=${AGENTIC_TEAM_PRIVATE_WORDS_FILE:-.private-words}
if [ -f "$PW_FILE" ] && [ -s "$PW_FILE" ]; then
  PW_RE=$(grep -v '^[[:space:]]*$' "$PW_FILE" | tr -d '\r' | paste -sd'|' -)
  scan "scan: no private words (whole words, from $PW_FILE)" "$PW_RE" "-Eiw"
else
  echo "SKIP private-word scan (no .private-words file)"
fi

# The GitHub handle is allowed only in LICENSE and in the clone URL.
handle_hits=$(printf '%s\n' "$FILES" | while IFS= read -r f; do
  [ -z "$f" ] && continue
  [ "$f" = "./LICENSE" ] && continue
  grep -I -n 'KhodorRifaii' "$f" 2>/dev/null | grep -v 'KhodorRifaii/Agentic-team' | sed "s|^|$f:|" | cut -c1-140
done)
if [ -z "$handle_hits" ]; then pass "scan: handle only in LICENSE and the clone URL"; else fail "scan: handle only in LICENSE and the clone URL" "$(printf '%s\n' "$handle_hits" | head -3 | tr '\n' ' ')"; fi

# ---- 6. release-only checks -------------------------------------------------

if [ "$RELEASE" = 1 ]; then
  if git rev-parse --git-dir >/dev/null 2>&1; then
    idents=$(git log --all --format='%an %ae%n%cn %ce' 2>/dev/null | sort -u)
    if [ -z "$idents" ]; then
      fail "release: git history has commits"
    elif [ "$idents" = "$NOREPLY_NAME $NOREPLY_EMAIL" ]; then
      pass "release: every commit uses only the noreply identity"
    else
      fail "release: every commit uses only the noreply identity" "$(printf '%s' "$idents" | tr '\n' ';')"
    fi
    gitdir=$(git rev-parse --git-dir)
    cfg="$gitdir/config"
    bad=$(grep -n -i -E '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}|://[^/@ ]+@|token|password|ghp_|github_pat_' "$cfg" 2>/dev/null | grep -v "$NOREPLY_EMAIL" | head -3 | tr '\n' ' ')
    if [ -z "$bad" ]; then pass "release: .git/config has no personal email or token"; else fail "release: .git/config has no personal email or token" "$bad"; fi
  else
    fail "release: inside a git repository"
  fi
fi

# ---- result -----------------------------------------------------------------

if [ "$FAILED" -gt 0 ]; then
  echo "FAILED $FAILED of $N checks"
  exit 1
fi
echo "OK $N checks"
