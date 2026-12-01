#!/usr/bin/env bash
# Installs Agentic-team agents into a project (or your global Claude Code folder).
# Bash 3.2 compatible. Never overwrites lessons, board.md or decisions.md.
set -euo pipefail

SRC=$(cd "$(dirname "$0")" && pwd)

# A skill install command must match this pattern or it is refused. Nothing is eval'd.
CMD_RE='^npx( -y)? skills add [A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*(@[A-Za-z0-9._-]+)?( --skill [A-Za-z0-9][A-Za-z0-9._-]*)?( -g)?( -y)?$'

usage() {
  cat <<'USAGE'
Usage: ./install.sh <role> [options]
       ./install.sh --all [options]

Roles: manager, ai-engineer, qa-engineer, marketing-specialist, project-manager

Options:
  --all           install every role, plus the /assemble and /new-agent skills
  --target DIR    project to install into (default: .)
  --global        put agent files and skills in ~/.claude instead of DIR/.claude
                  (team state in DIR/.agentic-team is still created)
  --dry-run       print what would happen, change nothing
  --no-skills     copy files only; do not list or install third-party skills
  --force         overwrite agent, shared and skill files that differ
                  (lessons, board.md and decisions.md are never overwritten)
  --yes           do not ask before installing third-party skills
  --help          show this help

Installed layout (in the target project):
  .claude/agents/<role>.md
  .claude/skills/<skill>/SKILL.md          (with --all, for assemble and new-agent)
  .agentic-team/shared/*
  .agentic-team/lessons/<role>.md
  .agentic-team/board.md, decisions.md
  .agentic-team/briefs/, plans/, bin/<role>
  drafts/                                  (only when marketing-specialist is installed)

Skill commands run inside the target directory. A row with -g installs globally
for your user, and the installer says so before it runs.

Safety: the installer refuses to write through a symlink (even with --force) and
refuses if a needed folder path is an existing file. It changes nothing then.

Exit codes: 0 ok; 1 refused, or any skill install failed, or npx is missing
under --yes; without --yes a missing npx prints the commands and exits 0.

Third-party skills are other people's code. Read a skill before you install it.
USAGE
}

die() { echo "error: $*" >&2; exit 1; }

ROLES=""
ALL=0
TARGET="."
GLOBAL=0
DRY=0
NOSKILLS=0
FORCE=0
YES=0

while [ $# -gt 0 ]; do
  case "$1" in
    --all) ALL=1 ;;
    --target) [ $# -ge 2 ] || die "--target needs a directory"; TARGET=$2; shift ;;
    --global) GLOBAL=1 ;;
    --dry-run) DRY=1 ;;
    --no-skills) NOSKILLS=1 ;;
    --force) FORCE=1 ;;
    --yes) YES=1 ;;
    --help|-h) usage; exit 0 ;;
    -*) die "unknown option: $1 (see --help)" ;;
    *) ROLES="$ROLES $1" ;;
  esac
  shift
done

if [ "$ALL" = 1 ]; then
  ROLES=""
  for d in "$SRC"/agents/*/; do ROLES="$ROLES $(basename "$d")"; done
fi
[ -n "$ROLES" ] || { usage >&2; exit 2; }

for r in $ROLES; do
  case "$r" in *[!a-z0-9-]*|"") die "bad role name: $r" ;; esac
  [ -f "$SRC/agents/$r/agent.md" ] || die "unknown role: $r (no agents/$r/agent.md)"
done

if [ "$DRY" = 0 ]; then mkdir -p "$TARGET" || die "cannot create $TARGET"; fi
if [ -d "$TARGET" ]; then TARGET=$(cd "$TARGET" && pwd -P); fi
if [ "$GLOBAL" = 1 ]; then CLAUDE_DIR="${HOME%/}/.claude"; else CLAUDE_DIR="$TARGET/.claude"; fi
TEAM_DIR="$TARGET/.agentic-team"

# ---- validate every third-party command before doing anything --------------

CMDS=""
NCMDS=0
if [ "$NOSKILLS" = 0 ]; then
  for r in $ROLES; do
    tsv="$SRC/agents/$r/skills.tsv"
    [ -f "$tsv" ] || continue
    line_no=0
    while IFS= read -r line || [ -n "$line" ]; do
      line_no=$((line_no + 1))
      [ "$line_no" = 1 ] && continue
      [ -n "$line" ] || continue
      cols=$(printf '%s' "$line" | awk -F'\t' '{print NF}')
      [ "$cols" = 5 ] || die "$tsv line $line_no: expected 5 tab-separated columns, found $cols"
      cmd=$(printf '%s' "$line" | awk -F'\t' '{print $4}')
      if ! printf '%s\n' "$cmd" | grep -E -q "$CMD_RE"; then
        die "refusing install command in $tsv line $line_no: '$cmd' does not match the allowed pattern"
      fi
      CMDS="$CMDS$cmd
"
      NCMDS=$((NCMDS + 1))
    done < "$tsv"
  done
fi

# ---- file operations (two passes: check conflicts, then apply) --------------

MODE=check
CONFLICTS=""
NL='
'

# guard PATH: die if PATH or a parent (up to the target) is a symlink, or if a parent exists but is not a folder
guard() {
  g=$1
  H=${HOME%/}
  if [ -L "$g" ]; then die "refusing to write through a symlink: $g"; fi
  g=$(dirname "$g")
  while [ "$g" != "/" ] && [ "$g" != "." ] && [ "$g" != "$TARGET" ] && [ "$g" != "$H" ]; do
    if [ -L "$g" ]; then
      if [ "$GLOBAL" = 1 ] && [ "$g" = "$CLAUDE_DIR" ]; then
        die "refusing to write through a symlink: $g
       --force will not help. Point --target at the real folder, or install per project without --global."
      fi
      die "refusing to write through a symlink: $g"
    fi
    if [ -e "$g" ] && [ ! -d "$g" ]; then die "not a folder: $g (nothing was changed)"; fi
    g=$(dirname "$g")
  done
}

say() { [ "$MODE" = apply ] && echo "$*" || true; }

# put_file SRC DST: copy; skip if identical; refuse if different unless --force
put_file() {
  src=$1; dst=$2
  guard "$dst"
  if [ -d "$dst" ]; then die "is a folder, not a file: $dst"; fi
  if [ -e "$dst" ]; then
    if cmp -s "$src" "$dst"; then say "unchanged  $dst"; return 0; fi
    if [ "$FORCE" = 0 ]; then
      [ "$MODE" = check ] && CONFLICTS="$CONFLICTS$dst$NL"
      return 0
    fi
    if [ "$MODE" = apply ]; then
      if [ "$DRY" = 1 ]; then echo "would overwrite $dst"; else cp "$src" "$dst"; echo "overwrote  $dst"; fi
    fi
    return 0
  fi
  if [ "$MODE" = apply ]; then
    if [ "$DRY" = 1 ]; then echo "would copy $dst"; else mkdir -p "$(dirname "$dst")"; cp "$src" "$dst"; echo "copied     $dst"; fi
  fi
}

# seed_file SRC DST [ROLE]: create from a template, never overwrite (not even with --force)
seed_file() {
  src=$1; dst=$2; role=${3:-}
  guard "$dst"
  if [ -d "$dst" ]; then die "is a folder, not a file: $dst"; fi
  if [ -e "$dst" ]; then say "kept      $dst"; return 0; fi
  [ "$MODE" = apply ] || return 0
  if [ "$DRY" = 1 ]; then echo "would create $dst"; return 0; fi
  mkdir -p "$(dirname "$dst")"
  if [ -n "$role" ]; then sed "s/ROLE-NAME/$role/g" "$src" > "$dst"; else cp "$src" "$dst"; fi
  echo "created    $dst"
}

make_dir() {
  guard "$1"
  if [ -e "$1" ] && [ ! -d "$1" ]; then die "not a folder: $1 (nothing was changed)"; fi
  [ "$MODE" = apply ] || return 0
  if [ -d "$1" ]; then return 0; fi
  if [ "$DRY" = 1 ]; then echo "would create dir $1"; else mkdir -p "$1"; echo "created    $1/"; fi
}

# write_launcher ROLE: .agentic-team/bin/<role>
write_launcher() {
  role=$1; dst="$TEAM_DIR/bin/$role"
  guard "$dst"
  if [ -d "$dst" ]; then die "is a folder, not a file: $dst"; fi
  want="#!/bin/sh
cd \"\$(dirname \"\$0\")/../..\"
exec claude --agent $role \"\$@\""
  if [ -e "$dst" ]; then
    if [ "$(cat "$dst")" = "$want" ]; then say "unchanged  $dst"; return 0; fi
    if [ "$FORCE" = 0 ]; then [ "$MODE" = check ] && CONFLICTS="$CONFLICTS$dst$NL"; return 0; fi
  fi
  [ "$MODE" = apply ] || return 0
  if [ "$DRY" = 1 ]; then echo "would write launcher $dst"; return 0; fi
  mkdir -p "$(dirname "$dst")"
  printf '%s\n' "$want" > "$dst"
  chmod +x "$dst"
  echo "launcher   $dst"
}

install_all_files() {
  for r in $ROLES; do
    put_file "$SRC/agents/$r/agent.md" "$CLAUDE_DIR/agents/$r.md"
    seed_file "$SRC/templates/agent/lessons.md" "$TEAM_DIR/lessons/$r.md" "$r"
    write_launcher "$r"
  done
  for f in "$SRC"/shared/*; do
    put_file "$f" "$TEAM_DIR/shared/$(basename "$f")"
  done
  seed_file "$SRC/shared/board-template.md" "$TEAM_DIR/board.md"
  seed_file "$SRC/shared/decisions-template.md" "$TEAM_DIR/decisions.md"
  make_dir "$TEAM_DIR/briefs"
  make_dir "$TEAM_DIR/plans"
  case " $ROLES " in *" marketing-specialist "*) make_dir "$TARGET/drafts" ;; esac
  if [ "$ALL" = 1 ]; then
    for sk in assemble new-agent; do
      if [ -f "$SRC/skills/$sk/SKILL.md" ]; then
        put_file "$SRC/skills/$sk/SKILL.md" "$CLAUDE_DIR/skills/$sk/SKILL.md"
      fi
    done
  fi
}

MODE=check
install_all_files
if [ -n "$CONFLICTS" ]; then
  echo "error: these files exist and differ; nothing was changed. Re-run with --force to overwrite them:" >&2
  printf '%s' "$CONFLICTS" | while IFS= read -r c; do [ -n "$c" ] && echo "  $c" >&2; done
  exit 1
fi
MODE=apply
install_all_files

# ---- third-party skills ------------------------------------------------------

if [ "$NOSKILLS" = 1 ] || [ "$NCMDS" = 0 ]; then
  [ "$DRY" = 1 ] && echo "dry run: nothing was changed"
  exit 0
fi

echo
echo "Third-party skills are other people's code. Read each one before you install it."
printf '%s' "$CMDS" | while IFS= read -r c; do
  [ -n "$c" ] && echo "RUN $c"
done

if [ "$DRY" = 1 ]; then
  echo "dry run: nothing was changed or installed"
  exit 0
fi

if ! command -v npx >/dev/null 2>&1; then
  echo "NOTE: npx was not found, so no skill was installed. Install Node.js, then run the RUN commands above yourself (inside $TARGET)." >&2
  [ "$YES" = 1 ] && exit 1
  exit 0
fi

if [ "$YES" = 0 ]; then
  printf 'Install %s third-party skills into %s? [y/N] ' "$NCMDS" "$TARGET"
  answer=""
  read -r answer || true
  case "$answer" in y|Y|yes|YES) ;; *) echo "Skipped third-party skills."; exit 0 ;; esac
fi

set -f
FAILED=0
while IFS= read -r c; do
  [ -n "$c" ] || continue
  case "$c" in
    *" -g"|*" -g -y") echo "NOTE: this command installs globally for your user, not into $TARGET: $c" ;;
  esac
  echo "+ (cd $TARGET) $c"
  # shellcheck disable=SC2086
  set -- $c
  if ! ( cd "$TARGET" && "$@" </dev/null ); then
    echo "warning: command failed: $c" >&2
    FAILED=$((FAILED + 1))
  fi
done <<EOF
$CMDS
EOF
set +f
if [ "$FAILED" -gt 0 ]; then
  echo "error: $FAILED skill install command(s) failed" >&2
  exit 1
fi
